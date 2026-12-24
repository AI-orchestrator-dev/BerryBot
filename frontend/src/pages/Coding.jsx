import { useEffect, useRef, useState } from 'react'
import api from '../api'
import CameraPreview from '../components/CameraPreview'
import { CameraCheck } from '../components/Exam'
import { StageGate } from '../components/Shell'
import Timer, { useCountdown } from '../components/Timer'
import { ErrorNote, Icon, PageHead } from '../components/ui'
import { useCamera } from '../lib/camera'
import { useExamRound } from '../lib/exam'
import { useGo } from '../lib/workflow'

const TEMPLATES = {
  'Python 3': '# Read from standard input and print the answer\nimport sys\n\ndata = sys.stdin.read().split("\\n")\n',
  C: '#include <stdio.h>\n\nint main(void) {\n    // Read from stdin, print to stdout\n    return 0;\n}\n',
  'C++': '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // Read from stdin, print to stdout\n    return 0;\n}\n',
  Java: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n        // Read from stdin, print to stdout\n    }\n}\n',
  SQL: '-- Write one query that prints the answer\n',
  JavaScript: "const lines = require('fs').readFileSync(0, 'utf8').split('\\n')\n// Print the answer with console.log\n",
}
const DETAILS = [['input_format', 'Input'], ['output_format', 'Output'], ['constraints', 'Limits']]

function Editor({ value, onChange, language }) {
  const gutter = useRef(null)
  function onKeyDown(event) {
    if (event.key !== 'Tab' || event.shiftKey) return
    event.preventDefault()
    const { selectionStart, selectionEnd } = event.target
    event.target.setRangeText('    ', selectionStart, selectionEnd, 'end')
    onChange(event.target.value)
  }
  return <div className="editor">
    <div className="editor-gutter" ref={gutter} aria-hidden="true">{value.split('\n').map((_, line) => <span key={line}>{line + 1}</span>)}</div>
    <textarea aria-label={`Your ${language} code. Tab adds an indent, Shift and Tab leaves the editor.`} spellCheck="false" autoCapitalize="off" wrap="off" value={value} onKeyDown={onKeyDown} onScroll={(event) => { gutter.current.scrollTop = event.target.scrollTop }} onChange={(event) => onChange(event.target.value)} />
  </div>
}

const solved = (result) => Boolean(result) && result.total > 0 && result.passed === result.total

