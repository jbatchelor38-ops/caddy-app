import { useEffect, useMemo, useRef, useState } from 'react'
import { inStyle, caddyName } from '../domain/persona'
import { bagFromSeven, MAX_SEVEN, MIN_SEVEN, YARDSTICK } from '../domain/setup'
import type { Club } from '../domain/types'
import { isIPhone } from '../platform/voiceNotes'
import { gameSummary } from '../state/game'
import { needsSetup } from '../state/setup'
import { useStore } from '../state/store'
import { BrandLine } from './BrandLine'
import { AddCourse } from './AddCourse'
import { Backup, quietNudge } from './Backup'
import { displayYards, inUnits, unitShort } from './format'
import { ImportRounds } from './ImportRounds'
import { CarrySuggestions } from './MyGame'
import { AppearanceRow, BigNumberRow, CaddyRows, CoachTipsRow, SchemePick, UnitsRow } from './Personalize'
import { PhotoSetting } from './PhotoSetting'
import { SpeakButton } from './Speak'
import { Backdrop, Tour, WelcomeBar } from './Tour'
import { VoiceSetup } from './VoiceSetup'
import { ChevronLeft } from './icons'

type Step = 'hello' | 'tour' | 'yours' | 'clubs' | 'rounds' | 'course' | 'find' | 'restore'
const STEPS = ['yours', 'clubs', 'rounds', 'course'] as const

/** Opened from an icon on the Home Screen, where iPhone keeps the app's data for good. */
const installed = () =>
  (typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches) || (navigator as { standalone?: boolean }).standalone === true

/**
 * The first time only: what the app does, then making it yours, your clubs,
 * your past rounds and your course. Every step can be skipped, and
 * everything asked here is also in Settings or on the Game tab.
 */
export function Setup({ onDone, onCourse }: { onDone: () => void; onCourse: (id: string, check: boolean) => void }) {
  const { data, update } = useStore()
  const [step, setStep] = useState<Step>('hello')
  const page = useRef<HTMLElement>(null)
  useEffect(() => {
    page.current?.scrollTo(0, 0)
    page.current?.focus({ preventScroll: true })
  }, [step])
  const finish = () => {
    update((d) => ({ ...d, settings: { ...d.settings, setupDone: true } }))
    quietNudge()
    onDone()
  }

  if (step === 'tour') return <Tour onDone={() => setStep('yours')} />

  // These two are also reached from Settings, and look the way they do there.
  if (step === 'find') {
    return (
      <div className="app"><main ref={page} tabIndex={-1} className="welcome-plain">
        <AddCourse from="Back" onBack={() => setStep('course')} onAdded={(id, check) => { finish(); onCourse(id, check) }} />
      </main></div>
    )
  }
  if (step === 'restore') {
    // Something is here now, so the backup went in.
    const back = !needsSetup(data)
    return (
      <div className="app"><main ref={page} tabIndex={-1} className="welcome-plain">
        <div className="page">
          <header className="page-head">
            <div className="nav-row"><button className="text-btn" onClick={() => setStep('hello')}><ChevronLeft size={22} /> Back</button></div>
            <h1 className="large-title">Bring Back Your Caddy</h1>
          </header>
          <p className="body">Pick the backup file you saved, from Files, iCloud Drive or email. You see what&rsquo;s in it before anything changes.</p>
          <Backup />
          {back && <button className="btn-filled" onClick={finish}>Open Caddy</button>}
        </div>
      </main></div>
    )
  }

  if (step === 'hello') {
    return (
      <div className="welcome photo-scope">
        <Backdrop photo="hole" />
        <main className="hello" ref={page} tabIndex={-1}>
          <div className="hello-words">
            <BrandLine />
            <h1>Every Golfer Deserves a Caddy</h1>
            <p>Yardages, advice and a scorecard, from a caddy that gets to know your game.</p>
          </div>
          <div className="hello-actions">
            {isIPhone() && !installed() && (
              <p className="card hello-first"><span><b>On your Home Screen yet?</b> Do that first: in Safari, tap Share, then Add to Home Screen, and open Caddy from there. It keeps its own copy of your setup.</span></p>
            )}
            <button className="btn-filled" onClick={() => setStep('tour')}>Get Started</button>
            <button className="btn-tinted" onClick={() => setStep('restore')}>I Have a Caddy Backup</button>
            <button className="text-btn" onClick={finish}>Skip for Now</button>
            <p className="footnote">Free, with no account and no ads. Your golf stays on this phone.</p>
          </div>
        </main>
      </div>
    )
  }

  const at = STEPS.indexOf(step)
  const next = () => (at === STEPS.length - 1 ? finish() : setStep(STEPS[at + 1]))
  const back = () => setStep(at === 0 ? 'tour' : STEPS[at - 1])
  return (
    <div className="welcome photo-scope">
      <Backdrop photo={step === 'yours' ? 'caddy' : step === 'clubs' ? 'bag' : step === 'rounds' ? 'card' : 'hole'} />
      <main className="welcome-step" ref={page} tabIndex={-1}>
        <div className="page">
          {step === 'yours' && <Yours />}
          {step === 'clubs' && <Clubs />}
          {step === 'rounds' && <Rounds />}
          {step === 'course' && <CourseStep onFind={() => setStep('find')} />}
        </div>
      </main>
      <WelcomeBar
        left="Back"
        onLeft={back}
        middle={<span className="small">{at + 1} of {STEPS.length}</span>}
        next={at === STEPS.length - 1 ? 'Finish' : 'Next'}
        onNext={next}
      />
    </div>
  )
}

