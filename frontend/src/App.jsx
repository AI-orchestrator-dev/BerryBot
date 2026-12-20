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

const stageLabels = {
  resume_upload: 'Resume & Role',
  aptitude: 'Aptitude',
  coding: 'Coding',
  ai_interview: 'AI Interview',
  behaviour_analysis: 'Behaviour',
  rejection_analysis: 'Gap Analysis',
  learning_roadmap: 'Learning Roadmap',
  final_dashboard: 'Final Report',
}

const scoreLabels = {
  resume_ats: ['Resume (ATS)', '/100'],
  role_match: ['Role match', '%'],
  aptitude: ['Aptitude', '%'],
  coding: ['Coding', '%'],
  technical_interview: ['Technical interview', '/100'],
  hr_interview: ['HR interview', '/100'],
  communication: ['Communication', '/100'],
}

const SKILL_NAMES = {
  sql: 'SQL', aws: 'AWS', gcp: 'GCP', html: 'HTML', css: 'CSS', api: 'API', apis: 'APIs', etl: 'ETL',
  nlp: 'NLP', ml: 'ML', ci: 'CI', 'ci/cd': 'CI/CD', 'power bi': 'Power BI', nosql: 'NoSQL', mysql: 'MySQL',
  postgresql: 'PostgreSQL', mongodb: 'MongoDB', javascript: 'JavaScript', typescript: 'TypeScript',
  'node.js': 'Node.js', nodejs: 'Node.js', 'scikit-learn': 'scikit-learn', github: 'GitHub', rest: 'REST',
  numpy: 'NumPy', pytorch: 'PyTorch', tensorflow: 'TensorFlow', 'c++': 'C++', 'c#': 'C#', dsa: 'DSA',
  oop: 'OOP', devops: 'DevOps', kubernetes: 'Kubernetes', 'a/b testing': 'A/B testing',
}

function prettySkill(skill) {
  const key = String(skill).trim().toLowerCase()
  return SKILL_NAMES[key] || key.replace(/\b\w/g, (c) => c.toUpperCase())
}

// Any successful change on the server can move the candidate to the next
// stage, so the sidebar listens for this event instead of loading once.
function useProgress() {
  const [progress, setProgress] = useState(null)
  useEffect(() => {
    let alive = true
    const load = () => api.get('/workflow').then(({ data }) => { if (alive) setProgress(data) }).catch(() => {})
    load()
    window.addEventListener('verity:progress', load)
    return () => { alive = false; window.removeEventListener('verity:progress', load) }
  }, [])
  return progress
}

function warmUpServer() {
  // Free servers sleep when idle; start waking it while the visitor reads.
  api.get('/health').catch(() => {})
}

const stagePaths = {
  resume_upload: '/resume',
  aptitude: '/aptitude',
  coding: '/coding',
  ai_interview: '/interview',
  behaviour_analysis: '/behaviour',
  rejection_analysis: '/rejection',
  learning_roadmap: '/roadmap',
  final_dashboard: '/final',
}

async function currentStagePath() {
  const { data } = await api.get('/workflow')
  return stagePaths[data.current] || '/resume'
}

function LoadingScreen({ message = 'Loading your progress…' }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => { const timer = setTimeout(() => setSlow(true), 5000); return () => clearTimeout(timer) }, [])
  return <main className="page-loading"><div className="brand-mark">V</div><p>{message}</p>{slow && <p className="notice">The server is waking up. This can take up to a minute the first time.</p>}</main>
}

// Sends the candidate to the stage they are on. Opening a finished or locked
// stage used to show a form the server then refused.
// Keyed by stage: React Router reuses the same StageGate when moving from one
// stage page to the next, so without the key it kept the old stage and sent
// the candidate straight back (for example from Aptitude to Resume).
function StageGate(props) {
  return <StageGateInner key={props.stage} {...props} />
}

