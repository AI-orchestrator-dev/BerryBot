import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import api from '../api'
import { useCamera } from '../lib/camera'
import { useExam } from '../lib/exam'
import { useWorkflow } from '../lib/workflow'
import CameraPreview from './CameraPreview'
import { ErrorNote, Icon, Meter } from './ui'

const LOOKS = {
  away: 'Eyes back on the screen, please',
  no_face: 'We can’t see your face. Sit in front of the camera',
  extra_face: 'Someone else is in the picture. You need to be alone',
}

export function LookNotice({ look }) {
  return <AnimatePresence>{LOOKS[look] && <motion.p key={look} className={`look-notice ${look}`} role="alert" initial={{ opacity: 0, y: -24, x: '-50%' }} animate={{ opacity: 1, y: 0, x: '-50%' }} exit={{ opacity: 0, y: -24, x: '-50%' }}><Icon name={look === 'extra_face' ? 'people' : 'eye'} />{LOOKS[look]}</motion.p>}</AnimatePresence>
}

// Hides the questions until the candidate is back in full screen.
export function ExamCover({ warning, leaves, limit, started, ticking, onReturn }) {
  const button = useRef(null)
  const navigate = useNavigate()
  useEffect(() => { button.current?.focus() }, [])
  return <div className="exam-cover">
    <section className="exam-card" role="alertdialog" aria-labelledby="cover-title" aria-describedby="cover-text">
      {warning
        ? <>
          <div className="strikes" role="img" aria-label={`${leaves} of ${limit}`}>{Array.from({ length: limit }, (_, index) => <i key={index} className={index < leaves ? 'used' : ''} />)}</div>
          <h1 id="cover-title">You left the exam</h1>
          <p id="cover-text">{warning.reason === 'tab' ? 'You switched to another tab.' : 'You switched to another window.'} {limit - leaves <= 1 ? 'If it happens once more, your exam ends.' : `That is ${leaves} of ${limit}. At ${limit}, your exam ends.`}</p>
        </>
        : <>
          <h1 id="cover-title">Your exam runs in full screen</h1>
          <p id="cover-text">Go back to full screen to see your questions. Your answers are still here.</p>
        </>}
      {ticking && <p className="check-note"><Icon name="clock" />The round’s timer is still running.</p>}
      <button ref={button} className="primary" onClick={onReturn}>{warning && started ? 'Continue my exam' : 'Go to full screen'}</button>
      {!warning && <button className="link" onClick={() => navigate('/')}>Leave and continue later</button>}
    </section>
  </div>
}

// The camera check before each round: find the eyes, then learn where the
// middle of the screen is for this person and this seat.
export function CameraCheck({ children, action, busy, onStart, audio = false }) {
  const { cameraReady, cameraError, startCamera } = useCamera()
  const { eyes } = useExam()
  const [opening, setOpening] = useState(false)
  const [patient, setPatient] = useState(true)
  const crowd = cameraReady && eyes.look === 'extra_face'
  const waiting = crowd || (cameraReady && ['loading', 'finding', 'off'].includes(eyes.status))
  useEffect(() => {
    if (!waiting) return undefined
    const timer = setTimeout(() => setPatient(false), 25000)
    return () => clearTimeout(timer)
  }, [waiting])
  const ready = cameraReady && !crowd && (eyes.status === 'ready' || eyes.status === 'unavailable')

  async function open() {
    setOpening(true)
    try { await startCamera({ audio }) } catch { /* shown through cameraError */ } finally { setOpening(false) }
  }
  function start() {
    if (eyes.status !== 'ready') api.post('/proctor/note', { type: 'eye_tracking_unavailable' }).catch(() => {})
    onStart()
  }

  const note = !cameraReady ? null
    : crowd ? 'Someone else is in the picture. You need to be alone. Move photos or posters with faces out of view too.'
      : eyes.status === 'ready' ? 'Your eyes are being tracked. Stay about this far from the screen.'
        : eyes.status === 'unavailable' ? 'Eye tracking could not load in this browser. You can go on, and your report will say so.'
          : eyes.look === 'no_face' ? 'We can’t see your face yet. Sit in front of the camera with light on your face.'
            : eyes.status === 'finding' ? 'Look at the middle of your screen and hold still for a moment.' : 'Starting eye tracking…'
  return <div className="camera-check">
    <CameraPreview />
    <div className="camera-check-side">
      {children}
      {note && <p className={`check-note ${crowd ? 'crowd' : eyes.status}`} role="status"><Icon name={crowd ? 'people' : eyes.status === 'ready' ? 'check' : 'eye'} />{note}</p>}
      <ErrorNote>{cameraError}</ErrorNote>
      {!cameraReady
        ? <button className="primary" disabled={opening} onClick={open}>{opening ? 'Waiting for your camera…' : `Turn on camera${audio ? ' and microphone' : ''}`}</button>
        : <button className="primary" disabled={busy || !ready} onClick={start}>{busy ? 'Starting…' : ready ? action : crowd ? 'You need to be alone' : 'Finding your eyes…'}</button>}
      {waiting && !patient && <button className="link" onClick={start}>{crowd ? 'I am alone, start anyway' : 'Start without eye tracking'}</button>}
    </div>
  </div>
}

const ROUND_NAMES = { aptitude: 'during aptitude', coding: 'during coding', ai_interview: 'during the interview' }
const RESULT_NAMES = { role_match: 'Role match', aptitude: 'Aptitude', coding: 'Coding', interview: 'Interview' }

export function ExamEnded() {
  const saved = useWorkflow().progress.exam.ended
  const [summary, setSummary] = useState(null)
  useEffect(() => { if (saved) api.get('/proctor').then(({ data }) => setSummary(data)).catch(() => {}) }, [saved])
  const scores = Object.entries(summary?.scores || {}).filter(([, value]) => value != null)
  return <main className="ended">
    <section className="exam-card">
      <div className="wordmark">Verity</div>
      <h1>Your exam has ended</h1>
      <p>You left the exam three times, so this one is closed. The round you were in is not scored. You can start another exam whenever you like.</p>
      {summary && <>
        <ol className="leaves">{summary.leaves.map((item) => <li key={item.at}><time dateTime={item.at}>{new Date(item.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>{item.reason === 'tab' ? 'Switched to another tab' : 'Switched to another window'} {ROUND_NAMES[item.stage] || 'between rounds'}</li>)}</ol>
        {scores.length > 0 && <><h2>What you finished</h2><div className="meters">{scores.map(([key, value]) => <Meter key={key} label={RESULT_NAMES[key]} value={value} />)}</div></>}
      </>}
      <div className="sheet-foot"><Link className="primary" to="/new">Start a new exam</Link><Link className="ghost" to="/">Go to my dashboard</Link></div>
    </section>
  </main>
}
