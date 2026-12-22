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

  const startCamera = useCallback(async () => {
    if (isLive(streamRef.current)) return streamRef.current
    const fail = (message) => {
      setCameraError(message)
      throw new Error(message)
    }
    if (!navigator.mediaDevices?.getUserMedia) return fail('Camera access needs a supported browser on localhost or HTTPS.')
    setCameraError('')
    let next
    try {
      next = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
    } catch (error) {
      return fail(explain(error))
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

  return <CameraContext.Provider value={{ stream, cameraError, cameraReady: isLive(stream), startCamera, stopCamera }}>{children}</CameraContext.Provider>
}

export function CameraPreview({ className = '' }) {
  const { stream, cameraReady } = useCamera()
  const video = useRef(null)
  useEffect(() => {
    if (video.current) video.current.srcObject = stream || null
  }, [stream, cameraReady])
  return <div className={`camera ${className}`}>
    {cameraReady
      ? <video ref={video} autoPlay muted playsInline aria-label="Your camera" />
      : <span className="camera-off">Camera off</span>}
    {cameraReady && <span className="camera-live">Live</span>}
  </div>
}
