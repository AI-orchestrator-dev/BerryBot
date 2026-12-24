import { useRef, useState } from 'react'

const W = 360
const H = 170
const PAD = { left: 32, right: 10, top: 14, bottom: 26 }
const y = (value) => PAD.top + (1 - value / 100) * (H - PAD.top - PAD.bottom)

// Scores out of 100 over time. One series, so the heading names it and there is no legend.
export default function TrendChart({ title, points, empty }) {
  const [at, setAt] = useState(null)
  const svg = useRef(null)
  if (points.length < 2) return <figure className="trend"><figcaption><h2>{title}</h2></figcaption><p className="quiet">{points.length ? `Your first score is ${points[0].value}. The line starts with your second.` : empty}</p></figure>
  const x = (index) => PAD.left + (index / (points.length - 1)) * (W - PAD.left - PAD.right)
  const last = points.length - 1
  const shown = at == null ? null : points[at]
  function move(event) {
    const box = svg.current.getBoundingClientRect()
    const place = ((event.clientX - box.left) / box.width) * W
    setAt(Math.max(0, Math.min(last, Math.round(((place - PAD.left) / (W - PAD.left - PAD.right)) * last))))
  }
  function key(event) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    event.preventDefault()
    setAt((now) => Math.max(0, Math.min(last, (now ?? last) + step)))
  }
  const ticks = [...new Set(last < 5 ? points.map((_, index) => index) : [0, Math.round(last / 2), last])]
  return <figure className="trend">
    <figcaption><h2>{title}</h2></figcaption>
    <div className="trend-plot">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: from ${points[0].value} to ${points[last].value} over ${points.length} results. Use the arrow keys to read each one.`} tabIndex={0}
        onPointerMove={move} onPointerLeave={() => setAt(null)} onKeyDown={key} onFocus={() => setAt((now) => now ?? last)} onBlur={() => setAt(null)}>
        {[0, 50, 100].map((value) => <g key={value}><line className="trend-grid" x1={PAD.left} x2={W - PAD.right} y1={y(value)} y2={y(value)} /><text x={PAD.left - 8} y={y(value) + 4} textAnchor="end">{value}</text></g>)}
        {ticks.map((index) => <text key={index} x={x(index)} y={H - 6} textAnchor={index === 0 ? 'start' : index === last ? 'end' : 'middle'}>{points[index].label}</text>)}
        {at != null && <line className="trend-cross" x1={x(at)} x2={x(at)} y1={PAD.top} y2={H - PAD.bottom} />}
        <polyline points={points.map((point, index) => `${x(index)},${y(point.value)}`).join(' ')} />
        {points.map((point, index) => (last < 12 || index === last || index === at) && <circle key={point.key} cx={x(index)} cy={y(point.value)} r={index === at ? 5.5 : 4} />)}
        {at == null && <text className="trend-end" x={x(last)} y={y(points[last].value) + (points[last].value > 85 ? 20 : -10)} textAnchor="end">{points[last].value}</text>}
      </svg>
      {shown && <div className="trend-tip" style={{ left: `${(x(at) / W) * 100}%`, top: `${(y(shown.value) / H) * 100}%`, '--shift': `${-(at / last) * 100}%` }}><strong>{shown.value}</strong>{shown.name}<span>{shown.label}</span></div>}
    </div>
    <details className="trend-table"><summary>Show as a table</summary><table><thead><tr><th>Date</th><th>Role</th><th>Score</th></tr></thead><tbody>{points.map((point) => <tr key={point.key}><td>{point.label}</td><td>{point.name}</td><td>{point.value}</td></tr>)}</tbody></table></details>
  </figure>
}
