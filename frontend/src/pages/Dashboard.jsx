import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import api from '../api'
import ResumeForm from '../components/ResumeForm'
import { Count, ErrorNote, Icon, PageHead } from '../components/ui'
import { downloadReminder, problemOf, shortDate, useOverview } from '../lib/practice'
import { firstName } from '../lib/session'
import { stageName, useGo, useWorkflow } from '../lib/workflow'

// Days come from the server as plain dates; noon keeps them on the same day everywhere.
const asDate = (day) => new Date(`${day}T12:00:00`)
const days = (count) => `${count} ${count === 1 ? 'day' : 'days'}`

function Streak({ streak }) {
  return <div className="streak">
    <p className="streak-now"><Icon name="flame" /><Count value={streak.current} /><span>{streak.current === 1 ? 'day' : 'days'} in a row</span></p>
    <div className="calendar" role="img" aria-label={`You practised on ${streak.calendar.filter((item) => item.done).length} of the last ${streak.calendar.length} days.`}>
      {streak.calendar.slice(0, 7).map((item) => <b key={item.day}>{asDate(item.day).toLocaleDateString([], { weekday: 'narrow' })}</b>)}
      {streak.calendar.map((item, index) => <i key={item.day} className={`${item.done ? 'done' : ''} ${index === streak.calendar.length - 1 ? 'today' : ''}`} title={`${asDate(item.day).toLocaleDateString([], { day: 'numeric', month: 'short' })}: ${item.done ? 'practised' : 'no practice'}`} />)}
    </div>
    <p className="streak-more">Best {days(streak.best)}, {days(streak.total)} in total</p>
  </div>
}

function Today({ data }) {
  const navigate = useNavigate()
  const options = [...data.resumes.map((item) => ({ value: `resume=${item.id}`, label: item.job_role, resume: true })),
    ...data.roles.filter((role) => !data.resumes.some((item) => item.job_role === role)).map((role) => ({ value: `role=${encodeURIComponent(role)}`, label: role }))]
  const [picked, setPicked] = useState('')
  const recent = data.daily.at(-1)?.job_role
  const chosen = options.find((item) => item.value === picked) || options.find((item) => item.label === recent) || options[0]
  const open = data.daily.findLast((item) => item.day === data.today && !item.done)
  const done = data.daily.filter((item) => item.day === data.today && item.done)
  return <section className="today">
    <div className="today-main">
      <h2>{done.length ? 'Today is done' : 'Ten minutes for today'}</h2>
      <p>{done.length ? 'Your streak is safe. Another round, or another role, still helps.' : 'Eight quick questions, then one interview question answered out loud. Questions you missed come back.'}</p>
      <label>Practise for
        <select value={chosen.value} onChange={(event) => setPicked(event.target.value)}>{options.map((item) => <option key={item.value} value={item.value}>{item.label}{item.resume ? ' (from your resume)' : ''}</option>)}</select>
      </label>
      <button className="primary" onClick={() => navigate(`/practice?${chosen.value}`)}><Icon name="bolt" />{open?.job_role === chosen.label ? 'Continue practice' : done.length ? 'Practise again' : 'Start practice'}</button>
      {done.length > 0 && <ul className="today-done">{done.map((item) => <li key={item.id}><Link to={`/practice?session=${item.id}`}><Icon name="check" />{item.job_role}: quiz {item.score}{item.answer_score != null && `, answer ${item.answer_score}`}</Link></li>)}</ul>}
    </div>
    <Streak streak={data.streak} />
  </section>
}

