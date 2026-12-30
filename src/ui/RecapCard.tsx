import { useEffect, useMemo, useState } from 'react'
import { buildRecap } from '../domain/recap'
import type { Recap } from '../domain/recap'
import { logoUrl } from '../domain/logo'
import { schemeFor } from '../domain/scheme'
import type { Scheme } from '../domain/scheme'
import { roundHoles } from '../domain/scoring'
import type { Course, Round } from '../domain/types'
import { yardsBetween } from '../geo/geo'
import { roundLog } from '../state/log'
import { useStore } from '../state/store'
import { unitShort } from './format'
import { ChevronLeft, ChevronRight, ShareIcon } from './icons'

const W = 1080
const H = 1350
const SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif'
const ROUNDED = '"SF Pro Rounded", ui-rounded, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif'

function loadImage(src: string): Promise<HTMLImageElement | undefined> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(undefined)
    img.src = src
  })
}

/** Shrinks text until it fits the width, down to a floor. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number, size: number, weight: number, family = SANS, min = 28): number {
  let s = size
  ctx.font = `${weight} ${s}px ${family}`
  while (s > min && ctx.measureText(text).width > max) {
    s -= 2
    ctx.font = `${weight} ${s}px ${family}`
  }
  return s
}

/** Wraps text into at most `lines` lines, with an ellipsis if it runs over. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  const words = text.split(/\s+/)
  const out: string[] = []
  let line = ''
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (ctx.measureText(next).width <= max) line = next
    else {
      if (line) out.push(line)
      line = w
    }
  }
  if (line) out.push(line)
  if (out.length > lines) {
    const kept = out.slice(0, lines)
    let last = kept[lines - 1]
    while (last.length && ctx.measureText(`${last}\u2026`).width > max) last = last.slice(0, -1)
    kept[lines - 1] = `${last.trimEnd()}\u2026`
    return kept
  }
  return out
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** One hole's dot: the accent color for birdie or better, white for par, a ring for bogey, two rings for worse. */
function dot(ctx: CanvasRenderingContext2D, cx: number, cy: number, rad: number, d: string | null, accent: string) {
  ctx.beginPath()
  ctx.arc(cx, cy, rad, 0, Math.PI * 2)
  if (d === 'eagle' || d === 'birdie') {
    ctx.fillStyle = accent
    ctx.fill()
  } else if (d === 'par') {
    ctx.fillStyle = '#ffffff'
    ctx.fill()
  } else if (d === 'bogey') {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'
    ctx.lineWidth = Math.max(2, rad / 5)
    ctx.stroke()
  } else if (d) {
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'
    ctx.lineWidth = Math.max(2, rad / 5)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx, cy, rad * 0.5, 0, Math.PI * 2)
    ctx.stroke()
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.12)'
    ctx.fill()
  }
}

