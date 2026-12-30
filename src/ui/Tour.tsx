import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Units } from '../domain/types'
import { useStore } from '../state/store'
import { inUnits, unitShort } from './format'
import { CheckIcon, MicIcon } from './icons'

/*
 * What the app does, in four short pages you swipe through. The pictures are
 * drawn here, not screenshots: nothing to download, no satellite photo to
 * license, and they follow your colors. Each says it's an example.
 */

interface Page {
  id: string
  photo: 'hole' | 'caddy' | 'card' | 'bag'
  title: string
  words: string
  art: (u: Units) => ReactNode
}

const PAGES: Page[] = [
  {
    id: 'yards',
    photo: 'hole',
    title: 'Know Every Number',
    words: 'Live yardages to the front, middle and back of the green. Tap anywhere on the satellite photo to measure to it.',
    art: (u) => <HoleArt u={u} />,
  },
  {
    id: 'advice',
    photo: 'caddy',
    title: 'A Club and a Target',
    words: 'Your caddy weighs the wind, the slope, the trouble and your usual miss, then picks a club and a place to aim.',
    art: (u) => <AdviceArt u={u} />,
  },
  {
    id: 'talk',
    photo: 'card',
    title: 'Just Say It',
    words: 'Tell your caddy your score the way you\u2019d tell a friend, or ask what to hit and talk it through. Prefer tapping? That works too.',
    art: () => <TalkArt />,
  },
  {
    id: 'learn',
    photo: 'bag',
    title: 'It Learns Your Game',
    words: 'Track your shots and your caddy learns how far you really hit each club. Your rounds become a handicap, trends and a practice plan.',
    art: (u) => <LearnArt u={u} />,
  },
]

/** The course photos, one fading into the next as the pages turn. */
export function Backdrop({ photo }: { photo: Page['photo'] }) {
  return (
    <div className="welcome-photos" aria-hidden="true">
      {(['hole', 'caddy', 'card', 'bag'] as const).map((p) => (
        <div key={p} className={`photo-bg bg-${p === 'hole' ? 'play' : p}${p === photo ? ' on' : ''}`} />
      ))}
    </div>
  )
}

/** The same bar at the bottom of every page, in reach of a thumb and clear of the status pill at the top right. */
export function WelcomeBar({ left, onLeft, middle, next, onNext }: { left: string; onLeft: () => void; middle: ReactNode; next: string; onNext: () => void }) {
  return (
    <div className="welcome-bar">
      <button type="button" className="text-btn" onClick={onLeft}>{left}</button>
      <div className="welcome-mid">{middle}</div>
      <button type="button" className="btn-filled" onClick={onNext}>{next}</button>
    </div>
  )
}

export function Tour({ onDone, skip = 'Skip', last = 'Next' }: { onDone: () => void; skip?: string; last?: string }) {
  const { units } = useStore().data.settings
  const [at, setAt] = useState(0)
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scroller.current
    el?.focus({ preventScroll: true })
    if (!el || typeof ResizeObserver === 'undefined') return
    // Unfolding or turning the phone changes how wide a page is: stay on the same one.
    let page = 0
    let width = el.clientWidth
    const onScroll = () => {
      if (el.clientWidth !== width) return
      page = Math.min(PAGES.length - 1, Math.max(0, Math.round(el.scrollLeft / width)))
      setAt(page)
    }
    const size = new ResizeObserver(() => {
      width = el.clientWidth
      el.scrollTo({ left: page * width, behavior: 'instant' })
    })
    el.addEventListener('scroll', onScroll, { passive: true })
    size.observe(el)
    return () => {
      el.removeEventListener('scroll', onScroll)
      size.disconnect()
    }
  }, [])
  const go = (i: number) => {
    const el = scroller.current
    if (!el) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollTo({ left: i * el.clientWidth, behavior: still ? 'instant' : 'smooth' })
  }
  const end = at === PAGES.length - 1
  return (
    <div className="welcome photo-scope">
      <Backdrop photo={PAGES[at].photo} />
      <div className="tour" ref={scroller} tabIndex={-1} role="group" aria-label="What Caddy does">
        {PAGES.map((p, i) => (
          <section key={p.id} className="tour-page" aria-label={`${i + 1} of ${PAGES.length}`} inert={i !== at}>
            <div className="tour-words">
              <h1 className="large-title">{p.title}</h1>
              <p>{p.words}</p>
            </div>
            <div className="tour-art">
              {p.art(units)}
              <span className="tour-example">Example</span>
            </div>
          </section>
        ))}
      </div>
      <p className="visually-hidden" role="status">{PAGES[at].title}</p>
      <WelcomeBar
        left={skip}
        onLeft={onDone}
        middle={<span className="tour-dots" role="img" aria-label={`Page ${at + 1} of ${PAGES.length}`}>{PAGES.map((p, i) => <i key={p.id} className={i === at ? 'on' : undefined} />)}</span>}
        next={end ? last : 'Next'}
        onNext={() => (end ? onDone() : go(at + 1))}
      />
    </div>
  )
}

