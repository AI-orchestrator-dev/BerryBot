import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import api from './api'
import './App.css'

const roles = [
  'Data Analyst', 'Data Engineer', 'Software Engineer', 'Python Developer',
  'Java Developer', 'Full Stack Developer', 'Cloud Engineer',
  'Machine Learning Engineer', 'Other',
]
const CameraContext = createContext(null)

function CameraProvider({ children }) {
  const [stream, setStream] = useState(null)
  const [cameraError, setCameraError] = useState('')
  const streamRef = useRef(null)

  async function startCamera() {
    const active = streamRef.current
    if (active?.getVideoTracks().some((track) => track.readyState === 'live')) {
      return active
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      const message = 'Camera access is unavailable. Use a supported browser on localhost or HTTPS.'
      setCameraError(message)
      throw new Error(message)
    }
    setCameraError('')
    let nextStream
    try {
      nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: false,
      })
    } catch (error) {
      const message = error.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access and retry to begin the Aptitude Round.'
        : error.name === 'NotFoundError'
          ? 'No camera was found. Connect a camera to begin the Aptitude Round.'
          : `Unable to access the camera: ${error.message}`
      setCameraError(message)
      throw new Error(message)
    }
    if (!nextStream.getVideoTracks().some((track) => track.readyState === 'live')) {
      nextStream.getTracks().forEach((track) => track.stop())
      const message = 'The camera did not provide a live video stream.'
      setCameraError(message)
      throw new Error(message)
    }
    streamRef.current = nextStream
    setStream(nextStream)
    nextStream.getVideoTracks().forEach((track) => {
      track.onended = () => {
        streamRef.current = null
        setStream(null)
        setCameraError('Camera disconnected. Reconnect it to continue the assessment.')
      }
    })
    return nextStream
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setStream(null)
    setCameraError('')
  }

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }, [])

  return <CameraContext.Provider value={{
    stream,
    cameraError,
    cameraReady: Boolean(stream?.getVideoTracks().some((track) => track.readyState === 'live')),
    startCamera,
    stopCamera,
  }}>{children}</CameraContext.Provider>
}

function CameraPreview() {
  const { stream, cameraReady } = useContext(CameraContext)
  const videoRef = useRef(null)
  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream || null
  }, [stream])
  return <div className="camera-preview">
    {cameraReady ? <video ref={videoRef} autoPlay muted playsInline aria-label="Live camera preview" /> : <div className="camera-offline">Camera preview unavailable</div>}
    <span className={cameraReady ? 'camera-status live' : 'camera-status'}>{cameraReady ? 'CAMERA LIVE' : 'CAMERA OFF'}</span>
  </div>
}

function saveSession(data) {
  localStorage.setItem('verity_token', data.access_token)
  localStorage.setItem('verity_user', JSON.stringify(data.user))
}

function SignOut() {
  const { stopCamera } = useContext(CameraContext)
  return <button className="logout" onClick={() => { stopCamera(); localStorage.clear(); window.location.href = '/login' }}>Sign out</button>
}

function AuthPage() {
  const [mode, setMode] = useState('login')
  const [showPassword, setShowPassword] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()

  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const path = mode === 'login' ? '/auth/login' : '/auth/register'
      const payload = mode === 'login' ? { email: form.email, password: form.password } : form
      const { data } = await api.post(path, payload)
      saveSession(data)
      navigate('/resume')
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to connect to the server.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-shell">
      <section className="brand-panel">
        <div className="brand-mark">V</div>
        <div><span className="eyebrow">AI CANDIDATE EVALUATION</span><h1>VERITY</h1><p>Know what to improve. Know how ready you are.</p></div>
      </section>
      <section className="auth-card">
        <div className="auth-tabs">
          <button className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>Sign In</button>
          <button className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>Create Account</button>
        </div>
        <form onSubmit={submit}>
          {mode === 'register' && <label>Full name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>}
          <label>Email address<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
          <label>Password<div className="password-field"><input type={showPassword ? 'text' : 'password'} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /><button type="button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Hide' : 'Show'}</button></div></label>
          {error && <p className="error">{error}</p>}
          <button className="primary" type="submit" disabled={busy}>{busy ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}</button>
        </form>
      </section>
    </main>
  )
}

