import * as THREE from 'three'

export function nameCardTexture(name) {
  const el = document.createElement('canvas')
  el.width = 512
  el.height = 180
  const ctx = el.getContext('2d')
  ctx.fillStyle = '#f5f7f4'
  ctx.fillRect(0, 0, 512, 180)
  ctx.fillStyle = '#0c2b2e'
  ctx.textAlign = 'center'
  ctx.font = '650 84px "Bricolage Grotesque Variable", sans-serif'
  ctx.fillText(name, 256, 96)
  ctx.font = '500 30px "Instrument Sans Variable", sans-serif'
  ctx.fillStyle = '#3f6265'
  ctx.fillText('Interviewer', 256, 144)
  const texture = new THREE.CanvasTexture(el)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
