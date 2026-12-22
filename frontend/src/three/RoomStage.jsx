import { Component, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { hasWebGL, useCalm } from '../lib/env'
import Room from './Room'

class Boundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? null : this.props.children }
}

// Lowers the resolution on slower laptops instead of dropping frames.
function Governor() {
  const setDpr = useThree((state) => state.setDpr)
  const sample = useRef({ time: 0, frames: 0, level: 0 })
  useFrame((_, delta) => {
    const s = sample.current
    if (delta > 0.5 || s.level > 2) return
    s.time += delta
    s.frames += 1
    if (s.time < 2) return
    const fps = s.frames / s.time
    if (fps < 36) {
      s.level += 1
      setDpr([1, 0.75, 0.6][s.level - 1])
    }
    s.time = 0
    s.frames = 0
  })
  return null
}

function Ready({ onReady }) {
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(onReady))
    return () => cancelAnimationFrame(id)
  }, [onReady])
  return null
}

export default function RoomStage({ who, ...props }) {
  const [ready, setReady] = useState(false)
  const reducedMotion = useCalm()
  const [show3d] = useState(hasWebGL)
  const markReady = useCallback(() => setReady(true), [])
  const name = who === 'male' ? 'noah' : 'ava'
  return <div className="room-stage">
    <img className={`room-poster ${show3d ? 'loading-3d' : ''} ${ready ? 'gone' : ''}`} src={`/room-${name}.webp`} alt={`${name === 'ava' ? 'Ava' : 'Noah'}, your interviewer, seated at a desk in an office`} />
    {show3d && <Boundary>
      <Canvas
        shadows="percentage"
        dpr={[1, 1.6]}
        camera={{ near: 0.1, far: 20, fov: 28, position: [0, 1.25, 2.2] }}
        gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
      >
        <Suspense fallback={null}>
          <Room who={who} reducedMotion={reducedMotion} {...props} />
          <Ready onReady={markReady} />
        </Suspense>
        <Governor />
      </Canvas>
    </Boundary>}
  </div>
}
