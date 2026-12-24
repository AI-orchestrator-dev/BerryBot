import { useEffect, useRef, useState } from 'react'

export const clockText = (seconds) => {
  const whole = Math.max(0, Math.ceil(seconds))
  const minutes = Math.floor(whole / 60)
  return `${minutes >= 60 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}` : minutes}:${String(whole % 60).padStart(2, '0')}`
}

// Counts down to a moment on the computer's clock, so a sleeping tab or laptop
// does not gain time. `left` is what the server said; null means no limit.
export function useCountdown(left, onEnd) {
  const [seconds, setSeconds] = useState(left)
  const end = useRef(onEnd)
  useEffect(() => { end.current = onEnd })
  useEffect(() => {
    if (left == null) return undefined
    const deadline = Date.now() + left * 1000
    let timer
    const tick = () => {
      const now = Math.max(0, (deadline - Date.now()) / 1000)
      setSeconds(now)
      if (now > 0) return
      clearInterval(timer)
      end.current?.()
    }
    timer = setInterval(tick, 250)
    tick()
    return () => clearInterval(timer)
  }, [left])
  return left == null ? null : seconds
}

const RING = 2 * Math.PI * 9
const CALLS = [600, 300, 60, 10]

// Red for the last tenth, amber for the last quarter. Screen readers hear a few
// marks instead of every second.
export default function Timer({ seconds, total, label = 'Time left', className = '' }) {
  if (seconds == null) return null
  const mark = CALLS.findLast((value) => value < total && seconds <= value && seconds > 0)
  const call = !mark ? '' : mark >= 60 ? `${mark / 60} minute${mark > 60 ? 's' : ''} left` : `${mark} seconds left`
  const share = Math.min(1, seconds / total)
  const tone = share <= 0.1 ? 'last' : share <= 0.25 ? 'soon' : ''
  return <span className={`timer ${tone} ${className}`}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><circle className="timer-left" cx="12" cy="12" r="9" strokeDasharray={RING} strokeDashoffset={RING * (1 - share)} /></svg>
    <span role="timer" aria-label={label}>{clockText(seconds)}</span>
    <span className="sr-only" aria-live="assertive">{call}</span>
  </span>
}
