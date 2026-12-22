import { useEffect, useMemo } from 'react'
import { byYear, recentChange, rollingAverage } from '../domain/trends'
import { allRounds, fairwayPoints, full18, greenPoints, ninePoints, puttPoints, rollingRate, scorePoints, strokesTable, toParPoints } from '../state/stats'
import { knownRounds } from '../state/imported'
import { scrollToTop } from './RoundEditor'
import { useStore } from '../state/store'
import { tracking } from '../state/tracking'
import { ChevronLeft } from './icons'
import { CourseAverages } from './CourseAverages'
import { LineChart } from './LineChart'

/** Golfers write a plus handicap with a plus sign: +1.2, not -1.2. */
const plus = (v: number, digits = 0) => (v < 0 ? `+${(-v).toFixed(digits)}` : v.toFixed(digits))

const mean = (vs: number[]) => (vs.length ? Math.round((vs.reduce((a, v) => a + v, 0) / vs.length) * 10) / 10 : undefined)

/** Everything over time: scores, handicap, putting, fairways and greens, by year, and strokes for every set of tees. */
export function StatsScreen({ onBack }: { onBack: () => void }) {
  const { data } = useStore()
  // Open at the top, not wherever the last page was scrolled to.
  useEffect(() => {
    scrollToTop()
  }, [])
  const rounds = useMemo(() => allRounds(data), [data])
  const t = useMemo(() => tracking(data), [data])
  const known = useMemo(() => new Set(knownRounds(data).map((r) => r.courseId)), [data])
  const scores = scorePoints(rounds)
  const last10 = scores.slice(-10).map((p) => p.value)
  // Over par, not strokes, so a round at a shorter course doesn't look like progress.
  const change = recentChange(toParPoints(rounds), 5)
  const nines = ninePoints(rounds)
  const putts = puttPoints(rounds)
  const fairways = fairwayPoints(rounds)
  const greens = greenPoints(rounds)
  const years = byYear(scores)
  const hcp = t.handicap
  // A nine that waited for a partner is posted later; plot it then, not before.
  const hcpPoints = hcp.history.reduce<{ at: number; value: number }[]>(
    (acc, h) => [...acc, { at: Math.max(h.at, acc[acc.length - 1]?.at ?? h.at), value: h.index }],
    [],
  )
  const rated = data.courses.filter((c) => c.nines.some((n) => n.ratings && Object.keys(n.ratings).length))

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Back</button></div>
        <h1 className="large-title">Stats &amp; Trends</h1>
        <p className="secondary">{rounds.length} rounds, {full18(rounds).length} of them full 18s</p>
      </header>

      <div className="tiles">
        <div className="tile"><span>Avg, last 10</span><b>{mean(last10) ?? '–'}</b></div>
        <div className="tile"><span>Best 18</span><b>{scores.length ? Math.min(...scores.map((p) => p.value)) : '–'}</b></div>
        <div className="tile mine"><span>Index (est.)</span><b>{hcp.index !== undefined ? plus(hcp.index, 1) : '–'}</b></div>
        <div className="tile"><span>Putts, last 10</span><b>{mean(putts.slice(-10).map((p) => p.value)) ?? '–'}</b></div>
      </div>
      {change !== undefined && (
        <p className="footnote">
          {Math.abs(change) < 1.5
            ? 'Your last 5 full 18s are about the same, against par, as the 5 before. Tiles and charts are 18-hole rounds.'
            : `Your last 5 full 18s average ${Math.abs(change)} strokes ${change < 0 ? 'better' : 'worse'}, against par, than the 5 before.`}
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
        <p className="footnote">Your score trend shows once there are two full 18-hole rounds, played here or imported from 18Birdies. Nine-hole rounds get their own chart.</p>
      )}

      {nines.length >= 2 && (
        <>
          <span className="group-label">Score, 9 holes</span>
          <div className="group chart-card">
            <LineChart label="strokes" points={nines} average={rollingAverage(nines, 5)} averageLabel="5-round average" />
          </div>
        </>
      )}

      {hcpPoints.length >= 2 && (
        <>
          <span className="group-label">Handicap Index, estimated</span>
          <div className="group chart-card">
            <LineChart label="index" points={hcpPoints} format={(v) => plus(v, 1)} />
          </div>
          <p className="footnote">
            Worked out again after each score posted, the World Handicap System way (best 8 of your last 20). Lower is better. Not an
            official index, and the first few points jump around until there are 20 scores.
            {t.nextCourseHandicap?.lowerWith ? ` Next time on ${t.nextCourseHandicap.where}, a ${t.nextCourseHandicap.lowerWith} or better would lower it.` : ''}
          </p>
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
            <LineChart label="of fairways" points={fairways} average={rollingRate(rounds, 'fairways', 5)} averageLabel="5-round average" format={(v) => `${v}%`} domain={[0, 100]} />
          </div>
        </>
      )}

      {greens.length >= 3 && (
        <>
          <span className="group-label">Greens in regulation</span>
          <div className="group chart-card">
            <LineChart label="of greens" points={greens} average={rollingRate(rounds, 'greens', 5)} averageLabel="5-round average" format={(v) => `${v}%`} domain={[0, 100]} />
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

      {data.courses
        .filter((c) => known.has(c.id))
        .map((c) => <CourseAverages key={c.id} data={data} courseId={c.id} name={c.name} />)}

      {hcp.index !== undefined &&
        rated.map((course) => {
          const rows = strokesTable(course, hcp.index!)
          const tees = course.tees.filter((tee) => rows.some((r) => r.strokes[tee] !== undefined))
          if (!tees.length) return null
          return (
            <div key={course.id}>
              <span className="group-label">Course handicap at {course.name}</span>
              <div className="group table-wrap">
                <table className="sc">
                  <thead>
                    <tr><th scope="col">Nines</th>{tees.map((tee) => <th key={tee} scope="col">{tee}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.label}>
                        <th scope="row">{r.label}</th>
                        {tees.map((tee) => <td key={tee}>{r.strokes[tee] !== undefined ? plus(r.strokes[tee]!) : '–'}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="footnote">
                Strokes you get from your {plus(hcp.index!, 1)} index on each pair of nines (either order) and each nine alone, using the
                course and slope ratings on the course page. Net stroke-play events usually give 95% of this.
              </p>
            </div>
          )
        })}
    </div>
  )
}
