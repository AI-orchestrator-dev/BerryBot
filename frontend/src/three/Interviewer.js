import * as THREE from 'three'
import { visemeAt } from '../lib/visemes'

// Drives one interviewer: seated pose, hands on the desk, breathing, blinking,
// gaze, nods, lip sync and small expressions. Everything is procedural, so the
// performance never loops visibly.
const V = () => new THREE.Vector3()
const damp = THREE.MathUtils.damp
const between = (a, b) => a + Math.random() * (b - a)

const tmpA = V()
const tmpB = V()
const tmpC = V()
const qA = new THREE.Quaternion()
const qB = new THREE.Quaternion()
const qC = new THREE.Quaternion()
const euler = new THREE.Euler()

function rotateWorld(bone, rotation) {
  bone.parent.getWorldQuaternion(qA)
  qB.copy(qA).invert()
  bone.quaternion.premultiply(qB.multiply(rotation).multiply(qA))
  bone.updateWorldMatrix(false, false)
}

function aim(bone, child, target) {
  bone.updateWorldMatrix(true, false)
  child.updateWorldMatrix(false, false)
  bone.getWorldPosition(tmpA)
  child.getWorldPosition(tmpB).sub(tmpA).normalize()
  tmpC.copy(target).sub(tmpA).normalize()
  rotateWorld(bone, qC.setFromUnitVectors(tmpB, tmpC))
}

function twist(bone, child, angle) {
  bone.updateWorldMatrix(true, false)
  child.updateWorldMatrix(false, false)
  bone.getWorldPosition(tmpA)
  child.getWorldPosition(tmpB).sub(tmpA).normalize()
  rotateWorld(bone, qC.setFromAxisAngle(tmpB, angle))
}

// Light sinks into skin and comes out a little redder past the shadow line.
const SOFT_SKIN = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  'vec3 irradiance = dotNL * directLight.color;',
  `vec3 bleed = vec3( 0.30, 0.10, 0.06 ) * smoothstep( 0.03, 0.14, material.diffuseColor.r );
  vec3 irradiance = saturate( ( dot( geometryNormal, directLight.direction ) + bleed ) / ( 1.0 + bleed ) ) * directLight.color;`,
)

// Edges seen from the side (jaw, ears, hair) must not flash white like glass.
const SOFT_EDGES = `#include <lights_fragment_end>
  float facing = smoothstep( 0.05, 0.5, dot( geometryNormal, geometryViewDir ) );
  reflectedLight.directSpecular *= facing;
  reflectedLight.indirectSpecular *= mix( 0.25, 1.0, facing );`

function dress(source) {
  if (source.name !== 'head' && source.name !== 'body') {
    source.roughness = 0.8
    source.alphaTest = 0.35
    source.alphaToCoverage = true
    source.side = THREE.DoubleSide
    return source
  }
  const isHead = source.name === 'head'
  const material = new THREE.MeshPhysicalMaterial()
  THREE.MeshStandardMaterial.prototype.copy.call(material, source)
  material.defines = { STANDARD: '', PHYSICAL: '' }
  material.map.anisotropy = 8
  material.sheen = isHead ? 0.12 : 0.35
  material.sheenRoughness = isHead ? 0.45 : 0.7
  material.sheenColor.set(isHead ? '#ffb894' : '#8d97a0')
  if (isHead) {
    material.normalScale.set(0.85, 0.85)
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <lights_physical_pars_fragment>', SOFT_SKIN)
        .replace('#include <lights_fragment_end>', SOFT_EDGES)
    }
  } else {
    material.roughness = 0.84
    material.normalScale.set(1.1, 1.1)
  }
  return material
}

export default class Interviewer {
  constructor(gltfScene, seat) {
    this.root = new THREE.Group()
    this.root.add(gltfScene)
    gltfScene.scale.setScalar(0.01)
    this.bones = {}
    this.meshes = []
    this.rest = new Map()
    gltfScene.traverse((node) => {
      if (node.isBone) {
        this.bones[node.name.replace('Bip01_', '')] = node
        this.rest.set(node, node.quaternion.clone())
      }
      if (node.isMesh) {
        node.frustumCulled = false
        node.castShadow = true
        node.receiveShadow = true
        if (node.morphTargetDictionary) this.meshes.push(node)
        node.material = dress(node.material)
      }
    })
    // Sit down: standing hips are at 0.92 m, a seated person's at about 0.56 m.
    this.root.position.y = seat
    this.weights = {}
    this.face = {}
    this.state = 'idle'
    this.look = { x: 0, y: 0 }
    this.eyes = { x: 0, y: 0 }
    this.lookTarget = { x: 0, y: 0 }
    this.nod = 0
    this.nextNod = 2
    this.nextBlink = 1.5
    this.blinkStart = -1
    this.nextGlance = 3
    this.glance = { x: 0, y: 0 }
    this.lean = 0
    this.talk = 0
    this.write = 0
    this.gesture = { L: V(), R: V(), nextAt: 0, targetL: V(), targetR: V() }
    this.pointer = null
    this.eyeLine = 0
    this.elapsed = Math.random() * 50
  }

