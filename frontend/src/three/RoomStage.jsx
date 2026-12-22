import { Component, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { hasWebGL, useCalm } from '../lib/env'
import Room from './Room'

// Film-like colour: AgX, plus the contrast and richness of a graded photo.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
    color = pow( AgXToneMapping( color ), vec3( 1.22 ) );
    return clamp( mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, 1.16 ), 0.0, 1.0 );
  }`,
)

class Boundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? null : this.props.children }
}

// Pixel densities from the sharpest (up to 4K) down to a fast one.
function densities({ width, height }) {
  const limit = Math.sqrt((3840 * 2160) / (width * height))
  const screen = Math.min(window.devicePixelRatio || 1, 2, limit)
  return [Math.min(2, limit), screen, screen * 0.75, screen * 0.55]
}

// Starts at the screen's own resolution. A fast computer moves up to 4K, a slow
// one moves down, so the walk stays smooth on both.
function Governor() {
  const { setDpr, size } = useThree()
  const sample = useRef({ time: 0, frames: 0, step: 1, settled: false })
  useFrame((_, delta) => {
    const s = sample.current
    if (delta > 0.5) return
    s.time += delta
    s.frames += 1
    if (s.time < 1.5) return
    const fps = s.frames / s.time
    s.time = 0
    s.frames = 0
    const steps = densities(size)
    if (fps < 38 && s.step < steps.length - 1) {
      s.step += 1
      s.settled = true
    } else if (fps > 54 && !s.settled) {
      s.step = 0
      s.settled = true
    } else return
    setDpr(steps[s.step])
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
    <img className={`room-poster ${show3d ? 'loading-3d' : ''} ${ready ? 'gone' : ''}`} src={`/room-${name}${show3d && !reducedMotion ? '-door' : ''}.webp`} alt={`${name === 'ava' ? 'Ava' : 'Noah'}, your interviewer, seated at a desk in an office`} />
    {show3d && <Boundary>
      <Canvas
        shadows="percentage"
        dpr={densities({ width: window.innerWidth, height: window.innerHeight })[1]}
        camera={{ near: 0.1, far: 60, fov: 28, position: [0, 1.25, 2.2] }}
        gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.CustomToneMapping, toneMappingExposure: 1.2 }}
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
