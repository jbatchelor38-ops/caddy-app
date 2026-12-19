import { useEffect, useMemo } from 'react'
import { byYear, recentChange, rollingAverage } from '../domain/trends'
import { allRounds, fairwayPoints, full18, greenPoints, puttPoints, scorePoints, strokesTable } from '../state/stats'
import { useStore } from '../state/store'
import { tracking } from '../state/tracking'
import { ChevronLeft } from './icons'
import { LineChart } from './LineChart'

const mean = (vs: number[]) => (vs.length ? Math.round((vs.reduce((a, v) => a + v, 0) / vs.length) * 10) / 10 : undefined)

/** Everything over time: scores, handicap, putting, fairways and greens, by year, and strokes for every set of tees. */
export function StatsScreen({ onBack }: { onBack: () => void }) {
  const { data } = useStore()
  // Open at the top, not wherever the Bag page was scrolled to.
  useEffect(() => document.querySelector('.app main')?.scrollTo(0, 0), [])
  const rounds = useMemo(() => allRounds(data), [data])
  const t = useMemo(() => tracking(data), [data])
  const scores = scorePoints(rounds)
  const last10 = scores.slice(-10).map((p) => p.value)
  const change = recentChange(scores, 5)
  const putts = puttPoints(rounds)
  const fairways = fairwayPoints(rounds)
  const greens = greenPoints(rounds)
  const years = byYear(scores)
  const hcp = t.handicap
  const rated = data.courses.filter((c) => c.nines.some((n) => n.ratings && Object.keys(n.ratings).length))

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Bag</button></div>
        <h1 className="large-title">Stats &amp; Trends</h1>
        <p className="secondary">{rounds.length} rounds, {full18(rounds).length} of them full 18s</p>
      </header>

      <div className="tiles">
        <div className="tile"><span>Last 10</span><b>{mean(last10) ?? '–'}</b></div>
        <div className="tile"><span>Best 18</span><b>{scores.length ? Math.min(...scores.map((p) => p.value)) : '–'}</b></div>
        <div className="tile mine"><span>Handicap</span><b>{hcp.index !== undefined ? hcp.index.toFixed(1) : '–'}</b></div>
        <div className="tile"><span>Putts/rd</span><b>{mean(putts.slice(-10).map((p) => p.value)) ?? '–'}</b></div>
      </div>
      {change !== undefined && (
        <p className="footnote">
          {change === 0
            ? 'Your last 5 rounds average the same as the 5 before.'
            : `Your last 5 rounds average ${Math.abs(change)} stroke${Math.abs(change) === 1 ? '' : 's'} ${change < 0 ? 'better' : 'worse'} than the 5 before.`}
        </p>
      )}

      {scores.length >= 2 ? (
        <>
          <span className="group-label">Score, 18 holes</span>
          <div className="group chart-card">
            <LineChart label="strokes" points={scores} average={rollingAverage(scores, 5)} averageLabel="5-round average" />
          </div>
        </>
      ) : (
        <p className="footnote">Your score trend shows once there are two full 18-hole rounds, played here or imported from 18Birdies.</p>
      )}

      {hcp.history.length >= 2 && (
        <>
          <span className="group-label">Handicap</span>
          <div className="group chart-card">
            <LineChart label="handicap" points={hcp.history.map((h) => ({ at: h.at, value: h.index }))} format={(v) => v.toFixed(1)} />
          </div>
          <p className="footnote">After each score that counts. An estimate worked out the World Handicap System way.</p>
        </>
      )}

      {putts.length >= 3 && (
        <>
          <span className="group-label">Putts, 18 holes</span>
          <div className="group chart-card">
            <LineChart label="putts" points={putts} average={rollingAverage(putts, 5)} averageLabel="5-round average" />
          </div>
        </>
      )}

      {fairways.length >= 3 && (
        <>
          <span className="group-label">Fairways hit</span>
          <div className="group chart-card">
            <LineChart label="of fairways" points={fairways} average={rollingAverage(fairways, 5)} averageLabel="5-round average" format={(v) => `${v}%`} domain={[0, 100]} />
          </div>
        </>
      )}

      {greens.length >= 3 && (
        <>
          <span className="group-label">Greens in regulation</span>
          <div className="group chart-card">
            <LineChart label="of greens" points={greens} average={rollingAverage(greens, 5)} averageLabel="5-round average" format={(v) => `${v}%`} domain={[0, 100]} />
          </div>
        </>
      )}

      {years.length > 0 && (
        <>
          <span className="group-label">By year, full 18s</span>
          <div className="group table-wrap">
            <table className="sc">
              <thead><tr><th scope="col">Year</th><th scope="col">Rounds</th><th scope="col">Average</th><th scope="col">Best</th></tr></thead>
              <tbody>
                {years.map((y) => (
                  <tr key={y.year}><th scope="row">{y.year}</th><td>{y.rounds}</td><td>{y.average}</td><td>{y.best}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {hcp.index !== undefined &&
        rated.map((course) => {
          const rows = strokesTable(course, hcp.index!)
          const tees = course.tees.filter((tee) => rows.some((r) => r.strokes[tee] !== undefined))
          if (!tees.length) return null
          return (
            <div key={course.id}>
              <span className="group-label">Your strokes at {course.name}</span>
              <div className="group table-wrap">
                <table className="sc">
                  <thead>
                    <tr><th scope="col">Nines</th>{tees.map((tee) => <th key={tee} scope="col">{tee}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.label}>
                        <th scope="row">{r.label}</th>
                        {tees.map((tee) => <td key={tee}>{r.strokes[tee] ?? '–'}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="footnote">
                Course Handicap from your {hcp.index!.toFixed(1)} on each pair of nines (either order) and each nine alone, using the
                course and slope ratings on the course page.
              </p>
            </div>
          )
        })}
    </div>
  )
}
