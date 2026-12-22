import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

// The camera is a visitor: it walks into the room at an easy pace, takes a
// step or two when the view changes, and stands almost still in between.
const PACE = 0.42 // metres a second, a slow walk
const STEP = 0.55 // metres per step
const BOB = 0.009 // how far the head sinks with each step
const SWAY = 0.011 // how far it moves from foot to foot

const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10)
const pace = (t) => 30 * t * t * (1 - t) * (1 - t) // speed along ease()

const toPose = ([position, target, fov]) => ({ p: new THREE.Vector3(...position), t: new THREE.Vector3(...target), fov })

// entry: the pose at the door. focus: goes to 1 as the visitor arrives, when the
// eyes settle on the interviewer and the room behind falls out of focus.
export default function CameraMan({ shots, portraitShots, shot, entry, focus, reducedMotion }) {
  const { camera, size } = useThree()
  const walk = useRef(null)
  const now = useRef(null)
  const pointer = useRef({ x: 0, y: 0, slowX: 0, slowY: 0 })
  useEffect(() => {
    const move = (event) => {
      pointer.current.x = event.clientX / window.innerWidth - 0.5
      pointer.current.y = event.clientY / window.innerHeight - 0.5
    }
    window.addEventListener('pointermove', move)
    return () => window.removeEventListener('pointermove', move)
  }, [])

  useFrame(({ clock }, delta) => {
    const table = size.width / size.height < 0.9 ? portraitShots : shots
    const pose = table[shot]
    const dt = Math.min(delta, 0.1)
    if (walk.current?.pose !== pose) {
      const to = toPose(pose)
      const from = now.current || toPose(entry)
      const distance = from.p.distanceTo(to.p)
      // Turning the head takes time too, even when the feet stay put.
      const turn = from.t.distanceTo(to.t) + Math.abs(from.fov - to.fov) * 0.05
      walk.current = { pose, from, to, distance, time: 0, length: reducedMotion ? 0 : Math.max(distance / PACE, 1.6 + turn * 2.4) }
      now.current = { p: from.p.clone(), t: from.t.clone(), fov: from.fov }
    }
    const { from, to, distance, length } = walk.current
    walk.current.time += dt
    const part = length ? Math.min(1, walk.current.time / length) : 1
    const done = ease(part)
    now.current.p.lerpVectors(from.p, to.p, done)
    now.current.t.lerpVectors(from.t, to.t, done)
    now.current.fov = THREE.MathUtils.lerp(from.fov, to.fov, done)

    // oxlint-disable-next-line react/immutability -- a shader value, not React state
    focus.uFocus.value = Math.max(focus.uFocus.value, 1 - THREE.MathUtils.smoothstep(now.current.p.distanceTo(to.p), 0.03, 0.9))

    let sway = 0
    let bob = 0
    if (!reducedMotion) {
      const steps = (done * distance) / STEP
      const speed = part < 1 ? Math.min(1, (pace(part) * distance) / length / PACE) : 0
      const time = clock.elapsedTime
      sway = Math.sin(steps * Math.PI) * SWAY * speed + Math.sin(time * 0.31) * 0.003
      bob = (Math.cos(steps * Math.PI * 2) - 1) * 0.5 * BOB * speed + Math.sin(time * 0.85) * 0.0016
      const look = pointer.current
      look.slowX = THREE.MathUtils.damp(look.slowX, look.x, 0.9, dt)
      look.slowY = THREE.MathUtils.damp(look.slowY, look.y, 0.9, dt)
    }
    const { p, t, fov } = now.current
    camera.position.set(p.x + sway + pointer.current.slowX * 0.035, p.y + bob - pointer.current.slowY * 0.018, p.z)
    camera.lookAt(t.x + sway * 0.6, t.y + bob * 0.6, t.z)
    if (Math.abs(camera.fov - fov) > 0.001) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
  })
  return null
}
