import * as THREE from 'three'

// All surfaces in the room are drawn here at start-up, so the app ships no
// photo textures. A small seeded generator keeps every visit identical.
export function seeded(seed) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

function canvas(width, height) {
  const el = document.createElement('canvas')
  el.width = width
  el.height = height
  return [el, el.getContext('2d')]
}

function toTexture(el, { srgb = true, repeat } = {}) {
  const texture = new THREE.CanvasTexture(el)
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  if (repeat) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.repeat.set(...repeat)
  }
  return texture
}

export function woodTexture() {
  const [el, ctx] = canvas(1024, 512)
  const rand = seeded(11)
  ctx.fillStyle = '#6d4429'
  ctx.fillRect(0, 0, 1024, 512)
  for (let i = 0; i < 900; i += 1) {
    const y = rand() * 512
    const light = rand() > 0.5
    ctx.strokeStyle = light ? `rgba(176,122,78,${rand() * 0.16})` : `rgba(38,20,10,${rand() * 0.2})`
    ctx.lineWidth = 0.4 + rand() * 1.8
    ctx.beginPath()
    const wave = 3 + rand() * 9
    const phase = rand() * 6
    for (let x = 0; x <= 1024; x += 32) {
      const py = y + Math.sin(x / 190 + phase) * wave + Math.sin(x / 61 + phase * 2) * 1.2
      if (x === 0) ctx.moveTo(x, py)
      else ctx.lineTo(x, py)
    }
    ctx.stroke()
  }
  return toTexture(el, { repeat: [1, 1] })
}

export function grainTexture(size = 256, low = 110, high = 150, seed = 5) {
  const [el, ctx] = canvas(size, size)
  const rand = seeded(seed)
  const image = ctx.createImageData(size, size)
  for (let i = 0; i < image.data.length; i += 4) {
    const v = low + rand() * (high - low)
    image.data[i] = image.data[i + 1] = image.data[i + 2] = v
    image.data[i + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  return toTexture(el, { srgb: false, repeat: [6, 6] })
}

// Early-morning city seen through the window. It is blurred later, so only
// large shapes and bright points matter.
export function cityTexture() {
  const [el, ctx] = canvas(1024, 1024)
  const rand = seeded(29)
  const sky = ctx.createLinearGradient(0, 0, 0, 1024)
  sky.addColorStop(0, '#9fc3d0')
  sky.addColorStop(0.45, '#dbe4da')
  sky.addColorStop(0.7, '#f7dfb4')
  sky.addColorStop(1, '#e9c48d')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 1024, 1024)
  const layers = [['#a9bdc0', 430, 200], ['#7d999d', 540, 230], ['#4f7175', 670, 220]]
  layers.forEach(([color, top, spread], depth) => {
    let x = -20
    while (x < 1044) {
      const w = 40 + rand() * 90
      const y = top + rand() * spread
      ctx.fillStyle = color
      ctx.fillRect(x, y, w, 1024 - y)
      for (let wy = y + 14; wy < 1010; wy += 20) {
        for (let wx = x + 8; wx < x + w - 10; wx += 15) {
          if (rand() > 0.72) {
            ctx.fillStyle = `rgba(255,${205 + rand() * 40},150,${0.25 + depth * 0.25})`
            ctx.fillRect(wx, wy, 7, 9)
          }
        }
      }
      x += w + rand() * 12
    }
  })
  return toTexture(el)
}

export function nameCardTexture(name) {
  const [el, ctx] = canvas(512, 180)
  ctx.fillStyle = '#f5f7f4'
  ctx.fillRect(0, 0, 512, 180)
  ctx.fillStyle = '#0c2b2e'
  ctx.textAlign = 'center'
  ctx.font = '650 84px "Bricolage Grotesque Variable", sans-serif'
  ctx.fillText(name, 256, 96)
  ctx.font = '500 30px "Instrument Sans Variable", sans-serif'
  ctx.fillStyle = '#3f6265'
  ctx.fillText('Interviewer', 256, 144)
  return toTexture(el)
}
