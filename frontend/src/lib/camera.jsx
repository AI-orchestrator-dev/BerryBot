import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

const CameraContext = createContext(null)
export const useCamera = () => useContext(CameraContext)

const isLive = (stream) => Boolean(stream?.getVideoTracks().some((track) => track.readyState === 'live'))

function explain(error) {
  if (error.name === 'NotAllowedError') return 'Camera access is blocked. Allow it in your browser, then try again.'
  if (error.name === 'NotFoundError') return 'No camera was found. Connect one, then try again.'
  return `The camera could not start: ${error.message}`
}

export function CameraProvider({ children }) {
  const [stream, setStream] = useState(null)
  const [cameraError, setCameraError] = useState('')
  const streamRef = useRef(null)
  // True while the browser asks for permission, which takes the focus away.
  const asking = useRef(false)

  // audio: also ask for the microphone now, so no prompt interrupts later.
  const startCamera = useCallback(async ({ audio = false } = {}) => {
    if (isLive(streamRef.current)) return streamRef.current
    const fail = (message) => {
      setCameraError(message)
      throw new Error(message)
    }
    if (!navigator.mediaDevices?.getUserMedia) return fail('Camera access needs a supported browser on localhost or HTTPS.')
    setCameraError('')
    let next
    const video = { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } }
    asking.current = true
    try {
      next = await navigator.mediaDevices.getUserMedia({ video, audio })
        .catch((error) => {
          if (!audio) throw error
          return navigator.mediaDevices.getUserMedia({ video, audio: false }) // no microphone: answers are typed
        })
      next.getAudioTracks().forEach((track) => { track.stop(); next.removeTrack(track) })
    } catch (error) {
      return fail(explain(error))
    } finally {
      asking.current = false
    }
    if (!isLive(next)) {
      next.getTracks().forEach((track) => track.stop())
      return fail('The camera did not provide a live picture.')
    }
    streamRef.current = next
    setStream(next)
    next.getVideoTracks().forEach((track) => {
      track.onended = () => {
        streamRef.current = null
        setStream(null)
        setCameraError('Camera disconnected. Reconnect it to continue.')
      }
    })
    return next
  }, [])

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setStream(null)
    setCameraError('')
  }, [])

  useEffect(() => () => streamRef.current?.getTracks().forEach((track) => track.stop()), [])

  return <CameraContext.Provider value={{ stream, cameraError, cameraReady: isLive(stream), asking, startCamera, stopCamera }}>{children}</CameraContext.Provider>
}
