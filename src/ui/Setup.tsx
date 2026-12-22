import { useEffect, useRef, useState } from 'react'
import { bagFromSeven, MAX_SEVEN, MIN_SEVEN, YARDSTICK } from '../domain/setup'
import type { Club } from '../domain/types'
import { useStore } from '../state/store'
import { AddCourse } from './AddCourse'
import { Backup } from './Backup'
import { ChevronLeft, ChevronRight } from './icons'

type Step = 'hello' | 'clubs' | 'course' | 'find' | 'restore'

/** Opened from an icon on the Home Screen, where iPhone keeps the app's data for good. */
const installed = () =>
  (typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches) || (navigator as { standalone?: boolean }).standalone === true

/** First time only: your clubs, your course, and what the phone will ask. Every step can be skipped. */
export function Setup({ onCourse }: { onCourse: (id: string, check: boolean) => void }) {
  const { data, update } = useStore()
  const [step, setStep] = useState<Step>('hello')
  const [seven, setSeven] = useState('')
  const [bag, setBag] = useState<Club[]>(data.bag)
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => {
    document.querySelector('.app main')?.scrollTo(0, 0)
    top.current?.focus()
  }, [step])
  const finish = () => update((d) => ({ ...d, settings: { ...d.settings, setupDone: true } }))
  const n = Number(seven)
  const ok = Number.isInteger(n) && n >= MIN_SEVEN && n <= MAX_SEVEN

  if (step === 'find') {
    return <AddCourse from="Back" onBack={() => setStep('course')} onAdded={(id, check) => { finish(); onCourse(id, check) }} />
  }
  const back = (to: Step) => <div className="nav-row"><button className="text-btn" onClick={() => setStep(to)}><ChevronLeft size={22} /> Back</button></div>

  if (step === 'restore') {
    return (
      <div className="page" ref={top} tabIndex={-1}>
        <header className="page-head">{back('hello')}<h1 className="large-title">Bring Back Your Caddy</h1></header>
        <p className="body">Pick the backup file you saved, from Files, iCloud Drive or email. You see what&rsquo;s in it before anything changes.</p>
        <Backup />
      </div>
    )
  }
  if (step === 'clubs') {
    return (
      <div className="page" ref={top} tabIndex={-1}>
        <header className="page-head">
          {back('hello')}
          <h1 className="large-title">Your Clubs</h1>
          <span className="secondary">Step 1 of 2</span>
        </header>
        <div className="group">
          <label className="row-item">
            <span className="stack"><span>How far does your 7 iron carry?</span><span className="secondary small">In the air, on a normal swing</span></span>
            <span className="setup-yards">
              <input
                type="number"
                inputMode="numeric"
                placeholder="155"
                value={seven}
                onChange={(e) => {
                  setSeven(e.target.value)
                  const v = Number(e.target.value)
                  if (Number.isInteger(v) && v >= MIN_SEVEN && v <= MAX_SEVEN) setBag(bagFromSeven(v, bag))
                }}
              />
              <span className="secondary">yd</span>
            </span>
          </label>
        </div>
        {seven !== '' && !ok && <p className="footnote warn" role="status">Between {MIN_SEVEN} and {MAX_SEVEN} yards.</p>}
        <p className="footnote">
          {ok ? 'The rest are estimated from that. Fix any you know, and switch off the ones you don\u2019t carry.' : 'Not sure? Leave it. These are typical numbers, and the caddy learns yours from the shots you track.'}
        </p>
        <div className="group">
          {bag.map((c) => (
            <div key={c.id} className={c.enabled ? 'row-item club-edit setup-club' : 'row-item club-edit setup-club off'}>
              <span className="setup-name">{c.name}</span>
              <input
                aria-label={`${c.name} carry in yards`}
                type="number"
                inputMode="numeric"
                value={c.carry || ''}
                onChange={(e) => {
                  const carry = Math.min(400, Number(e.target.value) || 0)
                  if (c.name === YARDSTICK) setSeven(e.target.value)
                  setBag(bag.map((x) => (x.id === c.id ? { ...x, carry } : x)))
                }}
              />
              <span className="secondary">yd</span>
              <label className="switch">
                <input type="checkbox" checked={c.enabled} onChange={(e) => setBag(bag.map((x) => (x.id === c.id ? { ...x, enabled: e.target.checked } : x)))} />
                <span className="visually-hidden">{c.name} in bag</span>
              </label>
            </div>
          ))}
        </div>
        <button className="btn-filled" onClick={() => { update((d) => ({ ...d, bag })); setStep('course') }}>Next: Your Course</button>
        <p className="footnote">You can change these any time on the Game tab.</p>
      </div>
    )
  }
  if (step === 'course') {
    return (
      <div className="page" ref={top} tabIndex={-1}>
        <header className="page-head">
          {back('clubs')}
          <h1 className="large-title">Your Course</h1>
          <span className="secondary">Step 2 of 2</span>
        </header>
        <button className="btn-filled" onClick={() => setStep('find')}>Find My Course</button>
        <button className="btn-tinted" onClick={finish}>Do This Later</button>
        <p className="footnote">Star Hill Golf Club in North Carolina comes ready to play, if you&rsquo;d like to look around first.</p>
        <h2 className="group-label">Good to Know</h2>
        <div className="card about-card">
          <p><b>Location.</b> When you start a round, your iPhone asks to use your location. Tap Allow, or there are no yardages. It isn&rsquo;t saved, except where you track a shot.</p>
          <p><b>New courses.</b> If a course has no hole maps yet, you can tap its greens on the satellite photo from home, or map them as you play.</p>
          {!installed() && <p><b>Add it to your Home Screen.</b> In Safari, tap Share, then Add to Home Screen, and open Caddy from there. iPhone can clear a website&rsquo;s data after a while, but not an app on your Home Screen. If you do it now, set your clubs up again there: it starts fresh.</p>}
        </div>
      </div>
    )
  }
  return (
    <div className="page" ref={top} tabIndex={-1}>
      <header className="page-head">
        <div className="stack">
          <span className="brand-line"><img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" width={26} height={26} />Caddy</span>
          <h1 className="large-title">Every Golfer Deserves a Caddy</h1>
        </div>
      </header>
      <div className="card about-card">
        <p><b>Yardages and advice.</b> Distances on a satellite map, with a club and a place to aim for every shot.</p>
        <p><b>It learns your game.</b> The more you play, the better your caddy knows you.</p>
        <p><b>It&rsquo;s private and free.</b> No account and no ads. Your golf stays on this phone.</p>
      </div>
      <button className="btn-filled" onClick={() => setStep('clubs')}>Get Started</button>
      <button className="btn-tinted" onClick={finish}>Skip for Now</button>
      <div className="group spaced">
        <button className="row-item link" onClick={() => setStep('restore')}>
          <span>I Have a Backup</span>
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}
