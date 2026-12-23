import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api, { STAGE_ROUTES } from '../api'

export const STAGES = [
  ['resume_upload', 'Resume'],
  ['aptitude', 'Aptitude'],
  ['coding', 'Coding'],
  ['ai_interview', 'Interview'],
  ['behaviour_analysis', 'Behaviour'],
  ['rejection_analysis', 'Rejection risks'],
  ['learning_roadmap', 'Learning roadmap'],
  ['final_dashboard', 'Final report'],
]
export const stageName = (key) => STAGES.find(([stage]) => stage === key)?.[1] || ''

const WorkflowContext = createContext(null)
export const useWorkflow = () => useContext(WorkflowContext)

export function WorkflowProvider({ children }) {
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    try {
      const { data } = await api.get('/workflow')
      // Never run an exam against a server that does not supervise it.
      if (!data.exam) throw new Error('This server has no exam rules.')
      setProgress(data)
      setError('')
      return data
    } catch {
      setError('Your progress could not be loaded. Wait a minute, then try again.')
      return null
    }
  }, [])
  // Loads once on mount; state is only set after the request returns.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { refresh() }, [refresh])
  const value = useMemo(() => ({ progress, error, refresh, apply: setProgress }), [progress, error, refresh])
  return <WorkflowContext.Provider value={value}>{children}</WorkflowContext.Provider>
}

export const statusOf = (progress, stage) => progress?.stages.find((item) => item.key === stage)?.status || 'locked'

// Moves on only after progress is fresh, so the next page opens unlocked.
export function useGo() {
  const navigate = useNavigate()
  const { refresh } = useWorkflow()
  return useCallback(async (path) => {
    const data = await refresh()
    navigate(path || STAGE_ROUTES[data?.current] || '/final')
  }, [navigate, refresh])
}
