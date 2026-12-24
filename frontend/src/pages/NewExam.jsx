import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import api from '../api'
import ResumeForm from '../components/ResumeForm'
import { ErrorNote, Icon, PageHead } from '../components/ui'
import { enterFullScreen, leaveFullScreen } from '../lib/exam'
import { problemOf, shortDate, useOverview } from '../lib/practice'
import { useWorkflow } from '../lib/workflow'

const TIMES = [[100, 'Standard time', '35 min aptitude, 60 min coding, 2 min per interview answer'], [150, 'Extra time', '53 min aptitude, 90 min coding, 3 min per interview answer']]

export default function NewExam() {
  const { data, error: loadError, load } = useOverview()
  const { apply } = useWorkflow()
  const navigate = useNavigate()
  const [query] = useSearchParams()
  const [picked, setPicked] = useState(() => Number(query.get('resume')) || null)
  const [time, setTime] = useState(100)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (!data) return <><PageHead title="Start an exam" />{loadError ? <ErrorNote>{loadError}</ErrorNote> : <p className="quiet">Loading your resumes…</p>}</>
  const { resumes } = data
  const chosen = resumes.find((item) => item.id === picked) || resumes[0]
  const open = data.exams.find((item) => item.status === 'open')

  if (!resumes.length || adding) return <>
    <PageHead title={resumes.length ? 'Add a resume' : 'Start with your resume'}>It is saved for this role, so you can take as many exams with it as you like.</PageHead>
    <ResumeForm roles={data.roles} onCancel={resumes.length ? () => setAdding(false) : undefined} onSaved={async (saved) => { await load(); setPicked(saved.id); setAdding(false) }} />
  </>

  async function start() {
    enterFullScreen() // straight from the click, as browsers require
    setBusy(true)
    setError('')
    try {
      const reply = await api.post('/practice/exams', { resume_id: chosen.id, time_percent: time, after: data.exam_number })
      apply(reply.data.workflow)
      navigate('/resume')
    } catch (err) {
      leaveFullScreen()
      setError(problemOf(err, 'The exam could not start. Try again.'))
      setBusy(false)
    }
  }

  return <>
    <PageHead title="Start an exam">Pick a role. Questions are new each time, and your interviewer reads this resume first.</PageHead>
    <section className="sheet split top">
      <div className="split-side stretch">
        <fieldset><legend>Resume and role</legend>
          <div className="choices">{resumes.map((item) => <label key={item.id} className="choice"><input type="radio" name="resume" checked={chosen.id === item.id} onChange={() => setPicked(item.id)} /><span><strong>{item.job_role}</strong><small>{item.filename}{item.used_at ? `, last used ${shortDate(item.used_at)}` : ''}</small></span></label>)}</div>
        </fieldset>
        <button className="link" onClick={() => setAdding(true)}>Add a resume for another role</button>
        <fieldset><legend>Time</legend>
          <div className="choices">{TIMES.map(([value, name, detail]) => <label key={value} className="choice"><input type="radio" name="time" checked={time === value} onChange={() => setTime(value)} /><span><strong>{name}</strong><small>{detail}</small></span></label>)}</div>
        </fieldset>
      </div>
      <div className="split-side stretch">
        <div className="rules"><h2>How the exam runs</h2><ul>
          <li><Icon name="clock" />Every round has a timer. When it reaches zero, your answers are sent as they are.</li>
          <li><Icon name="full" />It opens in full screen and stays there until your interview is over.</li>
          <li><Icon name="tabs" />Stay in this tab. Leaving it three times ends this exam. You can start another.</li>
          <li><Icon name="eye" />Your camera follows where your eyes look. The picture never leaves your computer.</li>
        </ul></div>
        {open && <p className="check-note"><Icon name="clock" />Your {open.job_role} exam is still open. Starting a new one stops it. Its results so far stay under Progress.</p>}
        <ErrorNote>{error}</ErrorNote>
        <button className="primary" disabled={busy} onClick={start}>{busy ? 'Starting…' : `Start ${chosen.job_role} exam`}</button>
      </div>
    </section>
  </>
}