const Head = ({ title, words }: { title: string; words: string }) => (
  <header className="page-head">
    <div className="stack">
      <h1 className="large-title">{title}</h1>
      <span className="secondary">{words}</span>
    </div>
  </header>
)

/** Names, looks and how the caddy talks, with a line of its talk that changes as you pick. */
function Yours() {
  const { settings } = useStore().data
  const d = (y: number) => displayYards(y, settings.units)
  const call = settings.brief ? `6 Iron, ${d(163)}.` : `6 Iron. It\u2019s ${d(151)}, and into the wind it plays like ${d(163)}.`
  // The same key whatever the units, so only the style changes what's said around it.
  const line = inStyle(settings.persona, 'call', call, 'welcome')
  return (
    <>
      <Head title="Make It Yours" words="Change any of this later in Settings" />
      <section className="card yours-line" aria-live="polite">
        <span className="secondary small">{caddyName(settings)} says, for example</span>
        <p>{line}</p>
        <SpeakButton text={line} label="Hear It" />
      </section>
      <h2 className="group-label">Your Caddy</h2>
      <div className="group">
        <CaddyRows />
        <CoachTipsRow label="Mental game tips" />
      </div>
      <h2 className="group-label">The Look</h2>
      <div className="group">
        <SchemePick />
        <AppearanceRow />
        <PhotoSetting />
      </div>
      <h2 className="group-label">Yardages</h2>
      <div className="group">
        <UnitsRow />
        <BigNumberRow />
      </div>
      <h2 className="group-label">Talking to Your Caddy</h2>
      <VoiceSetup />
      <p className="footnote">Your phone asks to use the microphone the first time you talk. The download carries on while you do the next steps.</p>
    </>
  )
}

