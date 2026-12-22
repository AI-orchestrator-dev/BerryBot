import * as THREE from 'three'

// The room was modelled and lit in Blender: every surface carries a light map
// with ray-traced daylight, so the browser only adds reflections. FILES are
// listed here so the loader can fetch them together.
export const TEXTURES = {
  lightRoom: '/room/light-room.webp',
  lightDesk: '/room/light-desk.webp',
  view: '/room/view.webp',
  floor: '/room/floor.webp',
  floorBumps: '/room/floor-n.webp',
  walnut: '/room/walnut.webp',
  oak: '/room/oak.webp',
  rug: '/room/rug.webp',
  rugBumps: '/room/rug-n.webp',
  leatherBumps: '/room/leather-n.webp',
  plasterBumps: '/room/plaster-n.webp',
  art: '/room/art.webp',
}
const COLOR_MAPS = ['lightRoom', 'lightDesk', 'view', 'floor', 'walnut', 'oak', 'rug', 'art']
const LIGHT_MAX = 4 // the brightest value a light map can hold
const PLATE_MAX = 6 // the same for the out-of-focus pictures

const plaster = { normalMap: 'plasterBumps', normalScale: 0.35, roughness: 0.95 }
const SURFACES = {
  floor: { map: 'floor', normalMap: 'floorBumps', normalScale: 0.7, roughness: 0.5 },
  rug: { map: 'rug', color: '#4f9094', normalMap: 'rugBumps', roughness: 1 },
  plaster,
  petrol: plaster,
  ceiling: { roughness: 1 },
  slat: { map: 'oak', color: '#e0bd98', roughness: 0.55 },
  walnut: { map: 'walnut', roughness: 0.48 },
  leather: { normalMap: 'leatherBumps', normalScale: 0.55, roughness: 0.46 },
  art: { map: 'art', roughness: 0.6 },
}
const LAMPS = { glow: [9, 6.4, 3.4], led: [6, 5.5, 4.6] }

const chunk = THREE.ShaderChunk
// The light map already holds all light, so lamps and sky must not add theirs.
const NO_LAMPS = chunk.lights_fragment_begin.replace(/RE_Direct\([^;]*;/g, '')
const NO_SKY = chunk.lights_fragment_maps
  .replace('irradiance += getIBLIrradiance( geometryNormal );', '')
  .replace('radiance += iblRadiance;', 'radiance += iblRadiance * clamp( dot( lightMapIrradiance, vec3( 0.21 ) ), 0.06, 1.0 );')

export function createFocus() {
  return { uFocus: { value: 0 }, uPlate: { value: null }, uPlateMatrix: { value: new THREE.Matrix4() } }
}

// focus: swaps in a ray-traced, out-of-focus picture of the room, projected
// back onto its walls, once the visitor stands at the desk.
function bake(material, focus) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_fragment_begin>', NO_LAMPS)
      .replace('#include <lights_fragment_maps>', NO_SKY)
    if (material.name === 'petrol') shadeGaps(shader)
    if (focus) project(shader, focus)
  }
  material.customProgramCacheKey = () => `baked-${Boolean(focus)}-${material.name === 'petrol'}`
}

// The gaps between the oak slats are narrower than a light map pixel, so their
// shade is added here: everywhere on that wall but the niche and the top edge.
function shadeGaps(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vWall;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvWall = ( modelMatrix * vec4( transformed, 1.0 ) ).xy;')
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vWall;')
    .replace('#include <color_fragment>', `#include <color_fragment>
      bool niche = abs( vWall.x + 1.8 ) < 0.76 && abs( vWall.y - 1.52 ) < 0.51;
      if ( ! niche && vWall.y < 2.79 ) diffuseColor.rgb *= 0.22;`)
}

