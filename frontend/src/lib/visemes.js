// Turns English text into a mouth-shape timeline. It is a spelling-based
// approximation: good enough to read as speech, with no audio analysis needed.
const RULES = [
  [/^(tion|sion)/, [['v_CH', 1], ['v_nn', 1]]],
  [/^(sh|ch|tch|j)/, [['v_CH', 1.1]]],
  [/^th/, [['v_TH', 1]]],
  [/^(ph|gh(?=$))/, [['v_FF', 1]]],
  [/^(oo|ou|ew|ue)/, [['v_U', 1.4]]],
  [/^(ee|ea|ie|y$)/, [['v_I', 1.4]]],
  [/^(ai|ay|ei|ey)/, [['v_E', 1], ['v_I', 0.7]]],
  [/^(ow|oa|aw|au)/, [['v_O', 1.4]]],
  [/^(ck|qu|k|c(?![eiy])|g|q|x)/, [['v_KK', 0.8]]],
  [/^[bpm]+/, [['v_PP', 0.9]]],
  [/^[fv]+/, [['v_FF', 0.9]]],
  [/^[td]+/, [['v_DD', 0.8]]],
  [/^[sz]+|^c/, [['v_SS', 0.9]]],
  [/^[nl]+/, [['v_nn', 0.8]]],
  [/^r+/, [['v_RR', 0.8]]],
  [/^e$/, []],
  [/^a/, [['v_aa', 1.3]]],
  [/^e/, [['v_E', 1.1]]],
  [/^i|^y/, [['v_I', 1.1]]],
  [/^o/, [['v_O', 1.2]]],
  [/^[uw]/, [['v_U', 1.1]]],
]

const PEAK = { v_aa: 0.62, v_O: 0.7, v_E: 0.6, v_I: 0.6, v_U: 0.75, v_PP: 0.95, v_FF: 0.85 }

export function buildTimeline(text, charsPerSecond = 14.5) {
  const events = []
  const words = []
  const unit = 1 / charsPerSecond
  let time = 0
  const pattern = /[A-Za-z']+|\d+|[.,;:!?]/g
  let match = pattern.exec(text)
  while (match) {
    const token = match[0]
    if (/[.,;:!?]/.test(token)) {
      time += /[.!?]/.test(token) ? 0.42 : 0.2
    } else {
      const start = time
      let rest = token.toLowerCase().replaceAll("'", '')
      while (rest) {
        const rule = RULES.find(([test]) => test.test(rest))
        if (!rule) {
          rest = rest.slice(1)
          continue
        }
        const used = rest.match(rule[0])[0].length
        for (const [name, weight] of rule[1]) {
          const length = weight * unit * 1.25
          events.push({ name, start: time, end: time + length, peak: PEAK[name] || 0.6 })
          time += length
        }
        rest = rest.slice(used)
      }
      if (time === start) time += token.length * unit
      words.push({ index: match.index, end: match.index + token.length, start, stop: time })
      time += unit * 0.5
    }
    match = pattern.exec(text)
  }
  return { events, words, duration: time + 0.15 }
}

export function visemeAt(timeline, time) {
  const weights = {}
  if (!timeline || time < 0) return weights
  for (const event of timeline.events) {
    if (event.start > time + 0.06) break
    if (event.end < time - 0.05) continue
    const middle = (event.start + event.end) / 2
    const half = (event.end - event.start) / 2 + 0.05
    const strength = Math.max(0, 1 - Math.abs(time - middle) / half)
    weights[event.name] = Math.max(weights[event.name] || 0, strength * event.peak)
  }
  return weights
}
