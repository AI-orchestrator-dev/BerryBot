import { visionFiles } from './eyes'

// Looks for other people in the camera picture. The eye tracker only finds faces
// about as near as the candidate, so this goes over the picture in overlapping
// squares, where a small face in the background is large enough to be found.

const SQUARE = 256 // pixels each square is scaled to
const SURE = 0.6 // confidence a face needs
const SQUARES_AT_ONCE = 2 // per sample, so slow computers keep up

let finder
export function loadFaceFinder() {
  finder ??= import('@mediapipe/tasks-vision')
    .then(({ FaceDetector }) => FaceDetector.createFromOptions(visionFiles, {
      baseOptions: { modelAssetPath: '/models/face_detector.tflite', delegate: 'CPU' },
      runningMode: 'IMAGE',
      minDetectionConfidence: SURE,
    }))
    .catch((error) => {
      finder = undefined // the next round can try again
      throw error
    })
  return finder
}

// Corners of squares two thirds as high as the picture, at least a third overlapping.
export function squaresFor(width, height) {
  const side = Math.round((Math.min(width, height) * 2) / 3)
  const starts = (length) => {
    const steps = Math.ceil((length - side) / (side * 0.55))
    return Array.from({ length: steps + 1 }, (_, i) => (steps ? Math.round(((length - side) * i) / steps) : 0))
  }
  return starts(height).flatMap((y) => starts(width).map((x) => ({ x, y, side })))
}

export function boxOf(landmarks, width, height) {
  let [left, top, right, bottom] = [1, 1, 0, 0]
  for (const { x, y } of landmarks) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  return { x: left * width, y: top * height, width: (right - left) * width, height: (bottom - top) * height }
}

const area = (box) => box.width * box.height

// Two boxes are one face when a good part of the smaller lies in the larger.
export function sameFace(a, b) {
  const across = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const down = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return across > 0 && down > 0 && across * down > Math.min(area(a), area(b)) * 0.3
}

// Remembers faces over several looks at the picture. A face counts once two
// looks have found it, and is gone when two in a row have not.
export class FaceWatch {
  constructor(detector) {
    this.detector = detector
    this.faces = []
    this.look = 0
    this.next = 0
    this.size = ''
    this.canvas = Object.assign(document.createElement('canvas'), { width: SQUARE, height: SQUARE })
    this.pen = this.canvas.getContext('2d', { willReadFrequently: true })
  }

  note(box) {
    const known = this.faces.find((face) => sameFace(face.box, box))
    if (!known) this.faces.push({ box, first: this.look, last: this.look })
    else Object.assign(known, { box, last: this.look })
  }

  scan(video, width, height) {
    if (this.size !== `${width}x${height}`) {
      this.size = `${width}x${height}`
      this.squares = squaresFor(width, height)
      this.next = 0
    }
    for (let i = 0; i < SQUARES_AT_ONCE; i += 1) {
      const { x, y, side } = this.squares[this.next]
      this.pen.drawImage(video, x, y, side, side, 0, 0, SQUARE, SQUARE)
      for (const { boundingBox: found } of this.detector.detect(this.canvas).detections) {
        const scale = side / SQUARE
        this.note({ x: x + found.originX * scale, y: y + found.originY * scale, width: found.width * scale, height: found.height * scale })
      }
      this.next = (this.next + 1) % this.squares.length
      if (!this.next) {
        this.look += 1
        return
      }
    }
  }

  // The candidate is the largest face the eye tracker found; me is its index, or
  // -1. others are the boxes of everyone else, count is everyone in the picture.
  update(video, tracked) {
    const { videoWidth: width, videoHeight: height } = video
    const boxes = tracked.map((landmarks) => boxOf(landmarks, width, height))
    const me = boxes.reduce((best, box, i) => (best < 0 || area(box) > area(boxes[best]) ? i : best), -1)
    boxes.forEach((box, i) => { if (i !== me) this.note(box) })
    if (this.detector) this.scan(video, width, height)
    else this.look += 0.25
    this.faces = this.faces.filter((face) => this.look - face.last <= 2)
    const others = this.faces.filter((face) => face.last > face.first && !(me >= 0 && sameFace(face.box, boxes[me]))).map((face) => face.box)
    // Without a tracked face, a single one is the candidate turned away.
    return { me, others, count: me >= 0 ? others.length + 1 : others.length > 1 ? others.length : 0 }
  }
}
