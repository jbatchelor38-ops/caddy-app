import { useState } from 'react'
import type { PointerEvent } from 'react'
import { niceTicks } from '../domain/trends'
import type { Point } from '../domain/trends'

const W = 340
const H = 150
const PAD = { left: 40, right: 10, top: 10, bottom: 22 }

/**
 * A small over-time chart: one dot per round and, optionally, a line for the
 * running average. Touch or hover anywhere to read a round; the latest one
 * is shown to start with. Values sit in plain text above the plot, so
 * nothing relies on color alone.
 */
export function LineChart(props: {
  label: string
  points: Point[]
  average?: Point[]
  averageLabel?: string
  format?: (v: number) => string
  /** Fixed axis range, e.g. 0-100 for a percentage. */
  domain?: [number, number]
}) {
  const fmt = props.format ?? ((v: number) => `${v}`)
  const pts = props.points.slice().sort((a, b) => a.at - b.at)
  const avg = (props.average ?? []).slice().sort((a, b) => a.at - b.at)
  const [sel, setSel] = useState<number | undefined>()
  if (pts.length < 2) return null

  const t0 = pts[0].at
  const t1 = pts[pts.length - 1].at
  const vals = [...pts, ...avg].map((p) => p.value)
  const ticks = niceTicks(props.domain?.[0] ?? Math.min(...vals), props.domain?.[1] ?? Math.max(...vals), 3)
  const lo = ticks[0]
  const hi = ticks[ticks.length - 1]
  const x = (t: number) => PAD.left + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.left - PAD.right)
  const y = (v: number) => PAD.top + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * (H - PAD.top - PAD.bottom)

  const idx = sel ?? pts.length - 1
  const shown = pts[idx]
  const avgAt = avg.filter((a) => a.at <= shown.at).slice(-1)[0]
  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const vx = ((e.clientX - box.left) / box.width) * W
    let best = 0
    pts.forEach((p, i) => {
      if (Math.abs(x(p.at) - vx) < Math.abs(x(pts[best].at) - vx)) best = i
    })
    setSel(best)
  }
  const date = (t: number, year = true) =>
    new Date(t).toLocaleDateString(undefined, year ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', year: '2-digit' })
  const line = avg.map((p, i) => `${i ? 'L' : 'M'}${x(p.at).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')

  return (
    <figure className="chart">
      <figcaption className="chart-read" aria-live="polite">
        <span className="secondary small">{date(shown.at)}</span>
        <span>
          <b>{fmt(shown.value)}</b> {props.label}
          {avgAt ? <span className="secondary"> · {props.averageLabel ?? 'average'} {fmt(avgAt.value)}</span> : null}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${props.label} over time, ${pts.length} rounds from ${date(t0)} to ${date(t1)}`}
        onPointerDown={pick}
        onPointerMove={(e) => (e.buttons || e.pointerType === 'mouse') && pick(e)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line className="chart-grid" x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} />
            <text className="chart-axis" x={PAD.left - 6} y={y(t) + 4} textAnchor="end">{fmt(t)}</text>
          </g>
        ))}
        <text className="chart-axis" x={PAD.left} y={H - 4}>{date(t0, false)}</text>
        <text className="chart-axis" x={W - PAD.right} y={H - 4} textAnchor="end">{date(t1, false)}</text>
        <line className="chart-cursor" x1={x(shown.at)} x2={x(shown.at)} y1={PAD.top} y2={H - PAD.bottom} />
        {pts.map((p, i) => (
          <circle key={i} className="chart-dot" cx={x(p.at)} cy={y(p.value)} r={i === idx ? 5 : 3} />
        ))}
        {line && <path className="chart-line" d={line} />}
        <circle className="chart-sel" cx={x(shown.at)} cy={y(shown.value)} r={5} />
      </svg>
      {avg.length > 0 && (
        <div className="chart-legend" aria-hidden="true">
          <span><i className="dot" /> Each round</span>
          <span><i className="line" /> {props.averageLabel ?? 'Average'}</span>
        </div>
      )}
    </figure>
  )
}
