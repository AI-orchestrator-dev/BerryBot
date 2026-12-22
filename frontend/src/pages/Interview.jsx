import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import api from '../api'
import { Continue, ErrorNote, Icon, Meter } from '../components/ui'
import { CameraPreview, useCamera } from '../lib/camera'
import { useCalm } from '../lib/env'
import { useDictation, useSpeechPlayer } from '../lib/speech'
import { useWorkflow } from '../lib/workflow'
import RoomStage from '../three/RoomStage'

const PEOPLE = { female: { name: 'Ava', image: '/face-ava.webp' }, male: { name: 'Noah', image: '/face-noah.webp' } }
const THANKS = ['Thank you.', 'Thanks, that is helpful.', 'Understood, thank you.', 'Thanks for walking me through that.']
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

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

function Lobby({ who, setWho, mode, setMode, dictation, busy, error, onStart }) {
  return <motion.section className="glass lobby" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={{ duration: 0.4 }}>
    <h1>Your interview is ready</h1>
    <p>Five questions about your target role. Take your time, there is no clock.</p>
    <fieldset><legend>Who should interview you?</legend>
      <div className="people">{Object.entries(PEOPLE).map(([key, person]) => <button type="button" key={key} aria-pressed={who === key} onClick={() => setWho(key)}><img src={person.image} alt="" />{person.name}</button>)}</div>
    </fieldset>
    <fieldset><legend>How will you answer?</legend>
      <div className="switch"><button type="button" aria-pressed={mode === 'voice'} onClick={() => setMode('voice')}>Speaking</button><button type="button" aria-pressed={mode === 'text'} onClick={() => setMode('text')}>Typing</button></div>
      {mode === 'voice' && <small>{dictation.supported ? 'Your browser turns your speech into text. You can edit it before you send it.' : 'This browser cannot transcribe speech. Use Chrome or Edge, or type your answers.'}</small>}
    </fieldset>
    <ErrorNote>{error}</ErrorNote>
    <button className="primary wide" disabled={busy} onClick={onStart}>{busy ? `Calling ${PEOPLE[who].name} in…` : `Start interview with ${PEOPLE[who].name}`}</button>
  </motion.section>
}

function Results({ evaluation }) {
  return <motion.section className="glass results" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.5, delay: 0.3 }}>
    <h1>How it went</h1>
    <div className="meters"><Meter label="Technical" value={evaluation.technical_score} /><Meter label="HR" value={evaluation.hr_score} /><Meter label="Communication" value={evaluation.communication_score} /></div>
    {evaluation.strengths?.length > 0 && <><h2>What worked</h2><ul className="lines">{evaluation.strengths.map((item) => <li key={item}>{item}</li>)}</ul></>}
    {evaluation.improvements?.length > 0 && <><h2>What to improve</h2><ul className="lines">{evaluation.improvements.map((item) => <li key={item}>{item}</li>)}</ul></>}
    <Continue to="/behaviour">Continue to behaviour</Continue>
  </motion.section>
}