/** Draws the recap card: photo, score, a dot per hole, stats, best shot and the group. */
async function drawRecap(canvas: HTMLCanvasElement, r: Recap, base: string, scheme: Scheme): Promise<void> {
  canvas.width = W
  canvas.height = H
  const { main, accent, deep } = scheme
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const [photo, icon] = await Promise.all([loadImage(`${base}tee-shot.webp`), loadImage(logoUrl(scheme))])

  // The color scheme's deep shade (green unless you changed it), with the sunset photo across the top.
  ctx.fillStyle = deep
  ctx.fillRect(0, 0, W, H)
  const photoH = 500
  if (photo) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, W, photoH)
    ctx.clip()
    const scale = Math.max(W / photo.width, photoH / photo.height)
    const pw = photo.width * scale
    const ph = photo.height * scale
    ctx.drawImage(photo, (W - pw) / 2, (photoH - ph) / 2, pw, ph)
    ctx.restore()
  }
  const fade = ctx.createLinearGradient(0, 120, 0, photoH)
  fade.addColorStop(0, `${deep}0d`)
  fade.addColorStop(0.55, `${deep}8c`)
  fade.addColorStop(1, deep)
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, W, photoH)
  const top = ctx.createLinearGradient(0, 0, 0, 200)
  top.addColorStop(0, 'rgba(0,0,0,0.55)')
  top.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = top
  ctx.fillRect(0, 0, W, 200)
  ctx.shadowColor = 'rgba(0,0,0,0.45)'
  ctx.shadowBlur = 12

  const pad = 72
  ctx.textBaseline = 'alphabetic'

  // The logo and name, top left.
  if (icon) {
    ctx.save()
    roundRect(ctx, pad, 60, 84, 84, 20)
    ctx.clip()
    ctx.drawImage(icon, pad, 60, 84, 84)
    ctx.restore()
  }
  ctx.fillStyle = '#ffffff'
  ctx.font = `700 40px ${SANS}`
  ctx.fillText('Caddy', pad + 104, 100)
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.font = `600 26px ${SANS}`
  ctx.fillText('ROUND RECAP', pad + 104, 134)

  // Course and day, over the bottom of the photo.
  ctx.fillStyle = '#ffffff'
  fit(ctx, r.course, W - pad * 2, 66, 800)
  ctx.fillText(r.course, pad, 372)
  ctx.fillStyle = 'rgba(255,255,255,0.78)'
  const sub = [r.detail, r.date].filter(Boolean).join(' · ')
  fit(ctx, sub, W - pad * 2, 32, 500, SANS, 22)
  ctx.fillText(sub, pad, 424)
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0

  // The score, big, with to par beside it.
  let y = 640
  ctx.fillStyle = '#ffffff'
  ctx.font = `800 220px ${ROUNDED}`
  const scoreText = String(r.strokes)
  ctx.fillText(scoreText, pad - 8, y)
  const sw = ctx.measureText(scoreText).width
  const px = pad + sw + 36
  ctx.font = `800 64px ${ROUNDED}`
  const tw = ctx.measureText(r.toPar).width
  ctx.fillStyle = accent
  roundRect(ctx, px, y - 168, tw + 56, 96, 48)
  ctx.fill()
  ctx.fillStyle = deep
  ctx.fillText(r.toPar, px + 28, y - 97)
  ctx.fillStyle = 'rgba(255,255,255,0.78)'
  ctx.font = `600 32px ${SANS}`
  const holesText = r.played < r.holes ? `${r.played} of ${r.holes} holes` : `${r.holes} holes`
  const nines = r.nines.length > 1 ? r.nines.map((n) => `${n.name} ${n.strokes || '–'}`).join(' · ') : ''
  ctx.fillText(nines ? `${holesText} · ${nines}` : holesText, px, y - 22)

  // A dot for each hole: the accent for birdies, white for pars, rings for bogeys.
  y += 64
  const n = r.dots.length
  const gap = (W - pad * 2) / Math.max(n, 9)
  const rad = Math.min(19, gap / 2 - 6)
  r.dots.forEach((d, i) => dot(ctx, pad + gap * i + gap / 2, y, rad, d, accent))
  // What the dots mean.
  ctx.font = `500 22px ${SANS}`
  let lx = pad + 10
  for (const [d, label] of [['birdie', 'Birdie or better'], ['par', 'Par'], ['bogey', 'Bogey'], ['double', 'Double+']] as const) {
    dot(ctx, lx, y + 50, 10, d, accent)
    ctx.fillStyle = 'rgba(255,255,255,0.65)'
    ctx.fillText(label, lx + 20, y + 58)
    lx += 20 + ctx.measureText(label).width + 40
  }

  // Stats in a row of tiles.
  y += 100
  const tiles = r.stats
  const tileW = (W - pad * 2 - (tiles.length - 1) * 18) / Math.max(tiles.length, 1)
  tiles.forEach((t, i) => {
    const x = pad + i * (tileW + 18)
    ctx.fillStyle = 'rgba(255,255,255,0.08)'
    roundRect(ctx, x, y, tileW, 140, 28)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    fit(ctx, t.value, tileW - 24, 60, 800, ROUNDED)
    const vw = ctx.measureText(t.value).width
    ctx.fillText(t.value, x + (tileW - vw) / 2, y + 78)
    ctx.fillStyle = accent
    ctx.font = `600 24px ${SANS}`
    const lw = ctx.measureText(t.label).width
    ctx.fillText(t.label, x + (tileW - lw) / 2, y + 116)
  })

  // The best shot.
  y += 172
  const groupH = r.group.length ? 110 : 0
  const bestH = Math.min(260, H - y - 70 - groupH)
  if (r.best && bestH > 120) {
    ctx.fillStyle = main
    roundRect(ctx, pad, y, W - pad * 2, bestH, 32)
    ctx.fill()
    ctx.fillStyle = accent
    ctx.font = `700 24px ${SANS}`
    ctx.fillText('BEST SHOT', pad + 36, y + 50)
    ctx.fillStyle = '#ffffff'
    fit(ctx, r.best.title, W - pad * 2 - 72, 38, 700)
    ctx.fillText(r.best.title, pad + 36, y + 100)
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.font = `500 32px ${SANS}`
    const lines = wrap(ctx, r.best.detail, W - pad * 2 - 72, Math.max(1, Math.floor((bestH - 120) / 42)))
    lines.forEach((l, i) => ctx.fillText(l, pad + 36, y + 148 + i * 42))
    y += bestH + 24
  } else {
    y += 12
  }

  // Everyone else's score.
  if (r.group.length) {
    ctx.fillStyle = accent
    ctx.font = `700 24px ${SANS}`
    ctx.fillText('THE GROUP', pad, y + 24)
    const text = r.group.map((g) => `${g.name} ${g.strokes}${g.toPar ? ` (${g.toPar})` : ''}`).join('   ·   ')
    ctx.fillStyle = '#ffffff'
    fit(ctx, text, W - pad * 2, 34, 600, SANS, 20)
    ctx.fillText(text, pad, y + 72)
  }

  ctx.fillStyle = 'rgba(255,255,255,0.5)'
  ctx.font = `500 22px ${SANS}`
  ctx.fillText('Kept with Caddy, my own golf caddy', pad, H - 36)
}

