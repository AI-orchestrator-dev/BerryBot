import axios from 'axios'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('verity_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

// An expired or invalid login used to leave pages failing silently. Send the
// candidate back to sign in, and say why; their progress is kept on the server.
api.interceptors.response.use((response) => {
  // Lets the progress sidebar refresh after any saved step.
  if ((response.config?.method || 'get') !== 'get' && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('verity:progress'))
  }
  return response
}, (error) => {
  const url = error.config?.url || ''
  const status = error.response?.status
  const tokenProblem = status === 401 || (status === 422 && error.response?.data?.msg)
  if (tokenProblem && !url.startsWith('/auth/') && localStorage.getItem('verity_token')) {
    localStorage.removeItem('verity_token')
    localStorage.removeItem('verity_user')
    sessionStorage.setItem('verity_notice', 'Your session ended. Sign in again to continue where you left off.')
    if (window.location.pathname !== '/login') window.location.assign('/login')
  }
  return Promise.reject(error)
})

export default api
