import { roundHoles, scoreName, totals } from '../domain/scoring'
import type { Course, Round } from '../domain/types'
import { playerTotal } from '../state/log'

/** A score with the classic scorecard marking: circle for birdie, square for bogey, none for par. */
function Mark({ v, par }: { v?: number | null; par: number }) {
  if (!v) return null
  const name = scoreName(v, par)
  // The marking is drawn, so screen readers hear the name too.
  const spoken = { eagle: 'eagle or better', birdie: 'birdie', par: 'par', bogey: 'bogey', double: 'double bogey', triple: 'triple bogey or worse' }[name]
  return <span className={`sn ${name}`}>{v}<span className="visually-hidden">, {spoken}</span></span>
}

/** Laid out like a paper scorecard: holes across, one row each for par, you, putts and your group. */
export function Card({ round, course, onHole, putts = true, quiet }: { /** Leave your totals out: the running score is hidden. */ quiet?: boolean; round: Round; course?: Course; onHole?: (i: number) => void; putts?: boolean }) {
  const holes = roundHoles(round, course)
  const group = round.group ?? []
  const first = (n: string) => n.split(/\s+/)[0]
  const halves = holes.length > 9 ? [[0, 9], [9, 18]] : [[0, holes.length]]
  const all = totals(holes, round.scores)
  const marked = round.scores.some((s, i) => s?.strokes && holes[i] && s.strokes !== holes[i].par) ||
    group.some((p) => p.strokes.some((v, i) => v && holes[i] && v !== holes[i].par))
  return (
    <>
      {halves.map(([a, b], hi) => {
        const t = totals(holes, round.scores, a, b)
        const name = course?.nines[round.nineOrder[hi]]?.name ?? (hi ? 'Back nine' : 'Front nine')
        const sumLabel = holes.length > 9 ? (hi ? 'In' : 'Out') : 'Tot'
        const last = hi === halves.length - 1 && halves.length > 1
        const range = holes.slice(a, b).map((h, i) => ({ h, n: a + i }))
        const cur = (n: number) => (onHole && round.current === n ? 'current' : undefined)
        return (
          <div key={a} className="group table-wrap">
            <table className="sc across card-grid">
              <caption>{name}</caption>
              <tbody>
                <tr className="head">
                  <th scope="row">Hole</th>
                  {range.map(({ n }) => (
                    <th key={n} scope="col" className={cur(n)}>
                      {onHole ? (
                        <button className="cell-btn" onClick={() => onHole(n)} aria-label={`Go to hole ${n + 1}`}>{n + 1}</button>
                      ) : n + 1}
                    </th>
                  ))}
                  <th scope="col" className="sum">{sumLabel}</th>
                  {last && <th scope="col" className="sum">Tot</th>}
                </tr>
                <tr className="par">
                  <th scope="row">Par</th>
                  {range.map(({ h, n }) => <td key={n} className={cur(n)}>{h.par}</td>)}
                  <td className="sum">{t.par}</td>
                  {last && <td className="sum">{totals(holes, round.scores).par}</td>}
                </tr>
                <tr className="you">
                  <th scope="row">{group.length ? 'You' : 'Score'}</th>
                  {range.map(({ h, n }) => <td key={n} className={cur(n)}><Mark v={round.scores[n]?.strokes} par={h.par} /></td>)}
                  <td className="sum">{quiet ? '' : t.strokes || ''}</td>
                  {last && <td className="sum">{quiet ? '' : all.strokes || ''}</td>}
                </tr>
                {putts && <tr className="putts">
                  <th scope="row">Putts</th>
                  {range.map(({ n }) => <td key={n} className={cur(n)}>{round.scores[n]?.putts ?? ''}</td>)}
                  <td className="sum">{t.putts || ''}</td>
                  {last && <td className="sum">{all.putts || ''}</td>}
                </tr>}
                {group.map((p) => (
                  <tr key={p.id} className="player">
                    <th scope="row" className="player-name" title={p.name}>{first(p.name)}</th>
                    {range.map(({ h, n }) => <td key={n} className={cur(n)}><Mark v={p.strokes[n]} par={h.par} /></td>)}
                    <td className="sum">{playerTotal(p, a, b).strokes || ''}</td>
                    {last && <td className="sum">{playerTotal(p, 0, holes.length).strokes || ''}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })}
      {marked && (
        <p className="sc-key" aria-label="Score markings: two circles eagle, circle birdie, no mark par, square bogey, two squares double bogey, filled square triple or worse">
          <span><i className="sn eagle" />Eagle</span>
          <span><i className="sn birdie" />Birdie</span>
          <span><i className="sn bogey" />Bogey</span>
          <span><i className="sn double" />Double</span>
          <span><i className="sn triple" />Triple+</span>
        </p>
      )}
    </>
  )
}