function ProgressSidebar({ progress }) {
  return (
    <aside className="progress-sidebar">
      <div className="sidebar-brand"><span>V</span> VERITY</div>
      <div className="completion-ring" style={{ '--percentage': `${progress?.percentage || 0}%` }}><strong>{progress?.percentage || 0}%</strong><span>complete</span></div>
      <nav>{(progress?.stages || []).map((stage) => <div className={`stage ${stage.status}`} key={stage.key}><span>{stage.status === 'completed' ? '✓' : stage.status === 'active' ? '●' : '○'}</span>{stage.key.replaceAll('_', ' ')}</div>)}</nav>
    </aside>
  )
}

function AssessmentLayout({ title, module, children }) {
  const [progress, setProgress] = useState(null)
  useEffect(() => { api.get('/workflow').then(({ data }) => setProgress(data)).catch(() => {}) }, [])
  return <main className="dashboard-shell"><ProgressSidebar progress={progress} /><section className="dashboard-content"><header className="topbar"><div><span className="eyebrow">{module}</span><h2>{title}</h2></div><SignOut /></header>{children}</section></main>
}

function ResumePage() {
  const navigate = useNavigate()
  const [file, setFile] = useState(null)
  const [role, setRole] = useState('')
  const [customRole, setCustomRole] = useState('')
  const [resume, setResume] = useState(null)
  const [analysis, setAnalysis] = useState(null)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { api.get('/workflow').then(({ data }) => setProgress(data)).catch(() => setError('Unable to load workflow progress.')) }, [])

  async function upload(event) {
    event.preventDefault()
    if (!file) return setError('Choose a PDF resume.')
    setBusy(true)
    setError('')
    try {
      const form = new FormData()
      form.append('resume', file)
      form.append('job_role', role === 'Other' ? customRole : role)
      const { data } = await api.post('/resume/upload', form)
      setResume(data.resume)
    } catch (err) {
      setError(err.response?.data?.error || 'Resume upload failed.')
    } finally {
      setBusy(false)
    }
  }

  async function analyze() {
    const selectedRole = role === 'Other' ? customRole : role
    if (!resume) return setError('Upload your resume first.')
    if (!selectedRole) return setError('Select or enter a job role.')
    setBusy(true)
    setError('')
    try {
      const { data } = await api.post('/resume/analyze', { resume_id: resume.id, job_role: selectedRole })
      setAnalysis(data.analysis)
      const result = await api.get('/workflow')
      setProgress(result.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Resume analysis failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="dashboard-shell"><ProgressSidebar progress={progress} /><section className="dashboard-content">
      <header className="topbar"><div><span className="eyebrow">MODULE 01</span><h2>Resume & Role</h2></div><SignOut /></header>
      {!analysis ? <div className="module-grid">
        <section className="panel"><span className="step-number">01</span><h3>Upload your resume</h3><p>PDF format, up to 10 MB.</p><form onSubmit={upload}><label className="dropzone"><input type="file" accept=".pdf,application/pdf" onChange={(e) => setFile(e.target.files[0])} /><strong>{file ? file.name : 'Choose PDF resume'}</strong><span>{file ? `${Math.round(file.size / 1024)} KB` : 'or drag and drop'}</span></label><button className="primary" disabled={busy}>{busy ? 'Uploading...' : 'Upload Resume'}</button></form>{resume && <p className="success">✓ {resume.filename} uploaded</p>}</section>
        <section className="panel"><span className="step-number">02</span><h3>Select target role</h3><p>We will match your profile against this role.</p><label>Desired job role<select value={role} onChange={(e) => setRole(e.target.value)}><option value="">Choose a role</option>{roles.map((item) => <option key={item}>{item}</option>)}</select></label>{role === 'Other' && <label>Custom role<input value={customRole} onChange={(e) => setCustomRole(e.target.value)} /></label>}{error && <p className="error">{error}</p>}<button className="primary" disabled={!resume || busy} onClick={analyze}>{busy ? 'Analyzing...' : 'Analyze Resume'}</button></section>
      </div> : <section className="panel analysis"><span className="success">Analysis complete</span><h3>Resume evaluation</h3><div className="score-grid"><article><strong>{analysis.ats_score}</strong><span>ATS score</span></article><article><strong>{analysis.role_match_score}</strong><span>Role match</span></article></div><div className="analysis-columns"><article><h4>Matching skills</h4>{analysis.matching_skills.map((item) => <span className="chip" key={item}>{item}</span>)}</article><article><h4>Skills to improve</h4>{analysis.missing_skills.map((item) => <span className="chip warning" key={item}>{item}</span>)}</article><article><h4>Suggestions</h4><ul>{analysis.suggestions.map((item) => <li key={item}>{item}</li>)}</ul></article></div><button className="primary" onClick={() => navigate('/github')}>Continue to GitHub Verification</button></section>}
    </section></main>
  )
}

function GithubPage() {
  const navigate = useNavigate()
  const [githubUrl, setGithubUrl] = useState('')
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function verify(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { data } = await api.post('/github/verify', { github_url: githubUrl })
      setReport(data)
    } catch (err) {
      setError(err.response?.data?.error || 'GitHub verification is unavailable.')
    } finally {
      setBusy(false)
    }
  }

  return <AssessmentLayout title="GitHub Project Verification" module="MODULE 02">
    {!report ? <section className="panel" style={{ maxWidth: 720 }}><span className="step-number">VERIFY</span><h3>Confirm projects on GitHub</h3><p>VERITY extracts your profile from your resume. Provide a URL only if it was not found or is outdated.</p><form onSubmit={verify}><label>GitHub profile URL<input type="url" placeholder="https://github.com/username" value={githubUrl} onChange={(e) => setGithubUrl(e.target.value)} /></label>{error && <p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy ? 'Verifying repositories...' : 'Verify GitHub Projects'}</button></form></section> :
      <section className="panel analysis"><span className="success">GitHub verification complete</span><h3>@{report.username}</h3><div className="score-grid"><article><strong>{report.verification_score}</strong><span>Evidence score</span></article></div><div className="analysis-columns">{report.projects.map((project) => <article key={project.url}><h4>{project.name}</h4><p>{project.status.replaceAll('_', ' ')}</p><p>Confidence: {project.confidence}%</p><a href={project.url} target="_blank" rel="noreferrer">View repository</a></article>)}</div><button className="primary" onClick={() => navigate('/aptitude')}>Continue to Aptitude</button></section>}
  </AssessmentLayout>
}

