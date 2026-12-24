import { useEffect, useRef, useState } from 'react'
import { animate } from 'motion/react'
import { useCalm } from '../lib/env'
import { useGo } from '../lib/workflow'

const PATHS = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  mic: 'M12 3.5a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3zM6 11.5a6 6 0 0 0 12 0M12 17.5v3',
  stop: 'M7.5 7.5h9v9h-9z',
  sound: 'M4.5 9.5v5h3.5l4.5 4v-13l-4.5 4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  mute: 'M4.5 9.5v5h3.5l4.5 4v-13l-4.5 4zM16.5 9.5l5 5M21.5 9.5l-5 5',
  replay: 'M5 5v5h5M5.6 10a7 7 0 1 1-.6 4.5',
  video: 'M4 7h11v10H4zM15 11l5-3v8l-5-3',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 9.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6z',
  people: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 19.5c.6-3.6 3-5.5 6.5-5.5s5.9 1.9 6.5 5.5M15.5 4.9a3.4 3.4 0 0 1 0 6.4M17.5 14.4c2.3.7 3.6 2.4 4 5.1',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  tabs: 'M4 8h16v11.5H4zM4 8V4.5h7V8M14 4.5h6V8',
  lock: 'M7 11h10v8.5H7zM9 11V8a3 3 0 0 1 6 0v3',
  download: 'M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 19.5h14',
  clock: 'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM12 7.5V12l3 2',
  home: 'M4 11l8-7 8 7M6.5 9.5V20h11V9.5',
  bolt: 'M13 3L5.5 13.5H12L11 21l7.5-10.5H12z',
  chart: 'M4 19.5h16M6 15.5l4-5 3.5 3L19 6',
  spark: 'M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8zM19 16v4M17 18h4',
  plus: 'M12 5v14M5 12h14',
  flame: 'M12 3.5c.6 3.4 5 5 5 9.8a5 5 0 0 1-10 0c0-2 1-3.2 2-4.3.3 1.5 1 2.2 1.8 2.5C11.5 9 10.8 6 12 3.5z',
  file: 'M7 3.5h7l4 4v13H7zM14 3.5v4h4',
  next: 'M9 5.5l6.5 6.5L9 18.5',
  back: 'M15 5.5L8.5 12l6.5 6.5',
  leave: 'M14 4.5H6v15h8M11 12h9M17 8.5l3.5 3.5-3.5 3.5',
}
export function Icon({ name }) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
}

export function ErrorNote({ children }) {
  return children ? <p className="error" role="alert">{children}</p> : null
}

export function Count({ value, suffix = '' }) {
  const calm = useCalm()
  const node = useRef(null)
  useEffect(() => {
    if (value == null || calm) return undefined
    const run = animate(0, value, { duration: 0.9, ease: [0.2, 0.8, 0.2, 1], onUpdate: (v) => { if (node.current) node.current.textContent = `${Math.round(v)}${suffix}` } })
    return () => run.stop()
  }, [value, suffix, calm])
  return <span ref={node} className="figure">{value == null ? 'Not scored' : `${value}${suffix}`}</span>
}

const tone = (value) => (value == null ? 'none' : value >= 70 ? 'strong' : value >= 40 ? 'fair' : 'weak')

export function Meter({ label, value, suffix = '', hint }) {
  return <div className={`meter ${tone(value)}`}>
    <div className="meter-row"><span>{label}</span><Count value={value} suffix={suffix} /></div>
    <div className="meter-track"><span style={{ '--v': (value ?? 0) / 100 }} /></div>
    {hint && <small>{hint}</small>}
  </div>
}

// The API matches skills in lowercase; show them the way people write them.
const SPELLING = { sql: 'SQL', mysql: 'MySQL', postgresql: 'PostgreSQL', nosql: 'NoSQL', aws: 'AWS', gcp: 'GCP', api: 'API', 'rest api': 'REST API', html: 'HTML', css: 'CSS', etl: 'ETL', oop: 'OOP', 'power bi': 'Power BI', javascript: 'JavaScript', typescript: 'TypeScript', github: 'GitHub', mongodb: 'MongoDB', tensorflow: 'TensorFlow', pytorch: 'PyTorch', 'ci/cd': 'CI/CD', 'node.js': 'Node.js', numpy: 'NumPy' }
export const skillName = (skill) => SPELLING[skill.toLowerCase()] || (skill === skill.toLowerCase() ? skill[0].toUpperCase() + skill.slice(1) : skill)

export function Tags({ items, kind, empty }) {
  if (!items?.length) return <p className="quiet">{empty}</p>
  return <ul className="tags">{items.map((item) => <li key={item} className={kind}>{skillName(item)}</li>)}</ul>
}

export function Continue({ to, children }) {
  const go = useGo()
  const [busy, setBusy] = useState(false)
  return <button className="primary" disabled={busy} onClick={() => { setBusy(true); go(to) }}>{children}</button>
}

export function PageHead({ title, children }) {
  return <header className="page-head"><h1>{title}</h1>{children && <p>{children}</p>}</header>
}