function StageGateInner({ stage, children }) {
  const [current, setCurrent] = useState(undefined)
  useEffect(() => {
    api.get('/workflow').then(({ data }) => setCurrent(data.current)).catch(() => setCurrent(null))
  }, [])
  if (current === undefined) return <LoadingScreen />
  if (current && current !== stage && stagePaths[current]) return <Navigate to={stagePaths[current]} replace />
  return children
}

function HomeRedirect() {
  const [path, setPath] = useState(null)
  useEffect(() => { currentStagePath().then(setPath).catch(() => setPath('/resume')) }, [])
  return path ? <Navigate to={path} replace /> : <LoadingScreen />
}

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

function LandingPage() {
  useEffect(warmUpServer, [])
  const steps = [
    ['Resume & role', 'Upload your resume, pick a role, get an ATS and role-match score.'],
    ['Aptitude', '30 timed questions across quantitative, logical and verbal skills.'],
    ['Coding', 'Three role-level problems in Python, Java, C++, JavaScript and more.'],
    ['AI interview', 'Five written questions from an AI interviewer that follows up on your answers.'],
    ['Behaviour', 'Plain feedback on communication, with no guesses about personality.'],
    ['Gap analysis', 'The likely reasons an application could be turned down.'],
    ['Learning roadmap', 'The skills to learn next, in order, with a weekly plan.'],
    ['Final report', 'One readiness score and a PDF you can keep.'],
  ]
  return <main className="landing">
    <header className="landing-nav"><div className="sidebar-brand"><span>V</span> VERITY</div><a className="nav-link" href="/login">Sign in</a></header>
    <div className="landing-top"><section className="landing-hero">
      <span className="eyebrow">AI CANDIDATE EVALUATION</span>
      <h1>Know how ready you are, before the interview does.</h1>
      <p>VERITY puts you through a full hiring loop: resume screen, aptitude, coding, an AI interview and more. Then it tells you what to fix and how.</p>
      <div className="landing-cta"><a className="primary cta" href="/login?mode=register">Start your free assessment</a><a className="ghost cta" href="/login">I have an account</a></div>
      <small>About 45 minutes. Pause any time; your progress is saved.</small>
    </section>
    <aside className="landing-preview" aria-label="Example report">
      <span className="eyebrow">EXAMPLE REPORT · DATA ANALYST</span>
      <div className="preview-score"><strong>78</strong><span>Overall readiness</span></div>
      {[['Resume (ATS)', 88], ['Aptitude', 72], ['Coding', 65], ['AI interview', 81]].map(([label, value]) => <div className="preview-row" key={label}><span>{label}</span><div><i style={{ width: `${value}%` }} /></div><b>{value}</b></div>)}
      <div className="preview-next"><span>Next to learn</span><p>SQL window functions · A/B testing · Storytelling with data</p></div>
    </aside></div>
    <section className="landing-steps">{steps.map(([title, text], index) => <article key={title}><b>{String(index + 1).padStart(2, '0')}</b><h3>{title}</h3><p>{text}</p></article>)}</section>
    <footer className="landing-footer">Your camera is only used in your browser during Aptitude and Coding. Nothing is recorded.</footer>
  </main>
}

function AuthPage() {
  const [mode, setMode] = useState(() => new URLSearchParams(window.location.search).get('mode') === 'register' ? 'register' : 'login')
  useEffect(warmUpServer, [])
  const [showPassword, setShowPassword] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [slow, setSlow] = useState(false)
  const [notice] = useState(() => {
    const message = sessionStorage.getItem('verity_notice')
    sessionStorage.removeItem('verity_notice')
    return message || ''
  })
  const navigate = useNavigate()

  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    // The free server sleeps when idle and can take up to a minute to wake.
    const timer = setTimeout(() => setSlow(true), 5000)
    try {
      const path = mode === 'login' ? '/auth/login' : '/auth/register'
      const payload = mode === 'login' ? { email: form.email, password: form.password } : form
      const { data } = await api.post(path, payload)
      saveSession(data)
      navigate(await currentStagePath().catch(() => '/resume'), { replace: true })
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to connect to the server. Wait a moment and try again.')
    } finally {
      clearTimeout(timer)
      setSlow(false)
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
        {notice && <p className="notice">{notice}</p>}
        <form onSubmit={submit}>
          {mode === 'register' && <label>Full name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>}
          <label>Email address<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
          <label>Password<div className="password-field"><input type={showPassword ? 'text' : 'password'} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /><button type="button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Hide' : 'Show'}</button></div></label>
          {error && <p className="error">{error}</p>}
          {slow && <p className="notice">The server is waking up. This can take up to a minute the first time.</p>}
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
      <nav>{(progress?.stages || []).map((stage) => <div className={`stage ${stage.status}`} key={stage.key}><span>{stage.status === 'completed' ? '✓' : stage.status === 'active' ? '●' : '○'}</span>{stageLabels[stage.key] || stage.key.replaceAll('_', ' ')}</div>)}</nav>
    </aside>
  )
}

