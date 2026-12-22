import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { createBackdrop } from './backdrop'
import Interviewer from './Interviewer'
import { grainTexture, nameCardTexture, woodTexture } from './textures'

const MODELS = { female: '/models/ava.glb', male: '/models/noah.glb' }
const NAMES = { female: 'Ava', male: 'Noah' }
const useMeshopt = (loader) => loader.setMeshoptDecoder(MeshoptDecoder)

function Lighting() {
  const { gl, scene } = useThree()
  useEffect(() => {
    const generator = new THREE.PMREMGenerator(gl)
    const target = generator.fromScene(new RoomEnvironment(), 0.04)
    scene.environment = target.texture
    scene.environmentIntensity = 0.5
    return () => {
      scene.environment = null
      target.dispose()
      generator.dispose()
    }
  }, [gl, scene])
  return <>
    {/* Large window just out of frame, camera left */}
    <directionalLight
      position={[-2, 2.5, 2.7]} intensity={2.7} color="#fff1dc" castShadow
      shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.012} shadow-radius={5}
      shadow-camera-left={-1.4} shadow-camera-right={1.4} shadow-camera-top={1.4} shadow-camera-bottom={-1.2}
      shadow-camera-near={0.5} shadow-camera-far={7}
    />
    {/* Sky from the window behind */}
    <directionalLight position={[2.6, 2.2, -2.2]} intensity={2.8} color="#d4ecf2" />
    <pointLight position={[-1.1, 1.7, -1.1]} intensity={1.1} distance={3} color="#ffb45e" />
  </>
}

function Backdrop() {
  const gl = useThree((state) => state.gl)
  const backdrop = useMemo(() => createBackdrop(gl), [gl])
  useEffect(() => () => backdrop.dispose(), [backdrop])
  return <mesh position={backdrop.position}>
    <planeGeometry args={backdrop.size} />
    <meshBasicMaterial map={backdrop.texture} />
  </mesh>
}

function Desk({ name }) {
  const parts = useMemo(() => {
    const wood = woodTexture()
    wood.repeat.set(1.4, 0.8)
    const grain = grainTexture()
    return {
      wood,
      grain,
      top: new RoundedBoxGeometry(2.3, 0.045, 0.86, 4, 0.014),
      chair: new RoundedBoxGeometry(0.56, 0.72, 0.1, 6, 0.05),
      pad: new RoundedBoxGeometry(0.25, 0.014, 0.33, 3, 0.006),
      laptop: new RoundedBoxGeometry(0.33, 0.014, 0.23, 4, 0.007),
      card: nameCardTexture(name),
    }
  }, [name])

  return <>
    <mesh geometry={parts.top} position={[0, 0.72, 0.63]} castShadow receiveShadow>
      <meshPhysicalMaterial map={parts.wood} roughness={0.42} clearcoat={0.35} clearcoatRoughness={0.35} bumpMap={parts.wood} bumpScale={0.4} />
    </mesh>
    <mesh position={[0, 0.36, 1.0]} receiveShadow><boxGeometry args={[2.2, 0.68, 0.02]} /><meshStandardMaterial color="#12393b" roughness={0.8} /></mesh>

    <mesh geometry={parts.chair} position={[0, 0.8, -0.24]} rotation={[-0.1, 0, 0]} castShadow receiveShadow>
      <meshStandardMaterial color="#23302f" roughness={0.65} bumpMap={parts.grain} bumpScale={0.6} />
    </mesh>

    {/* Notepad and pen */}
    <group position={[-0.2, 0.749, 0.56]} rotation={[0, 0.12, 0]}>
      <mesh geometry={parts.pad} castShadow receiveShadow><meshStandardMaterial color="#f3f3ec" roughness={0.9} /></mesh>
      <mesh position={[0, 0.0085, -0.145]}><boxGeometry args={[0.25, 0.004, 0.035]} /><meshStandardMaterial color="#e39a25" roughness={0.6} /></mesh>
      <mesh position={[0.17, 0.002, 0.03]} rotation={[Math.PI / 2, 0, 0.3]} castShadow><cylinderGeometry args={[0.0045, 0.0045, 0.14, 12]} /><meshStandardMaterial color="#10292b" roughness={0.3} metalness={0.5} /></mesh>
    </group>

    {/* Laptop, turned towards the interviewer */}
    <group position={[0.66, 0.75, 0.4]} rotation={[0, -2.35, 0]}>
      <mesh geometry={parts.laptop} castShadow receiveShadow><meshStandardMaterial color="#b9bfc0" metalness={0.85} roughness={0.34} /></mesh>
      <group position={[0, 0.006, -0.112]} rotation={[-0.32, 0, 0]}>
        <mesh geometry={parts.laptop} position={[0, 0.113, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.6, 1]} castShadow><meshStandardMaterial color="#b9bfc0" metalness={0.85} roughness={0.34} /></mesh>
      </group>
    </group>

    {/* Mug */}
    <group position={[-0.56, 0.743, 0.58]}>
      <mesh position={[0, 0.047, 0]} castShadow receiveShadow><cylinderGeometry args={[0.041, 0.036, 0.094, 40, 1, true]} /><meshPhysicalMaterial color="#e39a25" roughness={0.35} clearcoat={0.6} side={THREE.DoubleSide} /></mesh>
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.039, 32]} /><meshStandardMaterial color="#2b150b" roughness={0.15} /></mesh>
      <mesh position={[-0.05, 0.047, 0]} castShadow><torusGeometry args={[0.024, 0.006, 12, 28]} /><meshPhysicalMaterial color="#e39a25" roughness={0.35} clearcoat={0.6} /></mesh>
    </group>

    {/* Tent card with the interviewer's name */}
    <group position={[0.36, 0.777, 0.72]} rotation={[0, -0.16, 0]}>
      <mesh rotation={[-0.42, 0, 0]} castShadow><planeGeometry args={[0.18, 0.066]} /><meshStandardMaterial map={parts.card} roughness={0.85} /></mesh>
      <mesh position={[0, 0, -0.027]} rotation={[0.42, 0, 0]} castShadow><planeGeometry args={[0.18, 0.066]} /><meshStandardMaterial color="#dfe4e0" side={THREE.DoubleSide} /></mesh>
    </group>
  </>
}

