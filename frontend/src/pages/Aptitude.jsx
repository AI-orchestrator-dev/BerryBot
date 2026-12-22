import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import api from '../api'
import { StageGate } from '../components/Shell'
import { Continue, ErrorNote, Meter, PageHead, Tags } from '../components/ui'
import { CameraPreview, useCamera } from '../lib/camera'
import { useCalm } from '../lib/env'
import { useWorkflow } from '../lib/workflow'

const flip = {
  enter: (way) => ({ rotateY: way * 38, x: way * 70, opacity: 0 }),
  rest: { rotateY: 0, x: 0, opacity: 1 },
  exit: (way) => ({ rotateY: way * -38, x: way * -70, opacity: 0 }),
}

function Results({ result }) {
  return <>
    <PageHead title="Your aptitude result">{`${result.correct} of ${result.review.length} correct.`}</PageHead>
    <section className="sheet">
      <div className="meters"><Meter label="Accuracy" value={result.score} suffix="%" /></div>
      <div className="columns">
        <div><h2>Weak areas</h2><Tags kind="gap" items={result.weak_areas.map((area) => `${area.category} ${area.accuracy}%`)} empty="No weak area. Keep practising timed sets." /></div>
        <div><h2>What to do next</h2><ul className="lines">{result.recommendations.map((item) => <li key={item}>{item}</li>)}</ul></div>
      </div>
      <details className="review"><summary>Review all {result.review.length} answers</summary>
        <ol>{result.review.map((item) => <li key={item.id} className={item.correct ? 'right' : 'wrong'}>
          <h3>{item.prompt}</h3>
          <p>{item.correct ? `Correct: ${item.correct_answer}` : `You chose ${item.selected_answer || 'nothing'}. The answer is ${item.correct_answer}.`}</p>
          <p className="quiet">{item.explanation}</p>
        </li>)}</ol>
      </details>
      <footer className="sheet-foot"><Continue to="/coding">Continue to coding</Continue></footer>
    </section>
  </>
}

function Round() {
  const { refresh } = useWorkflow()
  const { cameraReady, cameraError, startCamera } = useCamera()
  const calm = useCalm()
  const [attempt, setAttempt] = useState(null)
  const [[index, way], setPlace] = useState([0, 1])
  const [answers, setAnswers] = useState({})
  const [violations, setViolations] = useState([])
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // Only record proctoring events while a round is actually running.
    if (!attempt || result) return undefined
    const record = (type) => setViolations((items) => [...items, { type, severity: 'warning', timestamp: new Date().toISOString() }])
    const onVisibility = () => { if (document.hidden) record('tab_switch') }
    const onBlur = () => record('window_blur')
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)
    return () => { document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('blur', onBlur) }
  }, [attempt, result])

  async function begin() {
    setBusy(true)
    setError('')
    try {
      await startCamera()
      const { data } = await api.post('/assessment/aptitude/start')
      setAttempt(data)
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'The round could not start. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    setBusy(true)
    setError('')
    try {
      const { data } = await api.post(`/assessment/aptitude/${attempt.attempt_id}/submit`, { answers, violations })
      await refresh()
      setResult(data)
    } catch (err) {
      setError(err.response?.data?.error || 'Your answers could not be sent. They are still here, so try again.')
    } finally {
      setBusy(false)
    }
  }

  const questions = attempt?.questions || []
  const question = questions[index]
  const total = questions.length
  const left = total - Object.keys(answers).length
  const go = useCallback((next) => setPlace(([now]) => (next < 0 || next >= total ? [now, 1] : [next, next > now ? 1 : -1])), [total])

  useEffect(() => {
    if (!question || result || busy) return undefined
    const onKey = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const key = event.key.toUpperCase()
      if (event.key === 'ArrowRight') go(index + 1)
      else if (event.key === 'ArrowLeft') go(index - 1)
      else if (cameraReady && question.options.some((option) => option.key === key)) setAnswers((current) => ({ ...current, [question.id]: key }))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [question, result, busy, index, go, cameraReady])

  if (result) return <Results result={result} />

  if (!attempt) return <>
    <PageHead title="Aptitude round">30 questions on numbers, logic, language, data and analysis. There is no time limit.</PageHead>
    <section className="sheet split">
      <CameraPreview />
      <div className="split-side">
        <h2>Your camera stays on</h2>
        <p>It works like a supervised test: the picture stays in your browser and is never recorded or uploaded. Leaving this tab during the round is noted.</p>
        <ErrorNote>{error || cameraError}</ErrorNote>
        <button className="primary" disabled={busy} onClick={begin}>{busy ? 'Starting…' : error || cameraError ? 'Try again' : 'Turn on camera and start'}</button>
      </div>
    </section>
  </>

  return <>
    <PageHead title={`Question ${index + 1} of ${total}`}>{question.category}, {question.difficulty.toLowerCase()}</PageHead>
    <div className="quiz">
      <div className="quiz-deck">
        <AnimatePresence mode="popLayout" initial={false} custom={way}>
          <motion.section key={question.id} className="sheet quiz-card" custom={way} variants={calm ? {} : flip} initial="enter" animate="rest" exit="exit" transition={{ duration: 0.38, ease: [0.3, 0.7, 0.2, 1] }}>
            <h2>{question.prompt}</h2>
            <div className="options" role="radiogroup" aria-label="Answers">{question.options.map((option) => <button key={option.key} role="radio" aria-checked={answers[question.id] === option.key} disabled={!cameraReady || busy} onClick={() => setAnswers({ ...answers, [question.id]: option.key })}><b>{option.key}</b>{option.text}</button>)}</div>
          </motion.section>
        </AnimatePresence>
        {!cameraReady && <p className="error" role="alert">{cameraError || 'Camera disconnected. Reconnect it to continue.'} <button className="link" onClick={() => startCamera().catch(() => {})}>Reconnect camera</button></p>}
        <ErrorNote>{error}</ErrorNote>
        <div className="quiz-nav">
          <button className="ghost" disabled={index === 0 || busy} onClick={() => go(index - 1)}>Previous</button>
          {index < total - 1
            ? <button className="primary" disabled={busy} onClick={() => go(index + 1)}>Next question</button>
            : <button className="primary" disabled={busy || left > 0 || !cameraReady} onClick={submit}>{busy ? 'Submitting…' : 'Submit answers'}</button>}
          {left === 0 && index < total - 1 && <button className="ghost" disabled={busy || !cameraReady} onClick={submit}>Submit answers</button>}
          <span className="quiet">{left ? `${left} still to answer` : 'All answered'}</span>
        </div>
      </div>
      <aside className="quiz-side">
        <CameraPreview />
        <div className="quiz-map" aria-label="Questions">{questions.map((item, place) => <button key={item.id} className={answers[item.id] ? 'answered' : ''} aria-current={place === index || undefined} aria-label={`Question ${place + 1}${answers[item.id] ? ', answered' : ''}`} onClick={() => go(place)}>{place + 1}</button>)}</div>
      </aside>
    </div>
  </>
}

export default function Aptitude() {
  return <StageGate stage="aptitude" title="Aptitude round"><Round /></StageGate>
}
