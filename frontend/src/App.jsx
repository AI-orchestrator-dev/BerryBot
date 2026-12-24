import { lazy, Suspense, useState } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { MotionConfig } from 'motion/react'
import { ExamEnded } from './components/Exam'
import ExamProvider from './components/ExamProvider'
import Shell, { StageGate } from './components/Shell'
import { CameraProvider } from './lib/camera'
import { useExam } from './lib/exam'
import { statusOf, useWorkflow, WorkflowProvider } from './lib/workflow'
import { STAGE_ROUTES } from './api'
import Aptitude from './pages/Aptitude'
import Coding from './pages/Coding'
import Dashboard from './pages/Dashboard'
import ExamReport from './pages/ExamReport'
import NewExam from './pages/NewExam'
import Progress from './pages/Progress'
import { Behaviour, Final, Rejection, Roadmap } from './pages/Reports'
import Resume from './pages/Resume'

// These two carry the 3D room, so they load only when opened.
const Auth = lazy(() => import('./pages/Auth'))
const Daily = lazy(() => import('./pages/Daily'))
const Interview = lazy(() => import('./pages/Interview'))

const signedIn = () => Boolean(localStorage.getItem('verity_token'))

function Private() {
  return signedIn() ? <WorkflowProvider><ExamProvider><Pages /></ExamProvider></WorkflowProvider> : <Navigate to="/login" replace />
}

// An exam that has ended closes its own pages only.
function Pages() {
  const { ended } = useExam()
  const { pathname } = useLocation()
  return ended && Object.values(STAGE_ROUTES).includes(pathname) ? <ExamEnded /> : <Outlet />
}

// The live interview fills the screen. Its locked and finished notices use the
// normal layout, so the stage list stays within reach.
function InterviewRoute() {
  const { progress, error } = useWorkflow()
  if (!progress) return error ? <Shell /> : <div className="loading" />
  return <InterviewEntry />
}

function InterviewEntry() {
  const { progress } = useWorkflow()
  const [open] = useState(() => statusOf(progress, 'ai_interview') === 'active')
  if (open) return <Interview />
  return <Shell><StageGate stage="ai_interview" title="Interview" /></Shell>
}

export default function App() {
  return <MotionConfig reducedMotion="user"><CameraProvider><BrowserRouter><Suspense fallback={<div className="loading" />}><Routes>
    <Route path="/login" element={signedIn() ? <Navigate to="/" replace /> : <Auth />} />
    <Route element={<Private />}>
      <Route path="/interview" element={<InterviewRoute />} />
      <Route element={<Shell />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/practice" element={<Daily />} />
        <Route path="/progress" element={<Progress />} />
        <Route path="/progress/:number" element={<ExamReport />} />
        <Route path="/new" element={<NewExam />} />
        <Route path="/resume" element={<Resume />} />
        <Route path="/github" element={<Navigate to="/aptitude" replace />} />
        <Route path="/aptitude" element={<Aptitude />} />
        <Route path="/coding" element={<Coding />} />
        <Route path="/behaviour" element={<Behaviour />} />
        <Route path="/rejection" element={<Rejection />} />
        <Route path="/roadmap" element={<Roadmap />} />
        <Route path="/final" element={<Final />} />
      </Route>
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></Suspense></BrowserRouter></CameraProvider></MotionConfig>
}
