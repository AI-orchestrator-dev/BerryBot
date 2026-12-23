import { useEffect, useRef } from 'react'
import { useCamera } from '../lib/camera'
import { useExam } from '../lib/exam'

const LOOK = { on_screen: 'Eyes on screen', away: 'Looking away', no_face: 'No face' }

export default function CameraPreview({ className = '' }) {
  const { stream, cameraReady } = useCamera()
  const { eyes, draw } = useExam()
  const video = useRef(null)
  const crowd = eyes.look === 'extra_face'
  const ready = eyes.status === 'ready' || crowd
  const warn = ready && eyes.look !== 'on_screen'
  useEffect(() => {
    if (video.current) video.current.srcObject = stream || null
  }, [stream, cameraReady])
  return <div className={`camera ${className}`}>
    {cameraReady
      ? <video ref={video} autoPlay muted playsInline aria-label="Your camera" />
      : <span className="camera-off">Camera off</span>}
    {cameraReady && <canvas ref={draw} aria-hidden="true" />}
    {cameraReady && <span className={`camera-live ${ready ? (crowd ? 'crowd' : warn ? 'warn' : 'good') : ''}`}>{crowd ? `${eyes.faces} faces` : ready ? LOOK[eyes.look] : 'Live'}</span>}
  </div>
}
