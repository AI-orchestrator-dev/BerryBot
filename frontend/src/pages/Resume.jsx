import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import api from '../api'
import { Continue, ErrorNote, Icon, Meter, PageHead, Tags } from '../components/ui'
import { problemOf } from '../lib/practice'
import { statusOf, useWorkflow } from '../lib/workflow'

// While the candidate reads this page, the AI writes questions from the resume.
function useLiveQuestions(wanted) {
  const [state, setState] = useState('writing')
  useEffect(() => {
    if (!wanted) return undefined
    let current = true
    api.post('/assessment/prepare')
      .then(({ data }) => { if (current) setState(data.ready ? 'ready' : 'prepared') })
      .catch(() => { if (current) setState('prepared') })
    return () => { current = false }
  }, [wanted])
  return state
}

const LIVE = {
  writing: 'Writing five questions from your resume. You can go on while this finishes.',
  ready: 'Five questions from your resume are ready for your aptitude round.',
  prepared: 'The AI is busy, so your role questions come from our own set this time.',
}

// How the resume of the current exam reads.
export default function Resume() {
  const { progress } = useWorkflow()
  const [reading, setReading] = useState(null)
  const [error, setError] = useState('')
  const open = statusOf(progress, 'resume_upload') === 'active'
  const next = statusOf(progress, 'aptitude') === 'active'
  const live = useLiveQuestions(next && Boolean(reading))
  useEffect(() => {
    if (!open) api.get('/resume/current').then(({ data }) => setReading(data)).catch((err) => setError(problemOf(err, 'Your resume could not be loaded. Refresh to try again.')))
  }, [open])
  if (open) return <Navigate to="/new" replace />
  if (!reading) return <><PageHead title="How your resume reads" />{error ? <ErrorNote>{error}</ErrorNote> : <p className="quiet">Reading your resume…</p>}</>
  const { analysis, job_role: role } = reading
  return <>
    <PageHead title="How your resume reads">{`Matched against ${role}.`}</PageHead>
    <section className="sheet">
      <div className="meters two"><Meter label="ATS score" value={analysis.ats_score} hint="How well screening software can read it" /><Meter label="Role match" value={analysis.role_match_score} hint={`Skills in common with ${role}`} /></div>
      <div className="columns">
        <div><h2>Matching skills</h2><Tags items={analysis.matching_skills} kind="good" empty="No matching skills were found." /></div>
        <div><h2>Skills to add</h2><Tags items={analysis.missing_skills} kind="gap" empty="Nothing missing for this role." /></div>
      </div>
      {analysis.suggestions?.length > 0 && <><h2>What to change</h2><ul className="lines">{analysis.suggestions.map((item) => <li key={item}>{item}</li>)}</ul></>}
      {next && <p className={`check-note ${live === 'ready' ? 'ready' : ''}`} role="status"><Icon name={live === 'ready' ? 'check' : 'spark'} />{LIVE[live]}</p>}
      <footer className="sheet-foot"><Continue to={next ? '/aptitude' : undefined}>{next ? 'Continue to aptitude' : 'Continue my exam'}</Continue></footer>
    </section>
  </>
}