function AptitudePage() {
  const navigate = useNavigate()
  const { cameraReady, cameraError, startCamera } = useContext(CameraContext)
  const [attempt, setAttempt] = useState(null)
  const [answers, setAnswers] = useState({})
  const [violations, setViolations] = useState([])
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [cameraLoading, setCameraLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const questionIndex = useRef(0)
  const startupInProgress = useRef(false)

  useEffect(() => {
    const onVisibility = () => { if (document.hidden) setViolations((items) => [...items, { type: 'tab_switch', severity: 'warning', timestamp: new Date().toISOString() }]) }
    const onBlur = () => setViolations((items) => [...items, { type: 'window_blur', severity: 'warning', timestamp: new Date().toISOString() }])
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)
    return () => { document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('blur', onBlur) }
  }, [])

  async function beginRound() {
    if (startupInProgress.current || attempt) return
    startupInProgress.current = true
    setCameraLoading(true)
    setError('')
    try {
      const { data: workflow } = await api.get('/workflow')
      if (workflow.current !== 'aptitude') {
        throw new Error((workflow.completed || []).includes('aptitude')
          ? 'Aptitude is already completed for this account and is read-only.'
          : 'Aptitude is locked. Complete the previous module first.')
      }
      await startCamera()
      const { data } = await api.post('/assessment/aptitude/start')
      setAnswers({})
      setViolations([])
      questionIndex.current = 0
      setAttempt(data)
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Unable to start the Aptitude Round.')
    } finally {
      startupInProgress.current = false
      setCameraLoading(false)
    }
  }

  useEffect(() => {
    if (!attempt && !result && !cameraError) beginRound()
  }, [])

  async function submitRound(finalAnswers) {
    if (submitting || !attempt) return
    setSubmitting(true)
    setError('')
    try {
      const { data } = await api.post(
        `/assessment/aptitude/${attempt.attempt_id}/submit`,
        { answers: finalAnswers, violations },
      )
      setResult(data)
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to submit Aptitude.')
    } finally {
      setSubmitting(false)
    }
  }

  function chooseAnswer(key) {
    if (!attempt || !cameraReady || submitting) return
    const question = attempt.questions[questionIndex.current]
    const updatedAnswers = { ...answers, [question.id]: key }
    setAnswers(updatedAnswers)
    if (questionIndex.current === attempt.questions.length - 1) {
      submitRound(updatedAnswers)
    }
  }

  function nextQuestion() {
    const question = attempt.questions[questionIndex.current]
    if (!answers[question.id]) {
      setError('Select an answer before continuing.')
      return
    }
    setError('')
    questionIndex.current += 1
    setAttempt({ ...attempt })
  }

  const question = attempt?.questions[questionIndex.current]
  const progress = attempt ? ((questionIndex.current + 1) / attempt.questions.length) * 100 : 0

  async function start() {
    await beginRound()
  }

  return <AssessmentLayout title="Aptitude Round" module="MODULE 03">
    {!result && <section className="panel aptitude-panel">
      <div className="aptitude-camera-column"><CameraPreview /><p className="camera-disclosure">Camera access is required and remains active during Aptitude and Coding. It is not recorded or stored by this page.</p></div>
      <div className="aptitude-content">
        {!attempt && <><h3>{cameraLoading ? 'Requesting camera access…' : 'Preparing Aptitude Round'}</h3><p>The camera must be enabled before the assessment can begin.</p>{(error || cameraError) && <p className="error">{error || cameraError}</p>}{!cameraLoading && (cameraError || (error && !error.includes('locked') && !error.includes('read-only'))) && <button className="primary" onClick={start}>Allow camera and retry</button>}</>}
        {attempt && question && <>
          <div className="question-heading"><span className="step-number">{question.category}</span><span className="difficulty">{question.difficulty}</span><strong>Question {questionIndex.current + 1} / 30</strong></div>
          <div className="question-progress"><span style={{ width: `${progress}%` }} /></div>
          <h3 className="aptitude-question">{question.prompt}</h3>
          <div className="answer-options">{question.options.map((option) => <button key={option.key} className={`answer-option ${answers[question.id] === option.key ? 'selected' : ''}`} disabled={!cameraReady || submitting} onClick={() => chooseAnswer(option.key)}><b>{option.key}</b><span>{option.text}</span></button>)}</div>
          {!cameraReady && <p className="error">{cameraError || 'Camera disconnected. Reconnect it to continue.'} <button type="button" className="text-button" onClick={startCamera}>Reconnect camera</button></p>}
          {error && <p className="error">{error}</p>}
          {questionIndex.current < 29 && <button className="primary next-question" disabled={!answers[question.id] || !cameraReady || submitting} onClick={nextQuestion}>Next question</button>}
          {questionIndex.current === 29 && <p className="last-question-note">Your answer to question 30 will submit the assessment automatically.</p>}
          {submitting && <p>Submitting your results…</p>}
        </>}
      </div>
    </section>}
    {result && <section className="panel aptitude-results">
      <span className="success">Aptitude complete</span><h3>Your placement assessment results</h3>
      <div className="score-grid">
        <article><strong>{result.score}%</strong><span>Accuracy</span></article>
        <article><strong>{result.correct}</strong><span>Correct</span></article>
        <article><strong>{result.incorrect}</strong><span>Incorrect</span></article>
        <article><strong>{result.unanswered}</strong><span>Unanswered</span></article>
      </div>
      <h4>Areas to improve</h4>
      {result.weak_areas.length ? result.weak_areas.map((area) => <span className="chip warning" key={area.category}>{area.category}: {area.accuracy}%</span>) : <p>No weak category identified. Keep practicing timed sets.</p>}
      <ul>{result.recommendations.map((recommendation) => <li key={recommendation}>{recommendation}</li>)}</ul>
      <details className="question-review"><summary>Review all 30 answers and explanations</summary>{result.review.map((item, index) => <article className="review-item" key={item.id}><h4>{index + 1}. {item.prompt}</h4><p>Your answer: {item.selected_answer} · Correct answer: {item.correct_answer} · {item.correct ? 'Correct' : 'Incorrect'}</p><p>{item.explanation}</p></article>)}</details>
      <button className="primary" onClick={() => navigate('/coding')}>Continue to Coding</button>
    </section>}
  </AssessmentLayout>
}