function Round() {
  const go = useGo()
  const { cameraReady, cameraError, startCamera } = useCamera()
  const [attempt, setAttempt] = useState(null)
  const [language, setLanguage] = useState('Python 3')
  const [active, setActive] = useState(0)
  const [sources, setSources] = useState({})
  const [results, setResults] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [confirming, setConfirming] = useState(false)

  async function attemptTo(name, work, fallback) {
    setBusy(name)
    setError('')
    try { await work() } catch (err) { setError(err.response?.data?.error || err.message || fallback) } finally { setBusy('') }
  }

  const start = () => attemptTo('start', async () => {
    const { data } = await api.post('/assessment/coding/start', { language })
    const spoken = data.language || language
    setSources(Object.fromEntries(data.questions.map((q) => [q.id, data.sources?.[q.id] ?? (TEMPLATES[spoken] || '')])))
    setAttempt({ ...data, language: spoken })
  }, 'The round could not start. Try again.')

  useExamRound('coding', Boolean(attempt))
  const question = attempt?.questions[active]
  const result = question && results[question.id]
  const shown = result?.test_results.find((test) => !test.passed) || result?.test_results[0]

  const run = () => attemptTo('run', async () => {
    const { data } = await api.post(`/assessment/coding/${attempt.attempt_id}/run`, { source_code: sources[question.id], question_id: question.id })
    setResults((current) => ({ ...current, [question.id]: data.result }))
  }, 'Your code could not be run. Try again.')

  const sending = useRef(false)
  const submit = () => sending.current ? null : attemptTo('submit', async () => {
    sending.current = true
    try {
      await api.post(`/assessment/coding/${attempt.attempt_id}/submit`, { source_codes: sources })
    } finally { sending.current = false }
    setDone(true)
    await go('/interview')
  }, 'The round could not be submitted. Try again.')

  const [done, setDone] = useState(false)
  const seconds = useCountdown(attempt && !done ? attempt.seconds_left : null, submit)
  const over = seconds != null && seconds <= 0
  const touched = useRef(false)
  useEffect(() => {
    if (!attempt || done || over || !touched.current) return undefined
    const timer = setTimeout(() => { api.post(`/assessment/coding/${attempt.attempt_id}/save`, { source_codes: sources }).catch(() => {}) }, 2000)
    return () => clearTimeout(timer)
  }, [attempt, done, over, sources])

  if (!attempt) return <>
    <PageHead title="Coding round">Three problems, one language. Your program reads input and prints the answer, then runs against sample tests. Hidden tests are added when you submit. The timer starts when you do.</PageHead>
    <section className="sheet">
      <CameraCheck action="Start coding" busy={Boolean(busy)} onStart={start}>
        <label>Language<select value={language} onChange={(event) => setLanguage(event.target.value)}>{Object.keys(TEMPLATES).map((item) => <option key={item}>{item}</option>)}</select></label>
        <p>You keep this language for all three problems. Your eyes are followed here too, and looking down at the keyboard is fine.</p>
        <ErrorNote>{error}</ErrorNote>
      </CameraCheck>
    </section>
  </>

  const passed = attempt.questions.filter((q) => solved(results[q.id])).length
  return <>
    <div className="coding-head">
      <div className="switch" role="group" aria-label="Problems">{attempt.questions.map((q, index) => <button key={q.id} aria-pressed={index === active} onClick={() => setActive(index)}>{q.title}{solved(results[q.id]) && <Icon name="check" />}</button>)}</div>
      <div className="coding-tools"><Timer seconds={seconds} total={attempt.limit_seconds} /><CameraPreview className="mini" /></div>
    </div>
    <div className="coding">
      <section className="sheet brief">
        <h1>{question.title}</h1>
        <span className={`badge ${question.difficulty.toLowerCase()}`}>{question.difficulty}</span>
        <p>{question.description}</p>
        <dl>{DETAILS.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{question[key]}</dd></div>)}</dl>
        {question.examples?.map((example) => <div className="example" key={example.input}><div><h2>Example input</h2><pre>{example.input}</pre></div><div><h2>Example output</h2><pre>{example.output}</pre></div></div>)}
      </section>
      <section className="workbench">
        <Editor language={attempt.language} value={sources[question.id] || ''} onChange={(value) => { touched.current = true; setSources((current) => ({ ...current, [question.id]: value })) }} />
        <div className="workbench-bar">
          <button className="primary" disabled={!cameraReady || over || Boolean(busy) || attempt.runner_available === false} onClick={run}>{busy === 'run' ? 'Running tests…' : 'Run tests'}</button>
          {confirming
            ? <><span>{attempt.runner_available === false ? 'Your answers will be saved without a score.' : `${passed} of ${attempt.questions.length} problems pass the sample tests.`} This ends the round.</span><button className="ghost on-dark" disabled={Boolean(busy)} onClick={submit}>{busy === 'submit' ? 'Submitting…' : 'Submit round'}</button><button className="ghost on-dark" onClick={() => setConfirming(false)}>Keep coding</button></>
            : <button className="ghost on-dark" disabled={(!over && !cameraReady) || Boolean(busy)} onClick={() => setConfirming(true)}>Submit round</button>}
        </div>
        {!cameraReady && <p className="error">{cameraError || 'Camera disconnected.'} <button className="link" onClick={() => startCamera().catch(() => {})}>Reconnect camera</button></p>}
        {over && <p className="error" role="alert">Time is up. {busy === 'submit' ? 'Sending your code…' : 'Submit the round to go on.'}</p>}
        <ErrorNote>{error}</ErrorNote>
        {attempt.runner_available === false && <p className="quiet">Running code is not set up on this site yet. You can still submit your answers, and this round is left out of your final score.</p>}
        {result && <div className={`tests ${solved(result) ? 'passed' : ''}`} role="status">
          <strong>{solved(result) ? 'All sample tests passed' : `${result.passed} of ${result.total} sample tests passed`}</strong>
          <ul>{result.test_results.map((test, index) => <li key={test.id} className={test.passed ? 'ok' : ''}>Test {index + 1}: {test.passed ? 'passed' : test.status}</li>)}</ul>
          {shown && <><h2>Your output for test {result.test_results.indexOf(shown) + 1}</h2><pre>{shown.actual_output || '(nothing printed)'}{shown.stderr || shown.compile_output ? `\n\n${shown.stderr || shown.compile_output}` : ''}</pre><h2>Expected output</h2><pre>{shown.expected_output}</pre></>}
        </div>}
      </section>
    </div>
  </>
}

export default function Coding() {
  return <StageGate stage="coding" title="Coding round"><Round /></StageGate>
}
