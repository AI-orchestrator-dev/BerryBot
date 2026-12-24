import { lazy, Suspense, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { motion } from 'motion/react'
import { STAGE_ROUTES } from '../api'
import { hasWebGL, useCalm } from '../lib/env'
import { useExam } from '../lib/exam'
import { useSignOut } from '../lib/session'
import { STAGES, stageName, statusOf, useGo, useWorkflow } from '../lib/workflow'
import { Continue, Icon, PageHead } from './ui'

const Core = lazy(() => import('../three/Core'))
const TONES = { completed: 'done', active: 'active', locked: 'locked' }

const PLACES = [['/', 'Today', 'home'], ['/practice', 'Daily practice', 'bolt'], ['/progress', 'Progress', 'chart']]

function Rail() {
  const { progress } = useWorkflow()
  const signOut = useSignOut()
  const calm = useCalm()
  const { inRound } = useExam()
  const plates = STAGES.map(([key]) => ({ key, tone: TONES[statusOf(progress, key)] }))
  const done = progress?.completed.length || 0
  return <aside className="rail">
    <div className="wordmark">Verity</div>
    {!inRound && <nav className="places" aria-label="Main"><ul>{PLACES.map(([to, label, icon]) => <li key={to}><NavLink to={to} end={to === '/'}><Icon name={icon} />{label}</NavLink></li>)}</ul></nav>}
    <div className="rail-core">
      {hasWebGL() && progress && <Suspense fallback={null}><Core plates={plates} calm={calm} label={`${done} of ${STAGES.length} stages complete`} /></Suspense>}
    </div>
    <p className="rail-count">Exam {progress?.exam.number || 1}: {done} of {STAGES.length} stages complete</p>
    <nav className="stages" aria-label="Exam stages">
      <ol>{STAGES.map(([key, label]) => {
        const status = statusOf(progress, key)
        const inside = <><span className="stage-dot">{status === 'completed' && <Icon name="check" />}</span>{label}</>
        return <li key={key} className={status}>
          {status === 'locked' ? <span className="stage-link" aria-disabled="true">{inside}</span> : <NavLink className="stage-link" to={STAGE_ROUTES[key]}>{inside}</NavLink>}
        </li>
      })}</ol>
    </nav>
    <button className="rail-out" onClick={signOut}><Icon name="leave" />Sign out</button>
  </aside>
}

export default function Shell({ children }) {
  const { progress, error, refresh } = useWorkflow()
  const { pathname } = useLocation()
  const calm = useCalm()
  return <div className="shell">
    <Rail />
    <main className="page">
      {error && !progress && <div className="sheet notice"><h2>VERITY is not responding</h2><p>{error}</p><button className="primary" onClick={refresh}>Try again</button></div>}
      {progress && <motion.div key={pathname} initial={calm ? false : { opacity: 0, rotateX: 5, y: 18 }} animate={{ opacity: 1, rotateX: 0, y: 0 }} transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }} style={{ transformPerspective: 1400, transformOrigin: '50% 0%' }}>
        {children || <Outlet />}
      </motion.div>}
    </main>
  </div>
}

// Decides what a page shows based on the stage's status when it was opened.
// A stage finished while the page is open keeps showing its own results.
export function StageGate({ stage, title, repeatable = false, bare = false, children }) {
  const { progress } = useWorkflow()
  const go = useGo()
  const [entry] = useState(() => statusOf(progress, stage))
  if (entry === 'active' || (entry === 'completed' && repeatable)) return children
  const body = entry === 'completed'
    ? <><h2>You have finished this stage</h2><p>{stageName(stage)} can be taken once in each exam. Your result is saved and counts towards your final report.</p><Continue>Go to {stageName(progress.current).toLowerCase()}</Continue></>
    : <><span className="notice-icon"><Icon name="lock" /></span><h2>{stageName(stage)} is locked</h2><p>Finish {stageName(progress.current).toLowerCase()} first. Each stage uses what the one before it found.</p><button className="primary" onClick={() => go()}>Go to {stageName(progress.current).toLowerCase()}</button></>
  return <>{!bare && <PageHead title={title} />}<section className="sheet notice">{body}</section></>
}