function CodingPage() {
  const navigate = useNavigate()
  const { cameraReady, cameraError, startCamera, stopCamera } = useContext(CameraContext)
  const [attempt, setAttempt] = useState(null)
  const [language, setLanguage] = useState('Python 3')
  const [sources, setSources] = useState({})
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0)
  const [results, setResults] = useState({})
  const [finalResult, setFinalResult] = useState(null)
  const [error, setError] = useState('')
  const [cameraLoading, setCameraLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!cameraReady) {
      setCameraLoading(true)
      api.get('/workflow')
        .then(({ data }) => {
          if (data.current !== 'coding') throw new Error('Coding is locked. Complete Aptitude first.')
          return startCamera()
        })
        .catch((err) => setError(err.response?.data?.error || err.message))
        .finally(() => setCameraLoading(false))
    }
  }, [])
  async function start() {
    if (!cameraReady) return setError('Enable your camera before starting Coding.')
    try {
      setError('')
      setBusy(true)
      const { data } = await api.post('/assessment/coding/start', { language })
      setAttempt(data)
    } catch (err) { setError(err.response?.data?.error || 'Unable to start Coding.') }
    finally { setBusy(false) }
  }
  const activeQuestion = attempt?.questions[activeQuestionIndex]
  const activeSource = activeQuestion ? sources[activeQuestion.id] || '' : ''
  function updateSource(value) {
    setSources((current) => ({ ...current, [activeQuestion.id]: value }))
  }
  async function run() {
    if (!activeQuestion) return
    try {
      setError('')
      setBusy(true)
      const { data } = await api.post(`/assessment/coding/${attempt.attempt_id}/run`, {
        source_code: activeSource,
        question_id: activeQuestion.id,
      })
      setResults((current) => ({ ...current, [activeQuestion.id]: data.result }))
    } catch (err) { setError(err.response?.data?.error || 'Code execution failed.') }
    finally { setBusy(false) }
  }
  async function submit() {
    try {
      setError('')
      setBusy(true)
      const { data } = await api.post(`/assessment/coding/${attempt.attempt_id}/submit`, { source_codes: sources })
      setFinalResult(data)
      stopCamera()
    } catch (err) { setError(err.response?.data?.error || 'Unable to submit Coding.') }
    finally { setBusy(false) }
  }
  return <AssessmentLayout title="Coding Round" module="MODULE 04">
    <div className="coding-camera"><CameraPreview /><span>{cameraLoading ? 'Requesting camera access…' : cameraReady ? 'Camera remains active from Aptitude.' : cameraError || 'Camera access is required to continue.'}</span>{!cameraReady && <button className="secondary-button" onClick={() => startCamera().catch((err) => setError(err.message))}>Reconnect camera</button>}</div>
    {!attempt ? <section className="panel"><h3>Configure coding round</h3><label>Programming language<select value={language} onChange={(e) => setLanguage(e.target.value)}>{['Python 3', 'C', 'C++', 'Java', 'JavaScript', 'SQL'].map((l) => <option key={l}>{l}</option>)}</select></label>{error && <p className="error">{error}</p>}<button className="primary" disabled={!cameraReady || cameraLoading || busy} onClick={start}>{busy ? 'Starting...' : 'Start Coding'}</button></section> :
      finalResult ? <section className="panel"><h3>Coding round submitted</h3><div className="score-grid"><article><strong>{finalResult.score}%</strong><span>Final score</span></article><article><strong>{finalResult.passed_tests}/{finalResult.total_tests}</strong><span>Test cases passed</span></article><article><strong>{finalResult.questions_passed}/{finalResult.questions}</strong><span>Questions solved</span></article></div>{finalResult.results.map((question) => <article className="coding-result-question" key={question.question_id}><h4>{question.title}: {question.passed}/{question.total} tests passed</h4>{question.test_results.map((test) => <TestResult key={test.id} result={test} />)}</article>)}<button className="primary" onClick={() => navigate('/interview')}>Continue to Interview</button></section> :
        <section className="panel"><h3>{attempt.questions.length} questions · {language}</h3><nav className="coding-question-tabs" aria-label="Coding questions">{attempt.questions.map((question, index) => <button type="button" className={index === activeQuestionIndex ? 'active' : ''} key={question.id} onClick={() => setActiveQuestionIndex(index)}>{index + 1}. {question.title}</button>)}</nav><h3>{activeQuestion.title}</h3><p>{activeQuestion.description}</p><div className="analysis-columns">{['input_format', 'output_format', 'constraints'].map((key) => <article key={key}><h4>{key.replace('_', ' ')}</h4>{activeQuestion[key]}</article>)}</div><h4>Visible test cases</h4><div className="coding-test-cases">{activeQuestion.visible_test_cases.map((test) => <article key={test.id}><h5>{test.id}</h5><p><strong>Input</strong><pre>{test.input}</pre></p><p><strong>Expected output</strong><pre>{test.expected_output}</pre></p></article>)}</div><label>Source code<textarea rows="16" value={activeSource} onChange={(e) => updateSource(e.target.value)} spellCheck="false" /></label>{error && <p className="error">{error}</p>}<button className="primary" disabled={!cameraReady || busy || !activeSource.trim()} onClick={run}>{busy ? 'Executing...' : 'Run Code'}</button>{results[activeQuestion.id] && <section className="coding-results"><h4>Run results · {results[activeQuestion.id].passed}/{results[activeQuestion.id].total} visible tests passed</h4>{results[activeQuestion.id].test_results.map((test) => <TestResult key={test.id} result={test} />)}</section>}<button className="secondary-button" disabled={!cameraReady || busy} onClick={submit}>{busy ? 'Evaluating...' : 'Submit Coding Round'}</button></section>}
  </AssessmentLayout>
}