function MobileProgress({ progress }) {
  if (!progress?.stages?.length) return null
  const index = progress.stages.findIndex((stage) => stage.status === 'active')
  const step = index === -1 ? progress.stages.length : index + 1
  return <div className="mobile-progress"><span>Step {step} of {progress.stages.length}</span><div><i style={{ width: `${progress.percentage || 0}%` }} /></div></div>
}

function AssessmentLayout({ title, module, children }) {
  const progress = useProgress()
  return <main className="dashboard-shell"><ProgressSidebar progress={progress} /><section className="dashboard-content"><MobileProgress progress={progress} /><header className="topbar"><div><span className="eyebrow">{module}</span><h2>{title}</h2></div><SignOut /></header>{children}</section></main>
}

function ResumePage() {
  const navigate = useNavigate()
  const [file, setFile] = useState(null)
  const [role, setRole] = useState('')
  const [customRole, setCustomRole] = useState('')
  const [resume, setResume] = useState(null)
  const [analysis, setAnalysis] = useState(null)
  const progress = useProgress()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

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
    } catch (err) {
      if (err.response?.status === 410) setResume(null)
      setError(err.response?.data?.error || 'Resume analysis failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="dashboard-shell"><ProgressSidebar progress={progress} /><section className="dashboard-content"><MobileProgress progress={progress} />
      <header className="topbar"><div><span className="eyebrow">MODULE 01</span><h2>Resume & Role</h2></div><SignOut /></header>
      {!analysis ? <div className="module-grid">
        <section className="panel"><span className="step-number">01</span><h3>Upload your resume</h3><p>PDF format, up to 10 MB.</p><form onSubmit={upload}><label className="dropzone"><input type="file" accept=".pdf,application/pdf" onChange={(e) => setFile(e.target.files[0])} /><strong>{file ? file.name : 'Choose PDF resume'}</strong><span>{file ? `${Math.round(file.size / 1024)} KB` : 'or drag and drop'}</span></label><button className="primary" disabled={busy}>{busy ? 'Uploading...' : 'Upload Resume'}</button></form>{resume && <p className="success">✓ {resume.filename} uploaded</p>}</section>
        <section className="panel"><span className="step-number">02</span><h3>Select target role</h3><p>We will match your profile against this role.</p><label>Desired job role<select value={role} onChange={(e) => setRole(e.target.value)}><option value="">Choose a role</option>{roles.map((item) => <option key={item}>{item}</option>)}</select></label>{role === 'Other' && <label>Custom role<input value={customRole} onChange={(e) => setCustomRole(e.target.value)} /></label>}{error && <p className="error">{error}</p>}<button className="primary" disabled={!resume || busy} onClick={analyze}>{busy ? 'Analyzing...' : 'Analyze Resume'}</button></section>
      </div> : <section className="panel analysis"><span className="success">Analysis complete</span><h3>Resume evaluation</h3><div className="score-grid"><article><strong>{analysis.ats_score}</strong><span>ATS score</span></article><article><strong>{analysis.role_match_score}</strong><span>Role match</span></article></div><div className="analysis-columns"><article><h4>Matching skills</h4>{analysis.matching_skills.length ? analysis.matching_skills.map((item) => <span className="chip" key={item}>{prettySkill(item)}</span>) : <p>No skills for this role were found in your resume yet.</p>}</article><article><h4>Skills to improve</h4>{analysis.missing_skills.length ? analysis.missing_skills.map((item) => <span className="chip warning" key={item}>{prettySkill(item)}</span>) : <p>Your resume covers the core skills for this role.</p>}</article><article><h4>Suggestions</h4><ul>{analysis.suggestions.map((item) => <li key={item}>{item}</li>)}</ul></article></div><button className="primary" onClick={() => navigate('/aptitude')}>Continue to Aptitude</button></section>}
    </section></main>
  )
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

  return <AssessmentLayout title="Aptitude Round" module="MODULE 02">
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
  return <AssessmentLayout title="Coding Round" module="MODULE 03">
    {!finalResult && <div className="coding-camera"><CameraPreview /><span>{cameraLoading ? 'Requesting camera access…' : cameraReady ? 'Camera remains active from Aptitude.' : cameraError || 'Camera access is required to continue.'}</span>{!cameraReady && <button className="secondary-button" onClick={() => startCamera().catch((err) => setError(err.message))}>Reconnect camera</button>}</div>}
    {!attempt ? <section className="panel"><h3>Configure coding round</h3><label>Programming language<select value={language} onChange={(e) => setLanguage(e.target.value)}>{['Python 3', 'C', 'C++', 'Java', 'JavaScript', 'SQL'].map((l) => <option key={l}>{l}</option>)}</select></label>{error && <p className="error">{error}</p>}<button className="primary" disabled={!cameraReady || cameraLoading || busy} onClick={start}>{busy ? 'Starting...' : 'Start Coding'}</button></section> :
      finalResult && finalResult.scored === false ? <section className="panel"><h3>Coding round submitted</h3><p className="notice">{finalResult.message}</p><button className="primary" onClick={() => navigate('/interview')}>Continue to Interview</button></section> :
      finalResult ? <section className="panel"><h3>Coding round submitted</h3><div className="score-grid"><article><strong>{finalResult.score}%</strong><span>Final score</span></article><article><strong>{finalResult.passed_tests}/{finalResult.total_tests}</strong><span>Test cases passed</span></article><article><strong>{finalResult.questions_passed}/{finalResult.questions}</strong><span>Questions solved</span></article></div>{finalResult.results.map((question) => <article className="coding-result-question" key={question.question_id}><h4>{question.title}: {question.passed}/{question.total} tests passed</h4>{question.test_results.map((test) => <TestResult key={test.id} result={test} />)}</article>)}<button className="primary" onClick={() => navigate('/interview')}>Continue to Interview</button></section> :
        <section className="panel"><h3>{attempt.questions.length} questions · {language}</h3><nav className="coding-question-tabs" aria-label="Coding questions">{attempt.questions.map((question, index) => <button type="button" className={index === activeQuestionIndex ? 'active' : ''} key={question.id} onClick={() => setActiveQuestionIndex(index)}>{index + 1}. {question.title}</button>)}</nav><h3>{activeQuestion.title}</h3><p>{activeQuestion.description}</p><div className="analysis-columns">{['input_format', 'output_format', 'constraints'].map((key) => <article key={key}><h4>{{ input_format: 'Input format', output_format: 'Output format', constraints: 'Constraints' }[key]}</h4>{activeQuestion[key]}</article>)}</div><h4>Visible test cases</h4><div className="coding-test-cases">{activeQuestion.visible_test_cases.map((test) => <article key={test.id}><h5>{test.id}</h5><p><strong>Input</strong><pre>{test.input}</pre></p><p><strong>Expected output</strong><pre>{test.expected_output}</pre></p></article>)}</div>{attempt.runner_available === false && <p className="notice">Code can't be run on this site yet, so there are no test results. Write your answer to each question and submit; this round won't count toward your score.</p>}<label>Source code<textarea rows="16" value={activeSource} onChange={(e) => updateSource(e.target.value)} spellCheck="false" /></label>{error && <p className="error">{error}</p>}{attempt.runner_available !== false && <button className="primary" disabled={!cameraReady || busy || !activeSource.trim()} onClick={run}>{busy ? 'Executing...' : 'Run Code'}</button>}{results[activeQuestion.id] && <section className="coding-results"><h4>Run results · {results[activeQuestion.id].passed}/{results[activeQuestion.id].total} visible tests passed</h4>{results[activeQuestion.id].test_results.map((test) => <TestResult key={test.id} result={test} />)}</section>}<button className="secondary-button" disabled={!cameraReady || busy} onClick={submit}>{busy ? 'Evaluating...' : 'Submit Coding Round'}</button></section>}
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

const INTERVIEW_QUESTIONS = 5

function ListBlock({ title, items, empty }) {
  return <article><h4>{title}</h4>{items?.length ? <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>{empty || 'Nothing to show.'}</p>}</article>
}

function InterviewPage() {
  const navigate = useNavigate()
  const [interviewer, setInterviewer] = useState('female')
  const [session, setSession] = useState(null)
  const [answer, setAnswer] = useState('')
  const [question, setQuestion] = useState('')
  const [questionNumber, setQuestionNumber] = useState(1)
  const [evaluation, setEvaluation] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function start() {
    setBusy(true)
    try { setError(''); const { data } = await api.post('/interview/start', { interviewer, mode: 'text' }); setSession(data); setQuestion(data.question); setQuestionNumber(data.question_number || 1); setInterviewer(data.interviewer || interviewer) }
    catch (err) { setError(err.response?.data?.error || 'Unable to start interview.') }
    finally { setBusy(false) }
  }
  async function respond(event) {
    event.preventDefault()
    if (answer.trim().length < 3) return setError('Write an answer before continuing.')
    setBusy(true)
    try {
      setError('')
      const { data } = await api.post(`/interview/${session.session_id}/answer`, { answer })
      setAnswer('')
      if (data.complete) setEvaluation(data.evaluation)
      else { setQuestion(data.question); setQuestionNumber((n) => Math.min(n + 1, INTERVIEW_QUESTIONS)) }
    }
    catch (err) { setError(err.response?.data?.error || 'Unable to process interview answer.') }
    finally { setBusy(false) }
  }
  const isLast = questionNumber >= INTERVIEW_QUESTIONS
  return <AssessmentLayout title="AI Interview" module="MODULE 04">
    {!session ? <section className="panel"><h3>Choose your interviewer</h3><p>You'll answer {INTERVIEW_QUESTIONS} questions in writing. Each follow-up is based on your last answer.</p><label>Interviewer<select value={interviewer} onChange={(e) => setInterviewer(e.target.value)}><option value="female">Ava</option><option value="male">Noah</option></select></label>{error && <p className="error">{error}</p>}<button className="primary" disabled={busy} onClick={start}>{busy ? 'Preparing your first question…' : 'Start Interview'}</button></section> :
      evaluation ? <section className="panel"><span className="success">Interview complete</span><h3>Your interview results</h3><div className="score-grid"><article><strong>{evaluation.technical_score}</strong><span>Technical</span></article><article><strong>{evaluation.hr_score}</strong><span>HR</span></article><article><strong>{evaluation.communication_score}</strong><span>Communication</span></article></div><div className="analysis-columns"><ListBlock title="Strengths" items={evaluation.strengths} /><ListBlock title="To improve" items={evaluation.improvements} /></div><button className="primary" onClick={() => navigate('/behaviour')}>Continue to Behaviour Analysis</button></section> :
        <section className="panel"><div className={`avatar ${interviewer}`}>{interviewer === 'female' ? 'Ava' : 'Noah'}</div><span className="step-number">Question {questionNumber} of {INTERVIEW_QUESTIONS}</span><h3>{question}</h3><form onSubmit={respond}><label>Your answer<textarea rows="8" value={answer} disabled={busy} onChange={(e) => setAnswer(e.target.value)} /></label>{error && <p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy ? (isLast ? 'Scoring your interview…' : 'Thinking of the next question…') : isLast ? 'Submit final answer' : 'Submit Answer'}</button></form></section>}
  </AssessmentLayout>
}

function BehaviourPage() {
  const navigate = useNavigate()
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function probe(constraints) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
      const found = { camera: stream.getVideoTracks().length > 0, microphone: stream.getAudioTracks().length > 0 }
      stream.getTracks().forEach((track) => track.stop())
      return found
    } catch {
      return null
    }
  }
  async function generate() {
    setBusy(true)
    try {
      setError('')
      let camera = false
      let microphone = false
      // A denied microphone or camera is recorded as unavailable instead of
      // stopping the stage.
      if (navigator.mediaDevices?.getUserMedia) {
        const found = await probe({ video: true, audio: true }) || await probe({ video: true }) || await probe({ audio: true })
        if (found) ({ camera, microphone } = found)
      }
      const { data } = await api.post('/report/behaviour', { indicators: { camera_available: camera, microphone_available: microphone, face_visible_percentage: null, gaze_observations: [], speaking_seconds: null, hesitation_count: null } })
      setReport(data)
    } catch (err) { setError(err.response?.data?.error || 'Unable to generate behaviour report.') }
    finally { setBusy(false) }
  }
  return <AssessmentLayout title="Behaviour Analysis" module="MODULE 05"><section className="panel"><h3>Permitted interview indicators</h3><p>VERITY distinguishes observed indicators from interpretations. Facial and gaze indicators do not prove honesty or personality.</p>{error && <p className="error">{error}</p>}{report ? <><div className="analysis-columns"><ListBlock title="What was observed" items={[`Camera: ${report.observations.camera_available ? 'available' : 'not available'}`, `Microphone: ${report.observations.microphone_available ? 'available' : 'not available'}`]} /><ListBlock title="Strengths" items={report.communication_feedback.strengths} /><ListBlock title="To improve" items={report.communication_feedback.areas_for_improvement} /></div><p className="notice">{report.communication_feedback.interpretation_note}</p><button className="primary" onClick={() => navigate('/rejection')}>Continue to Gap Analysis</button></> : <button className="primary" disabled={busy} onClick={generate}>{busy ? 'Generating…' : 'Generate Behaviour Report'}</button>}</section></AssessmentLayout>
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
  return <AssessmentLayout title={isRoadmap ? 'Personalized Learning Roadmap' : 'Gap Analysis'} module={isRoadmap ? 'MODULE 07' : 'MODULE 06'}><section className="panel"><h3>{isRoadmap ? 'Create your learning plan' : 'Analyze potential improvement areas'}</h3>{error && <p className="error">{error}</p>}{report ? <>{isRoadmap ? <RoadmapView roadmap={report} /> : <RejectionView report={report} />}<button className="primary" onClick={() => navigate(isRoadmap ? '/final' : '/roadmap')}>{isRoadmap ? 'Continue to Final Report' : 'Continue to Learning Roadmap'}</button></> : <button className="primary" onClick={generate}>{isRoadmap ? 'Generate Roadmap' : 'Generate Gap Analysis'}</button>}</section></AssessmentLayout>
}

