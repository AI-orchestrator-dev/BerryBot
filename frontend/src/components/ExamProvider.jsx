import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import api from '../api'
import { useCamera } from '../lib/camera'
import { canFullScreen, enterFullScreen, EXAM_ROUTES, ExamContext, leaveFullScreen } from '../lib/exam'
import { drawEyes, GazeJudge, loadEyeTracker, readGaze } from '../lib/eyes'
import { FaceWatch, loadFaceFinder } from '../lib/faces'
import { addLeave, sendLeaves, unsentLeaves } from '../lib/leaves'
import { useWorkflow } from '../lib/workflow'
import { ExamCover, LookNotice } from './Exam'

const SAMPLE_MS = 150
const REPORT_MS = 20000
const OPEN_ROUND = 'verity_open_round'
const NO_EYES = { status: 'off', progress: 0, look: 'on_screen', faces: 0 }

// Watches the eyes, and for other people, for as long as the camera is on.
function useEyes(stageRef) {
  const { stream } = useCamera()
  const judge = useRef(null)
  const canvases = useRef(new Set())
  const [eyes, setEyes] = useState(NO_EYES)

  const report = useCallback((stage) => {
    if (!stage || !judge.current || judge.current.totals.watched < 0.5) return
    api.post('/proctor/eyes', { stage, ...judge.current.take() }).catch(() => {})
  }, [])

  useEffect(() => {
    if (!stream) return undefined
    let stopped = false
    let timer
    let round = null
    judge.current = new GazeJudge()
    const surfaces = canvases.current
    const show = (next) => setEyes((now) => (Object.keys(next).every((key) => now[key] === next[key]) ? now : next))
    const video = document.createElement('video')
    Object.assign(video, { muted: true, playsInline: true, srcObject: stream })

    async function run() {
      show({ ...NO_EYES, status: 'loading' })
      let tracker
      let watch
      try {
        const [eyeTracker, finder] = await Promise.all([loadEyeTracker(), loadFaceFinder().catch(() => null), video.play()])
        tracker = eyeTracker
        watch = new FaceWatch(finder)
      } catch {
        if (!stopped) show({ ...NO_EYES, status: 'unavailable' })
        return
      }
      let failures = 0
      const step = () => {
        if (stopped) return
        try {
          const now = performance.now()
          const result = tracker.detectForVideo(video, now)
          const { me, others, count } = watch.update(video, result.faceLandmarks)
          const stage = stageRef.current
          round = stage
          const look = judge.current.update(now / 1000, count, me < 0 ? null : readGaze(result, me), { counting: Boolean(stage), atKeyboard: stage === 'coding' })
          for (const canvas of surfaces) drawEyes(canvas, video, result.faceLandmarks[me], others, look === 'on_screen')
          const progress = Math.round(judge.current.progress * 4) / 4
          show({ status: progress === 1 ? 'ready' : 'finding', progress, look: progress === 1 || count !== 1 ? look : 'on_screen', faces: count })
          failures = 0
        } catch {
          failures += 1
          if (failures > 20) {
            show({ ...NO_EYES, status: 'unavailable' })
            return
          }
        }
        timer = setTimeout(step, SAMPLE_MS)
      }
      step()
    }
    run()
    return () => {
      stopped = true
      clearTimeout(timer)
      report(round)
      video.srcObject = null
      for (const canvas of surfaces) canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height)
      setEyes(NO_EYES)
    }
  }, [stream, stageRef, report])

  const draw = useCallback((canvas) => {
    if (!canvas) return undefined
    canvases.current.add(canvas)
    return () => canvases.current.delete(canvas)
  }, [])
  return { eyes, draw, report }
}

// Counts how often the candidate leaves: another tab, another window or another
// app. One trip away is one count, however the browser reports it.
function useLeaves(active, stageRef, onLeave) {
  const { asking } = useCamera()
  const live = useRef(false)
  useEffect(() => { live.current = active }, [active])
  useEffect(() => {
    if (!active) return undefined
    let away = false
    let timer
    const isGone = () => document.hidden || !document.hasFocus()
    // The short wait skips page closes and the browser's own camera prompt.
    const check = () => {
      clearTimeout(timer)
      if (away || asking.current || !isGone()) return
      timer = setTimeout(() => {
        if (away || asking.current || !live.current || !isGone()) return
        away = true
        onLeave(document.hidden ? 'tab' : 'window', stageRef.current)
      }, document.hidden ? 250 : 900)
    }
    const back = () => {
      if (isGone()) return
      clearTimeout(timer)
      away = false
    }
    const onVisibility = () => (document.hidden ? check() : back())
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', check)
    window.addEventListener('focus', back)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', check)
      window.removeEventListener('focus', back)
    }
  }, [active, asking, stageRef, onLeave])
}

