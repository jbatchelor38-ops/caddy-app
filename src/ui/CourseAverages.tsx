import { useState } from 'react'
import type { AppData } from '../state/data'
import { courseAverages } from '../state/stats'

const signed = (v: number) => (v > 0 ? `+${v.toFixed(1)}` : v < 0 ? `\u2212${(-v).toFixed(1)}` : 'E')

/** Each nine and each hole of one course: where the strokes go. */
export function CourseAverages({ data, courseId, name }: { data: AppData; courseId: string; name: string }) {
  const nines = courseAverages(data, courseId)
  const played = nines.filter((n) => n.holes.some((h) => h.played))
  const [pick, setPick] = useState<number | undefined>()
  if (!played.length) return null
  const nine = played.find((n) => n.index === pick) ?? played[0]
  const scored = nine.holes.filter((h) => h.toPar !== undefined)
  const hardest = scored.slice().sort((a, b) => b.toPar! - a.toPar!)[0]
  const easiest = scored.slice().sort((a, b) => a.toPar! - b.toPar!)[0]

  return (
    <>
      <span className="group-label">By nine at {name}</span>
      <div className="group table-wrap">
        <table className="sc">
          <thead>
            <tr><th scope="col">Nine</th><th scope="col">Rounds</th><th scope="col">Average</th><th scope="col">Best</th></tr>
          </thead>
          <tbody>
            {nines.map((n) => (
              <tr key={n.index}>
                <th scope="row">{n.name}</th>
                <td>{n.rounds}</td>
                <td>{n.average !== undefined ? <>{n.average} <span className="secondary small">({signed(n.average - n.par)})</span></> : '–'}</td>
                <td>{n.best ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <span className="group-label">Hole by hole</span>
      {played.length > 1 && (
        <div className="segmented" role="group" aria-label="Nine">
          {played.map((n) => (
            <button key={n.index} aria-pressed={n.index === nine.index} onClick={() => setPick(n.index)}>{n.name}</button>
          ))}
        </div>
      )}
      <div className="group table-wrap">
        <table className="sc">
          <thead>
            <tr>
              <th scope="col">Hole</th><th scope="col">Par</th><th scope="col">Avg</th><th scope="col"><abbr title="Strokes over par">+/−</abbr></th>
              <th scope="col"><abbr title="Par or better">Par or less</abbr></th><th scope="col"><abbr title="Double bogey or worse">Double+</abbr></th>
            </tr>
          </thead>
          <tbody>
            {nine.holes.map((h) => (
              <tr key={h.number}>
                <th scope="row">{h.number}</th>
                <td>{h.par}</td>
                <td>{h.average ?? '–'}</td>
                <td className={h.toPar !== undefined && h.toPar >= 1 ? 'over' : undefined}>{h.toPar !== undefined ? signed(h.toPar) : '–'}</td>
                <td>{h.parOrBetter !== undefined ? `${h.parOrBetter}%` : '–'}</td>
                <td>{h.doubles !== undefined ? `${h.doubles}%` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="footnote">
        {hardest && easiest && hardest !== easiest
          ? `On ${nine.name}, hole ${hardest.number} costs you most (${signed(hardest.toPar!)} a time) and hole ${easiest.number} is your best (${signed(easiest.toPar!)}). `
          : ''}
        From rounds played in the app, and imported rounds once you add which nines they were.
      </p>
    </>
  )
}
