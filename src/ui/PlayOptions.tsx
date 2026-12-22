import { useState } from 'react'
import { OPTION_NAMES, RISK_NAMES, shotRisk } from '../domain/options'
import type { Look, ShotOption } from '../domain/options'
import { landingWords } from '../domain/landing'
import { lieFactorWords } from '../domain/profile'
import { HAZARD_NAMES } from '../domain/strategy'
import type { useCaddy } from '../state/useCaddy'
import { ChevronDown } from './icons'

type Caddy = ReturnType<typeof useCaddy>

/**
 * The sensible ways to play this shot, when there's more than one, and the
 * reasons behind the club in hand, opened with a tap.
 */
export function PlayOptions({ caddy, d, toGreen }: { caddy: Caddy; d: (yards: number) => string; toGreen: number }) {
  const { options, shown, chosen, choose } = caddy
  const [open, setOpen] = useState(false)
  if (!shown || !chosen) return null
  return (
    <>
      {options.length === 1 && (
        // Say so, or it looks like the choices are missing.
        <>
          <span className="group-label">Ways to Play It</span>
          <div className="group">
            <p className="one-way">
              <b>Just the {options[0].club.name} here.</b> Play Safe and Attack show up when there's a real choice, like
              water you might not carry or how much club to hit off the tee.
            </p>
          </div>
        </>
      )}
      {options.length > 1 && (
        <>
          <span className="group-label">Ways to Play It</span>
          <div className="group play-options" role="group" aria-label="Ways to play it">
            {options.map((o) => (
              <button key={o.kind} type="button" className="row-item play-option" aria-pressed={o.club.id === chosen.id} onClick={() => choose(o.club.id)}>
                <span className="stack">
                  <span className="play-kind">{OPTION_NAMES[o.kind]}</span>
                  <span className="secondary small">{o.club.name}{o.leaves !== undefined && o.leaves >= 20 ? `, leaves about ${d(o.leaves)}` : o.approach ? ', at the green' : ''}</span>
                </span>
                <RiskChip level={o.risk.level} />
              </button>
            ))}
          </div>
        </>
      )}
      <div className="group">
        <button type="button" className="row-item link fold-row" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="fold-name">Why the {chosen.name}?</span>
          <ChevronDown size={16} className="disclosure" />
        </button>
        {open && <Reasons caddy={caddy} shown={shown} d={d} toGreen={toGreen} />}
      </div>
    </>
  )
}

function RiskChip({ level }: { level: ShotOption['risk']['level'] }) {
  return <span className={`risk risk-${level}`}>{RISK_NAMES[level]}</span>
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function Reasons({ caddy, shown, d, toGreen }: { caddy: Caddy; shown: Look; d: (yards: number) => string; toGreen: number }) {
  const { option, playsLike: pl, choices, lie, lieCost, options, favorite } = caddy
  const { club, plan, area, odds } = shown
  const risk = option?.risk ?? shotRisk(shown, toGreen, d)
  const call = options.find((o) => o.kind === 'recommended')
  const rows: [string, string][] = []
  rows.push(['The idea', option?.why ?? (call ? `Your own pick. The caddy's call is the ${call.club.name}.` : 'Your own pick.')])
  const side = Math.abs(plan.shift) >= 3 ? `${d(Math.abs(plan.shift))} ${plan.shift > 0 ? 'right' : 'left'} of ` : ''
  const spot = shown.approach ? 'the green\u2019s middle' : plan.toFairway ? 'your fairway target' : 'the line to the green'
  rows.push(['Aim', plan.exact
    ? `${side ? cap(side) : 'At '}${side ? spot : shown.approach || plan.toFairway ? spot : 'the green'}${plan.reasons.length ? `: ${plan.reasons.join(', ')}` : ''}.`
    : `${side ? `Favor the ${plan.shift > 0 ? 'right' : 'left'} side` : 'Down the middle'}. If the hole bends, set a Fairway spot with the pencil on the Hole tab and the caddy aims there.`])
  if (shown.approach && pl) {
    const parts = [pl.wind ? `wind ${signed(pl.wind)}` : '', pl.elevation ? `slope ${signed(pl.elevation)}` : '', pl.temperature ? `air ${signed(pl.temperature)}` : ''].filter(Boolean)
    if (parts.length) rows.push(['Plays like', `${d(pl.playsLike)}, not ${d(pl.yards)}: ${parts.join(', ')}.`])
  }
  rows.push(['Carries', `About ${d(shown.carries)} today${Math.abs(shown.carries - club.carry) >= 3 ? `, against ${d(club.carry)} on a calm, flat day` : ''}.${option?.mustCarry ? ` It takes ${d(option.mustCarry.yards)} to clear the ${HAZARD_NAMES[option.mustCarry.hazard].toLowerCase()}.` : ''}`])
  rows.push([RISK_NAMES[risk.level], risk.why.length ? `${cap(risk.why.slice(0, 3).join('; '))}.` : shown.reads.length ? 'The mapped trouble is out of reach.' : 'No trouble is mapped in the way.'])
  if (plan.exact) rows.push(['Likely finish', `${d(area.along - area.depth)} to ${d(area.along + area.depth)} out, about ${d(area.width * 2)} wide. ${landingWords(area, club.name)}`])
  if (option?.leaves !== undefined && option.leaves >= 20)
    rows.push(['Next shot', `About ${d(option.leaves)} left. ${favorite.from === 'you' ? `You like ${d(favorite.yards)}` : favorite.from === 'shots' ? `Your steadiest wedge is ${d(favorite.yards)}` : `Your full wedge is ${d(favorite.yards)}`}.`])
  else if (shown.approach) rows.push(['Next shot', 'A putt, or a chip if you miss.'])
  const mine: string[] = []
  // Said already when it's the risk.
  if (odds && !risk.why.some((w) => w.startsWith(`${odds.mishits} of`) || w.includes(`and ${odds.mishits} of`))) mine.push(`${odds.mishits} of your last ${odds.shots} ${club.name} shots ${odds.mishits === 1 ? 'was a mishit' : 'were mishits'}.`)
  if (lie && lieCost) mine.push(lieFactorWords(lie, lieCost))
  if (mine.length || !odds) rows.push(['Your shots', mine.join(' ') || `None logged with your ${club.name} yet, so this goes by the distance in your bag.`])
  if (shown.approach && !option?.mustCarry) {
    const near = choices.filter((c) => c.id !== club.id && Math.abs(c.carry - club.carry) <= 25)
    const words = near.map((c) => `${c.name} goes about ${d(Math.abs(c.carry - club.carry))} ${c.carry > club.carry ? 'farther' : 'shorter'}`)
    if (words.length) rows.push(['Other clubs', `Your ${words.join('. Your ')}.`])
  }
  function signed(y: number) {
    return `${y > 0 ? '+' : '\u2212'}${d(Math.abs(y))}`
  }
  return (
    <dl className="reasons">
      {rows.map(([k, v]) => (
        <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  )
}
