import { useCallback, useEffect, useState } from 'react'
import api from '../api'

// Minutes ahead of UTC, so the server knows when this person's day starts.
export const dayOffset = () => -new Date().getTimezoneOffset()

export function useOverview() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const reply = await api.get('/practice/overview', { params: { offset: dayOffset() } })
      setData(reply.data)
      setError('')
      return reply.data
    } catch (err) {
      setError(err.response?.data?.error || 'Your practice could not be loaded. Wait a minute, then try again.')
      return null
    }
  }, [])
  // Loads once on mount; state is only set after the request returns.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { load() }, [load])
  return { data, error, load }
}

export const problemOf = (err, fallback) => err.response?.data?.error || fallback
export const shortDate = (iso) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' })
export const EXAM_STATUS = { finished: 'Finished', ended: 'Ended by tab switches', stopped: 'Stopped early', open: 'In progress' }

export async function downloadReport(number) {
  const response = await api.get('/report/final/pdf', { responseType: 'blob', params: number ? { exam: number } : {} })
  save(response.data, 'verity-final-report.pdf')
}

function save(blob, name) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

// A calendar file that repeats every day at the chosen time, on the person's own clock.
export function downloadReminder(time) {
  const [hours, minutes] = time.split(':').map(Number)
  const first = new Date()
  first.setHours(hours, minutes, 0, 0)
  if (first < new Date()) first.setDate(first.getDate() + 1)
  const two = (value) => String(value).padStart(2, '0')
  const start = `${first.getFullYear()}${two(first.getMonth() + 1)}${two(first.getDate())}T${two(hours)}${two(minutes)}00`
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '')
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VERITY//Daily practice//EN', 'BEGIN:VEVENT',
    `UID:verity-daily-${Date.now()}@verity`, `DTSTAMP:${stamp}`, `DTSTART:${start}`, 'DURATION:PT10M', 'RRULE:FREQ=DAILY',
    'SUMMARY:VERITY daily practice', `DESCRIPTION:Ten minutes: ${window.location.origin}/practice`, `URL:${window.location.origin}/practice`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:VERITY daily practice', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR',
  ]
  save(new Blob([`${lines.join('\r\n')}\r\n`], { type: 'text/calendar' }), 'verity-daily-practice.ics')
}

export const SCORE_NAMES = {
  resume_ats: 'Resume readability', role_match: 'Role match', aptitude: 'Aptitude',
  coding: 'Coding', technical_interview: 'Technical interview', hr_interview: 'HR interview', communication: 'Communication',
}
