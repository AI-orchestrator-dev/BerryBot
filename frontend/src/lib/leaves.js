import api from '../api'

// Every time the candidate leaves the exam, until the server has it. They are
// kept in this browser, so a slow connection, a reload or signing out loses none.

export const LEAVES_KEY = 'verity_leaves_'
const LONGEST_WAIT = 15000

function key() {
  try {
    return LEAVES_KEY + JSON.parse(localStorage.getItem('verity_user')).id
  } catch {
    return LEAVES_KEY
  }
}

export function unsentLeaves() {
  try {
    return JSON.parse(localStorage.getItem(key())) || []
  } catch {
    return []
  }
}

function keep(leaves) {
  if (leaves.length) localStorage.setItem(key(), JSON.stringify(leaves))
  else localStorage.removeItem(key())
}

export function addLeave(reason, stage, exam) {
  // The id lets the server count a leave once, however often it is sent.
  keep([...unsentLeaves(), { id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`, at: Date.now(), reason, stage, exam }])
}

let sending = null
export function sendLeaves(onSent) {
  sending ??= (async () => {
    let wait = 1500
    for (;;) {
      const [leave] = unsentLeaves()
      if (!leave) return
      const { at, ...rest } = leave
      try {
        const { data } = await api.post('/proctor/leave', { ...rest, seconds_ago: (Date.now() - at) / 1000 }, { timeout: 30000 })
        keep(unsentLeaves().filter(({ id }) => id !== leave.id))
        onSent(data)
        wait = 1500
      } catch {
        await new Promise((resolve) => { setTimeout(resolve, wait) })
        wait = Math.min(wait * 1.6, LONGEST_WAIT)
      }
    }
  })().finally(() => { sending = null })
  return sending
}
