import axios from 'axios'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('verity_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

// An expired or invalid token used to leave every page stuck on errors.
// Clear the session and send the user back to sign in instead.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const isAuthCall = error.config?.url?.startsWith('/auth/')
    if ((error.response?.status === 401 || (error.response?.status === 422 && error.response.data?.msg)) && !isAuthCall && localStorage.getItem('verity_token')) {
      localStorage.removeItem('verity_token')
      localStorage.removeItem('verity_user')
      sessionStorage.setItem('verity_notice', 'Your session ended. Sign in again to continue where you left off.')
      window.location.href = '/login'
    }
    return Promise.reject(error)
  },
)

// The server sleeps when nobody has used it for a while and takes about a
// minute to start. This waits for it, checking every few seconds.
let awake = null
export function wakeServer() {
  awake ??= (async () => {
    const deadline = Date.now() + 120000
    for (;;) {
      try {
        const { data } = await api.get('/health', { timeout: 20000 })
        if (data?.status === 'ok') return true
      } catch { /* still starting */ }
      if (Date.now() > deadline) {
        awake = null
        return false
      }
      await new Promise((resolve) => { setTimeout(resolve, 3000) })
    }
  })()
  return awake
}

export const STAGE_ROUTES = {
  resume_upload: '/resume',
  aptitude: '/aptitude',
  coding: '/coding',
  ai_interview: '/interview',
  behaviour_analysis: '/behaviour',
  rejection_analysis: '/rejection',
  learning_roadmap: '/roadmap',
  final_dashboard: '/final',
}

export default api
