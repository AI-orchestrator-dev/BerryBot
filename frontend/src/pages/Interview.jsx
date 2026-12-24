import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import api from '../api'
import CameraPreview from '../components/CameraPreview'
import { CameraCheck } from '../components/Exam'
import Timer from '../components/Timer'
import { Continue, ErrorNote, Icon, Meter } from '../components/ui'
import { useCamera } from '../lib/camera'
import { useCalm } from '../lib/env'
import { useExam, useExamRound } from '../lib/exam'
import { firstName } from '../lib/session'
import { useDictation, useSpeechPlayer } from '../lib/speech'
import { useWorkflow } from '../lib/workflow'
import RoomStage from '../three/RoomStage'

const PEOPLE = { female: { name: 'Ava', image: '/face-ava.webp' }, male: { name: 'Noah', image: '/face-noah.webp' } }
const SEND_AFTER = 4.8 // seconds of silence before an answer is sent
const COUNTDOWN = 3 // the last seconds of it, shown to the candidate
const NUDGE_AFTER = 20 // seconds without a word before the interviewer helps
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
const wordCount = (text) => (text.match(/\S+/g) || []).length

// Shows the line being spoken; words brighten as they are said.
function Caption({ player, text, speaking }) {
  const [spoken, setSpoken] = useState(0)
  useEffect(() => {
    let frame
    const tick = () => {
      const at = player.position()
      if (at >= 0 && player.timeline) {
        const word = player.timeline.words.findLast((item) => item.start <= at)
        setSpoken(word ? word.end : 0)
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [player, text])
  if (!speaking) return text
  return <>{text.slice(0, spoken)}<span className="unsaid">{text.slice(spoken)}</span></>
}

function Lobby({ who, setWho, voice, supported, setTyping, busy, error, onStart }) {
  const { name } = PEOPLE[who]
  return <motion.section className="glass lobby" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={{ duration: 0.4 }}>
    <h1>Your HR interview</h1>
    <p>{voice ? `${name} has read your resume and seen your earlier rounds. Five questions, two minutes for each answer. Answer out loud, and when you stop talking your answer is sent.` : `${name} has read your resume and seen your earlier rounds. Five questions out loud, two minutes to type each answer.`}</p>
    <fieldset><legend>Who should interview you?</legend>
      <div className="people">{Object.entries(PEOPLE).map(([key, person]) => <button type="button" key={key} aria-pressed={who === key} onClick={() => setWho(key)}><img src={person.image} alt="" />{person.name}</button>)}</div>
    </fieldset>
    <CameraCheck audio={voice} action={`Start interview with ${name}`} busy={busy} onStart={onStart}>
      {!supported && <p className="check-note">This browser cannot turn speech into text. Open this page in Chrome or Edge to answer with your voice.</p>}
      <ErrorNote>{error}</ErrorNote>
    </CameraCheck>
    {supported && <button type="button" className="link" onClick={() => setTyping(voice)}>{voice ? 'I can’t speak right now, let me type' : 'Answer with my voice instead'}</button>}
  </motion.section>
}

function Results({ evaluation }) {
  return <motion.section className="glass results" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.5, delay: 0.3 }}>
    <h1>How it went</h1>
    {evaluation.verdict && <p className="verdict">{evaluation.verdict}</p>}
    <div className="meters"><Meter label="Technical" value={evaluation.technical_score} /><Meter label="HR" value={evaluation.hr_score} /><Meter label="Communication" value={evaluation.communication_score} /></div>
    {evaluation.strengths?.length > 0 && <><h2>What worked</h2><ul className="lines">{evaluation.strengths.map((item) => <li key={item}>{item}</li>)}</ul></>}
    {evaluation.improvements?.length > 0 && <><h2>What to improve</h2><ul className="lines">{evaluation.improvements.map((item) => <li key={item}>{item}</li>)}</ul></>}
    {evaluation.answers?.length > 0 && <><h2>Your answers</h2><div className="marked">{evaluation.answers.map((item, index) => <details key={item.question}>
      <summary><span>Question {index + 1}</span>{item.score != null && <b>{item.score}</b>}</summary>
      <p className="asked">{item.question}</p>
      <blockquote>{item.answer}</blockquote>
      {item.feedback && <p>{item.feedback}</p>}
    </details>)}</div></>}
    <Continue to="/behaviour">Continue to behaviour</Continue>
  </motion.section>
}

// The candidate's spoken answer as it is written down.
function Spoken({ text, countdown, sending, failed, onSend, onAgain, onRepeat }) {
  const ready = wordCount(text) > 0
  const heard = useRef(null)
  useEffect(() => { heard.current.scrollTop = heard.current.scrollHeight }, [text])
  return <div className="answer hot">
    <p ref={heard} className={`heard ${text ? '' : 'empty'}`} aria-label="Your answer">{text || 'Your microphone is on. Speak, and your words appear here.'}</p>
    <div className="answer-bar">
      <button type="button" className="ghost on-dark" disabled={sending} onClick={onRepeat}><Icon name="replay" />Repeat question</button>
      <button type="button" className="ghost on-dark" disabled={sending || !ready} onClick={onAgain}><Icon name="mic" />Answer again</button>
      <button type="button" className={`primary ${countdown != null ? 'counting' : ''}`} disabled={sending || !ready} onClick={onSend}>{sending ? 'Sending…' : failed ? 'Send again' : countdown != null ? `Sending in ${Math.ceil(countdown)}` : 'I’m done'}</button>
    </div>
  </div>
}

export default function Interview() {
  const { refresh } = useWorkflow()
  const { cameraReady, cameraError, startCamera, stopCamera } = useCamera()
  const { covered } = useExam()
  const calm = useCalm()
  const player = useSpeechPlayer()
  const dictation = useDictation()
  const speechRef = useRef(player)
  const stateRef = useRef('idle')
  const [bot, setBotState] = useState('idle')
  const setBot = useCallback((next) => { stateRef.current = next; setBotState(next) }, [])

  const [who, setWho] = useState('female')
  const [typing, setTyping] = useState(false)
  const [muted, setMuted] = useState(false)
  const [session, setSession] = useState(null)
  const [line, setLine] = useState('')
  const [question, setQuestion] = useState('')
  const [number, setNumber] = useState(1)
  const [typed, setTyped] = useState('')
  const [countdown, setCountdown] = useState(null)
  const [left, setLeft] = useState(null) // seconds for this answer; counts only during the candidate's turn
  const [evaluation, setEvaluation] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef(null)
  const act = useRef({}) // the latest actions, for the timers below
  const person = PEOPLE[who]

  const voice = dictation.supported && !typing
  const live = Boolean(session) && !evaluation
  const paused = live && (covered || !cameraReady)
  const hearing = live && voice && bot === 'listening' && !paused && !busy
  useExamRound('ai_interview', live)
  useEffect(() => stopCamera, [stopCamera])

  function say(text, { quiet = muted, after = 'listening' } = {}) {
    dictation.stop()
    setLine(text)
    setBot('speaking')
    player.speak(text, { who, muted: quiet, onEnd: () => setBot(after) })
  }

  // The microphone is open exactly while it is the candidate's turn.
  const { start: openMic, stop: closeMic } = dictation
  useEffect(() => {
    if (!hearing) return undefined
    openMic()
    return closeMic
  }, [hearing, openMic, closeMic])
  useEffect(() => {
    if (live && !voice && bot === 'listening' && !paused) box.current?.focus({ preventScroll: true })
  }, [live, voice, bot, paused])

  // Leaving the exam interrupts the interviewer, who then says the line again.
  const interrupted = useRef(false)
  useEffect(() => {
    if (paused && stateRef.current === 'speaking') {
      interrupted.current = true
      player.stop()
    } else if (!paused && interrupted.current) {
      interrupted.current = false
      act.current.say(line)
    }
  }, [paused, player, line])

  async function start() {
    setBusy(true)
    setError('')
    try {
      const { data } = await api.post('/interview/start', { interviewer: who, mode: voice ? 'voice' : 'text' })
      setSession(data)
      setNumber(data.question_number || 1)
      setLeft(data.answer_seconds || 120)
      setBot('idle')
      await wait(calm ? 100 : 2200) // the walk to the desk
      const name = firstName()
      setQuestion(data.question)
      say(data.resumed
        ? `Welcome back${name && `, ${name}`}. Let's pick up where we stopped. ${data.question}`
        : `Hello${name && ` ${name}`}, I'm ${person.name} from the hiring team. Thank you for joining me today. ${data.question}`)
    } catch (err) {
      setError(err.response?.data?.error || 'The interview could not start. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const sending = useRef(false) // set at once, unlike state, so an answer goes out only once
  async function send({ timeUp = false } = {}) {
    let text = (voice ? dictation.text : typed).trim()
    if (timeUp && text.length < 3) text = 'I have no answer to this question.'
    if (sending.current || busy || text.length < 3) return
    sending.current = true
    const delivery = voice ? dictation.measure() : { spoken: false }
    player.stop()
    setBusy(true)
    setCountdown(null)
    setError('')
    setBot('thinking')
    try {
      const [{ data }] = await Promise.all([api.post(`/interview/${session.session_id}/answer`, { answer: text, delivery, question_number: number }), wait(1500)])
      dictation.clear()
      setTyped('')
      if (data.complete) {
        setEvaluation(data.evaluation)
        stopCamera()
        await refresh()
        say('That was my last question. Thank you for your time, it was good to meet you.', { after: 'pleased' })
      } else {
        setNumber(data.question_number)
        setLeft(session.answer_seconds || 120)
        setQuestion(data.question)
        say(data.question)
      }
    } catch (err) {
      setBot('listening')
      setError(err.response?.data?.error || 'Your answer was not sent. It is still here, so try again.')
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const nudged = useRef('')
  function nudge() {
    if (nudged.current === number) return
    nudged.current = number
    say('Take your time. Start with a real example, and tell me what you did.')
  }

  // Sends the answer once the candidate has clearly finished speaking.
  useEffect(() => { act.current = { say, send, nudge, words: wordCount(dictation.text) } })
  const { timing } = dictation
  useEffect(() => {
    if (!hearing || error) return undefined
    const opened = Date.now() / 1000
    const timer = setInterval(() => {
      const now = Date.now() / 1000
      const { words, ...actions } = act.current
      if (words < 2) {
        setCountdown(null)
        if (!words && now - opened > NUDGE_AFTER) actions.nudge()
        return
      }
      const left = SEND_AFTER - (now - Math.max(timing.current.last, opened))
      setCountdown(left <= COUNTDOWN ? Math.max(left, 0.01) : null)
      if (left <= 0) actions.send()
    }, 200)
    return () => {
      clearInterval(timer)
      setCountdown(null)
    }
  }, [hearing, error, timing])

  // The answer timer. It stands still while the interviewer speaks, and while
  // the exam is covered or the camera is off.
  const myTurn = live && bot === 'listening' && !paused && !busy && !error
  useEffect(() => {
    if (!myTurn) return undefined
    let last = Date.now()
    const timer = setInterval(() => {
      const now = Date.now()
      const passed = (now - last) / 1000
      last = now
      setLeft((seconds) => Math.max(0, seconds - passed))
    }, 250)
    return () => clearInterval(timer)
  }, [myTurn])
  const timeUp = myTurn && left === 0
  useEffect(() => { if (timeUp) act.current.send({ timeUp: true }) }, [timeUp])

  function repeat() {
    dictation.clear()
    setError('')
    say(question)
  }
  function again() {
    dictation.clear()
    setError('')
  }
  function toggleSound() {
    const next = !muted
    setMuted(next)
    if (stateRef.current === 'speaking') say(line, { quiet: next, after: evaluation ? 'pleased' : 'listening' })
  }

  const total = session?.total_questions || 5
  const status = {
    speaking: `${person.name} is speaking`,
    thinking: number >= total ? `${person.name} is reviewing your interview` : `${person.name} is thinking about your answer`,
    listening: voice ? 'Listening to you' : 'Your turn to answer',
    idle: `${person.name} is waiting for you`,
    pleased: 'Interview finished',
  }[bot]
  const shot = evaluation ? 'results' : session ? 'session' : 'lobby'

  return <main className={`meeting ${live ? 'live' : ''}`}>
    <RoomStage who={who} stateRef={stateRef} speechRef={speechRef} shot={shot} trackPointer={!session} />
    <header className="meeting-bar">
      <span className="wordmark">Verity</span>
      {live && <div className="steps" role="img" aria-label={`Question ${number} of ${total}`}>{Array.from({ length: total }, (_, index) => <i key={index} className={index < number - 1 ? 'done' : index === number - 1 ? 'now' : ''} />)}<span>Question {number} of {total}</span></div>}
      <div className="meeting-tools">
        {session && <button className="tool" aria-pressed={!muted} onClick={toggleSound}><Icon name={muted ? 'mute' : 'sound'} /><span>{muted ? 'Sound off' : 'Sound on'}</span></button>}
      </div>
    </header>

    <AnimatePresence>
      {!session && <Lobby key="lobby" {...{ who, setWho, voice, setTyping, busy, error }} supported={dictation.supported} onStart={start} />}
      {live && <motion.div key="self" className="self-view" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}><CameraPreview /></motion.div>}
    </AnimatePresence>
    {evaluation && <Results evaluation={evaluation} />}

    {session && <section className={`dock ${evaluation ? 'closing' : ''}`}>
      <div className="turn"><p className={`bot-status ${bot}`} role="status"><i />{status}</p>{live && bot === 'listening' && <Timer seconds={left} total={session.answer_seconds || 120} label="Time left for this answer" className="on-dark" />}</div>
      {line && <p className="caption" aria-live="polite" aria-label={line}><Caption key={line} player={player} text={line} speaking={bot === 'speaking'} /></p>}
      {live && !cameraReady && <p className="error" role="alert">{cameraError || 'Your camera is off, so the interview is paused.'} <button className="link" onClick={() => startCamera().catch(() => {})}>Turn camera on</button></p>}
      {live && line && voice && bot === 'speaking' && <button className="ghost on-dark skip" onClick={() => { player.stop(); setBot('listening') }}><Icon name="mic" />Answer now</button>}
      {live && voice && !paused && (bot === 'listening' || bot === 'thinking') && <Spoken text={dictation.text} countdown={countdown} sending={busy} failed={Boolean(error)} onSend={() => send()} onAgain={again} onRepeat={repeat} />}
      {live && line && !voice && <form className="answer" onSubmit={(event) => { event.preventDefault(); send() }}>
        <textarea
          ref={box} rows="2" aria-label="Your answer" value={typed} disabled={busy || paused}
          placeholder="Type your answer. Two or three sentences with a real example works well."
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) send() }}
        />
        <div className="answer-bar">
          <button type="button" className="ghost on-dark" disabled={busy || bot === 'speaking'} onClick={() => say(question)}><Icon name="replay" />Repeat question</button>
          <button className="primary" disabled={busy || typed.trim().length < 3}>{busy ? 'Sending…' : 'Send answer'}</button>
        </div>
      </form>}
      {live && <ErrorNote>{error || dictation.failed}</ErrorNote>}
    </section>}
  </main>
}
