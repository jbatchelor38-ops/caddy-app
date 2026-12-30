import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { holePicture, placeNumbers } from '../domain/holePicture'
import type { ReplayHole } from '../domain/replay'
import { shotUse } from '../state/game'

const HEIGHT = 138
const GROUND = 116
/** Room for the tee on the left and the green on the right. */
const LEFT = 22
const RIGHT = 46

/** The hole from the side, with each tracked shot as a numbered arc. The rows under it say the same in words. */
export function HolePicture({ h, open, fmt }: { h: ReplayHole; /** The shot whose details are showing. */ open?: string; fmt: (y: number) => string }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(434)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setWidth(Math.max(240, Math.round(el.clientWidth)))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const p = useMemo(() => holePicture(h), [h])
  const x = (v: number) => LEFT + v * (width - LEFT - RIGHT)
  const arcs = p.shots.map((s) => {
    const a = x(s.from)
    const b = s.to === undefined ? a : x(s.to)
    return { ...s, a, b, up: s.to === undefined ? 0 : Math.min(74, 8 + (s.yards ?? 0) * 0.32) }
  })
  const last = arcs[arcs.length - 1]
  const left = h.shots[h.shots.length - 1]?.left
  const flag = p.flag === undefined ? undefined : x(p.flag)
  const tops = arcs.map((s) => ({ x: (s.a + s.b) / 2, y: GROUND - s.up }))
  // The flag takes its spot first, so a number never hides it.
  const pin = flag === undefined ? [] : [{ x: flag + 5, y: GROUND - 24 }]
  const numbers = placeNumbers([...pin, ...tops], { width, top: 15, bottom: GROUND - 32 }).slice(pin.length)
  const room = flag !== undefined && last?.to !== undefined ? flag - last.b : 0
  return (
    <div className="hole-picture" ref={box} aria-hidden="true">
      <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`}>
        <rect className="hp-grass" y={GROUND} width={width} height={HEIGHT - GROUND} />
        {flag !== undefined && (
          <>
            <path className="hp-green" d={`M${flag - 30} ${GROUND}H${flag + 30}`} />
            <path className="hp-pole" d={`M${flag} ${GROUND}v-28`} />
            <path className="hp-flag" d={`M${flag} ${GROUND - 28}l13 5-13 5z`} />
          </>
        )}
        {p.tee !== undefined && <circle className="hp-tee" cx={x(p.tee)} cy={GROUND} r="4" />}
        {arcs.map((s) => s.gapFrom !== undefined && (
          <g key={s.id}>
            <path className="hp-gap" d={`M${x(s.gapFrom)} ${GROUND - 2}H${s.a}`} />
            {s.a - x(s.gapFrom) > 96 && <text textAnchor="middle" x={(x(s.gapFrom) + s.a) / 2} y={GROUND - 10}>Not tracked</text>}
          </g>
        ))}
        {room > 96 && left !== undefined && <text textAnchor="middle" x={last.b + room / 2} y={GROUND - 10}>{fmt(left)} left</text>}
        {arcs.map((s, i) => {
          const at = numbers[i]
          const top = tops[i]
          const away = Math.hypot(at.x - top.x, at.y - top.y) > 14
          return (
            <g key={s.id} className={`hp-shot ${shotUse(h.shots[i].shot)}${open && open !== s.id ? ' dim' : ''}`}>
              {away && <path className="hp-lead" d={`M${at.x} ${at.y}L${top.x} ${top.y}`} />}
              {s.to !== undefined && <path className="hp-arc" d={`M${s.a} ${GROUND}Q${top.x} ${GROUND - s.up * 2} ${s.b} ${GROUND}`} />}
              <circle className="hp-ball" cx={s.b} cy={GROUND} r="4.5" />
              <circle className="hp-n" cx={at.x} cy={at.y} r="12" />
              <text className="hp-num" textAnchor="middle" x={at.x} y={at.y + 4.5}>{s.n}</text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
