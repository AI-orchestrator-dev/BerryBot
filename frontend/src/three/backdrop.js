import * as THREE from 'three'
import { cityTexture, seeded, woodTexture } from './textures'

// The far side of the room is rendered once, blurred like a portrait lens
// would, and shown on a single plane behind the interviewer. It looks like
// shallow depth of field and costs almost nothing per frame.
const DISTANCE = 4.5
const FOV = 62
const ASPECT = 2
const EYE = new THREE.Vector3(0, 1.25, 2.1)

function buildSet() {
  const scene = new THREE.Scene()
  const add = (geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    scene.add(mesh)
    return mesh
  }
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d)
  const paint = (color, roughness = 0.9) => new THREE.MeshStandardMaterial({ color, roughness })
  const rand = seeded(7)
  const z = -2.6

  add(box(14, 7, 0.1), paint('#1c5558'), 0, 2, z)
  add(box(14, 0.1, 8), paint('#6b6257'), 0, -0.05, 0)

  // Window with a view, camera right
  const glass = new THREE.MeshBasicMaterial({ map: cityTexture() })
  glass.color.setScalar(2.1)
  add(new THREE.PlaneGeometry(3.3, 3.3), glass, 2.55, 1.95, z + 0.07)
  const frame = paint('#12302f', 0.6)
  ;[0.87, 1.95, 3.1, 4.23].forEach((x) => add(box(0.07, 3.4, 0.12), frame, x, 1.95, z + 0.12))
  ;[0.28, 2.55, 3.62].forEach((y) => add(box(3.4, 0.07, 0.12), frame, 2.55, y, z + 0.12))
  // Sheer curtain on the near edge of the window
  for (let i = 0; i < 9; i += 1) {
    add(new THREE.CylinderGeometry(0.05, 0.06, 3.6, 10), paint(i % 2 ? '#e8e6da' : '#d6d8cd'), 0.35 + i * 0.075, 1.9, z + 0.25)
  }

  // Walnut slats and shelves, camera left
  const walnut = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.6 })
  for (let i = 0; i < 16; i += 1) add(box(0.07, 4, 0.06), walnut, -4.9 + i * 0.13, 2, z + 0.1)
  const shelf = (y) => add(box(2.1, 0.05, 0.34), walnut, -1.55, y, z + 0.24)
  const spines = ['#e9e4d6', '#f0a832', '#2f7f80', '#b85a34', '#0f3a3d', '#c9d6d0', '#8a4a2c']
  ;[0.75, 1.35, 1.95, 2.55].forEach((y, row) => {
    shelf(y)
    let x = -2.5
    const end = [-0.9, -1.35, -0.75, -1.2][row]
    while (x < end) {
      const w = 0.035 + rand() * 0.045
      const h = 0.26 + rand() * 0.16
      if (rand() > 0.12) add(box(w, h, 0.2), paint(spines[Math.floor(rand() * spines.length)]), x, y + 0.025 + h / 2, z + 0.24)
      x += w + 0.006
    }
  })
  const lampGlow = new THREE.MeshBasicMaterial({ color: '#ffc878' })
  lampGlow.color.multiplyScalar(5)
  add(new THREE.SphereGeometry(0.11, 24, 16), lampGlow, -1.02, 1.52, z + 0.26)
  add(new THREE.SphereGeometry(0.075, 24, 16), lampGlow, -0.72, 2.68, z + 0.26)
  const glow = new THREE.PointLight('#ffb35a', 2.2, 4, 1.8)
  glow.position.set(-1, 1.6, z + 0.7)
  scene.add(glow)

  // Tall plant between shelf and window
  const leaf = new THREE.SphereGeometry(1, 10, 8)
  for (let i = 0; i < 46; i += 1) {
    const mesh = add(leaf, paint(['#2f6b4c', '#48885c', '#1f4f3c', '#6fa06a'][i % 4], 0.6), -0.1 + (rand() - 0.5) * 0.75, 0.65 + rand() * 1.25, z + 0.45 + rand() * 0.3)
    mesh.scale.set(0.05 + rand() * 0.04, 0.17 + rand() * 0.1, 0.02)
    mesh.rotation.set(rand() - 0.5, rand() * 3, (rand() - 0.5) * 2.2)
  }
  add(new THREE.CylinderGeometry(0.2, 0.16, 0.45, 24), paint('#d9ddd6'), -0.1, 0.3, z + 0.5)

  // String of warm ceiling lights gives the lens something to turn into discs
  for (let i = 0; i < 7; i += 1) add(new THREE.SphereGeometry(0.035, 12, 8), lampGlow, -4.4 + i * 0.62, 3.05 + Math.sin(i * 1.3) * 0.08, z + 0.8)

  scene.add(new THREE.HemisphereLight('#dfeeee', '#6e5a45', 1.25))
  const sun = new THREE.DirectionalLight('#ffe2b0', 1.7)
  sun.position.set(3, 4, 3)
  scene.add(sun)
  return scene
}

const blurMaterial = (map) => new THREE.ShaderMaterial({
  uniforms: { map: { value: map }, aspect: { value: ASPECT }, radius: { value: 0.0135 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D map; uniform float aspect; uniform float radius; varying vec2 vUv;
    void main(){
      vec3 sum = vec3(0.0); float total = 0.0;
      for (int i = 0; i < 220; i++) {
        float r = sqrt((float(i) + 0.5) / 220.0);
        float a = float(i) * 2.39996323;
        vec2 offset = vec2(cos(a) / aspect, sin(a)) * r * radius;
        vec3 c = min(texture2D(map, vUv + offset).rgb, vec3(6.0));
        float w = 1.0 + dot(c, vec3(0.33)) * 1.4;
        sum += c * w; total += w;
      }
      gl_FragColor = vec4(sum / total, 1.0);
    }`,
  depthTest: false,
  depthWrite: false,
})

export function createBackdrop(renderer) {
  const width = 1536
  const height = width / ASPECT
  const options = { type: THREE.HalfFloatType, colorSpace: THREE.NoColorSpace }
  const sharp = new THREE.WebGLRenderTarget(width, height, { ...options, samples: 4 })
  const soft = new THREE.WebGLRenderTarget(width, height, options)
  const camera = new THREE.PerspectiveCamera(FOV, ASPECT, 0.1, 30)
  camera.position.copy(EYE)
  const set = buildSet()

  const previous = { target: renderer.getRenderTarget(), tone: renderer.toneMapping, shadows: renderer.shadowMap.enabled }
  renderer.toneMapping = THREE.NoToneMapping
  renderer.setRenderTarget(sharp)
  renderer.render(set, camera)
  const quadScene = new THREE.Scene()
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blurMaterial(sharp.texture))
  quad.frustumCulled = false
  quadScene.add(quad)
  renderer.setRenderTarget(soft)
  renderer.render(quadScene, new THREE.Camera())
  renderer.setRenderTarget(previous.target)
  renderer.toneMapping = previous.tone

  sharp.dispose()
  quad.geometry.dispose()
  quad.material.dispose()
  set.traverse((node) => {
    if (!node.isMesh) return
    node.geometry.dispose()
    node.material.map?.dispose()
    node.material.dispose()
  })

  const planeHeight = 2 * DISTANCE * Math.tan(THREE.MathUtils.degToRad(FOV / 2))
  return {
    texture: soft.texture,
    size: [planeHeight * ASPECT, planeHeight],
    position: [EYE.x, EYE.y, EYE.z - DISTANCE],
    dispose: () => soft.dispose(),
  }
}