/** The tour again, from Courses & Settings. It only shows the pages: nothing is asked or changed. */
export function TourOverlay({ onDone }: { onDone: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = box.current
    el?.showModal()
    return () => el?.close()
  }, [])
  return createPortal(
    <dialog ref={box} className="tour-dialog" aria-label="Tour of Caddy" onCancel={(e) => { e.preventDefault(); onDone() }}>
      <Tour onDone={onDone} skip="Close" last="Done" />
    </dialog>,
    document.body,
  )
}

function HoleArt({ u }: { u: Units }) {
  return (
    <div className="art-hole" role="img" aria-label={`Example: ${inUnits(142, u)} to the front of the green, ${inUnits(151, u)} to the middle, ${inUnits(160, u)} to the back.`}>
      <svg viewBox="0 8 320 226" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <rect width="320" height="250" fill="#2f5a34" />
        {/* Trees */}
        <g fill="#1e4226">
          {[[24, 26, 20], [52, 8, 17], [16, 74, 17], [28, 226, 24], [64, 246, 17], [300, 196, 23], [280, 236, 21], [312, 146, 15], [304, 20, 20], [270, 4, 15]].map(([x, y, r]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} />)}
        </g>
        {/* Fairway */}
        <path d="M96 250C104 200 92 168 118 134C138 108 162 96 176 78L222 96C214 124 188 140 174 164C158 192 168 222 164 250Z" fill="#5f9a4f" />
        <path d="M118 134C138 108 162 96 176 78L199 87C186 112 160 122 144 150C130 176 134 212 130 250H96C104 200 92 168 118 134Z" fill="#69a657" />
        {/* Pond, bunkers, green */}
        <path d="M226 118C250 106 284 116 282 138C280 160 236 166 222 150C212 138 212 126 226 118Z" fill="#4d8fb8" />
        <path d="M140 62C132 50 142 38 154 44C162 48 160 60 166 66C158 74 146 72 140 62Z" fill="#ecdcae" />
        <ellipse cx="248" cy="80" rx="17" ry="9" fill="#ecdcae" transform="rotate(28 248 80)" />
        <ellipse cx="206" cy="56" rx="38" ry="28" fill="#8cc873" transform="rotate(-12 206 56)" />
        {/* Shot, target, flag, you */}
        <path d="M138 212L206 58" stroke="#fff" strokeWidth="2.5" strokeDasharray="7 6" strokeLinecap="round" />
        <circle cx="206" cy="58" r="11" fill="none" stroke="#fff" strokeWidth="2.5" />
        <path d="M212 50V18" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M212 18L232 25L212 32Z" fill="#e5332a" />
        <circle cx="138" cy="212" r="16" fill="#0a84ff" opacity="0.3" />
        <circle cx="138" cy="212" r="8" fill="#0a84ff" stroke="#fff" strokeWidth="3" />
      </svg>
      <div className="art-yards" aria-hidden="true">
        <span><small>Front</small>{inUnits(142, u)}</span>
        <span className="big"><small>Middle</small>{inUnits(151, u)}</span>
        <span><small>Back</small>{inUnits(160, u)}</span>
      </div>
    </div>
  )
}

function AdviceArt({ u }: { u: Units }) {
  const d = (y: number) => `${inUnits(y, u)} ${unitShort(u)}`
  const facts: [string, string][] = [['To the middle', d(151)], ['Into the wind', `+${d(8)}`], ['Uphill', `+${d(4)}`]]
  return (
    <div className="card art-advice">
      <dl>
        {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        <div className="sum"><dt>Plays like</dt><dd>{d(163)}</dd></div>
      </dl>
      <p className="art-club">6 Iron</p>
      <p className="art-aim">Aim at the left half of the green. The water is right, and so is your usual miss.</p>
    </div>
  )
}

function TalkArt() {
  return (
    <div className="art-talk">
      <p className="art-said"><MicIcon size={18} />&ldquo;Five with two putts, missed the fairway left&rdquo;</p>
      <div className="card">
        <div className="art-hole-name"><b>Hole 4</b><span className="secondary">Par 4</span></div>
        <dl className="art-score">
          <div><dt>Score</dt><dd><span className="sn bogey">5</span></dd></div>
          <div><dt>Putts</dt><dd>2</dd></div>
          <div><dt>Fairway</dt><dd>Left</dd></div>
        </dl>
        <p className="art-saved"><CheckIcon size={16} /> Got it: 5 on 4, two putts, fairway missed left.</p>
      </div>
    </div>
  )
}

function LearnArt({ u }: { u: Units }) {
  const clubs: [string, number, number][] = [['Driver', 230, 218], ['5 Iron', 175, 163], ['7 Iron', 155, 148], ['9 Iron', 135, 133], ['SW', 85, 91]]
  const pct = (y: number) => `${(y / 245) * 100}%`
  return (
    <div className="card art-learn">
      <div className="art-key"><span><i /> What you thought</span><span><i className="mine" /> What you really hit</span></div>
      {clubs.map(([name, thought, real]) => (
        <div key={name} className="art-bar">
          <span>{name}</span>
          <div className="track" aria-hidden="true"><i style={{ width: pct(thought) }} /><b style={{ left: pct(real) }} /></div>
          <span className="n"><span className="visually-hidden">thought {inUnits(thought, u)}, really </span>{inUnits(real, u)}</span>
        </div>
      ))}
    </div>
  )
}
