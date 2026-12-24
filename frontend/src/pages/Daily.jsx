import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import api from '../api'
import Timer, { useCountdown } from '../components/Timer'
import { ErrorNote, Icon, Meter, PageHead } from '../components/ui'
import { dayOffset, problemOf, useOverview } from '../lib/practice'
import { useDictation, useSpeechPlayer } from '../lib/speech'
import RoomStage from '../three/RoomStage'

function Pick({ onStart, busy, error }) {
  const { data, error: loadError } = useOverview()
  if (!data) return loadError ? <ErrorNote>{loadError}</ErrorNote> : <p className="quiet">Loading your roles…</p>
  const others = data.roles.filter((role) => !data.resumes.some((item) => item.job_role === role))
  return <section className="sheet">
    {data.resumes.length > 0 && <div className="block"><h2>From your resumes</h2><p className="quiet">Questions are written about your own projects and skills.</p>
      <div className="role-picks">{data.resumes.map((item) => <button key={item.id} disabled={busy} onClick={() => onStart({ resume_id: item.id })}><strong>{item.job_role}</strong><small>{item.filename}</small></button>)}</div></div>}
    <div className="block"><h2>{data.resumes.length ? 'Other roles' : 'Choose a role'}</h2>
      <div className="role-picks">{others.map((role) => <button key={role} disabled={busy} onClick={() => onStart({ job_role: role })}><strong>{role}</strong></button>)}</div></div>
    {!data.resumes.length && <p className="quiet">Add a resume on <Link to="/">your dashboard</Link> to get questions about your own work.</p>}
    <ErrorNote>{error}</ErrorNote>
  </section>
}

function Quiz({ session, onDone }) {
  const [answers, setAnswers] = useState({})
  const [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { questions } = session
  const question = questions[index]
  const last = index === questions.length - 1
  const missing = questions.filter((item) => !answers[item.id]).length
  const sending = useRef(false)

  async function submit() {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const { data } = await api.post(`/practice/daily/${session.id}/quiz`, { answers })
      onDone(data)
    } catch (err) {
      setError(problemOf(err, 'Your answers could not be sent. They are still here, so try again.'))
      setBusy(false)
    } finally {
      sending.current = false
    }
  }
  const seconds = useCountdown(session.seconds_left, submit)
  const over = seconds <= 0

  useEffect(() => {
    if (busy || over) return undefined
    const onKey = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.target.matches?.('input, textarea, select')) return
      const key = event.key.toUpperCase()
      if (event.key === 'ArrowRight') setIndex((now) => Math.min(questions.length - 1, now + 1))
      else if (event.key === 'ArrowLeft') setIndex((now) => Math.max(0, now - 1))
      else if (question.options.some((option) => option.key === key)) setAnswers((now) => ({ ...now, [question.id]: key }))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, over, question, questions.length])

  return <>
    <div className="timed-head"><PageHead title={`Question ${index + 1} of ${questions.length}`}>{session.job_role}, {question.topic || question.category}</PageHead><Timer seconds={seconds} total={session.limit_seconds} /></div>
    <div className="daily-steps">{questions.map((item, place) => <button key={item.id} className={answers[item.id] ? 'answered' : ''} aria-current={place === index || undefined} aria-label={`Question ${place + 1}${answers[item.id] ? ', answered' : ''}`} onClick={() => setIndex(place)} />)}</div>
    <section className="sheet quiz-card">
      <h2>{question.again ? <span className="live-tag"><Icon name="replay" />You missed this one before</span> : question.live && <span className="live-tag"><Icon name="spark" />Written for you just now</span>}{question.prompt}</h2>
      <div className="options" role="radiogroup" aria-label="Answers">{question.options.map((option) => <button key={option.key} role="radio" aria-checked={answers[question.id] === option.key} disabled={busy || over} onClick={() => setAnswers({ ...answers, [question.id]: option.key })}><b>{option.key}</b>{option.text}</button>)}</div>
    </section>
    <ErrorNote>{error}</ErrorNote>
    <div className="quiz-nav daily-nav">
      <button className="ghost" disabled={index === 0 || busy} onClick={() => setIndex(index - 1)}>Previous</button>
      {last || over ? <button className="primary" disabled={busy} onClick={submit}>{busy ? 'Checking…' : 'Check my answers'}</button> : <button className="primary" disabled={busy} onClick={() => setIndex(index + 1)}>Next question</button>}
      <span className="quiet">{over ? 'Time is up' : missing ? `${missing} still to answer` : 'All answered'}</span>
    </div>
  </>
}

