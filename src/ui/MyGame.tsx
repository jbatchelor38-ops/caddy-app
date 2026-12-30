import { useEffect, useMemo, useRef, useState } from 'react'
import { mergeImport, parse18Birdies } from '../data/import18birdies'
import { addPlayedCourses } from '../data/playedCourses'
import type { Import18Result } from '../data/import18birdies'
import { KEEP_NEW_SHOTS, measureShot, rollYards, statsForClub } from '../domain/learning'
import type { ClubStats } from '../domain/learning'
import type { Club, Shot } from '../domain/types'
import { MIN_SG_HOLES, SG_CATEGORIES } from '../domain/strokesGained'
import { MIN_MIX_HOLES, MIX_KEYS, MIX_NAMES, scoreMix } from '../domain/scoreMix'
import { clubLogRead, clubLogTip, MIN_CLUB_NOTES } from '../domain/caddyLog'
import { dispersion } from '../domain/dispersion'
import { SWINGS, wedgeChart } from '../domain/wedges'
import { isWedge } from '../domain/learning'
import { LIE_NAMES } from '../domain/lie'
import { byLie, isRisky, MIN_PROFILE_SHOTS, realWorld, recentTrend } from '../domain/profile'
import { gameSummary, setShotUse, SHOT_USES, shotsForClub, shotUse } from '../state/game'
import type { ShotUse } from '../state/game'
import { knownRounds } from '../state/imported'
import { scrollToTop } from './RoundEditor'
import { useStore } from '../state/store'
import { LearnMore } from './LearnMore'
import { ChevronLeft, ChevronRight } from './icons'

const MAX_FILE_BYTES = 20 * 1024 * 1024

/** What the caddy has learned from your rounds and shots, shown as tiles under the bag. */
/** Carry changes the caddy suggests from logged shots. Lives on the Game tab, beside the clubs. */
export function CarrySuggestions({ game, onOpenClub }: { game: ReturnType<typeof gameSummary>; onOpenClub?: (id: string) => void }) {
  const { update } = useStore()
  // The last "Use N" or "Keep N" tap, so it can be taken back.
  const [changed, setChanged] = useState<{ id: string; name: string; from: number; to: number; kept?: boolean }>()
  const setCarry = (id: string, carry: number) =>
    update((d) => ({ ...d, bag: d.bag.map((x) => (x.id === id ? { ...x, carry } : x)) }))
  const setKept = (id: string, kept: Club['kept']) =>
    update((d) => ({
      ...d,
      bag: d.bag.map((x) => {
        if (x.id !== id) return x
        const { kept: _old, ...rest } = x
        return kept ? { ...rest, kept } : rest
      }),
    }))
  const suggestions = game.suggestions.filter((s) => s.club.enabled && s.club.id !== changed?.id)
  return (
    <>
      {changed && (
        <div className="group sugg-card">
          <span className="small">
            {changed.kept
              ? `Kept your ${changed.name} at ${changed.from}. The caddy won't ask again until you log ${KEEP_NEW_SHOTS} more good shots with it.`
              : `Changed your ${changed.name} from ${changed.from} to ${changed.to}.`}
          </span>
          <button
            className="btn-small"
            onClick={() => {
              if (changed.kept) setKept(changed.id, undefined)
              else setCarry(changed.id, changed.from)
              setChanged(undefined)
            }}
          >Undo</button>
        </div>
      )}
      {suggestions.map((sugg) => (
        <div key={sugg.club.id} className="group sugg-card">
          <span className="small">
            <b>{sugg.club.name}: carries about {sugg.yards}, not {sugg.club.carry}.</b> Based on the middle of {sugg.stats.count} shots,
            less {sugg.roll} yd for roll.{onOpenClub ? ' Bad swings in there? Tap Check Shots and switch off the mishits.' : ''}
          </span>
          <span className="sugg-actions">
            <button
              className="btn-small"
              onClick={() => { setCarry(sugg.club.id, sugg.yards); setChanged({ id: sugg.club.id, name: sugg.club.name, from: sugg.club.carry, to: sugg.yards }) }}
            >Use {sugg.yards}</button>
            <button
              className="btn-small quiet"
              onClick={() => {
                setKept(sugg.club.id, { carry: sugg.club.carry, shots: sugg.stats.count })
                setChanged({ id: sugg.club.id, name: sugg.club.name, from: sugg.club.carry, to: sugg.club.carry, kept: true })
              }}
            >Keep {sugg.club.carry}</button>
            {onOpenClub && <button className="btn-small quiet" onClick={() => onOpenClub(sugg.club.id)}>Check Shots</button>}
          </span>
        </div>
      ))}

    </>
  )
}

