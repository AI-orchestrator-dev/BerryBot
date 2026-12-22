import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api, { STAGE_ROUTES, wakeServer } from '../api'
import { ErrorNote } from '../components/ui'
import RoomStage from '../three/RoomStage'

export default function Auth() {
  const [mode, setMode] = useState('login')
  const [showPassword, setShowPassword] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState(() => sessionStorage.getItem('verity_notice') || '')
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const botState = useRef('idle')
  const navigate = useNavigate()
  const isLogin = mode === 'login'
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value })

  useEffect(() => { sessionStorage.removeItem('verity_notice') }, [])
  useEffect(() => { wakeServer().then(setReady) }, [])
  useEffect(() => { botState.current = busy ? 'thinking' : 'idle' }, [busy])

  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      setReady(await wakeServer())
      const { data } = await api.post(isLogin ? '/auth/login' : '/auth/register', isLogin ? { email: form.email, password: form.password } : form)
      localStorage.setItem('verity_token', data.access_token)
      localStorage.setItem('verity_user', JSON.stringify(data.user))
      const { data: workflow } = await api.get('/workflow')
      navigate(STAGE_ROUTES[workflow.current] || '/resume')
    } catch (err) {
      setError(err.response?.data?.error || 'The VERITY server is not responding. Wait a minute, then try again.')
      setBusy(false)
    }
  }

  return <main className="welcome">
    <RoomStage who="female" stateRef={botState} shot="welcome" trackPointer />
    <div className="welcome-copy">
      <div className="wordmark">Verity</div>
      <h1>Practise the whole hiring process before it counts</h1>
      <p>Resume check, aptitude, coding and a face-to-face interview with Ava or Noah. You leave with a report on what to improve.</p>
    </div>
    <section className="welcome-form" aria-label={isLogin ? 'Sign in' : 'Create account'}>
      <div className="switch" role="group" aria-label="Choose sign in or create account">
        <button type="button" aria-pressed={isLogin} onClick={() => { setMode('login'); setError('') }}>Sign in</button>
        <button type="button" aria-pressed={!isLogin} onClick={() => { setMode('register'); setError('') }}>Create account</button>
      </div>
      <form onSubmit={submit}>
        {!isLogin && <label>Full name<input autoComplete="name" value={form.name} onChange={set('name')} required /></label>}
        <label>Email address<input type="email" autoComplete="email" value={form.email} onChange={set('email')} required /></label>
        <label>Password
          <span className="password">
            <input type={showPassword ? 'text' : 'password'} autoComplete={isLogin ? 'current-password' : 'new-password'} value={form.password} onChange={set('password')} required />
            <button type="button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Hide' : 'Show'}</button>
          </span>
        </label>
        <ErrorNote>{error}</ErrorNote>
        <button className="primary wide" disabled={busy}>{busy ? (ready ? 'One moment…' : 'Starting the server, about a minute…') : isLogin ? 'Sign in' : 'Create account'}</button>
      </form>
    </section>
  </main>
}
