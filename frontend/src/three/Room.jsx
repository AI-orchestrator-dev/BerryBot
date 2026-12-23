import { useEffect, useLayoutEffect, useMemo } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import CameraMan from './CameraMan'
import Interviewer from './Interviewer'
import { aimPlate, createFocus, dressOffice, plateFor, prepareTextures, TEXTURES } from './office'
import { nameCardTexture } from './textures'

const MODELS = { female: '/models/ava.glb', male: '/models/noah.glb' }
const NAMES = { female: 'Ava', male: 'Noah' }
const useMeshopt = (loader) => loader.setMeshoptDecoder(MeshoptDecoder)

// Only the interviewer is lit live: by a panorama of the ray-traced room taken
// at head height, plus the two windows, which also cast the shadows.
function Lighting() {
  const scene = useThree((state) => state.scene)
  const probe = useLoader(HDRLoader, '/room/probe.hdr')
  useEffect(() => {
    probe.mapping = THREE.EquirectangularReflectionMapping
    scene.environment = probe
    return () => { scene.environment = null }
  }, [scene, probe])
  return <>
    <directionalLight
      position={[-2.6, 2.5, 2.6]} intensity={1.8} color="#eaf1f6" castShadow
      shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.012} shadow-radius={6}
      shadow-camera-left={-1.3} shadow-camera-right={1.3} shadow-camera-top={1.3} shadow-camera-bottom={-1.2}
      shadow-camera-near={0.5} shadow-camera-far={7}
    />
    <directionalLight
      position={[2.25, 3.2, -4]} intensity={2.1} color="#ffd9ae" castShadow
      shadow-mapSize={[1024, 1024]} shadow-bias={-0.0006} shadow-normalBias={0.015} shadow-radius={9} shadow-intensity={0.55}
      shadow-camera-left={-1.3} shadow-camera-right={1.3} shadow-camera-top={1.3} shadow-camera-bottom={-1.2}
      shadow-camera-near={1} shadow-camera-far={9}
    />
  </>
}

function Office({ focus }) {
  const gl = useThree((state) => state.gl)
  const gltf = useLoader(GLTFLoader, '/room/room.glb', useMeshopt)
  const loaded = useLoader(THREE.TextureLoader, Object.values(TEXTURES))
  const office = useMemo(() => {
    const textures = Object.fromEntries(Object.keys(TEXTURES).map((name, index) => [name, loaded[index]]))
    prepareTextures(textures, gl.capabilities.getMaxAnisotropy())
    return dressOffice(gltf.scene.clone(), textures, focus)
  }, [gltf, loaded, gl, focus])
  return <primitive object={office} />
}

function Plate({ focus, shot }) {
  const plate = plateFor(shot)
  const texture = useLoader(THREE.TextureLoader, plate.file)
  useLayoutEffect(() => aimPlate(focus, plate, texture), [focus, plate, texture])
  return null
}

// The interviewer's name, folded card on the desk.
function NameCard({ name }) {
  const card = useMemo(() => nameCardTexture(name), [name])
  return <group position={[0.36, 0.777, 0.72]} rotation={[0, -0.16, 0]}>
    <mesh rotation={[-0.42, 0, 0]} castShadow><planeGeometry args={[0.18, 0.066]} /><meshStandardMaterial map={card} roughness={0.85} /></mesh>
    <mesh position={[0, 0, -0.027]} rotation={[0.42, 0, 0]} castShadow><planeGeometry args={[0.18, 0.066]} /><meshStandardMaterial color="#dfe4e0" side={THREE.DoubleSide} /></mesh>
  </group>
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

// [camera position, look-at point, vertical field of view]
const SHOTS = {
  welcome: [[-0.5, 1.3, 2.25], [0.1, 0.99, 0], 28],
  lobby: [[0.1, 1.26, 2.15], [0.36, 1.0, 0], 28],
  session: [[0.05, 1.26, 2.3], [0, 0.7, 0], 38], // hands stay above the captions
  results: [[0.2, 1.24, 2.05], [0.4, 1.0, 0], 28],
}
const PORTRAIT_SHOTS = {
  welcome: [[0, 1.26, 2.2], [0, 0.86, 0], 36],
  lobby: [[0, 1.26, 2.3], [0, 0.66, 0], 38],
  session: [[0, 1.26, 2.3], [0, 0.74, 0], 38],
  results: [[0, 1.26, 2.3], [0, 0.66, 0], 38],
}
// Visitors come in from the door, standing, and take their seat at the desk.
const ENTRY = [[0.55, 1.6, 4.75], [0.05, 1.12, 0], 34]

export default function Room({ who = 'female', stateRef, speechRef, shot = 'session', trackPointer = false, reducedMotion = false }) {
  const focus = useMemo(() => createFocus(), [])
  return <>
    <Lighting />
    <Plate focus={focus} shot={shot} />
    <Office focus={focus} />
    <NameCard name={NAMES[who]} />
    <Person key={who} who={who} stateRef={stateRef} speechRef={speechRef} trackPointer={trackPointer} reducedMotion={reducedMotion} />
    <CameraMan shots={SHOTS} portraitShots={PORTRAIT_SHOTS} shot={shot} entry={ENTRY} focus={focus} reducedMotion={reducedMotion} />
  </>
}
