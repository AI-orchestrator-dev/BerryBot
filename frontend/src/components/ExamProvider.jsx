import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import api from '../api'
import { useCamera } from '../lib/camera'
import { canFullScreen, enterFullScreen, ExamContext, leaveFullScreen } from '../lib/exam'
import { drawEyes, GazeJudge, loadEyeTracker, readGaze } from '../lib/eyes'
import { useWorkflow } from '../lib/workflow'
import { ExamCover, LookNotice } from './Exam'

const EXAM_ROUTES = ['/resume', '/aptitude', '/coding', '/interview']
const SAMPLE_MS = 150
const REPORT_MS = 20000
const OPEN_ROUND = 'verity_open_round'

// Watches the eyes for as long as the camera is on.
function useEyes(stageRef) {
  const { stream } = useCamera()
  const judge = useRef(null)
  const canvases = useRef(new Set())
  const [eyes, setEyes] = useState({ status: 'off', progress: 0, look: 'on_screen' })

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
    const show = (next) => setEyes((now) => (now.status === next.status && now.progress === next.progress && now.look === next.look ? now : next))
    const video = document.createElement('video')
    Object.assign(video, { muted: true, playsInline: true, srcObject: stream })

    async function run() {
      show({ status: 'loading', progress: 0, look: 'on_screen' })
      let tracker
      try {
        [tracker] = await Promise.all([loadEyeTracker(), video.play()])
      } catch {
        if (!stopped) show({ status: 'unavailable', progress: 0, look: 'on_screen' })
        return
      }
      let failures = 0
      const step = () => {
        if (stopped) return
        try {
          const now = performance.now()
          const result = tracker.detectForVideo(video, now)
          const faces = result.faceLandmarks.length
          const stage = stageRef.current
          round = stage
          const look = judge.current.update(now / 1000, faces, faces ? readGaze(result) : null, { counting: Boolean(stage), atKeyboard: stage === 'coding' })
          for (const canvas of surfaces) drawEyes(canvas, video, result.faceLandmarks[0], look === 'on_screen')
          const progress = Math.round(judge.current.progress * 4) / 4
          show({ status: progress === 1 ? 'ready' : 'finding', progress, look: progress === 1 || faces !== 1 ? look : 'on_screen' })
          failures = 0
        } catch {
          failures += 1
          if (failures > 20) {
            show({ status: 'unavailable', progress: 0, look: 'on_screen' })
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
      setEyes({ status: 'off', progress: 0, look: 'on_screen' })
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
  const active = Boolean(exam?.active)
  const stageRef = useRef(null)
  const full = useFullScreen()
  const [warning, setWarning] = useState(null)
  const { eyes, draw, report } = useEyes(stageRef)

  const onLeave = useCallback(async (reason, stage) => {
    setWarning((now) => ({ reason, leaves: (now?.leaves ?? exam?.leaves ?? 0) + 1 }))
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const { data } = await api.post('/proctor/leave', { reason, stage })
        setWarning((now) => now && { ...now, leaves: data.exam.leaves })
        apply(data)
        return
      } catch {
        await new Promise((resolve) => { setTimeout(resolve, 1500) })
      }
    }
  }, [apply, exam?.leaves])
  useLeaves(active, stageRef, onLeave)

  const beginRound = useCallback((stage) => {
    if (localStorage.getItem(OPEN_ROUND) === stage) api.post('/proctor/note', { type: 'round_reopened', stage }).catch(() => {})
    localStorage.setItem(OPEN_ROUND, stage)
    stageRef.current = stage
    const timer = setInterval(() => report(stage), REPORT_MS)
    return () => {
      clearInterval(timer)
      report(stage)
      stageRef.current = null
      localStorage.removeItem(OPEN_ROUND)
    }
  }, [report])

  const wasFull = useRef(false)
  useEffect(() => {
    if (wasFull.current && !full && active) api.post('/proctor/note', { type: 'left_full_screen', stage: stageRef.current }).catch(() => {})
    wasFull.current = full
  }, [full, active])

  // The exam is over: give the screen and the camera back.
  const inExam = active || EXAM_ROUTES.includes(pathname)
  useEffect(() => {
    if (exam && (exam.ended || !inExam)) leaveFullScreen()
    if (exam?.ended) stopCamera()
  }, [exam, inExam, stopCamera])

  const covered = active && (Boolean(warning) || (canFullScreen && !full))
  const value = useMemo(() => ({ active, eyes, draw, beginRound, covered }), [active, eyes, draw, beginRound, covered])
  return <ExamContext.Provider value={value}>
    <div className="exam-content" inert={covered}>{children}</div>
    {active && !covered && eyes.status === 'ready' && <LookNotice look={eyes.look} />}
    {covered && <ExamCover warning={warning} limit={exam.limit} started={full} onReturn={async () => { await enterFullScreen(); setWarning(null) }} />}
  </ExamContext.Provider>
}