function TestResult({ result }) {
  const errorOutput = [result.compile_output, result.stderr, result.message].filter(Boolean).join('\n')
  return <article className={`coding-test-result ${result.passed ? 'passed' : 'failed'}`}>
    <h5>{result.id} · {result.status}{result.hidden ? ' · hidden test' : ''}</h5>
    {result.hidden ? <p>Input and output of hidden tests are not shown.</p> : <>
      <div><strong>Actual output</strong><pre>{result.actual_output || '(no output)'}</pre></div>
      <div><strong>Expected output</strong><pre>{result.expected_output || '(empty)'}</pre></div>
    </>}
    <p>Execution time: {result.time ?? 'N/A'} s · Memory: {result.memory ?? 'N/A'} KB</p>
    {errorOutput && <div><strong>Errors</strong><pre>{errorOutput}</pre></div>}
  </article>
}

function InterviewPage() {
  const navigate = useNavigate()
  const [interviewer, setInterviewer] = useState('female')
  const [mode, setMode] = useState('text')
  const [session, setSession] = useState(null)
  const [answer, setAnswer] = useState('')
  const [question, setQuestion] = useState('')
  const [evaluation, setEvaluation] = useState(null)
  const [error, setError] = useState('')
  async function start() {
    try { setError(''); const { data } = await api.post('/interview/start', { interviewer, mode }); setSession(data); setQuestion(data.question) }
    catch (err) { setError(err.response?.data?.error || 'Unable to start interview.') }
  }
  async function respond(event) {
    event.preventDefault()
    try { const { data } = await api.post(`/interview/${session.session_id}/answer`, { answer }); setAnswer(''); if (data.complete) setEvaluation(data.evaluation); else setQuestion(data.question) }
    catch (err) { setError(err.response?.data?.error || 'Unable to process interview answer.') }
  }
  return <AssessmentLayout title="AI Interview" module="MODULE 05">
    {!session ? <section className="panel"><h3>Select interview format</h3><label>Interviewer<select value={interviewer} onChange={(e) => setInterviewer(e.target.value)}><option value="female">Female AI Interviewer</option><option value="male">Male AI Interviewer</option></select></label><label>Answer mode<select value={mode} onChange={(e) => setMode(e.target.value)}><option value="text">Text</option><option value="voice">Voice</option></select></label>{error && <p className="error">{error}</p>}<button className="primary" onClick={start}>Start Interview</button></section> :
      evaluation ? <section className="panel"><h3>Interview complete</h3><pre>{JSON.stringify(evaluation, null, 2)}</pre><button className="primary" onClick={() => navigate('/behaviour')}>Continue to Behaviour Analysis</button></section> :
        <section className="panel"><div className={`avatar ${interviewer}`}>{interviewer === 'female' ? 'Ava' : 'Noah'}</div><h3>{question}</h3>{mode === 'text' ? <form onSubmit={respond}><label>Your answer<textarea rows="8" value={answer} onChange={(e) => setAnswer(e.target.value)} /></label>{error && <p className="error">{error}</p>}<button className="primary">Submit Answer</button></form> : <p>Voice capture is not available in this build. Choose text mode to continue.</p>}</section>}
  </AssessmentLayout>
}

