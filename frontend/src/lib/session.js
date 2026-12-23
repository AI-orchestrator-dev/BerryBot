import { useCamera } from './camera'
import { LEAVES_KEY } from './leaves'

export function firstName() {
  try {
    return JSON.parse(localStorage.getItem('verity_user')).name.trim().split(/\s+/)[0]
  } catch {
    return ''
  }
}

export function useSignOut() {
  const { stopCamera } = useCamera()
  return () => {
    stopCamera()
    for (const key of Object.keys(localStorage)) if (!key.startsWith(LEAVES_KEY)) localStorage.removeItem(key)
    window.location.href = '/login'
  }
}
