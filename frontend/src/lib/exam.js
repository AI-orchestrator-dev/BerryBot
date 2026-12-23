import { createContext, useContext, useEffect } from 'react'

export const ExamContext = createContext(null)
export const useExam = () => useContext(ExamContext)

const page = document.documentElement
export const canFullScreen = Boolean(document.fullscreenEnabled && page.requestFullscreen)
// Must be called straight from a click, or the browser refuses.
export const enterFullScreen = () => (canFullScreen && !document.fullscreenElement ? page.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}) : Promise.resolve())
export const leaveFullScreen = () => (document.fullscreenElement ? document.exitFullscreen().catch(() => {}) : Promise.resolve())

// Marks a round as running, so eye tracking counts towards it.
export function useExamRound(stage, running) {
  const { beginRound } = useExam()
  useEffect(() => (running ? beginRound(stage) : undefined), [beginRound, stage, running])
}