/** The recap card for a finished round, with Share and Save. */
export function RecapCard({ round, course, shots = 0, onShots, onBack }: { round: Round; course: Course | undefined; /** How many shots were tracked, and a way to them. */ shots?: number; onShots?: () => void; onBack: () => void }) {
  const { data } = useStore()
  const units = data.settings.units
  const scheme = schemeFor(data.settings.scheme)
  const recap = useMemo(() => {
    const holes = roundHoles(round, course)
    return buildRecap({
      course: round.courseName || course?.name || 'Golf',
      nineNames: round.nineOrder.map((nn) => course?.nines[nn]?.name ?? '').filter(Boolean),
      tee: round.tee,
      at: round.startedAt,
      holes,
      scores: round.scores,
      log: roundLog(data, round.id),
      shots: data.shots.filter((s) => s.roundId === round.id),
      group: round.group,
      yards: yardsBetween,
      fmt: (y) => `${units === 'yards' ? Math.round(y) : Math.round(y * 0.9144)} ${unitShort(units)}`,
    })
  }, [data, round, course, units])
  const [url, setUrl] = useState<string>()
  const [blob, setBlob] = useState<Blob>()
  const [msg, setMsg] = useState<string>()

  useEffect(() => {
    let gone = false
    let made: string | undefined
    const canvas = document.createElement('canvas')
    void drawRecap(canvas, recap, import.meta.env.BASE_URL, scheme).then(() =>
      canvas.toBlob((b) => {
        if (gone || !b) return
        made = URL.createObjectURL(b)
        setBlob(b)
        setUrl(made)
      }, 'image/png'),
    )
    return () => {
      gone = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [recap, scheme])

  const day = new Date(round.startedAt)
  const fileName = `caddy-round-${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}.png`
  const file = blob ? new File([blob], fileName, { type: 'image/png' }) : undefined
  const canShare = Boolean(file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] }))

  const share = async () => {
    if (!file) return
    try {
      await navigator.share({ files: [file], title: `${recap.course}: ${recap.strokes}` })
      setMsg(undefined)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setMsg('Sharing didn\u2019t work here. Use Save Image instead.')
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Scorecard</button></div>
        <h1 className="large-title">Recap Card</h1>
      </header>
      <div className="btn-row">
        {canShare && <button className="btn-filled" onClick={share}><ShareIcon /> Share</button>}
        {url && <a className={canShare ? 'btn-tinted' : 'btn-filled'} href={url} download={fileName}>Save Image</a>}
      </div>
      <div className="recap-frame">
        {url ? <img className="recap-img" src={url} alt={`Round recap: ${recap.strokes} (${recap.toPar}) at ${recap.course}, ${recap.date}.`} /> : <div className="recap-img loading" aria-label="Making your card" />}
      </div>
      {msg && <p className="footnote warn" role="alert">{msg}</p>}
      {shots > 0 && onShots && (
        <div className="group">
          <button className="row-item link" onClick={onShots}><span>{shots === 1 ? 'See Your Tracked Shot' : `See All ${shots} Tracked Shots`}</span><ChevronRight size={16} /></button>
        </div>
      )}
      <p className="footnote">
        Made on this phone from your scorecard{recap.best ? ' and your best shot' : ''}. It shows the course and date, nothing else about you.
        {!recap.best ? ' Tag a shot Good Shot in the Caddy Log next time and it shows here.' : ''}
      </p>
    </div>
  )
}