function Review({ session, open }) {
  return <details className="review" open={open}><summary>Review all {session.review.length} answers</summary>
    <ol>{session.review.map((item) => {
      const text = (key) => item.options.find((option) => option.key === key)?.text
      return <li key={item.id} className={item.correct ? 'right' : 'wrong'}>
        <h3>{item.prompt}</h3>
        <p>{item.correct ? `Correct: ${text(item.correct_answer)}` : `${item.selected_answer ? `You chose “${text(item.selected_answer)}”` : 'You did not answer'}. The answer is “${text(item.correct_answer)}”.`}</p>
        <p className="quiet">{item.explanation}</p>
      </li>
    })}</ol>
  </details>
}

// One interview question: hear it, think, then answer against the clock.
function Question({ session, onDone }) {
  const player = useSpeechPlayer()
  const dictation = useDictation()
  const speechRef = useRef(player)
  const stateRef = useRef('idle')
  const [step, setStep] = useState('ready') // ready, asking, thinking, answering, sending
  const [typing, setTyping] = useState(false)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const [run, setRun] = useState(0) // a new number restarts the answer clock
  const voice = dictation.supported && !typing
  const text = (voice ? dictation.text : typed || dictation.text).trim()
  const move = useCallback((next, bot) => { stateRef.current = bot; setStep(next) }, [])

  function ask() {
    setError('')
    dictation.stop()
    move('asking', 'speaking')
    player.speak(session.prompt, { who: 'female', muted: false, onEnd: () => move('thinking', 'idle') })
  }
  const { start: openMic, stop: closeMic } = dictation
  function answer() {
    player.stop()
    dictation.clear()
    setTyped('')
    setError('')
    setRun((now) => now + 1)
    move('answering', 'listening')
  }
  const hearing = step === 'answering' && voice && !error
  useEffect(() => {
    if (!hearing) return undefined
    openMic()
    return closeMic
  }, [hearing, run, openMic, closeMic])

  async function send() {
    if (step === 'sending') return
    if (text.length < 3) {
      closeMic()
      setError('Nothing was written down yet. Try again, or type your answer.')
      return
    }
    const delivery = voice ? dictation.measure() : { spoken: false }
    closeMic()
    setError('')
    move('sending', 'thinking')
    try {
      const { data } = await api.post(`/practice/daily/${session.id}/answer`, { answer: text, delivery })
      onDone(data)
    } catch (err) {
      setError(problemOf(err, 'Your answer was not sent. It is still here, so try again.'))
      move('answering', 'listening')
    }
  }

  return <>
    <PageHead title="Today’s interview question">{`For ${session.job_role}. You get ${session.think_seconds} seconds to think, then two minutes to answer.`}</PageHead>
    <section className="ask">
      <div className="ask-room"><RoomStage who="female" stateRef={stateRef} speechRef={speechRef} shot="session" trackPointer={false} /></div>
      <div className="ask-panel">
        {step === 'ready' ? <>
          <p className="caption">Ava has a question for you.</p>
          <button className="primary" onClick={ask}><Icon name="sound" />Hear the question</button>
        </> : <>
          <p className="caption">{session.prompt}</p>
          {step === 'asking' && <button className="ghost on-dark" onClick={() => { player.stop(); move('thinking', 'idle') }}>Skip to thinking time</button>}
          {step === 'thinking' && <Think seconds={session.think_seconds} onEnd={answer} voice={voice} onRepeat={ask} />}
          {(step === 'answering' || step === 'sending') && <Answering key={run} {...{ session, voice, text, typed, setTyped, error, send }} sending={step === 'sending'} onAgain={answer} />}
          {dictation.failed && <ErrorNote>{dictation.failed}</ErrorNote>}
        </>}
        {dictation.supported && step !== 'sending' && <button className="link" onClick={() => { closeMic(); setError(''); setTyping(voice) }}>{voice ? 'Type my answer instead' : 'Answer with my voice instead'}</button>}
      </div>
    </section>
  </>
}

function Think({ seconds: limit, onEnd, voice, onRepeat }) {
  const seconds = useCountdown(limit, onEnd)
  return <><div className="turn"><p className="bot-status"><i />Think of one real example</p><Timer seconds={seconds} total={limit} label="Thinking time left" className="on-dark" /></div>
    <div className="answer-bar"><button className="ghost on-dark" onClick={onRepeat}><Icon name="replay" />Repeat question</button><button className="primary" onClick={onEnd}><Icon name={voice ? 'mic' : 'next'} />Answer now</button></div></>
}

