import { useRef, useState } from 'react'
import api from '../api'
import { StageGate } from '../components/Shell'
import { Continue, ErrorNote, Icon, Meter, PageHead, Tags } from '../components/ui'
import { enterFullScreen, leaveFullScreen } from '../lib/exam'
import { useWorkflow } from '../lib/workflow'

const ROLES = ['Data Analyst', 'Data Engineer', 'Software Engineer', 'Python Developer', 'Java Developer', 'Full Stack Developer', 'Cloud Engineer', 'Machine Learning Engineer', 'Other']
const LINES = [38, 62, 0, 88, 94, 72, 0, 90, 81, 95, 54, 0, 86, 67]

function Paper({ file, scanning, onFile }) {
  const sheet = useRef(null)
  const [over, setOver] = useState(false)
  function tilt(event) {
    const box = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width - 0.5
    const y = (event.clientY - box.top) / box.height - 0.5
    sheet.current.style.setProperty('--ry', `${x * 16}deg`)
    sheet.current.style.setProperty('--rx', `${y * -12}deg`)
  }
  function level() {
    sheet.current.style.setProperty('--ry', '-9deg')
    sheet.current.style.setProperty('--rx', '5deg')
  }
  return <label
    className={`paper-stage ${file ? 'filled' : ''} ${over ? 'over' : ''} ${scanning ? 'scanning' : ''}`}
    onPointerMove={tilt} onPointerLeave={level}
    onDragOver={(event) => { event.preventDefault(); setOver(true) }}
    onDragLeave={() => setOver(false)}
    onDrop={(event) => { event.preventDefault(); setOver(false); onFile(event.dataTransfer.files[0]) }}
  >
    <input type="file" accept=".pdf,application/pdf" onChange={(event) => onFile(event.target.files[0])} />
    <span className="paper" ref={sheet} aria-hidden="true">
      {LINES.map((width, index) => <i key={index} style={{ width: `${width}%` }} />)}
      <b />
    </span>
    <span className="paper-label"><strong>{file ? file.name : 'Choose your resume, or drop it here'}</strong><span>{file ? `${Math.max(1, Math.round(file.size / 1024))} KB. Click to replace it` : 'PDF, up to 10 MB'}</span></span>
  </label>
}

export default function Resume() {
  const { refresh } = useWorkflow()
  const [file, setFile] = useState(null)
  const [role, setRole] = useState('')
  const [customRole, setCustomRole] = useState('')
  const [uploaded, setUploaded] = useState(null)
  const [analysis, setAnalysis] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const chosenRole = (role === 'Other' ? customRole : role).trim()

  function pick(next) {
    if (!next) return
    setUploaded(null)
    if (!/\.pdf$/i.test(next.name)) return setError('That file is not a PDF. Export your resume as a PDF and try again.')
    if (next.size > 10 * 1024 * 1024) return setError('That PDF is larger than 10 MB. Compress it and try again.')
    setError('')
    setFile(next)
  }

  async function analyse(event) {
    event.preventDefault()
    if (!file) return setError('Choose your resume first.')
    if (!chosenRole) return setError('Choose the role you are aiming for.')
    enterFullScreen() // straight from the click, as browsers require
    setBusy(true)
    setError('')
    try {
      let resume = uploaded
      if (!resume) {
        const form = new FormData()
        form.append('resume', file)
        form.append('job_role', chosenRole)
        resume = (await api.post('/resume/upload', form)).data.resume
        setUploaded(resume)
      }
      const { data } = await api.post('/resume/analyze', { resume_id: resume.id, job_role: chosenRole })
      await refresh()
      setAnalysis(data.analysis)
    } catch (err) {
      leaveFullScreen()
      setError(err.response?.data?.error || 'The resume could not be analysed. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return <StageGate stage="resume_upload" title="Resume">
    <PageHead title={analysis ? 'How your resume reads' : 'Start with your resume'}>{analysis ? `Matched against ${chosenRole}.` : 'It is matched against the role you want, and it shapes your interview questions.'}</PageHead>
    {!analysis ? <form className="sheet split" onSubmit={analyse}>
      <Paper file={file} scanning={busy} onFile={pick} />
      <div className="split-side">
        <label>Role you are aiming for
          <select value={role} onChange={(event) => setRole(event.target.value)}><option value="">Choose a role</option>{ROLES.map((item) => <option key={item}>{item}</option>)}</select>
        </label>
        {role === 'Other' && <label>Name the role<input value={customRole} onChange={(event) => setCustomRole(event.target.value)} /></label>}
        <ErrorNote>{error}</ErrorNote>
        <div className="rules"><h2>Your exam starts when you submit</h2><ul>
          <li><Icon name="full" />It opens in full screen and stays there until your interview is over.</li>
          <li><Icon name="tabs" />Stay in this tab. Leaving it three times ends the exam.</li>
          <li><Icon name="eye" />Your camera follows where your eyes look. The picture never leaves your computer.</li>
        </ul></div>
        <button className="primary" disabled={busy}>{busy ? 'Reading your resume…' : 'Submit resume and start'}</button>
      </div>
    </form> : <section className="sheet">
      <div className="meters two"><Meter label="ATS score" value={analysis.ats_score} hint="How well screening software can read it" /><Meter label="Role match" value={analysis.role_match_score} hint={`Skills in common with ${chosenRole}`} /></div>
      <div className="columns">
        <div><h2>Matching skills</h2><Tags items={analysis.matching_skills} kind="good" empty="No matching skills were found." /></div>
        <div><h2>Skills to add</h2><Tags items={analysis.missing_skills} kind="gap" empty="Nothing missing for this role." /></div>
      </div>
      {analysis.suggestions?.length > 0 && <><h2>What to change</h2><ul className="lines">{analysis.suggestions.map((item) => <li key={item}>{item}</li>)}</ul></>}
      <footer className="sheet-foot"><Continue to="/aptitude">Continue to aptitude</Continue></footer>
    </section>}
  </StageGate>
}
