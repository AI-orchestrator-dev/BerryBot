import { lazy, Suspense, useEffect, useState } from 'react'
import api from '../api'
import { StageGate } from '../components/Shell'
import { Continue, Count, ErrorNote, Icon, Meter, PageHead, skillName, Tags } from '../components/ui'
import { hasWebGL, useCalm } from '../lib/env'
import { useWorkflow } from '../lib/workflow'

const Core = lazy(() => import('../three/Core'))
const band = (score) => (score == null ? 'locked' : score >= 70 ? 'strong' : score >= 40 ? 'fair' : 'weak')

function useReport(path) {
  const { refresh } = useWorkflow()
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function generate(body) {
    setBusy(true)
    setError('')
    try {
      const { data } = await api.post(path, body)
      await refresh()
      setReport(data)
    } catch (err) {
      setError(err.response?.data?.error || 'The report could not be created. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return { report, error, busy, generate }
}

const minutes = (seconds) => (seconds < 60 ? `${Math.round(seconds)} s` : `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`)
const ROUNDS = { aptitude: 'Aptitude', coding: 'Coding', ai_interview: 'Interview' }

// Only what was measured gets a line.
function behaviourFacts(seen) {
  return [
    ['Eyes on the screen', seen.eyes_on_screen_percentage == null ? 'Not tracked' : `${seen.eyes_on_screen_percentage}%`],
    ['Looked away', seen.look_aways == null ? null : `${seen.look_aways} ${seen.look_aways === 1 ? 'time' : 'times'}`],
    ['Face in the picture', seen.face_visible_percentage == null ? null : `${seen.face_visible_percentage}%`],
    ['Someone else in the picture', seen.extra_faces ? `${seen.extra_faces} ${seen.extra_faces === 1 ? 'time' : 'times'}, ${minutes(seen.extra_face_seconds)}` : null],
    ['Left the exam', seen.tab_switches ? `${seen.tab_switches} ${seen.tab_switches === 1 ? 'time' : 'times'}` : 'Never'],
    ['Spoken answers', `${seen.answers_spoken} of ${seen.answers_total}`],
    ['Time speaking', seen.speaking_seconds ? minutes(seen.speaking_seconds) : null],
    ['Speaking pace', seen.words_per_minute ? `${seen.words_per_minute} words a minute` : null],
    ['Filler words', seen.fillers],
    ['Long pauses', seen.long_pauses],
  ].filter(([, value]) => value != null)
}

function BehaviourBody() {
  const { report, error, busy, generate } = useReport('/report/behaviour')
  const rounds = Object.keys(ROUNDS).map((key) => [key, report?.observations.eye_rounds?.[key]]).filter(([, round]) => round)
  return <>
    <PageHead title="How you came across">Measured during your exam: where your eyes were, and how you spoke. It does not guess at honesty, confidence or personality.</PageHead>
    {!report ? <section className="sheet narrow"><h2>Create your behaviour report</h2><p>It uses what was measured in your aptitude, coding and interview rounds. Your eye readings never change your scores.</p><ErrorNote>{error}</ErrorNote><button className="primary" disabled={busy} onClick={() => generate()}>{busy ? 'Creating report…' : 'Create report'}</button></section>
      : <section className="sheet">
        <dl className="facts">{behaviourFacts(report.observations).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        {rounds.length > 0 && <><h2>Eyes on the screen, round by round</h2><div className="meters three">{rounds.map(([key, round]) => <Meter key={key} label={ROUNDS[key]} value={round.eyes_on_screen_percentage} suffix="%" />)}</div></>}
        <div className="columns">
          <div><h2>Strengths</h2><ul className="lines">{report.communication_feedback.strengths.map((item) => <li key={item}>{item}</li>)}</ul></div>
          <div><h2>To improve</h2><ul className="lines">{report.communication_feedback.areas_for_improvement.map((item) => <li key={item}>{item}</li>)}</ul></div>
        </div>
        <p className="quiet">{report.communication_feedback.interpretation_note}</p>
        <footer className="sheet-foot"><Continue to="/rejection">Continue to rejection risks</Continue></footer>
      </section>}
  </>
}

function RejectionBody() {
  const { report, error, busy, generate } = useReport('/report/rejection')
  return <>
    <PageHead title="What could hold you back">Your results so far, read the way a cautious recruiter would read them.</PageHead>
    {!report ? <section className="sheet narrow"><h2>Find your rejection risks</h2><p>This looks across your resume, aptitude, coding and interview.</p><ErrorNote>{error}</ErrorNote><button className="primary" disabled={busy} onClick={() => generate()}>{busy ? 'Reading your results…' : 'Find my risks'}</button></section>
      : <section className="sheet">
        <ul className="risks">{report.possible_reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        {report.recommendations.length > 0 && <><h2>Skills that would change the picture</h2><Tags items={report.recommendations} kind="gap" /></>}
        <p className="quiet">{report.disclaimer}</p>
        <footer className="sheet-foot"><Continue to="/roadmap">Continue to learning roadmap</Continue></footer>
      </section>}
  </>
}

function RoadmapBody() {
  const { report, error, busy, generate } = useReport('/report/roadmap')
  return <>
    <PageHead title="Your learning roadmap">Built from the skills your target role needs and your resume does not show yet.</PageHead>
    {!report ? <section className="sheet narrow"><h2>Build your plan</h2><p>You get skills in priority order and a week you can repeat.</p><ErrorNote>{error}</ErrorNote><button className="primary" disabled={busy} onClick={() => generate()}>{busy ? 'Building your plan…' : 'Build my roadmap'}</button></section>
      : <section className="sheet">
        <h2>Learn these, in this order</h2>
        {report.skills.length ? <ol className="path">{report.skills.map((item) => <li key={item.skill}><h3>{skillName(item.skill)}</h3><p>{item.topics.join(', then ').toLowerCase()}</p></li>)}</ol> : <p className="quiet">Your resume already covers the skills for this role. Keep them sharp with the week below.</p>}
        <h2>Your week</h2>
        <ul className="week">{report.weekly_schedule.map((entry) => { const [day, task] = entry.split(': '); return <li key={day}><strong>{day}</strong><span>{task}</span></li> })}</ul>
        <dl className="facts"><div><dt>Aptitude</dt><dd>{report.aptitude_gap}</dd></div><div><dt>Coding</dt><dd>{report.coding_gap}</dd></div></dl>
        <footer className="sheet-foot"><Continue to="/final">Continue to final report</Continue></footer>
      </section>}
  </>
}

const SCORE_NAMES = {
  resume_ats: 'Resume readability', role_match: 'Role match', aptitude: 'Aptitude',
  coding: 'Coding', technical_interview: 'Technical interview', hr_interview: 'HR interview', communication: 'Communication',
}

function FinalBody() {
  const { refresh } = useWorkflow()
  const calm = useCalm()
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [hovered, setHovered] = useState(null)
  useEffect(() => {
    api.get('/report/final')
      .then(({ data }) => { setReport(data); refresh() })
      .catch((err) => setError(err.response?.data?.error || 'Your final report could not be loaded. Refresh to try again.'))
  }, [refresh])

  async function download() {
    try {
      const response = await api.get('/report/final/pdf', { responseType: 'blob' })
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'verity-final-report.pdf'
      link.click()
      URL.revokeObjectURL(url)
    } catch { setError('The PDF could not be downloaded. Try again.') }
  }

  if (!report) return <><PageHead title="Final report" />{error ? <ErrorNote>{error}</ErrorNote> : <p className="quiet">Adding up your results…</p>}</>
  // The API returns keys alphabetically; show them in the order they were taken.
  const scores = Object.keys(SCORE_NAMES).map((key) => [key, report.scores[key]])
  const plates = scores.map(([key, value]) => ({ key, tone: band(value), length: (value ?? 0) / 100 })).reverse()
  const place = (index) => scores.length - 1 - index
  return <>
    <PageHead title={`You are ${report.job_role_readiness}% ready`}>Each plate is one result. The longer it is, the stronger the evidence. Rounds that were not scored are left out.</PageHead>
    <section className="finale">
      {hasWebGL() && <Suspense fallback={<div className="core" />}><Core plates={plates} interactive calm={calm} highlighted={hovered == null ? null : place(hovered)} onHover={(index) => setHovered(index == null ? null : place(index))} label="Your scores as a stack of plates. The same scores are listed next to it." /></Suspense>}
      <ul className="scores">{scores.map(([key, value], index) => <li key={key} className={`${band(value)} ${hovered === index ? 'lit' : ''}`} onPointerEnter={() => setHovered(index)} onPointerLeave={() => setHovered(null)}><i />{SCORE_NAMES[key]}<Count value={value} /></li>)}</ul>
    </section>
    <section className="sheet">
      <div className="columns">
        <div><h2>Strong skills</h2><Tags items={report.strong_skills} kind="good" empty="None confirmed yet." /></div>
        <div><h2>Skills to build</h2><Tags items={report.missing_skills} kind="gap" empty="Nothing missing for this role." /></div>
      </div>
      {report.possible_rejection_reasons?.length > 0 && <><h2>Fix these first</h2><ul className="risks">{report.possible_rejection_reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></>}
      <ErrorNote>{error}</ErrorNote>
      <footer className="sheet-foot"><button className="primary" onClick={download}><Icon name="download" />Download PDF report</button></footer>
    </section>
  </>
}

export const Behaviour = () => <StageGate stage="behaviour_analysis" title="Behaviour"><BehaviourBody /></StageGate>
export const Rejection = () => <StageGate stage="rejection_analysis" title="Rejection risks"><RejectionBody /></StageGate>
export const Roadmap = () => <StageGate stage="learning_roadmap" title="Learning roadmap"><RoadmapBody /></StageGate>
export const Final = () => <StageGate stage="final_dashboard" title="Final report" repeatable><FinalBody /></StageGate>