function Person({ who, stateRef, speechRef, trackPointer, reducedMotion }) {
  const gltf = useLoader(GLTFLoader, MODELS[who], useMeshopt)
  const rig = useMemo(() => new Interviewer(clone(gltf.scene), who === 'male' ? -0.4 : -0.335), [gltf, who])
  useEffect(() => {
    if (!trackPointer) return undefined
    const move = (event) => {
      rig.pointer = { x: (event.clientX / window.innerWidth) * 2 - 1, y: 1 - (event.clientY / window.innerHeight) * 2 }
    }
    window.addEventListener('pointermove', move)
    return () => window.removeEventListener('pointermove', move)
  }, [rig, trackPointer])
  useFrame(({ camera }, delta) => {
    rig.eyeLine = Math.atan2(camera.position.x, camera.position.z)
    rig.update(Math.min(delta, 0.05), { state: stateRef.current, speech: speechRef?.current, reducedMotion })
  })
  return <primitive object={rig.root} />
}

const SHOTS = {
  // [camera position, look-at point, vertical field of view]
  welcome: [[-0.5, 1.3, 2.25], [0.1, 0.99, 0], 28],
  lobby: [[0.1, 1.26, 2.15], [0.36, 1.0, 0], 28],
  session: [[0.05, 1.22, 2.2], [0, 0.88, 0], 30],
  results: [[0.2, 1.24, 2.05], [0.4, 1.0, 0], 28],
}
const PORTRAIT_SHOTS = {
  welcome: [[0, 1.26, 2.2], [0, 0.86, 0], 36],
  lobby: [[0, 1.26, 2.3], [0, 0.66, 0], 38],
  session: [[0, 1.26, 2.3], [0, 0.84, 0], 38],
  results: [[0, 1.26, 2.3], [0, 0.66, 0], 38],
}

function CameraMan({ shot, reducedMotion }) {
  const { camera, size } = useThree()
  const current = useRef(null)
  const pointer = useRef({ x: 0, y: 0 })
  useEffect(() => {
    const move = (event) => {
      pointer.current = { x: event.clientX / window.innerWidth - 0.5, y: event.clientY / window.innerHeight - 0.5 }
    }
    window.addEventListener('pointermove', move)
    return () => window.removeEventListener('pointermove', move)
  }, [])
  useFrame(({ clock }, delta) => {
    const table = size.width / size.height < 0.9 ? PORTRAIT_SHOTS : SHOTS
    const [position, target, fov] = table[shot]
    const goal = { p: new THREE.Vector3(...position), t: new THREE.Vector3(...target), fov }
    if (!current.current) {
      current.current = { p: goal.p.clone(), t: goal.t.clone(), fov }
      if (!reducedMotion) current.current.p.z += 0.35
    }
    const c = current.current
    const dt = Math.min(delta, 0.05)
    const speed = reducedMotion ? 60 : 1.7
    for (const axis of ['x', 'y', 'z']) {
      c.p[axis] = THREE.MathUtils.damp(c.p[axis], goal.p[axis], speed, dt)
      c.t[axis] = THREE.MathUtils.damp(c.t[axis], goal.t[axis], speed, dt)
    }
    c.fov = THREE.MathUtils.damp(c.fov, goal.fov, speed, dt)
    const move = reducedMotion ? 0 : 1
    const time = clock.elapsedTime
    camera.position.set(
      c.p.x + move * (pointer.current.x * 0.1 + Math.sin(time * 0.23) * 0.008),
      c.p.y + move * (-pointer.current.y * 0.05 + Math.sin(time * 0.31) * 0.005),
      c.p.z,
    )
    camera.lookAt(c.t)
    if (Math.abs(camera.fov - c.fov) > 0.001) {
      camera.fov = c.fov
      camera.updateProjectionMatrix()
    }
  })
  return null
}

export default function Room({ who = 'female', stateRef, speechRef, shot = 'session', trackPointer = false, reducedMotion = false }) {
  return <>
    <color attach="background" args={['#1c5558']} />
    <Lighting />
    <Backdrop />
    <Desk name={NAMES[who]} />
    <Person key={who} who={who} stateRef={stateRef} speechRef={speechRef} trackPointer={trackPointer} reducedMotion={reducedMotion} />
    <CameraMan shot={shot} reducedMotion={reducedMotion} />
  </>
}