function RejectionView({ report }) {
  return <><div className="analysis-columns"><ListBlock title="Possible reasons" items={report.possible_reasons} /><article><h4>Skills to build</h4>{report.recommendations?.length ? report.recommendations.map((item) => <span className="chip warning" key={item}>{prettySkill(item)}</span>) : <p>No missing skills for this role.</p>}</article></div><p className="notice">{report.disclaimer}</p></>
}

function RoadmapView({ roadmap }) {
  return <>
    <div className="analysis-columns">
      <article><h4>Skills to learn, in order</h4>{roadmap.skills?.length ? <ol>{roadmap.skills.map((item) => <li key={item.skill}><strong>{prettySkill(item.skill)}</strong>: {item.topics.join(', ')}</li>)}</ol> : <p>Your resume already covers this role's core skills. Go deeper on projects.</p>}</article>
      <ListBlock title="Weekly plan" items={roadmap.weekly_schedule} />
      <ListBlock title="Assessment practice" items={[`Aptitude: ${roadmap.aptitude_gap}`, `Coding: ${roadmap.coding_gap}`]} />
    </div>
  </>
}

function FinalPage() {
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api.get('/report/final')
      .then(({ data }) => { setReport(data); window.dispatchEvent(new Event('verity:progress')) })
      .catch((err) => setError(err.response?.data?.error || 'Unable to load final report.'))
  }, [])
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
  return <AssessmentLayout title="Final Performance Dashboard" module="MODULE 08"><section className="panel">{error && <p className="error">{error}</p>}{report && <><span className="success">Assessment complete</span><div className="score-grid"><article><strong>{report.overall_score}</strong><span>Overall score</span></article><article><strong>{report.job_role_readiness}%</strong><span>Role readiness</span></article></div><div className="final-scores">{Object.keys(scoreLabels).filter((name) => name in report.scores).map((name) => [name, report.scores[name]]).map(([name, value]) => { const [label, unit] = scoreLabels[name] || [name.replaceAll('_', ' '), ''] ; return <article key={name} className={value == null ? 'unscored' : ''}><span>{label}</span><strong>{value == null ? 'Not scored' : <>{value}<small>{unit}</small></>}</strong>{value != null && <div className="bar"><i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>}</article> })}</div><div className="analysis-columns"><article><h4>Strong skills</h4>{report.strong_skills?.length ? report.strong_skills.map((item) => <span className="chip" key={item}>{prettySkill(item)}</span>) : <p>None found in your resume yet.</p>}</article><article><h4>Skills to build</h4>{report.missing_skills?.length ? report.missing_skills.map((item) => <span className="chip warning" key={item}>{prettySkill(item)}</span>) : <p>Your resume covers this role's core skills.</p>}</article><ListBlock title="Focus areas" items={report.possible_rejection_reasons} empty="No major gaps found." /></div><p className="formula-note">Overall score is a weighted average of the scores above. Anything not scored is left out, never counted as zero.</p><button className="primary" style={{ maxWidth: 280 }} onClick={download}>Download PDF Report</button></>}</section></AssessmentLayout>
}

function Home() {
  return localStorage.getItem('verity_token') ? <HomeRedirect /> : <LandingPage />
}

function ProtectedRoute({ children }) {
  return localStorage.getItem('verity_token') ? children : <Navigate to="/login" replace />
}

export default function App() {
  const hasToken = Boolean(localStorage.getItem('verity_token'))
  return <CameraProvider><BrowserRouter><Routes>
    <Route path="/login" element={hasToken ? <Navigate to="/" replace /> : <AuthPage />} />
    <Route path="/" element={<Home />} />
    <Route path="/resume" element={<ProtectedRoute><StageGate stage="resume_upload"><ResumePage /></StageGate></ProtectedRoute>} />
    <Route path="/github" element={<Navigate to="/" replace />} />
    <Route path="/aptitude" element={<ProtectedRoute><StageGate stage="aptitude"><AptitudePage /></StageGate></ProtectedRoute>} />
    <Route path="/coding" element={<ProtectedRoute><StageGate stage="coding"><CodingPage /></StageGate></ProtectedRoute>} />
    <Route path="/interview" element={<ProtectedRoute><StageGate stage="ai_interview"><InterviewPage /></StageGate></ProtectedRoute>} />
    <Route path="/behaviour" element={<ProtectedRoute><StageGate stage="behaviour_analysis"><BehaviourPage /></StageGate></ProtectedRoute>} />
    <Route path="/rejection" element={<ProtectedRoute><StageGate stage="rejection_analysis"><ReportPage kind="rejection" /></StageGate></ProtectedRoute>} />
    <Route path="/roadmap" element={<ProtectedRoute><StageGate stage="learning_roadmap"><ReportPage kind="roadmap" /></StageGate></ProtectedRoute>} />
    <Route path="/final" element={<ProtectedRoute><StageGate stage="final_dashboard"><FinalPage /></StageGate></ProtectedRoute>} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></BrowserRouter></CameraProvider>
}
