import { useReducedMotion } from 'motion/react'

let webgl
export function hasWebGL() {
  if (webgl === undefined) {
    try {
      const context = document.createElement('canvas').getContext('webgl2')
      webgl = Boolean(context)
      context?.getExtension('WEBGL_lose_context')?.loseContext()
    } catch {
      webgl = false
    }
  }
  return webgl
}

export const useCalm = () => Boolean(useReducedMotion())
