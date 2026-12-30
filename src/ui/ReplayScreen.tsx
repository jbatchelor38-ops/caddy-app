import { useEffect, useMemo, useState } from 'react'
import { shotName, whatHappened } from '../domain/caddyLog'
import { adviceTaken, replayRound, shotConditions, shotResult } from '../domain/replay'
import type { ReplayShot } from '../domain/replay'
import { roundHoles, toParLabel } from '../domain/scoring'
import type { Course, Round } from '../domain/types'
import { deleteLiveShot, pendingShot, removeShot, shotUse } from '../state/game'
import { roundLog } from '../state/log'
import { roundShots } from '../state/plan'
import { useStore } from '../state/store'
import { displayYards } from './format'
import { HolePicture } from './HolePicture'
import { ChevronLeft, ChevronRight } from './icons'
import { MapView } from './MapView'
import { scrollToTop, ShotFields } from './RoundEditor'
import { SafeBoundary } from './SafeBoundary'

/** Every shot you tracked in a round: all of them in one list, or a hole at a time on the map. */
export function ReplayScreen({ round, course, live, onBack }: { round: Round; /** Still being played. */ live?: boolean; course: Course | undefined; onBack: () => void }) {
  const { data, update } = useStore()
  const units = data.settings.units
  const fmt = (y: number) => displayYards(y, units)
  const holes = useMemo(
    () => replayRound({ holes: roundHoles(round, course), scores: round.scores, shots: roundShots(data, round.id), log: roundLog(data, round.id) }),
    [data, round, course],
  )
  const [idx, setIdx] = useState(() => Math.max(0, live ? (holes[round.current]?.shots.length ? round.current : holes.findLastIndex((h) => h.shots.length)) : holes.findIndex((h) => h.shots.length)))
  const [picked, setPicked] = useState<string>()
  const [all, setAll] = useState(true)
  /** The shot whose details are showing, and whether they're being changed. */
  const [open, setOpen] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [sure, setSure] = useState(false)
  useEffect(() => { scrollToTop() }, [])
  const h = holes[idx]
  const trail = useMemo(
    () => h?.shots.map((s) => ({ id: s.shot.id, n: s.n, from: s.shot.from, to: s.shot.to, on: s.shot.id === picked })),
    [h, picked],
  )
  // The last shot was deleted: nothing left to show here.
  const none = !holes.some((x) => x.shots.length)
  useEffect(() => { if (none) onBack() }, [none, onBack])
  if (!h) return null
  const go = (i: number) => {
    setIdx(i)
    setPicked(undefined)
  }
  const { hole, score } = h
  const nine = course?.nines[round.nineOrder[Math.floor(idx / 9)]]?.name
  const yards = hole.yards?.[round.tee]
  const line = [
    nine && `${nine} ${hole.number}`,
    `Par ${hole.par}`,
    yards ? fmt(yards) : '',
  ].filter(Boolean).join(' \u00b7 ')
  const card = [
    live && round.quiet ? '' : score.strokes ? `Score ${score.strokes} (${toParLabel(score.strokes, hole.par)})` : 'No score',
    score.putts !== undefined ? `${score.putts} ${score.putts === 1 ? 'putt' : 'putts'}` : '',
    score.penalties ? `${score.penalties} ${score.penalties === 1 ? 'penalty' : 'penalties'}` : '',
  ].filter(Boolean).join(' \u00b7 ')
  const played = holes.filter((x) => x.shots.length)
  // While you play, the shot you'd want to fix is on the hole you just played.
  if (live) played.reverse()
  /** Hit, and not walked to yet. */
  const waiting = (i: number) => (live ? pendingShot(data, round, i + 1)?.id : undefined)
  const toggle = (id: string) => setPicked((p) => (p === id ? undefined : id))
  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Scorecard</button></div>
        <div className="stack">
          <h1 className="large-title">Tracked Shots</h1>
          <span className="secondary">{round.courseName}, {new Date(round.startedAt).toLocaleDateString()}</span>
        </div>
      </header>
      <div className="segmented" role="group" aria-label="How to show the shots">
        <button type="button" aria-pressed={all} onClick={() => setAll(true)}>All Shots</button>
        <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>By Hole</button>
      </div>
      {all && (
        <>
          <div className="all-shots">
            {played.map((x) => (
              <section key={x.index} aria-label={`Hole ${x.index + 1}`}>
                <h2 className="group-label">
                  Hole {x.index + 1} · Par {x.hole.par}{x.score.strokes && !(live && round.quiet) ? ` · Score ${x.score.strokes}` : ''}
                </h2>
                <div className="group">
                  <HolePicture h={x} open={x.shots.find((s) => s.shot.id === open)?.shot.id} fmt={fmt} />
                  <ol className="replay-list">
                    {x.shots.map((s) => (
                      <li key={s.shot.id}>
                        <ShotLine s={s} going={s.shot.id === waiting(x.index)} open={open === s.shot.id} onOpen={() => { setSure(false); setEditing(false); setOpen((id) => (id === s.shot.id ? undefined : s.shot.id)) }} fmt={fmt} />
                        {open === s.shot.id && (
                          <div className="shot-more">
                            <ShotWords s={s} going={s.shot.id === waiting(x.index)} fmt={fmt} />
                            <div className="shot-more-row">
                              <button
                                type="button"
                                className="btn-small"
                                onClick={() => {
                                  setIdx(x.index)
                                  setPicked(s.shot.id)
                                  setAll(false)
                                  scrollToTop()
                                }}
                              >Show on Map</button>
                              <button type="button" className="btn-small" aria-expanded={editing} onClick={() => { setSure(false); setEditing((e) => !e) }}>{editing ? 'Done' : 'Edit Shot'}</button>
                            </div>
                            {editing && (
                              <div className="replay-fields">
                                <ShotFields s={s.shot} n={s.n} title={<span>Club</span>} change={update} onDelete={() => setSure(true)} />
                                {sure && (
                                  <div className="replay-sure" role="alert">
                                    <span className="small">Delete this shot? This can&rsquo;t be undone.</span>
                                    <button className="btn-small" onClick={() => setSure(false)}>Keep It</button>
                                    <button className="text-btn shot-delete" onClick={() => { update((d) => (live ? deleteLiveShot(d, round, s.shot.id) : removeShot(d, s.shot.id))); setOpen(undefined); setEditing(false); setSure(false) }}>Delete Shot</button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              </section>
            ))}
          </div>
          <p className="footnote">Tap a shot for its details, to see it on the map, or to fix it. Distances are to scale; how high a shot is drawn isn&rsquo;t measured. A mishit or part swing stays out of that club&rsquo;s distances.</p>
        </>
      )}
      {!all && <div className="two-col">
        <div className="col">
          <div className="card replay-head">
            <div className="card-head">
              <button className="round-btn" disabled={idx === 0} onClick={() => go(idx - 1)} aria-label="Previous hole"><ChevronLeft /></button>
              <div className="stack center" role="status">
                <span className="card-title">Hole {idx + 1}</span>
                <span className="secondary small">{line}</span>
                <span className="small replay-score">{card}</span>
              </div>
              <button className="round-btn" disabled={idx === holes.length - 1} onClick={() => go(idx + 1)} aria-label="Next hole"><ChevronRight /></button>
            </div>
          </div>
          {course && (h.shots.length > 0 || (hole.tee && hole.green.middle)) && (
            <SafeBoundary message={'The map couldn\u2019t be shown. Your shots are listed below.'}>
              <div className="replay-map">
                <MapView
                  holeKey={`replay:${round.id}:${idx}`}
                  courseCenter={course.center}
                  tee={hole.tee}
                  green={hole.green}
                  imagery={data.settings.imagery}
                  onTap={() => setPicked(undefined)}
                  trail={trail}
                  onTrail={toggle}
                />
              </div>
            </SafeBoundary>
          )}
        </div>
        <div className="col">
          {h.shots.length > 0 && (
            <ol className="group replay-list">
              {h.shots.map((s) => (
                <li key={s.shot.id}>
                  {s.gapBefore && <p className="replay-gap">A shot before this one wasn&rsquo;t tracked.</p>}
                  <ShotRow s={s} going={s.shot.id === waiting(idx)} on={s.shot.id === picked} onPick={() => toggle(s.shot.id)} fmt={fmt} />
                </li>
              ))}
            </ol>
          )}
          {h.notes.length > 0 && (
            <>
              <h2 className="group-label">Caddy Log</h2>
              <ul className="group debrief-list">
                {h.notes.map((e) => (
                  <li key={e.id}><b>{shotName(e)}.</b> {whatHappened(e, fmt)}{e.note ? ` \u201c${e.note}\u201d` : ''}</li>
                ))}
              </ul>
            </>
          )}
          {h.missing && <p className="footnote">{h.missing}</p>}
          {h.shots.length > 0 && <p className="footnote">Each line joins where you hit from and where the ball was found. It isn&rsquo;t the ball&rsquo;s path, and distances are straight lines measured by GPS.</p>}
        </div>
      </div>}
    </div>
  )
}

/** A shot in one short line. Its number and color match its arc in the picture. */
function ShotLine({ s, going, open, onOpen, fmt }: { s: ReplayShot; /** Hit, and not walked to yet. */ going: boolean; open: boolean; onOpen: () => void; fmt: (y: number) => string }) {
  const use = shotUse(s.shot)
  const about = use === 'mishit' ? 'Mishit' : use === 'part' ? 'Part Swing' : ''
  return (
    <button type="button" className="row-item shot-line" aria-expanded={open} onClick={onOpen}>
      <span className={`shot-n ${use}`} aria-hidden="true">{s.n}</span>
      <span className="visually-hidden">Shot {s.n}: </span>
      <span className="shot-club">{s.shot.clubName}</span>
      {about && <span className={`shot-pill ${use}`}>{about}</span>}
      {s.left !== undefined && s.left < 8 && <span className="shot-pill clean">On the Green</span>}
      {s.yards === undefined && <span className="secondary small">{going ? 'On its way' : 'Finish not marked'}</span>}
      <b className="num">{s.yards !== undefined ? fmt(s.yards) : ''}</b>
      <ChevronRight size={16} />
    </button>
  )
}

/** Everything known about a shot, a line for each thing. */
function ShotWords({ s, going, fmt }: { s: ReplayShot; going: boolean; fmt: (y: number) => string }) {
  const result = going ? 'Tap At My Ball when you reach it' : shotResult(s, fmt)
  const advice = adviceTaken(s.shot)
  const lines = [
    // The label beside the club already says it.
    result === 'Mishit' || result === 'Part swing' ? '' : result,
    s.left === undefined ? '' : s.left < 8 ? 'Finished by the middle of the green' : `Left ${fmt(s.left)} to the middle`,
    advice && (advice.taken ? 'You hit the caddy\u2019s club' : `The caddy had ${advice.club}`),
    shotConditions(s.shot, fmt).join(' \u00b7 '),
    ...s.notes.map((e) => [whatHappened(e, fmt), e.note ? `\u201c${e.note}\u201d` : '', e.plan ? `Plan: ${e.plan}` : ''].filter(Boolean).join(' \u00b7 ')),
  ].filter(Boolean)
  return lines.length ? <ul className="shot-words">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul> : null
}

function ShotRow({ s, going, on, onPick, fmt }: { s: ReplayShot; on: boolean; onPick: () => void; /** Hit, and not walked to yet. */ going?: boolean; fmt: (y: number) => string }) {
  const result = going ? 'Tap At My Ball when you reach it' : shotResult(s, fmt)
  const advice = adviceTaken(s.shot)
  const about = shotConditions(s.shot, fmt)
  const more = [
    ...(advice ? [advice.taken ? 'The caddy\u2019s club' : `The caddy had ${advice.club}`] : []),
    ...about,
  ]
  return (
    <>
      <button className={on ? 'row-item replay-shot on' : 'row-item replay-shot'} aria-pressed={on} onClick={onPick}>
        <span className="replay-n" aria-hidden="true">{s.n}</span>
        <span className="stack">
          <span><span className="visually-hidden">Shot {s.n}: </span>{s.shot.clubName}</span>
          {result && <span className="secondary small">{result}</span>}
          {s.left !== undefined && <span className="secondary small">{s.left < 8 ? 'Finished by the middle of the green' : `Left ${fmt(s.left)} to the middle`}</span>}
          {more.length > 0 && <span className="secondary small">{more.join(' \u00b7 ')}</span>}
        </span>
        <b className="num">{s.yards !== undefined ? fmt(s.yards) : '\u2013'}</b>
      </button>
      {s.notes.map((e) => (
        <p key={e.id} className="replay-note">
          {[whatHappened(e, fmt), e.note ? `\u201c${e.note}\u201d` : '', e.plan ? `Plan: ${e.plan}` : ''].filter(Boolean).join(' \u00b7 ')}
        </p>
      ))}
    </>
  )
}