/** The Scoring & Handicap page, opened from the Game tab: scoring, handicap, short game and what stands out. */
export function MyGameScreen({ onBack, onStats }: { onBack: () => void; onStats: () => void }) {
  const { data } = useStore()
  const game = useMemo(() => gameSummary(data), [data])
  // Open at the top, not wherever the Card page was scrolled to.
  useEffect(() => {
    scrollToTop()
  }, [])
  const { scoring: sc, fairways, greens } = game
  const fwPct = fairways.tracked ? Math.round((fairways.hit / fairways.tracked) * 100) : undefined
  const girPct = greens.tracked ? Math.round((greens.hit / greens.tracked) * 100) : undefined
  // Nothing learned yet.
  const empty = data.shots.length === 0 && data.history.length === 0
  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> My Game</button></div>
        <div className="stack">
          <h1 className="large-title">Scoring &amp; Handicap</h1>
          <span className="secondary">What your rounds and shots say</span>
        </div>
      </header>
      <span className="group-label">Scoring</span>
      {empty ? (
        <p className="footnote">
          Finish rounds or log shots and your averages, fairways, greens and misses show up here.
          You can import your old 18Birdies rounds in Courses &amp; Settings.
        </p>
      ) : (
        <>
          <div className="tiles">
            <div className="tile"><span>Avg score</span><b>{sc.average ?? '–'}</b></div>
            <div className="tile"><span>Fairways</span><b>{fwPct !== undefined ? `${fwPct}%` : '–'}</b></div>
            <div className="tile"><span>GIR</span><b>{girPct !== undefined ? `${girPct}%` : '–'}</b></div>
            <div className="tile"><span>Putts/rd</span><b>{sc.puttsPerRound ?? '–'}</b></div>
          </div>
          <p className="footnote">
            From your last 10 full 18-hole rounds{sc.best ? `. Best: ${sc.best}` : ''}. {sc.rounds} round{sc.rounds === 1 ? '' : 's'} and{' '}
            {data.shots.length} shot{data.shots.length === 1 ? '' : 's'} so far.
          </p>
        </>
      )}

      <ScoreMixSection />

      <TrackingTiles t={game.tracking} />

      {game.insights.length > 0 && (
        <div className="tiles insights">
          {game.insights.map((i) => (
            <div key={i.title} className="tile wide">
              <b>{i.title}</b>
              <span>{i.detail}</span>
            </div>
          ))}
        </div>
      )}

      <div className="group spaced">
        <button className="row-item link" onClick={onStats}>
          <span>Stats &amp; Trends</span>
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

/** Scoring by par 3, 4 and 5, and how a round's scores are made up. */
function ScoreMixSection() {
  const { data } = useStore()
  const mix = useMemo(() => scoreMix(knownRounds(data), data.courses), [data])
  if (mix.holes < MIN_MIX_HOLES) {
    return (
      <>
        <span className="group-label">Scoring by Hole</span>
        <p className="footnote">
          Play a round in the app and your scoring on par 3s, 4s and 5s, and your mix of pars, bogeys and doubles, show up here.
          Imported 18Birdies rounds join in once you add which nines they were, on the Card tab.
        </p>
      </>
    )
  }
  const most = Math.max(...MIX_KEYS.map((k) => mix.per18[k]), 1)
  const rounds = Math.round((mix.holes / 18) * 10) / 10
  return (
    <>
      <span className="group-label">Scoring by Par</span>
      <div className="tiles three">
        {mix.byPar.map((p) => (
          <div
            key={p.par}
            className={p.par === mix.hardest ? 'tile weakest' : 'tile'}
            aria-label={p.toPar !== undefined ? `Par ${p.par}s: ${signed(p.toPar)} a hole, average ${p.average}, from ${p.holes} holes` : `Par ${p.par}s: not enough holes yet`}
          >
            <span>Par {p.par}s</span>
            <b>{p.toPar !== undefined ? signed(p.toPar) : '–'}</b>
            <span className="tile-sub">{p.average !== undefined ? `avg ${p.average.toFixed(1)}` : `${p.holes} holes`}</span>
          </div>
        ))}
      </div>
      <span className="group-label">Score Mix · a round</span>
      <div className="group mix">
        {MIX_KEYS.map((k) => (
          <div key={k} className="row-item mix-row">
            <span className="mix-name">{MIX_NAMES[k]}</span>
            <span className="mix-track" aria-hidden="true">
              <span className={`mix-fill ${k}`} style={{ width: `${(mix.per18[k] / most) * 100}%` }} />
            </span>
            <b className="mix-num">{mix.per18[k].toFixed(1)}</b>
          </div>
        ))}
      </div>
      <LearnMore
        short={
          <>
            Over par a hole on each type{mix.hardest ? `; par ${mix.hardest}s cost you the most` : ''}.
            {mix.penaltiesPer18 !== undefined ? ` ${mix.penaltiesPer18} penalty strokes a round.` : ''}
          </>
        }
      >
        From your last {mix.holes} scored holes (about {rounds} round{rounds === 1 ? '' : 's'} of 18), shown per 18 holes.
        Imported 18Birdies rounds count once you add which nines they were, on the Card tab.
        Cutting one double a round to a bogey is worth a stroke a round, the same as an extra birdie, and usually much easier.
      </LearnMore>
    </>
  )
}

const SG_NAMES = { offTee: 'Off the tee', approach: 'Approach', shortGame: 'Short game', putting: 'Putting' } as const
// A true minus sign: a hyphen sits too short and far from the number.
const signed = (n: number) => (n > 0 ? `+${n.toFixed(1)}` : n < 0 ? `\u2212${Math.abs(n).toFixed(1)}` : '0.0')
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–')

/** Handicap, strokes gained and short game, under My Game. */
function TrackingTiles({ t }: { t: ReturnType<typeof gameSummary>['tracking'] }) {
  const [showScores, setShowScores] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const { handicap: h, sg, short } = t
  const imported = h.recent.filter((l) => l.source === '18birdies').length
  const waiting = SG_CATEGORIES.filter((k) => sg.perRound[k] === undefined)
  return (
    <>
      <span className="group-label">Handicap &amp; Short Game</span>
      <div className="tiles">
        <button className="tile mine" onClick={() => setShowScores(!showScores)} aria-expanded={showScores} aria-label={h.index !== undefined ? `Handicap estimate ${h.index}. ${showScores ? 'Hide' : 'Show'} the scores behind it.` : 'Handicap: not enough scores yet'}>
          <span>Handicap ›</span><b>{h.index !== undefined ? h.index.toFixed(1) : '–'}</b>
        </button>
        <div className="tile"><span>Up &amp; down</span><b>{pct(short.upDowns, short.upDownChances)}</b></div>
        <div className="tile"><span>Scrambling</span><b>{pct(short.scrambles, short.scrambleChances)}</b></div>
        <div className="tile"><span>3-putts/rd</span><b>{short.puttHoles >= 9 ? ((short.threePutts / short.puttHoles) * 18).toFixed(1) : '–'}</b></div>
      </div>
      <LearnMore
        short={h.index !== undefined
          ? `An estimate from your last ${h.recent.length} score${h.recent.length === 1 ? '' : 's'}, not an official index.${t.nextCourseHandicap ? ` On ${t.nextCourseHandicap.where} you get ${t.nextCourseHandicap.strokes} strokes.` : ''}`
          : 'Three scores are needed for a handicap.'}
      >
        {h.index !== undefined
          ? `Worked out the World Handicap System way${imported ? ` (${imported} scores from 18Birdies)` : ''}: the best ${h.recent.filter((l) => l.counts).length} count.`
          : 'Finish rounds on rated tees, or import your 18Birdies rounds in Courses & Settings.'}
        {t.nextCourseHandicap?.lowerWith ? ` A ${t.nextCourseHandicap.lowerWith} or better there would lower your index.` : ''}
        {t.unrated ? ` ${t.unrated} round${t.unrated === 1 ? ' is' : 's are'} left out because those tees have no rating; add it on the course page.` : ''}
        {h.tooShort ? ` ${h.tooShort} round${h.tooShort === 1 ? ' is' : 's are'} too short to count: the rules need a finished nine.` : ''}
        {h.recent.some((l) => l.played) ? ' When you play 10 to 17 holes, the rest are filled in with your expected score. That part is an approximation, because the exact hole ratings aren\u2019t published.' : ''}
        {h.ninesWaiting ? ' One nine-hole round is waiting for another nine to make an 18.' : ''}
        {' '}Tap Handicap for the scores behind it. Up and down: on in one from off the green, then one putt (or holed it).
        Scrambling: par or better after missing the green.
      </LearnMore>
      {showScores && h.recent.length > 0 && (
        <div className="group">
          {(showAll ? h.recent : h.recent.filter((l) => l.counts)).map((l) => (
            <div key={l.id} className={l.counts ? 'row-item' : 'row-item off'}>
              <span className="stack">
                <span>{l.label}</span>
                <span className="secondary small">
                  {new Date(l.at).toLocaleDateString()}
                  {l.ags !== undefined ? ` · adjusted score ${l.ags}${l.holes === 9 ? ' for 9' : ''}` : ''}
                  {l.played ? ` · ${l.played} holes, the rest expected` : ''}
                  {l.source === '18birdies' ? (l.ags === undefined ? ' · 18Birdies\u2019 own figure' : ' · from 18Birdies') : ''}
                  {l.counts ? ' · counts' : ''}
                </span>
              </span>
              <b>{l.differential.toFixed(1)}</b>
            </div>
          ))}
          {!showAll && h.recent.length > h.recent.filter((l) => l.counts).length && (
            <button className="row-item link" onClick={() => setShowAll(true)}>
              <span>Show all {h.recent.length} recent scores</span>
            </button>
          )}
        </div>
      )}

      <span className="group-label">Strokes Gained</span>
      <div className="tiles">
        {SG_CATEGORIES.map((k) => {
          const v = sg.level !== undefined ? sg.vsLevel[k] : sg.perRound[k]
          return (
            <div key={k} className={k === sg.weakest ? 'tile weakest' : 'tile'}>
              <span>{SG_NAMES[k]}</span>
              <b>{v !== undefined ? signed(v) : '–'}</b>
            </div>
          )
        })}
      </div>
      <LearnMore
        short={sg.weakest
          ? `${SG_NAMES[sg.weakest]} is where you lose the most for your level: the part to practice.`
          : sg.level !== undefined
            ? `Strokes a round better (+) or worse (\u2212) than a typical ${Math.round(sg.level)} handicap, estimated.`
            : 'Strokes a round gained or lost against a tour pro.'}
      >
        {sg.weakest && sg.level !== undefined ? `Numbers are strokes a round better (+) or worse (\u2212) than a typical ${Math.round(sg.level)} handicap. ` : ''}
        {sg.level !== undefined ? 'What a typical golfer at your level loses in each part is an estimate, so read these to the nearest half stroke. ' : ''}
        {sg.level === undefined ? 'Once you have a handicap, it compares you with golfers at your level instead. ' : ''}
        {waiting.length > 0 &&
          `Still to come: ${waiting.map((k) => `${SG_NAMES[k].toLowerCase()} (${sg.holes[k]} of ${MIN_SG_HOLES[k]} ${k === 'offTee' || k === 'approach' ? 'par 4s and 5s' : 'holes'})`).join(', ')}. It needs putts and the first putt on each hole. For the tee and approach on par 4s and 5s, also log your drive with the Caddy tab's shot logging and mark Tee shot on the card.`}
      </LearnMore>
    </>
  )
}

export function ClubShots({ club, stats, onBack }: { club: Club; stats: ClubStats[]; onBack: () => void }) {
  const { data, update } = useStore()
  const shots = shotsForClub(data, club)
  const s = statsForClub(stats, club)
  const roll = rollYards(club.name)
  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> My Game</button></div>
        <h1 className="large-title">{club.name}</h1>
      </header>
      {s && s.count > 0 && <span className="group-label">Clean Strikes</span>}
      {s && s.count > 0 && (
        <div className="tiles">
          <div className="tile"><span>In your bag</span><b>{club.carry || '–'}</b></div>
          <div className="tile mine"><span>Typical</span><b>{s.count >= 3 ? Math.round(s.middle) : '–'}</b></div>
          <div className="tile"><span>Usual range</span><b className="range">{s.count >= 3 ? `${Math.round(s.low)}–${Math.round(s.high)}` : '–'}</b></div>
          <div className="tile"><span>Clean shots</span><b>{s.count}</b></div>
        </div>
      )}
      {s && s.count > 0 && (
        <p className="footnote">
          In Your Bag is the carry you entered. Typical and Usual Range are measured by GPS to where the ball
          stopped, so they include roll.
          {roll !== undefined && s.count >= 3 ? ` Less about ${roll} yd of roll, that's an estimated carry of ${Math.round(s.middle - roll)}.` : ''}
          {s.dropped ? ` ${s.dropped} shot${s.dropped === 1 ? '' : 's'} far from your bag number (chips, tops, punch outs) left out.` : ''}
          {s.count < 3 ? ' Three good shots are needed for an average.' : ''}
        </p>
      )}
      <RealWorldCard club={club} shots={shots} stats={s} />
      <MissPattern shots={shots} />
      <ClubLog club={club} />
      {isWedge(club.name) && club.carry > 0 && <PartSwings club={club} />}
      {shots.length > 0 && <span className="group-label">Shots</span>}
      {shots.length === 0 ? (
        <p className="footnote">No shots with this club yet. Log them from the Caddy tab during a round.</p>
      ) : (
        <>
          <div className="group">
            {shots.map((s) => {
              const r = measureShot(s)
              const side = r?.lateral !== undefined ? `${Math.abs(Math.round(r.lateral))} ${r.lateral >= 0 ? 'right' : 'left'}` : undefined
              const depth = r?.depth !== undefined ? `${Math.abs(Math.round(r.depth))} ${r.depth >= 0 ? 'long' : 'short'}` : undefined
              return (
                <label key={s.id} className={s.partial ? 'row-item off' : 'row-item'}>
                  <span className="stack">
                    <span>{r ? `${Math.round(r.yards)} yd` : 'Not marked'}{side ? ` · ${side}` : ''}{depth ? `, ${depth}` : ''}</span>
                    <span className="secondary small">
                      {new Date(s.at).toLocaleDateString()}{s.hole ? ` · hole ${s.hole}` : ''}{s.lie ? ` · ${LIE_NAMES[s.lie].toLowerCase()}` : ''}{s.source === '18birdies' ? ' · from 18Birdies' : ''}
                    </span>
                  </span>
                  <select aria-label="What kind of shot it was" value={shotUse(s)} onChange={(e) => update((d) => setShotUse(d, s.id, e.target.value as ShotUse))}>
                    {SHOT_USES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
                  </select>
                </label>
              )
            })}
          </div>
          <p className="footnote">Mark a top or a chunk as a Mishit, and a punch out or half swing you meant as a Part Swing. Mishits stay out of your distances but count toward how reliable the club is.</p>
        </>
      )}
    </div>
  )
}

const CONFIDENCE = { early: 'Early read', fair: 'Fair', good: 'Good' } as const

/** Every honest swing with the club, mishits and all: what to expect on the course. */
function RealWorldCard({ club, shots, stats }: { club: Club; shots: Shot[]; stats?: ClubStats }) {
  const { data } = useStore()
  const p = realWorld(shots, club, stats)
  if (!p) return null
  const lies = byLie(shots, club)
  const trend = recentTrend(shots, club, data.bag)
  const enough = p.shots >= 3
  return (
    <>
      <span className="group-label">Every Swing</span>
      <div className="group">
        <div className="row-item"><span>Mishits</span><b>{p.mishits} of {p.shots}{p.shots >= MIN_PROFILE_SHOTS ? ` (${Math.round(p.rate * 100)}%)` : ''}</b></div>
        {enough && <div className="row-item"><span>Most finish between</span><b>{Math.round(p.low)} and {Math.round(p.high)} yd</b></div>}
        {p.aimed >= 5 && <div className="row-item"><span>Off line</span><b>{p.left} left, {p.right} right of {p.aimed}</b></div>}
        {trend && <div className="row-item"><span>Clean strikes lately</span><b>{Math.abs(trend.yards)} yd {trend.yards > 0 ? 'longer' : 'shorter'}</b></div>}
        {lies.map((l) => <div key={l.lie} className="row-item"><span>{l.lie === 'tee' ? 'Off the tee' : `From ${LIE_NAMES[l.lie].toLowerCase()}`}</span><b>{Math.round(l.middle)} yd ({l.shots})</b></div>)}
        <div className="row-item"><span>Confidence</span><b>{CONFIDENCE[p.confidence]}</b></div>
      </div>
      <p className="footnote">
        {isRisky(p) ? `The caddy won't count on this club to carry water or out of bounds. ` : ''}
        {p.confidence === 'early' ? `The caddy waits for ${MIN_PROFILE_SHOTS} swings before it judges how reliable a club is. ` : ''}
        Your last {p.shots} full swing{p.shots === 1 ? '' : 's'}. A mishit is one you marked{isWedge(club.name) ? '' : ', or one that went less than three quarters of your usual distance'}.
      </p>
    </>
  )
}

/** Where this club's shots finish against where you aimed, as dots on a target. */
function MissPattern({ shots }: { shots: Parameters<typeof dispersion>[0] }) {
  const d = useMemo(() => dispersion(shots), [shots])
  if (d.points.length === 0) return null
  const n = d.points.length
  const size = 200
  const half = size / 2
  const at = (v: number) => half + (v / d.scale) * (half - 8)
  const summary = `${n} aimed shot${n === 1 ? '' : 's'}: ${d.left} left, ${d.onLine} on line, ${d.right} right; ${d.short} short, ${d.pinHigh} pin high, ${d.long} long.`
  return (
    <>
      <span className="group-label">Miss Pattern</span>
      <div className="group disp-card">
        <svg className="disp" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${summary} ${d.verdict ?? ''}`}>
          <circle cx={half} cy={half} r={half - 8} className="disp-ring" />
          <circle cx={half} cy={half} r={(half - 8) / 2} className="disp-ring" />
          <line x1={half} y1={4} x2={half} y2={size - 4} className="disp-axis" />
          <line x1={4} y1={half} x2={size - 4} y2={half} className="disp-axis" />
          <text x={half + 4} y={14} className="disp-label">Long</text>
          <text x={half + 4} y={size - 6} className="disp-label">Short</text>
          <text x={6} y={half - 5} className="disp-label">Left</text>
          <text x={size - 6} y={half - 5} className="disp-label" textAnchor="end">Right</text>
          {/* Up the page is past the target, as it looks from the tee. */}
          {d.points.map((p, i) => <circle key={i} cx={at(p.x)} cy={at(-p.y)} r={4.5} className="disp-dot" />)}
          <circle cx={half} cy={half} r={3} className="disp-aim" />
        </svg>
        <div className="disp-counts" aria-hidden="true">
          <span><b>{d.left}</b> left</span>
          <span><b>{d.onLine}</b> on line</span>
          <span><b>{d.right}</b> right</span>
          <span><b>{d.short}</b> short</span>
          <span><b>{d.pinHigh}</b> pin high</span>
          <span><b>{d.long}</b> long</span>
        </div>
      </div>
      <p className="footnote">
        {d.verdict ? `${d.verdict} ` : ''}Each dot is a shot with an aim point; the middle is where you aimed, and the outer ring is {d.scale} yd.
      </p>
    </>
  )
}

/** What your Caddy Log notes say about this club. */
function ClubLog({ club }: { club: Club }) {
  const { data } = useStore()
  const read = useMemo(() => clubLogRead(data.log, club.name), [data.log, club.name])
  if (read.count === 0) return null
  const tip = clubLogTip(read)
  const bits = [
    read.good ? `${read.good} good` : '',
    read.mishits ? `${read.mishits} mishit${read.mishits === 1 ? '' : 's'}` : '',
    read.left ? `${read.left} left` : '',
    read.right ? `${read.right} right` : '',
    read.short ? `${read.short} short` : '',
    read.long ? `${read.long} long` : '',
    read.trouble ? `${read.trouble} in water or OB` : '',
  ].filter(Boolean)
  return (
    <>
      <span className="group-label">From Your Caddy Log</span>
      <div className="card log-read">
        {tip && <p><b>{tip}</b></p>}
        <p className={tip ? 'secondary small' : undefined}>
          Your last {read.count} note{read.count === 1 ? '' : 's'} with it{bits.length ? `: ${bits.join(', ')}` : ''}.
          {read.count < MIN_CLUB_NOTES ? ` The caddy looks for habits once there are ${MIN_CLUB_NOTES}.` : tip ? '' : ' No habit stands out yet.'}
        </p>
      </div>
    </>
  )
}

/** Part-swing carries for one wedge. */
function PartSwings({ club }: { club: Club }) {
  const row = wedgeChart([{ club, carry: club.carry }])[0]
  if (!row) return null
  return (
    <>
      <span className="group-label">Part Swings</span>
      <div className="group">
        <div className="row-item">
          <span>Full swing</span>
          <b className="num">{row.full} yd</b>
        </div>
        {SWINGS.map((s, i) => (
          <div key={s.key} className="row-item">
            <span className="stack">
              <span>{s.name}</span>
              <span className="secondary small">Lead arm to {s.clock}</span>
            </span>
            <b className="num">{row.part[i]} yd</b>
          </div>
        ))}
      </div>
      <p className="footnote">Starting estimates from your full carry. Hit five of each on the range and adjust, since everyone's are a little different.</p>
    </>
  )
}

/** Picks an 18Birdies data file, shows what's in it, and adds it after a tap. */
/** Import past rounds from an 18Birdies data file. Lives in Courses & Settings, and in the welcome, which explains it itself. */
export function Import18({ explained = false }: { explained?: boolean }) {
  const { data, update } = useStore()
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Import18Result>()
  const [msg, setMsg] = useState('')

  const load = async (f: File) => {
    setMsg('')
    setPending(undefined)
    if (f.size > MAX_FILE_BYTES) {
      setMsg('That file is too big to be an 18Birdies data file.')
      return
    }
    try {
      const parsed = parse18Birdies(JSON.parse(await f.text()), data.bag)
      setPending(parsed)
    } catch (e) {
      setMsg(e instanceof SyntaxError ? "That file couldn't be read. Pick 18Birdies_archive.json." : (e as Error).message)
    }
  }

  const year = (t?: number) => (t ? new Date(t).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '')
  const tracked = pending?.history.filter((h) => h.fairways || h.greens || h.putts !== undefined).length ?? 0

  // Already imported: say so, so it's clear the app remembers.
  const imported = data.history.filter((h) => h.source === '18birdies')
  const importedShots = data.shots.filter((s) => s.source === '18birdies').length
  const lastImport = imported.reduce((m, h) => Math.max(m, h.importedAt ?? 0), 0)
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

  return (
    <>
      {!explained && <span className="group-label">Import from 18Birdies</span>}
      {explained ? null : imported.length > 0 ? (
        <LearnMore short={<b>{imported.length} {imported.length === 1 ? 'round' : 'rounds'} and {importedShots} {importedShots === 1 ? 'shot' : 'shots'} imported{lastImport ? ` on ${day(lastImport)}` : ''}.</b>}>
          They're saved in this app on this device, so there's no need to import again unless you have new
          rounds to add. Each device (and Safari versus the Home Screen app) keeps its own copy: use
          Save Backup and Restore to move them.
        </LearnMore>
      ) : (
        <LearnMore short="Bring in your past rounds once, from your 18Birdies data file.">
          On 18birdies.com/download-account-data, sign in and tap Request My Data. Then pick the
          18Birdies_archive.json file here. Only your rounds and shots are read, on this phone. Your
          account details, friends and chats in that file are ignored.
        </LearnMore>
      )}
      <button className="btn-tinted" onClick={() => input.current?.click()}>{imported.length ? 'Import Newer Rounds' : 'Choose 18Birdies File'}</button>
      <input
        ref={input}
        type="file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void load(f)
        }}
      />
      {pending && (
        <div className="group confirm">
          <p>
            {pending.history.length} rounds from {year(pending.firstAt)} to {year(pending.lastAt)}, {tracked} with fairway,
            green or putt stats, and {pending.shots.length} tracked shots.
            {pending.unmatchedClubs.length > 0 &&
              ` Not in your bag: ${pending.unmatchedClubs.join(', ')}. Those shots are kept under their own name.`}
          </p>
          <div className="btn-row">
            <button
              className="btn-filled"
              onClick={() => {
                // Count against what's saved now; the update merges the same way.
                const added = mergeImport(data, pending)
                const newCourses = addPlayedCourses(data.courses, added.data.history, added.data.shots).length - data.courses.length
                update((d) => {
                  const merged = mergeImport(d, pending).data
                  return { ...merged, courses: addPlayedCourses(merged.courses, merged.history, merged.shots) }
                })
                setPending(undefined)
                setMsg(
                  added.rounds || added.shots
                    ? `Added ${added.rounds} rounds and ${added.shots} shots${newCourses > 0 ? `, and ${newCourses} ${newCourses === 1 ? 'course' : 'courses'} to your course list` : ''}. Save a backup so they're safe.`
                    : 'Those rounds were already here, so nothing changed.',
                )
              }}
            >Import</button>
            <button className="btn-tinted" onClick={() => setPending(undefined)}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <p className="footnote" role="status">{msg}</p>}
    </>
  )
}