  setMorph(name, value) {
    for (const mesh of this.meshes) {
      const index = mesh.morphTargetDictionary[name]
      if (index !== undefined) mesh.morphTargetInfluences[index] = value
    }
  }

  easeMorph(name, target, speed, dt) {
    this.face[name] = damp(this.face[name] || 0, target, speed, dt)
    this.setMorph(name, this.face[name])
  }

  update(dt, { state, speech, reducedMotion }) {
    this.elapsed += dt
    const t = this.elapsed
    if (state !== this.state) {
      this.state = state
      this.nextGlance = t + (state === 'thinking' ? 0.9 : between(1.5, 3))
      this.glance = { x: 0, y: 0 }
      if (state === 'listening') this.nextNod = t + 1.4
    }
    const speaking = state === 'speaking'
    const calm = reducedMotion ? 0.25 : 1

    this.talk = damp(this.talk, speaking ? 1 : 0, 4, dt)
    this.write = damp(this.write, state === 'thinking' ? 1 : 0, 3, dt)
    this.lean = damp(this.lean, state === 'listening' ? 1 : 0, 1.8, dt)

    this.pose(t, dt, calm)
    this.gaze(t, dt, calm)
    this.lips(dt, speaking ? speech : null)
    this.expression(t, dt)
  }

  pose(t, dt, calm) {
    const b = this.bones
    for (const [bone, q] of this.rest) bone.quaternion.copy(q)
    this.root.updateMatrixWorld(true)

    // Spine: a slight working lean plus breathing and slow weight shifts
    const breath = Math.sin(t * 1.35)
    const sway = Math.sin(t * 0.31) * 0.6 + Math.sin(t * 0.17 + 2) * 0.4
    const pitch = 0.05 + this.lean * 0.055 + this.write * 0.06 + breath * 0.004
    euler.set(pitch, sway * 0.02 * calm, sway * 0.008 * calm)
    rotateWorld(b.Spine1, new THREE.Quaternion().setFromEuler(euler))
    euler.set(breath * 0.008, 0, 0)
    rotateWorld(b.Spine2, new THREE.Quaternion().setFromEuler(euler))
    this.root.updateMatrixWorld(true)

    // Legs under the desk
    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      const hip = b[`${side}_Thigh`].getWorldPosition(V())
      const knee = hip.clone().add(new THREE.Vector3(sign * 0.05, 0.0, 0.42))
      aim(b[`${side}_Thigh`], b[`${side}_Calf`], knee)
      b[`${side}_Calf`].updateWorldMatrix(true, false)
      const calf = b[`${side}_Calf`].getWorldPosition(V())
      aim(b[`${side}_Calf`], b[`${side}_Foot`], calf.clone().add(new THREE.Vector3(0, -0.4, 0.02)))
    }