/** One number sizes the whole bag. Each change is saved as it's made. */
function Clubs() {
  const { data, update } = useStore()
  const { bag, settings: { units } } = data
  const [seven, setSeven] = useState('')
  const unit = unitShort(units)
  const toYards = (n: number) => (units === 'yards' ? n : Math.round(n / 0.9144))
  const setBag = (fn: (bag: Club[]) => Club[]) => update((d) => ({ ...d, bag: fn(d.bag) }))
  const inRange = (y: number) => Number.isInteger(y) && y >= MIN_SEVEN && y <= MAX_SEVEN
  const ok = seven !== '' && inRange(toYards(Number(seven)))
  return (
    <>
      <Head title="Your Clubs" words="One number is enough to start" />
      <div className="group">
        <label className="row-item">
          <span className="stack"><span>How far does your 7 iron carry?</span><span className="secondary small">In the air, on a normal swing</span></span>
          <span className="setup-yards">
            <input
              type="number"
              inputMode="numeric"
              placeholder={String(inUnits(155, units))}
              value={seven}
              onChange={(e) => {
                setSeven(e.target.value)
                const y = toYards(Number(e.target.value))
                if (inRange(y)) setBag((b) => bagFromSeven(y, b))
              }}
            />
            <span className="secondary">{unit}</span>
          </span>
        </label>
      </div>
      {seven !== '' && !ok && <p className="footnote warn" role="status">Between {inUnits(MIN_SEVEN, units)} and {inUnits(MAX_SEVEN, units)} {units}.</p>}
      <p className="footnote">
        {ok ? 'The rest are estimated from that. Fix any you know, and switch off the ones you don\u2019t carry.' : 'Not sure? Leave it. These are typical numbers, and the caddy learns yours from the shots you track.'}
      </p>
      <div className="group">
        {bag.map((c) => (
          <div key={c.id} className={c.enabled ? 'row-item club-edit setup-club' : 'row-item club-edit setup-club off'}>
            <span className="setup-name">{c.name}</span>
            <input
              aria-label={`${c.name} carry in ${units}`}
              type="number"
              inputMode="numeric"
              value={c.carry ? inUnits(c.carry, units) : ''}
              onChange={(e) => {
                const carry = Math.min(400, Math.max(0, toYards(Number(e.target.value) || 0)))
                if (c.name === YARDSTICK) setSeven(e.target.value)
                setBag((b) => b.map((x) => (x.id === c.id ? { ...x, carry } : x)))
              }}
            />
            <span className="secondary">{unit}</span>
            <label className="switch">
              <input type="checkbox" checked={c.enabled} onChange={(e) => setBag((b) => b.map((x) => (x.id === c.id ? { ...x, enabled: e.target.checked } : x)))} />
              <span className="visually-hidden">{c.name} in bag</span>
            </label>
          </div>
        ))}
      </div>
      <p className="footnote">Carry something else, like a 5 wood or a 56°? Add or rename clubs on the Game tab{units === 'yards' ? '' : ', which lists them in yards'}.</p>
    </>
  )
}

function Rounds() {
  const { data } = useStore()
  const imported = data.history.length
  const game = useMemo(() => gameSummary(data), [data])
  const better = game.suggestions.some((s) => s.club.enabled)
  return (
    <>
      <Head title="Your Past Rounds" words="Optional, and a head start for your caddy" />
      {imported === 0 && (
        <div className="card about-card">
          <p>Used another golf app? Bring your rounds along, and your caddy starts out knowing your scores.</p>
          <p><b>From 18Birdies</b>, which also brings your tracked shots:</p>
          <ol className="setup-how">
            <li>Go to <a href="https://18birdies.com/download-account-data" target="_blank" rel="noreferrer">18birdies.com/download-account-data</a>, sign in and tap Request My Data.</li>
            <li>Save the file, called 18Birdies_archive.json.</li>
            <li>Choose it here.</li>
          </ol>
          <p><b>From any other app:</b> look for Export or Download My Data in its settings, and choose the .json file it gives you. You see the rounds it finds before they&rsquo;re saved.</p>
          <p className="secondary small">The file is read on this phone. Only your golf is kept, not your account, friends or chats.</p>
        </div>
      )}
      <ImportRounds explained />
      {better && (
        <>
          <h2 className="group-label">Your Shots Say</h2>
          <CarrySuggestions game={game} />
        </>
      )}
      <p className="footnote">
        {imported === 0
          ? 'No file yet? Go on without it. The import is always in Courses & Settings.'
          : 'You can add newer rounds any time in Courses & Settings.'}
      </p>
    </>
  )
}

function CourseStep({ onFind }: { onFind: () => void }) {
  return (
    <>
      <Head title="Your Course" words="Last one, then you&rsquo;re ready to play" />
      <button className="btn-tinted" onClick={onFind}>Find My Course</button>
      <p className="footnote">Or tap Finish and add it later. Star Hill Golf Club in North Carolina comes ready to play, if you&rsquo;d like to look around first.</p>
      <h2 className="group-label">Good to Know</h2>
      <div className="card about-card">
        {!installed() && <p><b>Add it to your Home Screen.</b> In Safari, tap Share, then Add to Home Screen, and open Caddy from there. iPhone can clear a website&rsquo;s data after a while, but not an app on your Home Screen. It starts fresh there. To bring this setup along, save a backup in Courses &amp; Settings first, then choose I Have a Caddy Backup.</p>}
        <p><b>Location.</b> When you start a round, your iPhone asks to use your location. Tap Allow, or there are no yardages. It isn&rsquo;t saved, except where you track a shot.</p>
        <p><b>New courses.</b> If a course has no hole maps yet, you can tap its greens on the satellite photo from home, or map them as you play.</p>
        <p><b>Competitions.</b> Turn on Tournament Mode when you start a round. It keeps the distances and the scorecard, and switches off the advice.</p>
      </div>
    </>
  )
}
