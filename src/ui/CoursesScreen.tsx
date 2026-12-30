import { Fragment, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { roundsAt } from '../data/playedCourses'
import type { BigYards, Course, Persona, Settings } from '../domain/types'
import { clubStats } from '../domain/learning'
import { favoriteDistance } from '../domain/favorite'
import { MAX_CADDY_NAME, PERSONAS, cleanCaddyName } from '../domain/persona'
import { SCHEMES, schemeFor } from '../domain/scheme'
import { displayYards } from './format'
import { courseSections } from '../state/courseLibrary'
import { holeMapStatus, mapStatusLabel, mappedHoleCount } from '../state/maps'
import { useStore } from '../state/store'
import { lastSaved } from '../platform/offlineMaps'
import { AboutScreen } from './About'
import { AddCourse } from './AddCourse'
import { Backup } from './Backup'
import { LearnMore } from './LearnMore'
import { PhotoSetting } from './PhotoSetting'
import { CourseEditor } from './CourseEditor'
import { Import18 } from './MyGame'
import { TalkSettings, VoiceSettings } from './VoiceSettings'
import { CheckIcon, ChevronDown, ChevronLeft, ChevronRight, StarIcon } from './icons'

/** Distances to pick from for the shot you like into a green. */
const APPROACH_YARDS = [50, 60, 70, 75, 80, 85, 90, 95, 100, 105, 110, 115, 120, 125, 130, 140, 150]

/** Whether Played Before is open, kept while the app is open so opening a course and coming back keeps it. */
let playedOpen = false

export function CoursesScreen({ onBack, initialOpen, initialCheck = false }: { onBack: () => void; initialOpen?: string; initialCheck?: boolean }) {
  const { data, update } = useStore()
  const [openId, setOpenId] = useState<string | undefined>(initialOpen)
  const [checkOsm, setCheckOsm] = useState(initialCheck)
  const [about, setAbout] = useState(false)
  const [adding, setAdding] = useState(false)
  const [deleted, setDeleted] = useState<{ name: string; course: Course }>()
  const [showPlayed, setShowPlayed] = useState(playedOpen)
  const [find, setFind] = useState('')
  const favorite = useMemo(() => favoriteDistance(data.bag, clubStats(data.shots, data.bag)), [data.bag, data.shots])
  const dist = (y: number) => displayYards(y, data.settings.units)
  const open = data.courses.find((c) => c.id === openId)
  const show = (id: string, check = false) => {
    setAdding(false)
    setDeleted(undefined)
    setCheckOsm(check)
    setOpenId(id)
  }
  if (open) {
    return (
      <CourseEditor
        key={open.id}
        course={open}
        checkOnOpen={checkOsm}
        onClose={() => setOpenId(undefined)}
        onDeleted={() => { setDeleted({ name: open.name, course: open }); setOpenId(undefined) }}
      />
    )
  }
  if (about) return <AboutScreen onBack={() => setAbout(false)} />
  if (adding) return <AddCourse onBack={() => setAdding(false)} onAdded={show} />

  const setSettings = (patch: Partial<Settings>) =>
    update((d) => ({ ...d, settings: { ...d.settings, ...patch } }))

  const { favorites, recent, others, before } = courseSections(data)
  const nines = data.courses.filter((c) => mappedHoleCount(c) > 0).flatMap((c) => c.nines)
  const ready = nines.filter((n) => n.holes.length > 0 && n.holes.every((h) => holeMapStatus(h) === 'full')).length
  const looking = find.trim().toLowerCase()
  const found = looking ? data.courses.filter((c) => c.name.toLowerCase().includes(looking)) : []

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Back</button></div>
        <h1 className="large-title">Courses</h1>
        <div className="head-row">
          <div className="chips">
            <span className="chip">{data.courses.length} {data.courses.length === 1 ? 'course' : 'courses'}</span>
            {nines.length > 0 && <span className="chip">{ready} of {nines.length} started nines fully mapped</span>}
          </div>
        </div>
      </header>
      {deleted && (
        <div className="group undo-row" role="status">
          <span>{deleted.name} deleted.</span>
          <button
            className="btn-small"
            onClick={() => {
              const c = deleted.course
              update((d) => (d.courses.some((x) => x.id === c.id) ? d : { ...d, courses: [...d.courses, c] }))
              setDeleted(undefined)
            }}
          >Undo</button>
        </div>
      )}
      <button className="btn-filled" onClick={() => { setDeleted(undefined); setAdding(true) }}>Add a Course…</button>
      {data.courses.length > 8 && (
        <div className="group">
          <label className="row-item">
            <span className="visually-hidden">Find one of your courses</span>
            <input className="wide-input" type="search" placeholder="Find One of Your Courses" value={find} maxLength={80} onChange={(e) => setFind(e.target.value)} />
          </label>
        </div>
      )}
      {looking ? (
        found.length ? <CourseRows courses={found} onOpen={show} /> : <p className="footnote" role="status">None of your courses match. Tap Add a Course to look for it on the map.</p>
      ) : (
        <>
          {([['Favorites', favorites], ['Recently Played', recent], [favorites.length || recent.length ? 'Other Courses' : 'Your Courses', others]] as const).map(([name, list]) =>
            list.length ? (
              <Fragment key={name}>
                <h2 className="group-label">{name}</h2>
                <CourseRows courses={list} onOpen={show} />
              </Fragment>
            ) : null,
          )}
          {before.length > 0 && (
            <>
              <CourseRows
                courses={before}
                onOpen={show}
                fold={{
                  name: 'Played Before',
                  open: showPlayed,
                  toggle: () => setShowPlayed((playedOpen = !showPlayed)),
                }}
              />
              <p className="footnote">
                The other courses in your 18Birdies rounds. Open one to find it on the map, then map its greens like Star Hill
                to play it with the caddy.
              </p>
            </>
          )}
        </>
      )}

      <span className="group-label">Settings</span>
      <div className="group">
      <div className="row-item">
        <span>Appearance</span>
        <div className="segmented compact" role="group" aria-label="Appearance">
          {([
            ['light', 'Light'],
            ['dark', 'Dark'],
            ['auto', 'Auto'],
          ] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={data.settings.appearance === v} onClick={() => setSettings({ appearance: v })}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="scheme-pick" role="group" aria-labelledby="scheme-label">
        <span id="scheme-label">Colors</span>
        <div className="scheme-list">
          {SCHEMES.map((s) => {
            const on = schemeFor(data.settings.scheme).id === s.id
            return (
              <button key={s.id} type="button" className="scheme" aria-pressed={on} onClick={() => setSettings({ scheme: s.id === 'green' ? undefined : s.id })}>
                <span className="scheme-dot" style={{ '--main': s.main, '--accent': s.accent } as CSSProperties} aria-hidden="true">{on && <CheckIcon />}</span>
                {s.name}
              </button>
            )
          })}
        </div>
      </div>
      <PhotoSetting />
      <label className="row-item">
        <span>Distances in</span>
        <select value={data.settings.units} onChange={(e) => setSettings({ units: e.target.value as Settings['units'] })}>
          <option value="yards">Yards</option>
          <option value="meters">Meters</option>
        </select>
      </label>
      <label className="row-item">
        <span className="stack">
          <span>Biggest number on the Hole tab</span>
          <span className="secondary small">Club picks still go to the middle</span>
        </span>
        <select value={data.settings.bigYards ?? 'middle'} onChange={(e) => setSettings({ bigYards: e.target.value === 'middle' ? undefined : (e.target.value as BigYards) })}>
          <option value="front">Front</option>
          <option value="middle">Middle</option>
          <option value="back">Back</option>
        </select>
      </label>
      <label className="row-item">
        <span>Satellite photos</span>
        <select value={data.settings.imagery} onChange={(e) => setSettings({ imagery: e.target.value as Settings['imagery'] })}>
          <option value="esri">Esri (sharper)</option>
          <option value="usgs">USGS (public domain, US only)</option>
        </select>
      </label>
      <label className="row-item">
        <span className="stack">
          <span>Keep screen on during a round</span>
          {data.settings.batterySaver && <span className="secondary small">Battery saver is letting it sleep</span>}
        </span>
        <span className="switch">
          <input
            type="checkbox"
            checked={data.settings.keepScreenOn && !data.settings.batterySaver}
            disabled={data.settings.batterySaver}
            onChange={(e) => setSettings({ keepScreenOn: e.target.checked })}
          />
        </span>
      </label>
      <label className="row-item">
        <span className="stack">
          <span>Battery saver</span>
          <span className="secondary small">{data.settings.batterySaver ? 'On: the screen may sleep during a round' : 'For a low battery on the back nine'}</span>
        </span>
        <span className="switch">
          <input type="checkbox" checked={Boolean(data.settings.batterySaver)} onChange={(e) => setSettings({ batterySaver: e.target.checked || undefined })} />
        </span>
      </label>
      </div>
      <LearnMore short="Battery saver lets the screen sleep, which saves the most.">
        It also rests GPS while you&rsquo;re on the Card and Game tabs, so yardages take a few seconds to come back, and checks the
        weather every 30 minutes instead of 10. Yardages, club picks and shot tracking work the same. Turning the
        screen down and switching on your iPhone&rsquo;s Low Power Mode help too.
      </LearnMore>
      <p className="footnote">Auto matches your iPhone's light or dark setting. Light is easiest to read in bright sun. Colors change buttons, highlights and your recap card. The map, and green for good or red for trouble, stay the same.</p>

      <span className="group-label">Shot planning</span>
      <div className="group">
        <label className="row-item">
          <span>Landing area on the map</span>
          <span className="switch">
            <input type="checkbox" checked={data.settings.landingArea} onChange={(e) => setSettings({ landingArea: e.target.checked })} />
          </span>
        </label>
        <label className="row-item">
          <span>Zoom in near the green</span>
          <span className="switch">
            <input type="checkbox" checked={data.settings.zoomGreen} onChange={(e) => setSettings({ zoomGreen: e.target.checked })} />
          </span>
        </label>
        <label className="row-item">
          <span>Favorite distance into greens</span>
          <select value={data.settings.approachYards ?? ''} onChange={(e) => setSettings({ approachYards: Number(e.target.value) || undefined })}>
            <option value="">Auto ({dist(favorite.yards)})</option>
            {APPROACH_YARDS.map((y) => <option key={y} value={y}>{dist(y)}</option>)}
          </select>
        </label>
      </div>
      <LearnMore short="The gold area shows where a clean strike will probably finish.">
        A solid edge comes from your own shots. A dashed edge is a rough guess until there are enough of them. It's a
        prediction, not shots you've hit: those are on each club's page. Lay-ups try to leave your favorite distance.
        Auto uses your steadiest wedge once your shots show one, and a full wedge until then.
      </LearnMore>

      <span className="group-label">Plays-like distance</span>
      <div className="group">
        {([
          ['useWind', 'Wind'],
          ['useElevation', 'Uphill and downhill'],
          ['useTemperature', 'Temperature'],
        ] as const).map(([key, label]) => (
          <label key={key} className="row-item">
            <span>{label}</span>
            <span className="switch">
              <input type="checkbox" checked={data.settings[key]} onChange={(e) => setSettings({ [key]: e.target.checked })} />
            </span>
          </label>
        ))}
      </div>
      <p className="footnote">
        The caddy adjusts its club pick for these. Wind and temperature come from{' '}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>, which is sent only the
        course's location to about 1 km. Ground heights come from the US Geological Survey, which is sent
        the tees, greens and targets it looks up and, for slope, where you're standing to about 10 m. Your
        own spots are never saved.
      </p>

      <span className="group-label">Your caddy</span>
      <div className="group">
        <label className="row-item">
          <span>Name</span>
          <input
            key={data.settings.caddyName ?? ''}
            className="name-field"
            defaultValue={data.settings.caddyName ?? ''}
            placeholder="Caddy"
            maxLength={MAX_CADDY_NAME}
            autoCapitalize="words"
            autoComplete="off"
            enterKeyHint="done"
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
            onBlur={(e) => {
              const caddyName = cleanCaddyName(e.target.value)
              e.target.value = caddyName ?? ''
              if (caddyName !== data.settings.caddyName) setSettings({ caddyName })
            }}
          />
        </label>
        <label className="row-item">
          <span>Personality</span>
          <select value={data.settings.persona ?? ''} onChange={(e) => setSettings({ persona: (e.target.value || undefined) as Persona | undefined })}>
            <option value="">Plain</option>
            {PERSONAS.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
          </select>
        </label>
        <div className="row-item">
          <span>Says</span>
          <div className="segmented compact" role="group" aria-label="How much your caddy says">
            <button type="button" aria-pressed={Boolean(data.settings.brief)} onClick={() => setSettings({ brief: true })}>Just the Club</button>
            <button type="button" aria-pressed={!data.settings.brief} onClick={() => setSettings({ brief: undefined })}>And Why</button>
          </div>
        </div>
      </div>
      <p className="footnote">
        {PERSONAS.find(([v]) => v === data.settings.persona)?.[2] ?? 'Just the advice, with nothing added.'} The clubs, the
        numbers and the reasons are the same in every style.{data.settings.brief ? ' Tap Why on the Caddy tab for the reasons.' : ''}
      </p>

      <span className="group-label">Mental game</span>
      <div className="group">
        <label className="row-item">
          <span>Tips during a round</span>
          <select value={data.settings.coachTips ?? 'all'} onChange={(e) => setSettings({ coachTips: e.target.value === 'all' ? undefined : (e.target.value as 'few' | 'off') })}>
            <option value="all">All</option>
            <option value="few">Only After Trouble</option>
            <option value="off">Off</option>
          </select>
        </label>
      </div>
      <p className="footnote">A short word after a bad hole, a pattern like three-putts, or a good run. Only After Trouble keeps the ones for two bad holes in a row, a blow-up and repeated penalties.</p>

      <TalkSettings />
      <VoiceSettings />

      <Import18 />

      <span className="group-label">Backup</span>
      <p className="footnote">
        Your hole maps, clubs and rounds are saved on this phone only. Save a backup to
        Files, iCloud Drive or email now and then, so a cleared browser or a new phone
        doesn't lose them. Voice recordings and your background photo aren't in the file, only the words from the recordings: they stay on this phone.
      </p>
      <Backup />

      <div className="group spaced">
        <button className="row-item link" onClick={() => setAbout(true)}>
          <span>Privacy &amp; Credits</span>
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

function CourseRows({ courses, onOpen, fold }: {
  courses: Course[]
  onOpen: (id: string) => void
  /** Fold the list into one row that opens it. */
  fold?: { name: string; open: boolean; toggle: () => void }
}) {
  const { data } = useStore()
  const shown = !fold || fold.open
  return (
    <div className="group">
      {fold && (
        <button className="row-item link fold-row" aria-expanded={fold.open} onClick={fold.toggle}>
          <span className="fold-name">{fold.name}</span>
          <span className="secondary fold-sum">{courses.length} {courses.length === 1 ? 'course' : 'courses'}</span>
          <ChevronDown size={16} className="disclosure" />
        </button>
      )}
      {shown && courses.map((c) => {
        const holes = c.nines.reduce((n, x) => n + x.holes.length, 0)
        const times = roundsAt(c, data.history) + data.rounds.filter((r) => r.courseId === c.id && r.finishedAt).length
        const saved = lastSaved(c.id)
        const parts = [
          times ? `${times} ${times === 1 ? 'round' : 'rounds'}` : '',
          c.unplaced ? 'Not on the map yet' : mappedHoleCount(c) ? mapStatusLabel(c) : `${holes} holes, none mapped`,
          saved?.saved ? (saved.saved < saved.total ? 'Partly saved for no signal' : 'Saved for no signal') : '',
        ].filter(Boolean)
        return (
          <button key={c.id} className="row-item link" onClick={() => onOpen(c.id)}>
            <span className="stack">
              <span>{c.name}{c.favorite && <span className="fav-mark"><StarIcon size={14} filled /><span className="visually-hidden">, favorite</span></span>}</span>
              <span className="secondary small">{parts.join(' · ')}</span>
            </span>
            <ChevronRight size={16} />
          </button>
        )
      })}
    </div>
  )
}
