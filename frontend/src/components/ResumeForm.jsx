import { useRef, useState } from 'react'
import api from '../api'
import { problemOf } from '../lib/practice'
import { ErrorNote } from './ui'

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

// Saves one resume for one role. The same PDF can be saved again for another role.
export default function ResumeForm({ roles, onSaved, onCancel }) {
  const [file, setFile] = useState(null)
  const [role, setRole] = useState('')
  const [customRole, setCustomRole] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const chosenRole = (role === 'Other' ? customRole : role).trim()

  function pick(next) {
    if (!next) return
    if (!/\.pdf$/i.test(next.name)) return setError('That file is not a PDF. Export your resume as a PDF and try again.')
    if (next.size > 10 * 1024 * 1024) return setError('That PDF is larger than 10 MB. Compress it and try again.')
    setError('')
    setFile(next)
  }

  async function submit(event) {
    event.preventDefault()
    if (!file) return setError('Choose your resume first.')
    if (!chosenRole) return setError('Choose the role you are aiming for.')
    setBusy(true)
    setError('')
    try {
      const form = new FormData()
      form.append('resume', file)
      form.append('job_role', chosenRole)
      const { data } = await api.post('/practice/resumes', form)
      await onSaved(data.resume)
    } catch (err) {
      setError(problemOf(err, 'The resume could not be saved. Try again.'))
      setBusy(false)
    }
  }

  return <form className="sheet split" onSubmit={submit}>
    <Paper file={file} scanning={busy} onFile={pick} />
    <div className="split-side">
      <label>Role this resume is for
        <select value={role} onChange={(event) => setRole(event.target.value)}><option value="">Choose a role</option>{[...roles, 'Other'].map((item) => <option key={item}>{item}</option>)}</select>
      </label>
      {role === 'Other' && <label>Name the role<input value={customRole} maxLength={120} onChange={(event) => setCustomRole(event.target.value)} /></label>}
      <p className="quiet">Your questions are written from it. The AI reads the text without your name, email, phone number or links.</p>
      <ErrorNote>{error}</ErrorNote>
      <div className="sheet-foot"><button className="primary" disabled={busy}>{busy ? 'Reading your resume…' : 'Save resume'}</button>{onCancel && <button type="button" className="ghost" disabled={busy} onClick={onCancel}>Cancel</button>}</div>
    </div>
  </form>
}
