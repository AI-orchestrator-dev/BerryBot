import { Link } from 'react-router-dom'
import TrendChart from '../components/TrendChart'
import { ErrorNote, Icon, Meter, PageHead } from '../components/ui'
import { EXAM_STATUS, shortDate, useOverview } from '../lib/practice'
import { STAGES } from '../lib/workflow'

export default function Progress() {
  const { data, error } = useOverview()
  if (!data) return <><PageHead title="Your progress" />{error ? <ErrorNote>{error}</ErrorNote> : <p className="quiet">Loading your results…</p>}</>
  const exams = data.exams.filter((item) => item.overall != null).map((item) => ({ key: item.number, value: item.overall, label: shortDate(item.last_activity || item.started_at), name: item.job_role }))
  const quizzes = data.daily.filter((item) => item.score != null).map((item) => ({ key: item.id, value: item.score, label: shortDate(`${item.day}T12:00:00`), name: item.job_role }))
  if (!data.exams.length && !quizzes.length) return <>
    <PageHead title="Your progress" />
    <section className="sheet notice"><h2>Nothing to show yet</h2><p>Finish one daily practice and your first score appears here.</p><Link className="primary" to="/practice">Start practice</Link></section>
  </>
  return <>
    <PageHead title="Your progress">Every exam and daily practice, for all your roles.</PageHead>
    <div className="home">
      <section className="sheet trends">
        <TrendChart title="Full exam score" points={exams} empty="Finish an exam to see your score here." />
        <TrendChart title="Daily quiz score" points={quizzes} empty="Finish a daily quiz to see your score here." />
      </section>
      {data.topics.length > 0 && <section className="sheet"><div className="block"><h2>Topics, weakest first</h2><p className="quiet">From your recent quizzes and aptitude rounds. Daily practice asks more from the top of this list.</p></div>
        <div className="meters three">{data.topics.slice(0, 9).map((item) => <Meter key={item.topic} label={item.topic} value={item.accuracy} suffix="%" hint={`${item.correct} of ${item.total} correct`} />)}</div>
      </section>}
      {data.exams.length > 0 && <section className="sheet"><h2>Your exams</h2>
        <ul className="history">{[...data.exams].reverse().map((item) => <li key={item.number}><Link to={`/progress/${item.number}`}>
          <strong>{item.job_role}</strong><span>{item.started_at && `${shortDate(item.started_at)}, `}{EXAM_STATUS[item.status].toLowerCase()}, {item.completed.length} of {STAGES.length} stages</span>
          <b className="figure">{item.overall ?? <small>No score</small>}</b><Icon name="next" />
        </Link></li>)}</ul>
      </section>}
    </div>
  </>
}
