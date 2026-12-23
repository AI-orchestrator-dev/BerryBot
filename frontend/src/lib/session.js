import { useCamera } from './camera'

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
    localStorage.clear()
    window.location.href = '/login'
  }
}
