import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildTimeline } from './visemes'

const VOICE_HINTS = {
  female: /\b(female|aria|jenny|ava|samantha|zira|susan|neerja|heera|karen|moira|tessa|libby|sonia)\b|google us english/i,
  male: /\b(male|guy|david|mark|daniel|alex|prabhat|ravi|ryan|christopher|george|fred)\b/i,
}

function pickVoice(who) {
  const voices = window.speechSynthesis?.getVoices().filter((voice) => voice.lang?.startsWith('en')) || []
  const matches = voices.filter((voice) => VOICE_HINTS[who].test(voice.name))
  // "Natural"/"Online" voices sound far better where the browser offers them.
  return matches.find((voice) => /natural|online|premium|enhanced/i.test(voice.name)) || matches[0] || null
}

// Speaks a line and exposes a clock the 3D interviewer's lips and the captions
// both follow. With sound off, or no voice installed, it runs silently at the
// same pace, so captions and lip movement still work.
class SpeechPlayer {
  constructor() {
    this.token = 0
    this.timeline = null
    this.startedAt = 0
    this.offset = 0
    this.timers = []
    this.active = false
  }

  position = () => (this.active ? (performance.now() - this.startedAt) / 1000 + this.offset : -1)

  begin(timeline) {
    this.timeline = timeline
    this.startedAt = performance.now()
    this.offset = 0
    this.active = true
  }

  quiet(timeline, onEnd) {
    this.clearTimers()
    const token = this.token
    this.begin(timeline)
    this.timers.push(setTimeout(() => {
      if (token !== this.token) return
      this.active = false
      onEnd?.()
    }, timeline.duration * 1000 + 250))
  }

  speak(text, { who, muted, onEnd }) {
    this.stop()
    const token = this.token
    const timeline = buildTimeline(text)
    let finished = false
    const finish = () => {
      if (finished || token !== this.token) return
      finished = true
      this.active = false
      this.clearTimers()
      onEnd?.()
    }
    const runSilently = () => this.quiet(timeline, onEnd)
    const synth = window.speechSynthesis
    if (muted || !synth || !synth.getVoices().length) {
      runSilently()
      return
    }
    // One utterance per sentence: Chrome's online voices go silent after about
    // fifteen seconds, and each new sentence puts the lips back in step.
    const voice = pickVoice(who)
    const parts = [...text.matchAll(/[^.!?]+[.!?]*["')]*\s*/g)].map((match) => ({ text: match[0], at: match.index }))
    let started = false
    const syncTo = (index) => {
      const word = timeline.words.find((item) => item.end > index)
      if (word) this.offset += word.start - this.position()
    }
    this.utterances = parts.map((part, index) => { // kept, or Chrome drops their events
      const utterance = new SpeechSynthesisUtterance(part.text)
      if (voice) utterance.voice = voice
      utterance.lang = voice?.lang || 'en-US'
      utterance.rate = 0.97
      utterance.pitch = who === 'male' && !voice ? 0.8 : 1
      utterance.onstart = () => {
        if (token !== this.token) return
        if (!started) {
          started = true
          this.begin(timeline)
          this.timers.push(setTimeout(finish, timeline.duration * 2200 + 6000))
        }
        syncTo(part.at)
      }
      utterance.onboundary = (event) => {
        if (token !== this.token || !this.active || (event.name && event.name !== 'word')) return
        syncTo(part.at + event.charIndex)
      }
      const next = () => {
        if (token !== this.token) return
        if (!started) runSilently()
        else if (index === parts.length - 1) finish()
      }
      utterance.onend = next
      utterance.onerror = next
      return utterance
    })
    this.utterances.forEach((utterance) => synth.speak(utterance))
    this.timers.push(setTimeout(() => {
      if (started || token !== this.token) return
      started = true
      this.utterances = []
      this.token += 1 // events from the voice that never started no longer count
      this.quiet(timeline, onEnd)
      synth.cancel()
    }, 2500))
  }

  clearTimers() {
    this.timers.forEach(clearTimeout)
    this.timers = []
  }

  stop() {
    this.token += 1
    this.clearTimers()
    this.active = false
    window.speechSynthesis?.cancel()
  }
}

export function useSpeechPlayer() {
  const player = useMemo(() => new SpeechPlayer(), [])
  useEffect(() => {
    window.speechSynthesis?.getVoices() // starts loading the voice list
    return () => player.stop()
  }, [player])
  return player
}

const PAUSE = 2.5 // seconds of silence that count as a long pause

// Writes down what the candidate says until stop() is called. Browsers end
// recognition by themselves after a while, so it is started again quietly.
export function useDictation() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
  const [listening, setListening] = useState(false)
  const [heard, setHeard] = useState({ final: '', interim: '' })
  const [failed, setFailed] = useState('')
  const recognition = useRef(null)
  const wanted = useRef(false)
  const timing = useRef({ first: 0, last: 0, pauses: 0 })

  const listen = useCallback(function listen() {
    const session = new Recognition()
    session.lang = navigator.language?.startsWith('en') ? navigator.language : 'en-US'
    session.continuous = true
    session.interimResults = true
    session.onresult = (event) => {
      const now = Date.now() / 1000
      const clock = timing.current
      clock.first ||= now - 0.6
      if (clock.last && now - clock.last > PAUSE) clock.pauses += 1
      clock.last = now
      let final = ''
      let interim = ''
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const text = event.results[i][0].transcript
        if (event.results[i].isFinal) final += ` ${text}`
        else interim += text
      }
      setHeard((now_) => ({ final: `${now_.final} ${final}`.replace(/\s+/g, ' ').trim(), interim: interim.trim() }))
    }
    session.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return
      wanted.current = false
      setFailed(event.error === 'not-allowed' || event.error === 'audio-capture'
        ? 'Your microphone is blocked or missing, so please type your answer.'
        : 'This browser could not turn your speech into text, so please type your answer.')
    }
    session.onend = () => {
      if (recognition.current !== session) return
      recognition.current = null
      if (wanted.current) setTimeout(() => { if (wanted.current && !recognition.current) listen() }, 150)
      else setListening(false)
    }
    recognition.current = session
    try { session.start() } catch { recognition.current = null }
  }, [Recognition])

  // Words the browser finishes after stop() are dropped, never carried over.
  const stop = useCallback(() => {
    wanted.current = false
    const session = recognition.current
    recognition.current = null
    if (session) {
      session.onresult = null
      session.abort()
    }
    setListening(false)
  }, [])
  const clear = useCallback(() => {
    timing.current = { first: 0, last: 0, pauses: 0 }
    setHeard({ final: '', interim: '' })
  }, [])
  const start = useCallback(() => {
    if (!Recognition || wanted.current) return
    wanted.current = true
    setListening(true)
    listen()
  }, [Recognition, listen])
  const measure = useCallback(() => {
    const { first, last, pauses } = timing.current
    return { spoken: Boolean(first), seconds: first ? Math.max(1, Math.round((last - first) * 10) / 10) : null, long_pauses: pauses }
  }, [])

  useEffect(() => stop, [stop])
  return { supported: Boolean(Recognition) && !failed, listening, failed, text: `${heard.final} ${heard.interim}`.trim(), start, stop, clear, measure, timing }
}
