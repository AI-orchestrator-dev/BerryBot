import loaderUrl from '@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url'
import binaryUrl from '@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url'

// Follows the candidate's eyes in the camera picture, inside this browser. Only
// the direction is used: nothing is recorded and no picture leaves the page.

const EYE_TURN = 34 // degrees an eye turns between "straight" and "as far as it goes"
const LIMITS = { side: 20, up: 15, down: 18 } // degrees from the middle of the screen
const DOWN_AT_KEYBOARD = 34 // typing code means looking at the keys now and then
const HOLD = { away: 1.4, no_face: 1.6, extra_face: 0 } // seconds before it counts; FaceWatch already waits
const CALIBRATION_SAMPLES = 12

export const visionFiles = { wasmLoaderPath: loaderUrl, wasmBinaryPath: binaryUrl }

let landmarker
export function loadEyeTracker() {
  landmarker ??= import('@mediapipe/tasks-vision')
    .then(({ FaceLandmarker }) => FaceLandmarker.createFromOptions(
      visionFiles,
      {
        baseOptions: { modelAssetPath: '/models/face_landmarker.task', delegate: 'CPU' },
        runningMode: 'VIDEO',
        numFaces: 2,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      },
    ))
    .catch((error) => {
      landmarker = undefined // the next round can try again
      throw error
    })
  return landmarker
}

const degrees = (radians) => (radians * 180) / Math.PI
const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1]

// Where one face looks, in degrees: head turn plus eye turn. Positive x is the
// candidate's left, positive y is up.
export function readGaze(result, face = 0) {
  const shapes = result.faceBlendshapes?.[face]?.categories
  const matrix = result.facialTransformationMatrixes?.[face]?.data
  if (!shapes || !matrix) return null
  const shape = Object.fromEntries(shapes.map(({ categoryName, score }) => [categoryName, score]))
  const eyeX = (shape.eyeLookOutLeft + shape.eyeLookInRight - shape.eyeLookInLeft - shape.eyeLookOutRight) / 2
  const eyeY = (shape.eyeLookUpLeft + shape.eyeLookUpRight - shape.eyeLookDownLeft - shape.eyeLookDownRight) / 2
  const yaw = degrees(Math.atan2(matrix[8], matrix[10]))
  const pitch = degrees(Math.asin(clamp(matrix[9], -1, 1)))
  return {
    x: yaw + eyeX * EYE_TURN,
    y: pitch + eyeY * EYE_TURN,
    closed: (shape.eyeBlinkLeft + shape.eyeBlinkRight) / 2 > 0.55,
  }
}

// Turns single readings into a steady state and adds up the seconds of each.
export class GazeJudge {
  constructor() {
    this.center = null
    this.samples = []
    this.state = 'on_screen' // on_screen | away | no_face | extra_face
    this.pending = { state: 'on_screen', since: 0 }
    this.reset()
  }

  reset() {
    this.totals = { watched: 0, on_screen: 0, away: 0, no_face: 0, extra_face: 0, look_aways: 0, extra_faces: 0 }
  }

  recalibrate() {
    this.center = null
    this.samples = []
  }

  get progress() {
    return this.center ? 1 : this.samples.length / CALIBRATION_SAMPLES
  }

  calibrate(gaze) {
    if (this.center || gaze.closed) return
    this.samples.push(gaze)
    // Hold still: start over when the eyes wander while the middle is measured.
    const spread = (axis) => Math.max(...this.samples.map((s) => s[axis])) - Math.min(...this.samples.map((s) => s[axis]))
    if (spread('x') > 14 || spread('y') > 16) this.samples = [gaze]
    if (this.samples.length < CALIBRATION_SAMPLES) return
    this.center = { x: median(this.samples.map((s) => s.x)), y: median(this.samples.map((s) => s.y)) }
  }

  // Slow drift, such as leaning back in the chair, moves the centre along.
  follow(gaze) {
    this.center.x += (gaze.x - this.center.x) * 0.004
    this.center.y += (gaze.y - this.center.y) * 0.004
  }

  read(faces, gaze, atKeyboard) {
    if (!faces) return 'no_face'
    if (faces > 1) return 'extra_face'
    if (!gaze || !this.center) return 'on_screen'
    if (gaze.closed) return this.pending.state === 'away' ? 'away' : 'on_screen'
    const x = gaze.x - this.center.x
    const y = gaze.y - this.center.y
    const down = atKeyboard ? DOWN_AT_KEYBOARD : LIMITS.down
    if (Math.abs(x) > LIMITS.side || y > LIMITS.up || y < -down) return 'away'
    this.follow(gaze)
    return 'on_screen'
  }

  // now and the returned state are in seconds; counting only happens in a round.
  update(now, faces, gaze, { counting = false, atKeyboard = false } = {}) {
    if (faces === 1 && gaze) this.calibrate(gaze)
    const seen = this.read(faces, gaze, atKeyboard)
    const elapsed = clamp(now - (this.last ?? now), 0, 1)
    this.last = now
    if (counting) {
      this.totals.watched += elapsed
      this.totals[seen] += elapsed
    }
    if (seen !== this.pending.state) this.pending = { state: seen, since: now }
    if (seen === 'on_screen') this.state = seen
    else if (this.state !== seen && now - this.pending.since >= HOLD[seen]) {
      this.state = seen
      if (counting && seen === 'away') this.totals.look_aways += 1
      if (counting && seen === 'extra_face') this.totals.extra_faces += 1
    }
    return this.state
  }

  // Totals since the last call, ready to send.
  take() {
    const taken = Object.fromEntries(Object.entries(this.totals).map(([key, value]) => [key, Math.round(value * 10) / 10]))
    this.reset()
    return taken
  }
}

const EYE_RINGS = [
  [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
  [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382],
]
const IRISES = [[468, 469], [473, 474]] // centre and one point on the rim

// Draws the tracked eyes over the preview, and a frame around everyone else, so
// it is plain what is measured.
export function drawEyes(canvas, video, landmarks, others, steady) {
  const { videoWidth, videoHeight } = video
  if (canvas.width !== videoWidth || canvas.height !== videoHeight) Object.assign(canvas, { width: videoWidth, height: videoHeight })
  const pen = canvas.getContext('2d')
  pen.clearRect(0, 0, videoWidth, videoHeight)
  pen.strokeStyle = '#ff5a3c'
  pen.lineWidth = Math.max(3, videoWidth / 150)
  for (const { x, y, width, height } of others) {
    pen.beginPath()
    pen.roundRect(x - width * 0.12, y - height * 0.3, width * 1.24, height * 1.42, width * 0.16)
    pen.stroke()
  }
  if (!landmarks) return
  const at = (index) => [landmarks[index].x * videoWidth, landmarks[index].y * videoHeight]
  pen.strokeStyle = steady ? '#7fe3d8' : '#ffb84a'
  pen.fillStyle = pen.strokeStyle
  pen.lineWidth = Math.max(2, videoWidth / 260)
  for (const ring of EYE_RINGS) {
    pen.beginPath()
    ring.forEach((index, i) => (i ? pen.lineTo(...at(index)) : pen.moveTo(...at(index))))
    pen.closePath()
    pen.stroke()
  }
  for (const [center, rim] of IRISES) {
    const [x, y] = at(center)
    const [rx, ry] = at(rim)
    pen.beginPath()
    pen.arc(x, y, Math.max(2, Math.hypot(rx - x, ry - y)), 0, Math.PI * 2)
    pen.stroke()
    pen.beginPath()
    pen.arc(x, y, pen.lineWidth * 1.1, 0, Math.PI * 2)
    pen.fill()
  }
}
