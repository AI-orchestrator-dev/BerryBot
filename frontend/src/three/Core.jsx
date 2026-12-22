import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

// The evidence stack: one glass plate per stage. Finished stages drop in as
// solid plates; in the final report each plate's length is its score.
const COLORS = { done: '#f0a832', active: '#58b3ab', locked: '#9fc4c1', strong: '#2c8f86', fair: '#f0a832', weak: '#c4482d' }

function Studio() {
  const { gl, scene } = useThree()
  useEffect(() => {
    const generator = new THREE.PMREMGenerator(gl)
    const target = generator.fromScene(new RoomEnvironment(), 0.03)
    scene.environment = target.texture
    scene.environmentIntensity = 0.45
    return () => {
      scene.environment = null
      target.dispose()
      generator.dispose()
    }
  }, [gl, scene])
  return <>
    <directionalLight position={[2, 4, 3]} intensity={1.5} />
    <directionalLight position={[-3, 1, -2]} intensity={1.2} color="#9fe0dc" />
  </>
}

function Plate({ index, count, tone, length = 1, delay, calm, highlighted, onHover }) {
  const group = useRef(null)
  const solid = useRef(null)
  const drop = useRef({ y: calm ? 0 : 1.6, wait: calm ? 0 : delay, tone, v: 0 })
  const invalidate = useThree((state) => state.invalidate)
  const geometry = useMemo(() => new RoundedBoxGeometry(2, 0.17, 1.2, 4, 0.05), [])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => {
    // A stage that has just been completed falls into place again.
    if (drop.current.tone !== tone) {
      drop.current = { y: calm ? 0 : 1.6, wait: 0.25, tone, v: 0 }
    }
    invalidate()
  }, [tone, calm, highlighted, length, invalidate])
  const base = (index - (count - 1) / 2) * 0.265
  const isGhost = tone === 'locked'
  useFrame((_, delta) => {
    const d = drop.current
    const dt = Math.min(delta, 0.12)
    // Small fixed steps keep the fall the same speed at any frame rate.
    for (let left = dt; left > 0; left -= 0.016) {
      const step = Math.min(left, 0.016)
      if (d.wait > 0) d.wait -= step
      else if (d.y > 0 || d.v < 0) {
        d.v += step * 9
        d.y -= d.v * step
        if (d.y <= 0) {
          d.y = 0
          d.v = d.v > 0.9 ? d.v * -0.22 : 0
        }
      }
    }
    if (!group.current) return
    group.current.position.y = base + d.y
    group.current.visible = d.wait <= 0
    const push = highlighted ? 0.16 : 0
    group.current.position.z = THREE.MathUtils.damp(group.current.position.z, push, 10, dt)
    const mesh = solid.current
    if (mesh) {
      mesh.scale.x = THREE.MathUtils.damp(mesh.scale.x, Math.max(0.015, length), calm ? 100 : 5, dt)
      mesh.position.x = -(1 - mesh.scale.x)
    }
    const moving = d.wait > 0 || d.y > 0 || d.v < 0 || Math.abs(group.current.position.z - push) > 0.001 || (mesh && Math.abs(mesh.scale.x - Math.max(0.015, length)) > 0.002)
    if (moving) invalidate()
  })
  return <group ref={group} rotation={[0, (index - count / 2) * 0.045, 0]} onPointerOver={onHover ? (event) => { event.stopPropagation(); onHover(index) } : undefined} onPointerOut={onHover ? () => onHover(null) : undefined}>
    {(isGhost || length < 1) && <mesh geometry={geometry}>
      <meshPhysicalMaterial color={COLORS.locked} transparent opacity={0.2} roughness={0.1} clearcoat={1} depthWrite={false} />
    </mesh>}
    {!isGhost && <mesh ref={solid} geometry={geometry} scale={[calm ? length : 0.04, 0.96, 0.96]}>
      <meshPhysicalMaterial color={COLORS[tone]} roughness={0.22} clearcoat={1} clearcoatRoughness={0.12} transparent opacity={tone === 'active' ? 0.72 : 0.96} emissive={COLORS[tone]} emissiveIntensity={highlighted ? 0.35 : 0.08} />
    </mesh>}
  </group>
}

function Turntable({ interactive, calm, children }) {
  const { camera, gl, invalidate } = useThree()
  const group = useRef(null)
  const controls = useRef(null)
  useEffect(() => {
    if (!interactive) return undefined
    const orbit = new OrbitControls(camera, gl.domElement)
    orbit.enableZoom = false
    orbit.enablePan = false
    orbit.minPolarAngle = 0.7
    orbit.maxPolarAngle = 1.65
    orbit.addEventListener('change', () => invalidate())
    gl.domElement.style.touchAction = 'pan-y'
    controls.current = orbit
    return () => orbit.dispose()
  }, [interactive, camera, gl, invalidate])
  useEffect(() => {
    if (interactive || calm) return undefined
    // The sidebar stack turns slightly with the pointer.
    const move = (event) => {
      if (!group.current) return
      group.current.rotation.y = -0.55 + (event.clientX / window.innerWidth - 0.5) * 0.35
      invalidate()
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => window.removeEventListener('pointermove', move)
  }, [interactive, calm, invalidate])
  return <group ref={group} rotation={[0, -0.55, 0]}>{children}</group>
}

export default function Core({ plates, interactive = false, calm = false, highlighted = null, onHover, label }) {
  return <div className="core" role="img" aria-label={label}>
    <Canvas frameloop="demand" dpr={[1, 2]} camera={{ position: interactive ? [0, 1.7, 5.4] : [0, 1.8, 6], fov: 32 }} gl={{ antialias: true, alpha: true }}>
      <Studio />
      <Turntable interactive={interactive} calm={calm}>
        {plates.map((plate, index) => (
          <Plate key={plate.key} index={index} count={plates.length} tone={plate.tone} length={plate.length ?? 1} delay={0.15 + index * 0.09} calm={calm} highlighted={highlighted === index} onHover={onHover} />
        ))}
      </Turntable>
    </Canvas>
  </div>
}