function BehaviourPage() {
  const navigate = useNavigate()
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  async function generate() {
    try {
      setError('')
      let camera = false
      let microphone = false
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
        camera = stream.getVideoTracks().length > 0
        microphone = stream.getAudioTracks().length > 0
        stream.getTracks().forEach((track) => track.stop())
      }
      const { data } = await api.post('/report/behaviour', { indicators: { camera_available: camera, microphone_available: microphone, face_visible_percentage: null, gaze_observations: [], speaking_seconds: null, hesitation_count: null } })
      setReport(data)
    } catch (err) { setError(err.response?.data?.error || 'Unable to generate behaviour report.') }
  }
  return <AssessmentLayout title="Behaviour Analysis" module="MODULE 06"><section className="panel"><h3>Permitted interview indicators</h3><p>VERITY distinguishes observed indicators from interpretations. Facial and gaze indicators do not prove honesty or personality.</p>{error && <p className="error">{error}</p>}{report ? <><pre>{JSON.stringify(report, null, 2)}</pre><button className="primary" onClick={() => navigate('/rejection')}>Continue to Rejection Analysis</button></> : <button className="primary" onClick={generate}>Generate Behaviour Report</button>}</section></AssessmentLayout>
}

function ReportPage({ kind }) {
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const isRoadmap = kind === 'roadmap'
  async function generate() {
    try { setError(''); const { data } = await api.post(isRoadmap ? '/report/roadmap' : '/report/rejection'); setReport(data) }
    catch (err) { setError(err.response?.data?.error || 'Unable to generate report.') }
  }
  return <AssessmentLayout title={isRoadmap ? 'Personalized Learning Roadmap' : 'Rejection Reason Analysis'} module={isRoadmap ? 'MODULE 08' : 'MODULE 07'}><section className="panel"><h3>{isRoadmap ? 'Create your learning plan' : 'Analyze potential improvement areas'}</h3>{error && <p className="error">{error}</p>}{report ? <><pre>{JSON.stringify(report, null, 2)}</pre><button className="primary" onClick={() => navigate(isRoadmap ? '/final' : '/roadmap')}>{isRoadmap ? 'Continue to Final Report' : 'Continue to Learning Roadmap'}</button></> : <button className="primary" onClick={generate}>{isRoadmap ? 'Generate Roadmap' : 'Generate Rejection Analysis'}</button>}</section></AssessmentLayout>
}