    this.gestures(t, dt, calm)
    const g = this.gesture
    // Resting: hands loosely together on the desk. Writing: right hand on pad.
    const left = new THREE.Vector3(0.115, 0.782, 0.4).add(g.L)
    const right = new THREE.Vector3(-0.1, 0.79, 0.41).add(g.R)
    if (this.write > 0.01) {
      right.lerp(new THREE.Vector3(-0.17 + Math.sin(t * 2.1) * 0.022 + Math.sin(t * 13) * 0.004, 0.785, 0.42 + Math.sin(t * 17) * 0.004), this.write)
    }
    this.arm('L', 1, left)
    this.arm('R', -1, right)
  }

  arm(side, sign, hand) {
    const b = this.bones
    const upper = b[`${side}_UpperArm`]
    const fore = b[`${side}_Forearm`]
    const wrist = b[`${side}_Hand`]
    upper.updateWorldMatrix(true, true)
    const s = upper.getWorldPosition(V())
    const l1 = s.distanceTo(fore.getWorldPosition(V()))
    const l2 = fore.getWorldPosition(V()).distanceTo(wrist.getWorldPosition(V()))
    const dir = hand.clone().sub(s)
    const d = Math.min(dir.length(), (l1 + l2) * 0.995)
    dir.normalize()
    // Two-bone IK with the elbow falling down and out
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
    const height = Math.sqrt(Math.max(0, l1 * l1 - along * along))
    const pole = new THREE.Vector3(sign * 0.75, -0.8, -0.25)
    pole.addScaledVector(dir, -pole.dot(dir)).normalize()
    const elbow = s.clone().addScaledVector(dir, along).addScaledVector(pole, height)
    aim(upper, fore, elbow)
    aim(fore, wrist, hand)
    // Turn the palm towards the desk, sharing the twist along the forearm
    const finger = b[`${side}_Finger2`]
    twist(fore, wrist, sign * this.twistFore)
    wrist.updateWorldMatrix(true, true)
    const wp = wrist.getWorldPosition(V())
    aim(wrist, finger, wp.clone().add(new THREE.Vector3(-sign * 0.95, -0.08 + (hand.y - 0.79) * 1.2, 0.62)))
    twist(wrist, finger, sign * this.twistHand)
    // Relaxed fingers
    const curl = 0.3 + this.write * (side === 'R' ? 0.35 : 0)
    for (let f = 1; f <= 4; f += 1) {
      for (const [part, amount] of [['', 0.6], ['1', 1.2], ['2', 0.8]]) {
        const bone = b[`${side}_Finger${f}${part}`]
        if (bone) bone.rotateZ(-curl * amount * (1 + f * 0.08))
      }
    }
  }

  gestures(t, dt, calm) {
    const g = this.gesture
    if (t > g.nextAt) {
      const active = this.state === 'speaking' && Math.random() < 0.75 * calm
      g.nextAt = t + (active ? between(0.7, 1.5) : between(1.2, 2.6))
      const reach = active ? 1 : 0
      const both = Math.random() < 0.4
      g.targetR.set(reach * between(-0.09, -0.02), reach * between(0.05, 0.13), reach * between(0.0, 0.05))
      if (both) g.targetL.set(reach * between(0.02, 0.09), reach * between(0.04, 0.12), reach * between(0, 0.05))
      else g.targetL.set(0, 0, 0)
    }
    const drift = 0.004 * calm
    for (const key of ['L', 'R']) {
      const target = key === 'L' ? g.targetL : g.targetR
      const offset = key === 'L' ? 0 : 1.7
      g[key].x = damp(g[key].x, target.x, 4.5, dt)
      g[key].y = damp(g[key].y, target.y + (target.y > 0 ? Math.sin(t * 5 + offset) * 0.012 : 0), 4.5, dt)
      g[key].z = damp(g[key].z, target.z + Math.sin(t * 0.7 + offset) * drift, 4.5, dt)
    }
  }

  gaze(t, dt, calm) {
    const b = this.bones
    if (t > this.nextGlance) {
      const away = this.glance.x === 0 && this.glance.y === 0
      if (this.state === 'thinking') {
        this.glance = Math.random() < 0.7 ? { x: between(-0.12, -0.02), y: -0.42 } : { x: 0, y: 0 }
        this.nextGlance = t + between(0.9, 1.8)
      } else if (away) {
        this.glance = this.state === 'listening' && Math.random() < 0.4
          ? { x: -0.1, y: -0.34 }
          : { x: between(-0.22, 0.22), y: between(-0.08, 0.1) }
        this.nextGlance = t + between(0.4, 0.9)
      } else {
        this.glance = { x: 0, y: 0 }
        this.nextGlance = t + between(2.4, 5.5)
      }
    }
    if (this.state === 'listening' && t > this.nextNod) {
      this.nod = 1
      this.nextNod = t + between(3, 6.5)
    }
    this.nod = Math.max(0, this.nod - dt * 0.85)
    const nodPitch = Math.sin((1 - this.nod) * Math.PI * 4) * this.nod * 0.055 * calm

    const goal = this.pointer && this.state === 'idle'
      ? { x: this.pointer.x * 0.4 + this.glance.x * 0.4, y: this.pointer.y * 0.2 + this.glance.y * 0.4 }
      : this.glance
    // Eyes arrive first, the head follows part of the way
    this.eyes.x = damp(this.eyes.x, goal.x, 18, dt)
    this.eyes.y = damp(this.eyes.y, goal.y, 18, dt)
    this.look.x = damp(this.look.x, goal.x * 0.6, 4, dt)
    this.look.y = damp(this.look.y, goal.y * 0.65, 4, dt)

    const life = (Math.sin(t * 0.9) * 0.012 + Math.sin(t * 2.3) * 0.006) * calm
    const emphasis = this.talk * calm * (Math.sin(t * 3.1) * 0.02 + Math.sin(t * 5.3 + 1) * 0.013)
    const yaw = this.eyeLine * 0.92 + this.look.x + life + this.talk * Math.sin(t * 1.1) * 0.035 * calm
    const pitch = -this.look.y + emphasis + nodPitch - 0.05 - this.lean * 0.05 - this.write * 0.03
    const roll = this.lean * 0.035 + Math.sin(t * 0.5) * 0.01 * calm
    b.Neck.updateWorldMatrix(true, true)
    euler.set(pitch * 0.4, yaw * 0.4, roll * 0.4)
    rotateWorld(b.Neck, new THREE.Quaternion().setFromEuler(euler))
    b.Head.updateWorldMatrix(true, true)
    euler.set(pitch * 0.6, yaw * 0.6, roll * 0.6)
    rotateWorld(b.Head, new THREE.Quaternion().setFromEuler(euler))

    const ex = THREE.MathUtils.clamp((this.eyes.x - this.look.x) * 3, -1, 1)
    const ey = THREE.MathUtils.clamp((this.eyes.y - this.look.y) * 3, -1, 1)
    this.setMorph('eyeLookOutLeft', Math.max(0, ex))
    this.setMorph('eyeLookInRight', Math.max(0, ex))
    this.setMorph('eyeLookInLeft', Math.max(0, -ex))
    this.setMorph('eyeLookOutRight', Math.max(0, -ex))
    for (const side of ['Left', 'Right']) {
      this.setMorph(`eyeLookUp${side}`, Math.max(0, ey))
      this.setMorph(`eyeLookDown${side}`, Math.max(0, -ey))
    }

    if (t > this.nextBlink) {
      this.blinkStart = t
      this.nextBlink = t + (Math.random() < 0.15 ? 0.3 : between(2, 5.5))
    }
    const phase = (t - this.blinkStart) / 0.19
    const blink = phase >= 0 && phase <= 1 ? Math.sin(phase * Math.PI) : 0
    this.setMorph('eyeBlinkLeft', blink)
    this.setMorph('eyeBlinkRight', blink)
  }

  lips(dt, speech) {
    const active = speech ? visemeAt(speech.timeline, speech.position()) : null
    for (const name of VISEMES) {
      const target = active?.[name] || 0
      this.weights[name] = damp(this.weights[name] || 0, target, target > (this.weights[name] || 0) ? 26 : 17, dt)
      this.setMorph(name, this.weights[name])
    }
  }

  expression(t, dt) {
    const s = this.state
    const smile = { idle: 0.9, listening: 0.75, speaking: 0.4, thinking: 0.1, pleased: 1 }[s] ?? 0.4
    const wave = 0.05 * Math.sin(t * 0.6)
    for (const side of ['Left', 'Right']) {
      this.easeMorph(`mouthSmile${side}`, smile + wave, 3, dt)
      this.easeMorph(`cheekSquint${side}`, s === 'pleased' ? 0.45 : 0.08, 3, dt)
      this.easeMorph(`browDown${side}`, s === 'thinking' ? 0.28 : 0, 3, dt)
      this.easeMorph(`browOuterUp${side}`, s === 'speaking' ? Math.max(0, Math.sin(t * 1.7)) * 0.3 : 0, 5, dt)
    }
    this.easeMorph('mouthSmile', s === 'pleased' ? 0.4 : 0, 3, dt)
    const interest = s === 'listening' ? 0.22 : s === 'speaking' ? Math.max(0, Math.sin(t * 1.7 + 0.3)) * 0.35 : 0.05
    this.easeMorph('browInnerUp', interest, 4, dt)
  }
}

Interviewer.prototype.twistFore = 0.75
Interviewer.prototype.twistHand = 0.75

const VISEMES = ['v_PP', 'v_FF', 'v_TH', 'v_DD', 'v_KK', 'v_CH', 'v_SS', 'v_nn', 'v_RR', 'v_aa', 'v_E', 'v_I', 'v_O', 'v_U']
