import { Fragment, useEffect, useMemo, useState } from 'react'
import { gapReport, MIN_GAP_SHOTS, OVERLAP_YARDS } from '../domain/gapping'
import type { Gap, GapIssue } from '../domain/gapping'
import { gameSummary } from '../state/game'
import { scrollToTop } from './RoundEditor'
import { useStore } from '../state/store'
import { ChevronLeft } from './icons'
import { choiceName, clubFor, SWINGS, wedgeChart } from '../domain/wedges'
import type { GapClub } from '../domain/gapping'

const GAP_LABEL: Record<Gap['kind'], string> = { ok: 'Good', overlap: 'Overlap', wide: 'Wide', big: 'Big gap' }
const ISSUE_CLASS: Record<GapIssue['kind'], string> = { overlap: 'overlap', wide: 'wide', big: 'big', 'short-end': 'wide', 'too-many': 'big' }

/** Your bag lined up by carry: where the gaps and overlaps are, and what to do about them. */
export function GappingScreen({ onBack, onEdit }: { onBack: () => void; onEdit: () => void }) {
  const { data } = useStore()
  useEffect(() => {
    scrollToTop()
  }, [])
  const stats = useMemo(() => gameSummary(data).stats, [data])
  const canTrack = useMemo(() => gapReport(data.bag, stats, true).trackedCount > 0, [data.bag, stats])
  const [shots, setShots] = useState(false)
  const useShots = shots && canTrack
  const r = useMemo(() => gapReport(data.bag, stats, useShots), [data.bag, stats, useShots])
  const looks = r.issues.length

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> My Game</button></div>
        <h1 className="large-title">Club Gapping</h1>
        <p className="secondary">Your clubs lined up by carry, to find distances no club covers and clubs that do the same job.</p>
      </header>

      {r.clubs.length < 2 ? (
        <p className="footnote">Put at least two clubs with a carry in your bag to see the gaps.</p>
      ) : (
        <>
          <div className="segmented" role="group" aria-label="Which carries to use">
            <button aria-pressed={!useShots} onClick={() => setShots(false)}>Bag numbers</button>
            <button aria-pressed={useShots} disabled={!canTrack} onClick={() => setShots(true)}>My shots</button>
          </div>
          {!canTrack && (
            <p className="footnote">
              My Shots unlocks once a club has {MIN_GAP_SHOTS} good logged shots. Log shots from the Caddy tab during a round.
            </p>
          )}

          <div className="tiles three">
            <div className="tile"><span>Clubs</span><b>{r.count}</b></div>
            <div className="tile"><span>Avg gap</span><b>{r.averageGap ?? '–'}</b></div>
            <div className={looks ? 'tile weakest' : 'tile'}><span>To look at</span><b>{looks}</b></div>
          </div>

          <h2 className="group-label">Carry ladder</h2>
          <div className="group gap-ladder">
            {r.clubs.map((c, i) => {
              const g = r.gaps[i]
              return (
                <Fragment key={c.club.id}>
                  <div className="row-item gap-club">
                    <span>{c.club.name}</span>
                    <span className="gap-carry">
                      {c.tracked && <span className="gap-src">{c.tracked.shots} shots</span>}
                      <b className={c.tracked ? 'mine' : undefined}>{c.carry}</b>
                      <span className="secondary">yd</span>
                    </span>
                  </div>
                  {g && (
                    <div className={`gap-step ${g.kind}`} aria-label={`${g.yards} yards to ${g.shorter.club.name}: ${GAP_LABEL[g.kind]}`}>
                      <span className="gap-line" aria-hidden="true" />
                      <span className="gap-yards">{g.yards} yd</span>
                      {g.kind !== 'ok' && <span className={`gap-tag ${g.kind}`}>{GAP_LABEL[g.kind]}</span>}
                    </div>
                  )}
                </Fragment>
              )
            })}
          </div>

          <h2 className="group-label">{looks ? 'What to look at' : 'Verdict'}</h2>
          {looks === 0 ? (
            <div className="card">
              <p>Nicely spread. Every neighbour is {r.averageGap ? `about ${r.averageGap} yd` : 'a sensible distance'} apart, with no holes or doubles.</p>
            </div>
          ) : (
            r.issues.map((iss) => (
              <section key={iss.title} className={`card gap-issue ${ISSUE_CLASS[iss.kind]}`}>
                <h3 className="card-title">{iss.title}</h3>
                <p className="practice-why">{iss.text}</p>
              </section>
            ))
          )}
          <button className="btn-tinted" onClick={onEdit}>Edit Carries</button>

          <WedgeSwings clubs={r.clubs} />
          <p className="footnote">
            Irons and wedges usually sit 10 to 15 yd apart, woods and hybrids a little more. Under {OVERLAP_YARDS} yd is an overlap.
            {useShots
              ? ' My Shots uses the middle of your good shots with each club, less a little for roll (more for woods and hybrids, so theirs are rougher). Clubs without enough shots keep the bag number.'
              : ' These are the carries in your bag. Switch to My Shots to see how they fly on the course.'}
          </p>
        </>
      )}
    </div>
  )
}