function FinalPage() {
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { api.get('/report/final').then(({ data }) => setReport(data)).catch((err) => setError(err.response?.data?.error || 'Unable to load final report.')) }, [])
  async function download() {
    try {
      const response = await api.get('/report/final/pdf', { responseType: 'blob' })
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'verity-final-report.pdf'
      link.click()
      URL.revokeObjectURL(url)
    } catch { setError('Unable to download PDF report.') }
  }
  return <AssessmentLayout title="Final Performance Dashboard" module="MODULE 09"><section className="panel">{error && <p className="error">{error}</p>}{report && <><span className="success">Assessment complete</span><div className="score-grid"><article><strong>{report.overall_score}</strong><span>Overall score</span></article><article><strong>{report.job_role_readiness}%</strong><span>Role readiness</span></article></div><div className="analysis-columns">{Object.entries(report.scores).map(([name, value]) => <article key={name}><h4>{name.replaceAll('_', ' ')}</h4><strong>{value ?? 'Unavailable'}</strong></article>)}</div><button className="primary" style={{ maxWidth: 280 }} onClick={download}>Download PDF Report</button></>}</section></AssessmentLayout>
}

function ProtectedRoute({ children }) {
  return localStorage.getItem('verity_token') ? children : <Navigate to="/login" replace />
}