export default function Interview() {
  const { refresh } = useWorkflow()
  const { cameraReady, cameraError, startCamera, stopCamera } = useCamera()
  const calm = useCalm()
  const player = useSpeechPlayer()
  const speechRef = useRef(player)
  const stateRef = useRef('idle')
  const [bot, setBotState] = useState('idle')
  const setBot = useCallback((next) => { stateRef.current = next; setBotState(next) }, [])

  const [who, setWho] = useState('female')
  const [mode, setMode] = useState('voice')
  const [muted, setMuted] = useState(false)
  const [session, setSession] = useState(null)
  const [line, setLine] = useState('')
  const [number, setNumber] = useState(1)
  const [answer, setAnswer] = useState('')
  const [evaluation, setEvaluation] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dictation = useDictation(useCallback((text) => setAnswer((current) => `${current} ${text}`.trim()), []))
  const box = useRef(null)
  const person = PEOPLE[who]
  const fullAnswer = `${answer} ${dictation.interim}`.trim()

  useEffect(() => stopCamera, [stopCamera])

  function say(text, { quiet = muted, listenAfter = mode === 'voice', after = 'listening' } = {}) {
    setLine(text)
    setBot('speaking')
    player.speak(text, {
      who,
      muted: quiet,
      onEnd: () => {
        setBot(after)
        if (after !== 'listening') return
        if (listenAfter && dictation.supported) dictation.start()
        else box.current?.focus({ preventScroll: true })
      },
    })
  }

  // Starting to answer while the interviewer talks interrupts them politely.
  function interrupt() {
    if (stateRef.current !== 'speaking') return
    player.stop()
    setBot('listening')
  }

  async function start() {
    setBusy(true)
    setError('')
    try {
      const { data } = await api.post('/interview/start', { interviewer: who, mode })
      setSession(data)
      setNumber(data.question_number || 1)
      setBot('idle')
      await wait(calm ? 100 : 900) // lets the camera settle before the first line
      say(`Hello, I'm ${person.name}. Thank you for joining me today. ${data.question}`)
    } catch (err) {
      setError(err.response?.data?.error || 'The interview could not start. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function send(event) {
    event?.preventDefault()
    const text = fullAnswer
    if (busy || text.length < 3) return
    setAnswer(text)
    dictation.stop({ discard: true })
    player.stop()
    setBusy(true)
    setError('')
    setBot('thinking')
    try {
      const [{ data }] = await Promise.all([api.post(`/interview/${session.session_id}/answer`, { answer: text }), wait(1900)])
      setAnswer('')
      if (data.complete) {
        sessionStorage.setItem('verity_speaking_seconds', String(Math.round(dictation.seconds.current)))
        await refresh()
        setEvaluation(data.evaluation)
        say('That was my last question. Thank you for your time, it was good to meet you.', { after: 'pleased' })
      } else {
        const next = data.question_number || number + 1
        setNumber(next)
        say(`${THANKS[(next - 2) % THANKS.length]} ${data.question}`)
      }
    } catch (err) {
      setBot('listening')
      setError(err.response?.data?.error || 'Your answer was not sent. It is still here, so try again.')
    } finally {
      setBusy(false)
    }
  }

  function toggleSound() {
    const next = !muted
    setMuted(next)
    if (stateRef.current === 'speaking') say(line, { quiet: next, after: evaluation ? 'pleased' : 'listening' })
  }

  const live = session && !evaluation
  const total = session?.total_questions || 5
  const status = { speaking: `${person.name} is speaking`, thinking: `${person.name} is taking notes`, listening: dictation.listening ? 'Listening to you' : 'Your turn to answer', idle: `${person.name} is joining`, pleased: 'Interview finished' }[bot]
  const shot = evaluation ? 'results' : session ? 'session' : 'lobby'

  return <main className={`meeting ${live ? 'live' : ''}`}>
    <RoomStage who={who} stateRef={stateRef} speechRef={speechRef} shot={shot} trackPointer={!session} />
    <header className="meeting-bar">
      <span className="wordmark">Verity</span>
      {live && <div className="steps" role="img" aria-label={`Question ${number} of ${total}`}>{Array.from({ length: total }, (_, index) => <i key={index} className={index < number - 1 ? 'done' : index === number - 1 ? 'now' : ''} />)}<span>Question {number} of {total}</span></div>}
      <div className="meeting-tools">
        {session && <button className="tool" aria-pressed={!muted} onClick={toggleSound}><Icon name={muted ? 'mute' : 'sound'} /><span>{muted ? 'Sound off' : 'Sound on'}</span></button>}
        {live && <button className="tool" aria-pressed={cameraReady} onClick={() => (cameraReady ? stopCamera() : startCamera().catch(() => {}))}><Icon name="video" /><span>{cameraReady ? 'Hide me' : 'Show me'}</span></button>}
      </div>
    </header>

    <AnimatePresence>
      {!session && <Lobby key="lobby" {...{ who, setWho, mode, setMode, dictation, busy, error }} onStart={start} />}
      {live && cameraReady && <motion.div key="self" className="self-view" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}><CameraPreview /></motion.div>}
    </AnimatePresence>
    {evaluation && <Results evaluation={evaluation} />}

    {session && <section className={`dock ${evaluation ? 'closing' : ''}`}>
      <p className={`bot-status ${bot}`} role="status"><i />{status}</p>
      {line && <p className="caption" aria-live="polite" aria-label={line}><Caption key={line} player={player} text={line} speaking={bot === 'speaking'} /></p>}
      {live && line && <form className={`answer ${dictation.listening ? 'hot' : ''}`} onSubmit={send}>
        <textarea
          ref={box} rows="2" aria-label="Your answer" value={dictation.interim ? fullAnswer : answer}
          readOnly={Boolean(dictation.interim)} disabled={busy}
          placeholder={dictation.listening ? 'Speak now. Your words appear here.' : 'Type your answer. Two or three sentences with a real example works well.'}
          onChange={(event) => { interrupt(); setAnswer(event.target.value) }}
          onKeyDown={(event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) send(event) }}
        />
        <div className="answer-bar">
          {dictation.supported && <button type="button" className={`mic ${dictation.listening ? 'on' : ''}`} disabled={busy} onClick={() => { interrupt(); if (dictation.listening) dictation.stop(); else dictation.start() }}><Icon name={dictation.listening ? 'stop' : 'mic'} />{dictation.listening ? 'Stop' : 'Speak'}</button>}
          <button type="button" className="ghost on-dark" disabled={busy || bot === 'speaking'} onClick={() => { dictation.stop({ discard: true }); say(line) }}><Icon name="replay" />Repeat question</button>
          <button className="primary" disabled={busy || fullAnswer.length < 3}>{busy ? 'Sending…' : 'Send answer'}</button>
        </div>
        <ErrorNote>{error || dictation.error || (cameraReady ? '' : cameraError)}</ErrorNote>
      </form>}
    </section>}
  </main>
}