function project(shader, focus) {
  Object.assign(shader.uniforms, focus)
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform mat4 uPlateMatrix;\nvarying vec4 vPlate;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvPlate = uPlateMatrix * modelMatrix * vec4( transformed, 1.0 );')
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      uniform float uFocus; uniform sampler2D uPlate; varying vec4 vPlate;
      vec3 plateColor() { return texture2D( uPlate, vPlate.xy / vPlate.w * 0.5 + 0.5 ).rgb * ${PLATE_MAX.toFixed(1)}; }`)
    .replace('void main() {', `void main() {
      if ( uFocus > 0.999 ) {
        gl_FragColor = vec4( plateColor(), 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        return;
      }`)
    .replace('#include <opaque_fragment>', '#include <opaque_fragment>\nif ( uFocus > 0.0 ) gl_FragColor.rgb = mix( gl_FragColor.rgb, plateColor(), uFocus );')
}

export function prepareTextures(textures, maxAnisotropy) {
  for (const [name, texture] of Object.entries(textures)) {
    texture.colorSpace = COLOR_MAPS.includes(name) ? THREE.SRGBColorSpace : THREE.NoColorSpace
    texture.wrapS = texture.wrapT = name.startsWith('light') || name === 'art' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
    texture.flipY = name === 'view'
    texture.anisotropy = Math.min(16, maxAnisotropy)
    if (name.startsWith('light')) texture.channel = 1
    texture.needsUpdate = true
  }
}

export function dressOffice(root, textures, focus) {
  const desk = new THREE.Group()
  const room = new THREE.Group()
  const catchers = new THREE.Group()
  const shade = new THREE.ShadowMaterial({ opacity: 0.42, color: '#0d0703', polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
  const meshes = []
  root.traverse((node) => { if (node.isMesh) meshes.push(node) })
  for (const mesh of meshes) {
    const source = mesh.material
    const isDesk = (mesh.name || mesh.parent.name).startsWith('desk')
    if (LAMPS[source.name]) {
      mesh.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(...LAMPS[source.name]) })
      mesh.material.onBeforeCompile = (shader) => project(shader, focus)
    } else {
      const { map, normalMap, normalScale = 1, color, roughness = source.roughness } = SURFACES[source.name] || {}
      const material = new THREE.MeshStandardMaterial({
        name: source.name, color: (isDesk && source.name === 'walnut' && '#dcc08f') || color || (map ? '#ffffff' : source.color), roughness, metalness: source.metalness,
        map: textures[map] || null, normalMap: textures[normalMap] || null, normalScale: new THREE.Vector2(normalScale, normalScale),
        lightMap: textures[isDesk ? 'lightDesk' : 'lightRoom'], lightMapIntensity: Math.PI * LIGHT_MAX,
        side: source.name === 'leaf' ? THREE.DoubleSide : THREE.FrontSide,
      })
      bake(material, isDesk ? null : focus)
      mesh.material = material
    }
    if (isDesk) desk.add(mesh)
    else room.add(mesh)
    if (isDesk && source.name === 'leather') {
      const catcher = new THREE.Mesh(mesh.geometry, shade)
      catcher.receiveShadow = true
      catcher.position.copy(mesh.position)
      catcher.quaternion.copy(mesh.quaternion)
      catcher.scale.copy(mesh.scale)
      catchers.add(catcher)
    }
  }
  const top = new THREE.Mesh(new THREE.PlaneGeometry(2.28, 0.84).rotateX(-Math.PI / 2), shade)
  top.position.set(0, 0.7432, 0.63)
  top.receiveShadow = true
  catchers.add(top)

  // The city stands on a wide ring around the building.
  const view = new THREE.Mesh(
    new THREE.CylinderGeometry(30, 30, VIEW.top - VIEW.bottom, 96, 1, true),
    new THREE.MeshBasicMaterial({ map: textures.view, side: THREE.BackSide, color: new THREE.Color(2.1, 2.1, 2.1) }),
  )
  view.position.y = (VIEW.top + VIEW.bottom) / 2
  view.rotation.y = VIEW.turn
  textures.view.repeat.x = -1
  view.material.onBeforeCompile = (shader) => project(shader, focus)
  view.material.customProgramCacheKey = () => 'view-focus'
  room.add(view)

  const office = new THREE.Group()
  office.add(room, desk, catchers)
  return office
}
const radians = Math.PI / 180
const VIEW = { bottom: 1.25 - 30 * Math.tan(14 * radians), top: 1.25 + 30 * Math.tan(38 * radians), turn: 0 }

// Where the out-of-focus pictures were taken from in Blender.
const PLATES = {
  welcome: { file: '/room/focus-welcome.webp', from: [-0.5, 1.3, 2.25], to: [0.1, 0.99, 0] },
  interview: { file: '/room/focus-interview.webp', from: [0.1, 1.24, 2.17], to: [0.2, 0.96, 0] },
}
export const plateFor = (shot) => PLATES[shot === 'welcome' ? 'welcome' : 'interview']

export function aimPlate(focus, plate, texture) {
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  const camera = new THREE.PerspectiveCamera(46, 2, 0.1, 60)
  camera.position.set(...plate.from)
  camera.lookAt(...plate.to)
  camera.updateMatrixWorld()
  focus.uPlate.value = texture
  focus.uPlateMatrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
}