function useFullScreen() {
  const [full, setFull] = useState(() => Boolean(document.fullscreenElement))
  useEffect(() => {
    const change = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])
  return full
}

export default function ExamProvider({ children }) {
  const { progress, apply } = useWorkflow()
  const { stopCamera } = useCamera()
  const { pathname } = useLocation()
  const exam = progress?.exam
  const stageRef = useRef(null)
  const full = useFullScreen()
  const [warning, setWarning] = useState(null)
  const [inRound, setInRound] = useState(false)
  const { eyes, draw, report } = useEyes(stageRef)

  // Leaves count here at once, so the last one ends the exam even when the
  // server is slow to answer. An older answer never lowers the number.
  const [unsent, setUnsent] = useState(unsentLeaves)
  // Each exam has its own count: one that has ended never closes the next.
  const number = exam?.number
  const [most, setMost] = useState({ number: null, leaves: 0 })
  const seen = most.number === number ? most.leaves : 0
  const counted = exam ? exam.leaves + unsent.filter((leave) => (leave.exam ?? number) === number && !exam.leave_ids.includes(leave.id)).length : 0
  if (counted > seen) setMost({ number, leaves: counted })
  const leaves = Math.max(counted, seen)
  const ended = Boolean(exam && (exam.ended || (exam.active && leaves >= exam.limit)))
  const supervised = EXAM_ROUTES.includes(pathname)
  const active = Boolean(exam?.active) && !ended && supervised

  const onSent = useCallback((data) => {
    apply(data)
    setUnsent(unsentLeaves())
  }, [apply])
  const onLeave = useCallback((reason, stage) => {
    addLeave(reason, stage, number)
    setUnsent(unsentLeaves())
    setWarning({ reason })
    sendLeaves(onSent)
  }, [onSent, number])
  useEffect(() => { sendLeaves(onSent) }, [onSent]) // left over from before a reload
  useLeaves(active, stageRef, onLeave)

  const beginRound = useCallback((stage) => {
    if (localStorage.getItem(OPEN_ROUND) === stage) api.post('/proctor/note', { type: 'round_reopened', stage }).catch(() => {})
    localStorage.setItem(OPEN_ROUND, stage)
    stageRef.current = stage
    setInRound(true)
    const timer = setInterval(() => report(stage), REPORT_MS)
    return () => {
      clearInterval(timer)
      report(stage)
      stageRef.current = null
      setInRound(false)
      localStorage.removeItem(OPEN_ROUND)
    }
  }, [report])

  const wasFull = useRef(false)
  useEffect(() => {
    if (wasFull.current && !full && active) api.post('/proctor/note', { type: 'left_full_screen', stage: stageRef.current }).catch(() => {})
    wasFull.current = full
  }, [full, active])

  // The exam is over: give the screen and the camera back.
  // The page that starts an exam has just asked for the full screen.
  const inExam = supervised || pathname === '/new'
  useEffect(() => {
    if (exam && (ended || !inExam)) leaveFullScreen()
    if (ended) stopCamera()
  }, [exam, ended, inExam, stopCamera])

  const covered = active && (Boolean(warning) || (canFullScreen && !full))
  const value = useMemo(() => ({ active, ended, inRound, eyes, draw, beginRound, covered }), [active, ended, inRound, eyes, draw, beginRound, covered])
  return <ExamContext.Provider value={value}>
    <div className="exam-content" inert={covered}>{children}</div>
    {active && inRound && !covered && (eyes.status === 'ready' || eyes.look === 'extra_face') && <LookNotice look={eyes.look} />}
    {covered && <ExamCover warning={warning} leaves={leaves} limit={exam.limit} started={full} ticking={inRound && pathname !== '/interview'} onReturn={async () => { await enterFullScreen(); setWarning(null) }} />}
  </ExamContext.Provider>
}
