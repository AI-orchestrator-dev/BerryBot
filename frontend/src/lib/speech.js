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

  begin(text, duration) {
    this.timeline = text
    this.startedAt = performance.now()
    this.offset = 0
    this.active = true
    this.duration = duration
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
    const runSilently = () => {
      this.begin(timeline)
      this.timers.push(setTimeout(finish, timeline.duration * 1000 + 250))
    }
    const synth = window.speechSynthesis
    if (muted || !synth || !synth.getVoices().length) {
      runSilently()
      return
    }
    const utterance = new SpeechSynthesisUtterance(text)
    const voice = pickVoice(who)
    if (voice) utterance.voice = voice
    utterance.lang = voice?.lang || 'en-US'
    utterance.pitch = who === 'male' && !voice ? 0.8 : 1
    let started = false
    utterance.onstart = () => {
      if (token !== this.token || started) return
      started = true
      this.begin(timeline)
      this.timers.push(setTimeout(finish, timeline.duration * 2200 + 4000))
    }
    utterance.onboundary = (event) => {
      if (token !== this.token || !this.active || (event.name && event.name !== 'word')) return
      const word = timeline.words.find((item) => item.end > event.charIndex)
      if (word) this.offset += word.start - this.position()
    }
    utterance.onend = finish
    utterance.onerror = () => {
      if (started) finish()
      else if (token === this.token) runSilently()
    }
    this.utterance = utterance // Chrome drops events if this is garbage collected
    synth.speak(utterance)
    this.timers.push(setTimeout(() => {
      if (started || token !== this.token) return
      started = true
      utterance.onstart = utterance.onend = utterance.onerror = utterance.onboundary = null
      synth.cancel()
      runSilently()
    }, 1800))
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

export function useDictation(onText) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [error, setError] = useState('')
  const recognition = useRef(null)
  const startedAt = useRef(0)
  const seconds = useRef(0)
  const handler = useRef(onText)
  useEffect(() => { handler.current = onText }, [onText])

  // discard: ignore words the browser finishes after an answer was sent.
  const stop = useCallback(({ discard = false } = {}) => {
    if (!recognition.current) return
    if (discard) recognition.current.onresult = null
    recognition.current.stop()
  }, [])
  const start = useCallback(() => {
    if (!Recognition || recognition.current) return
    const session = new Recognition()
    session.lang = navigator.language?.startsWith('en') ? navigator.language : 'en-US'
    session.continuous = true
    session.interimResults = true
    session.onresult = (event) => {
      let pending = ''
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const text = event.results[i][0].transcript
        if (event.results[i].isFinal) handler.current(text.trim())
        else pending += text
      }
      setInterim(pending)
    }
    session.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return
      setError(event.error === 'not-allowed'
        ? 'Microphone access is blocked. Allow it in your browser, or type your answer.'
        : `Speech recognition stopped (${event.error}). Try again, or type your answer.`)
    }
    session.onend = () => {
      if (startedAt.current) seconds.current += (Date.now() - startedAt.current) / 1000
      startedAt.current = 0
      recognition.current = null
      setListening(false)
      setInterim('')
    }
    setError('')
    recognition.current = session
    startedAt.current = Date.now()
    session.start()
    setListening(true)
  }, [Recognition])

  useEffect(() => () => {
    if (!recognition.current) return
    recognition.current.onresult = null
    recognition.current.stop()
  }, [])
  return { supported: Boolean(Recognition), listening, interim, error, start, stop, seconds }
}