function ExamCard({ data }) {
  const { progress } = useWorkflow()
  const go = useGo()
  const exam = data.exams.at(-1)
  const stage = progress.current
  const left = exam && (exam.status === 'open' || exam.status === 'finished') && stage && progress.completed.length < progress.stages.length
  return <section className="sheet home-card">
    <h2>Full exam</h2>
    {left
      ? <><p>{exam.status === 'open' ? `Your ${exam.job_role} exam is waiting at ${stageName(stage).toLowerCase()}.` : `Your ${exam.job_role} rounds are done. The rest of your report is waiting.`}</p>
        <div className="sheet-foot"><button className="primary" onClick={() => go()}>{exam.status === 'open' ? 'Continue exam' : 'Continue my report'}</button><Link className="ghost" to="/new">Start a new exam</Link></div></>
      : <><p>{exam ? `Last time: ${exam.job_role}${exam.overall != null ? `, ${exam.overall} out of 100` : ''}. A new exam has new questions.` : 'Aptitude, coding and an interview with someone who has read your resume. About two hours, with a timer on every round.'}</p>
        <div className="sheet-foot"><Link className="primary" to="/new">{exam ? 'Start a new exam' : 'Start my first exam'}</Link>{exam && <Link className="ghost" to={`/progress/${exam.number}`}>See the last one</Link>}</div></>}
  </section>
}

function Reminder() {
  const [time, setTime] = useState('19:00')
  return <section className="sheet home-card">
    <h2>Daily reminder</h2>
    <p>Pick a time and add it to your phone’s or computer’s calendar. It repeats every day.</p>
    <div className="reminder"><label>Time<input type="time" value={time} onChange={(event) => setTime(event.target.value)} /></label><button className="ghost" disabled={!time} onClick={() => downloadReminder(time)}><Icon name="download" />Add to calendar</button></div>
  </section>
}

function Resumes({ data, load }) {
  const [adding, setAdding] = useState(false)
  const [asking, setAsking] = useState(null)
  const [error, setError] = useState('')
  async function remove(id) {
    setError('')
    try {
      await api.delete(`/practice/resumes/${id}`)
      setAsking(null)
      await load()
    } catch (err) {
      setError(problemOf(err, 'The resume could not be removed. Try again.'))
    }
  }
  if (adding) return <section className="home-block"><h2>Add a resume</h2><ResumeForm roles={data.roles} onCancel={() => setAdding(false)} onSaved={async () => { await load(); setAdding(false) }} /></section>
  return <section className="sheet">
    <div className="block-head"><h2>Your resumes</h2><button className="ghost" onClick={() => setAdding(true)}><Icon name="plus" />Add a resume</button></div>
    <ErrorNote>{error}</ErrorNote>
    {data.resumes.length === 0
      ? <p className="quiet">Save one resume for each role you want. You can use each of them again, every day.</p>
      : <ul className="resumes">{data.resumes.map((item) => <li key={item.id}>
        <Icon name="file" />
        <div><strong>{item.job_role}</strong><span>{item.filename}, {item.used_at ? `last used ${shortDate(item.used_at)}` : 'not used yet'}</span></div>
        {asking === item.id
          ? <div className="row-actions"><span>Remove it? Your past results stay.</span><button className="ghost" onClick={() => remove(item.id)}>Remove</button><button className="link" onClick={() => setAsking(null)}>Keep</button></div>
          : <div className="row-actions"><Link className="ghost" to={`/practice?resume=${item.id}`}>Practise</Link><Link className="ghost" to={`/new?resume=${item.id}`}>Take exam</Link><button className="link" aria-label={`Remove the ${item.job_role} resume`} onClick={() => setAsking(item.id)}>Remove</button></div>}
      </li>)}</ul>}
  </section>
}

export default function Dashboard() {
  const { data, error, load } = useOverview()
  const name = firstName()
  if (!data) return <><PageHead title={name ? `Hello, ${name}` : 'Hello'} />{error ? <><ErrorNote>{error}</ErrorNote><button className="primary" onClick={load}>Try again</button></> : <p className="quiet">Loading your practice…</p>}</>
  return <>
    <PageHead title={name ? `Hello, ${name}` : 'Hello'} />
    <div className="home">
      <Today data={data} />
      <div className="home-pair"><ExamCard data={data} /><Reminder /></div>
      <Resumes data={data} load={load} />
    </div>
  </>
}