function Answering({ session, voice, text, typed, setTyped, error, sending, send, onAgain }) {
  const seconds = useCountdown(session.answer_seconds, send)
  const box = useRef(null)
  useEffect(() => { if (!voice) box.current?.focus({ preventScroll: true }) }, [voice])
  return <>
    <div className="turn"><p className={`bot-status ${sending ? '' : 'listening'}`} role="status"><i />{sending ? 'Ava is reading your answer' : voice ? 'Listening to you' : 'Your turn to answer'}</p>{!sending && <Timer seconds={seconds} total={session.answer_seconds} label="Time left for this answer" className="on-dark" />}</div>
    <div className="answer hot">
      {voice ? <p className={`heard ${text ? '' : 'empty'}`} aria-label="Your answer">{text || 'Your microphone is on. Speak, and your words appear here.'}</p>
        : <textarea ref={box} rows="4" aria-label="Your answer" value={typed} disabled={sending} placeholder="The situation, what you did, and the result." onChange={(event) => setTyped(event.target.value)} />}
      <div className="answer-bar"><button className="ghost on-dark" disabled={sending} onClick={onAgain}><Icon name="replay" />Start again</button><button className="primary" disabled={sending || text.length < 3} onClick={send}>{sending ? 'Sending…' : 'I’m done'}</button></div>
    </div>
    <ErrorNote>{error}</ErrorNote>
  </>
}

function Feedback({ session, onAgain }) {
  const { feedback } = session
  const { delivery } = feedback
  const facts = [['Words', delivery.words], ['Pace', delivery.words_per_minute && `${delivery.words_per_minute} words a minute`], ['Filler words', delivery.spoken ? delivery.fillers : null]].filter(([, value]) => value != null && value !== false)
  return <>
    <PageHead title="Practice done">{`${session.job_role}. ${feedback.summary}`}</PageHead>
    <section className="sheet">
      <div className="meters two"><Meter label="Quiz" value={session.score} hint={`${session.review.filter((item) => item.correct).length} of ${session.review.length} correct`} /><Meter label="Interview answer" value={feedback.score} /></div>
      <div className="block"><h2>{session.prompt}</h2><blockquote className="said">{session.answer}</blockquote></div>
      <dl className="facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <div className="columns">
        <div><h2>What worked</h2>{feedback.strengths.length ? <ul className="lines">{feedback.strengths.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="quiet">Nothing stood out yet. Use the tips and try again.</p>}</div>
        <div><h2>Do this next time</h2><ul className="lines">{feedback.improvements.map((item) => <li key={item}>{item}</li>)}</ul></div>
      </div>
      {feedback.example && <div className="block"><h2>Your answer, told better</h2><blockquote className="said better">{feedback.example}</blockquote></div>}
      <Review session={session} />
      <footer className="sheet-foot"><Link className="primary" to="/">Back to my dashboard</Link><button className="ghost" onClick={onAgain}>Practise again</button><Link className="ghost" to="/progress">See my progress</Link></footer>
    </section>
  </>
}

export default function Daily() {
  const [query, setQuery] = useSearchParams()
  const [session, setSession] = useState(null)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const open = useCallback(async (request) => {
    setBusy(true)
    setError('')
    try {
      const { data } = await request
      setAsking(false)
      setSession(data)
    } catch (err) {
      setError(problemOf(err, 'The practice could not start. Try again.'))
    } finally {
      setBusy(false)
    }
  }, [])
  const start = useCallback((choice) => open(api.post('/practice/daily', { ...choice, offset: dayOffset() })), [open])

  // A link from the dashboard names the resume, the role or a past session.
  const asked = useRef('')
  useEffect(() => {
    const key = query.toString()
    if (!key || asked.current === key) return
    asked.current = key
    // oxlint-disable-next-line react/set-state-in-effect
    if (query.get('session')) open(api.get(`/practice/daily/${Number(query.get('session'))}`))
    else start(query.get('resume') ? { resume_id: Number(query.get('resume')) } : { job_role: query.get('role') })
  }, [query, open, start])

  function restart() {
    asked.current = ''
    setQuery({})
    setSession(null)
  }

  if (!session) return <>
    <PageHead title="Daily practice">Eight questions in six minutes, then one interview question. It counts towards your streak.</PageHead>
    {busy ? <section className="sheet notice" role="status"><span className="notice-icon pulse"><Icon name="spark" /></span><h2>Writing today’s questions</h2><p>They come from your role and resume, your weak topics and what you missed before. This can take half a minute.</p></section> : <Pick onStart={start} busy={busy} error={error} />}
  </>
  if (session.done) return <Feedback session={session} onAgain={restart} />
  if (!session.quiz_done) return <Quiz key={session.id} session={session} onDone={setSession} />
  if (asking) return <Question session={session} onDone={setSession} />
  return <>
    <PageHead title={`${session.review.filter((item) => item.correct).length} of ${session.review.length} correct`}>One interview question is left for today.</PageHead>
    <section className="sheet"><div className="sheet-foot"><button className="primary" onClick={() => setAsking(true)}>Go to the interview question</button></div><Review session={session} open /></section>
  </>
}
