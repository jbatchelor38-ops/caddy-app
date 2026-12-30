import { shapeWords } from '../domain/roundShape'
import type { HoleMark, ShapeHole } from '../domain/roundShape'

const KEY: [HoleMark, string][] = [['under', 'Birdie+'], ['par', 'Par'], ['bogey', 'Bogey'], ['double', 'Double'], ['more', 'Triple+']]
/** A very big number doesn't squash the rest. */
const MOST = 4

/**
 * The round at a glance: a bar for each hole, up for under par and down for
 * over, with a dot on the line for a par. `small` is the strip in a list row.
 */
export function RoundShape({ shape, small }: { shape: ShapeHole[]; small?: boolean }) {
  const words = shapeWords(shape)
  if (!words) return null
  const nine = shape.length > 9
  return (
    <span className={small ? 'shape small' : 'shape'} role="img" aria-label={`Hole by hole: ${words}`}>
      <span className="shape-bars">
        {shape.map((h, i) => (
          <span key={i} className={nine && i === 9 ? 'shape-hole turn' : 'shape-hole'}>
            <i className={h.mark ?? 'none'} style={{ '--n': Math.min(MOST, Math.abs(h.over ?? 0)) } as React.CSSProperties} />
            {!small && <small>{i + 1}</small>}
          </span>
        ))}
      </span>
      {!small && (
        <span className="shape-key">
          {KEY.map(([m, name]) => {
            const n = shape.filter((h) => h.mark === m).length
            return n > 0 && <span key={m}><i className={m} /><b>{n}</b> {name}</span>
          })}
        </span>
      )}
    </span>
  )
}