/** Every wedge at three swing lengths: the short yardages no full swing covers. */
function WedgeSwings({ clubs }: { clubs: GapClub[] }) {
  const rows = wedgeChart(clubs)
  if (!rows.length) return null
  return (
    <>
      <h2 className="group-label">Wedge swings · carry in yards</h2>
      <div className="group table-wrap">
        <table className="sc wedge-table">
          <thead>
            <tr>
              <th scope="col">Wedge</th>
              <th scope="col">Full</th>
              {SWINGS.map((sw) => <th key={sw.key} scope="col"><abbr title={`${sw.name}, lead arm to ${sw.clock}`}>{sw.clock}</abbr></th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.club.id}>
                <th scope="row">{w.club.name}</th>
                <td><b>{w.full}</b></td>
                {w.part.map((y, i) => <td key={SWINGS[i].key}>{y}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="footnote">
        Three backswing lengths, like the hands of a clock: lead arm to 10:30 (three-quarter), 9:00 (half) and 7:30 (quarter).
        These are starting estimates; hit five of each on the range and you'll know your own.
      </p>
    </>
  )
}

const STEP = 5

/** Type a carry and see which club, and which swing, covers it. */
export function ClubFinder({ clubs }: { clubs: GapClub[] }) {
  const longest = clubs[0]?.carry ?? 150
  const [yards, setYards] = useState(() => Math.min(150, longest))
  const pick = clubFor(yards, clubs)
  const set = (v: number) => setYards(Math.max(10, Math.min(400, Math.round(v))))
  return (
    <>
      <div className="card finder spaced">
        <span className="stack">
          <h2 className="feature-title">Which Club?</h2>
          <span className="secondary small">Pick a carry and see the club and swing that covers it</span>
        </span>
        <div className="finder-row">
          <button className="icon-btn finder-step" aria-label={`${STEP} yards less`} onClick={() => set(yards - STEP)}>−</button>
          <label className="finder-input">
            <input
              type="number"
              inputMode="numeric"
              value={yards || ''}
              onChange={(e) => setYards(Number(e.target.value) || 0)}
              onBlur={() => set(yards || 10)}
              aria-label="Carry in yards"
            />
            <span className="secondary">yd carry</span>
          </label>
          <button className="icon-btn finder-step" aria-label={`${STEP} yards more`} onClick={() => set(yards + STEP)}>+</button>
        </div>
        {pick ? (
          <p className="finder-answer" aria-live="polite">
            <b>{choiceName(pick.best).replace(/^./, (c) => c.toUpperCase())}</b>
            <span className="secondary">
              {' '}carries {pick.best.carry}
              {pick.off === 0 ? ', right on it.' : `, ${Math.abs(pick.off)} ${pick.off > 0 ? 'past' : 'short'}.`}
              {pick.other ? ` Or a ${choiceName(pick.other)} (${pick.other.carry}).` : ''}
              {yards > longest + 10 ? ' That is past your longest club.' : ''}
            </span>
          </p>
        ) : (
          <p className="secondary">Add carries to your clubs to use this.</p>
        )}
      </div>
      <p className="footnote">Carry in still air. On the course the caddy also allows for wind, slope and roll.</p>
    </>
  )
}