export default function App() {
  const hasToken = Boolean(localStorage.getItem('verity_token'))
  return <CameraProvider><BrowserRouter><Routes>
    <Route path="/login" element={hasToken ? <Navigate to="/resume" replace /> : <AuthPage />} />
    <Route path="/resume" element={<ProtectedRoute><ResumePage /></ProtectedRoute>} />
    <Route path="/github" element={<ProtectedRoute><GithubPage /></ProtectedRoute>} />
    <Route path="/aptitude" element={<ProtectedRoute><AptitudePage /></ProtectedRoute>} />
    <Route path="/coding" element={<ProtectedRoute><CodingPage /></ProtectedRoute>} />
    <Route path="/interview" element={<ProtectedRoute><InterviewPage /></ProtectedRoute>} />
    <Route path="/behaviour" element={<ProtectedRoute><BehaviourPage /></ProtectedRoute>} />
    <Route path="/rejection" element={<ProtectedRoute><ReportPage kind="rejection" /></ProtectedRoute>} />
    <Route path="/roadmap" element={<ProtectedRoute><ReportPage kind="roadmap" /></ProtectedRoute>} />
    <Route path="/final" element={<ProtectedRoute><FinalPage /></ProtectedRoute>} />
    <Route path="*" element={<Navigate to={hasToken ? '/resume' : '/login'} replace />} />
  </Routes></BrowserRouter></CameraProvider>
}
