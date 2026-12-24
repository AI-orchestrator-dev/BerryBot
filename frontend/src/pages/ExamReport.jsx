import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import api from '../api'
import { ErrorNote, Icon, Meter, PageHead, Tags } from '../components/ui'
import { downloadReport, EXAM_STATUS, problemOf, SCORE_NAMES, shortDate } from '../lib/practice'

const CODING = { passed: 'All tests passed', failed: 'Some tests failed' }

export default function ExamReport() {
  const { number } = useParams()
  const [exam, setExam] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    api.get(`/practice/exams/${number}`)
      .then(({ data }) => { if (current) setExam(data) })
      .catch((err) => { if (current) setError(problemOf(err, 'This exam could not be loaded. Refresh to try again.')) })
    return () => { current = false }
  }, [number])
  const back = <Link className="back" to="/progress"><Icon name="back" />All results</Link>
  if (!exam) return <>{back}<PageHead title="Exam result" />{error ? <ErrorNote>{error}</ErrorNote> : <p className="quiet">Loading this exam…</p>}</>
  const { report } = exam
  const scores = Object.entries(SCORE_NAMES).filter(([key]) => report.scores[key] != null)
  async function download() {
    setError('')
    try { await downloadReport(exam.number) } catch { setError('The PDF could not be downloaded. Try again.') }
  }
  return <>
    {back}
    <PageHead title={exam.overall == null ? exam.job_role : `${exam.job_role}: ${exam.overall} out of 100`}>{[exam.started_at && shortDate(exam.started_at), EXAM_STATUS[exam.status], exam.time_percent > 100 && 'Extra time', exam.filename].filter(Boolean).join(', ')}</PageHead>
    <section className="sheet">
      {scores.length > 0 && <div className="meters three">{scores.map(([key, name]) => <Meter key={key} label={name} value={report.scores[key]} />)}</div>}
      {report.interview_verdict && <div className="block"><h2>The interviewer’s view</h2><p>{report.interview_verdict}</p></div>}
      {exam.coding.length > 0 && <div className="block"><h2>Coding problems</h2><ul className="lines">{exam.coding.map((item) => <li key={item.title}>{item.title}: {item.total ? `${item.passed} of ${item.total} tests passed` : CODING[item.status] || 'not scored'}</li>)}</ul></div>}
      <div className="columns">
        <div><h2>Strong skills</h2><Tags items={report.strong_skills} kind="good" empty="None confirmed." /></div>
        <div><h2>Skills to build</h2><Tags items={report.missing_skills} kind="gap" empty="Nothing missing for this role." /></div>
      </div>
      {report.possible_rejection_reasons.length > 0 && <div className="block"><h2>What could have held you back</h2><ul className="risks">{report.possible_rejection_reasons.map((item) => <li key={item}>{item}</li>)}</ul></div>}
      <ErrorNote>{error}</ErrorNote>
      <footer className="sheet-foot">{exam.status === 'finished' && <button className="primary" onClick={download}><Icon name="download" />Download PDF report</button>}<Link className="ghost" to="/new">Take another exam</Link></footer>
    </section>
  </>
}
