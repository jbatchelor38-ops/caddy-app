import { useState } from 'react'
import { useStore, withRound } from './state/store'
import { BagScreen } from './ui/BagScreen'
import { CoursesScreen } from './ui/CoursesScreen'
import { PlayScreen } from './ui/PlayScreen'
import { ScorecardScreen } from './ui/ScorecardScreen'

type Tab = 'play' | 'card' | 'bag' | 'courses'
const TABS: [Tab, string][] = [
  ['play', 'Play'],
  ['card', 'Scorecard'],
  ['bag', 'Bag'],
  ['courses', 'Courses'],
]

export default function App() {
  const { data, ready, update } = useStore()
  const [tab, setTab] = useState<Tab>('play')
  if (!ready) return <div className="page">Loading…</div>

  const openHole = (i: number) => {
    const r = data.rounds.find((x) => x.id === data.activeRoundId)
    if (r) update((d) => withRound(d, { ...r, current: i }))
    setTab('play')
  }

  return (
    <div className="app">
      <main>
        {tab === 'play' && <PlayScreen />}
        {tab === 'card' && <ScorecardScreen onOpenHole={openHole} />}
        {tab === 'bag' && <BagScreen />}
        {tab === 'courses' && <CoursesScreen />}
      </main>
      <nav className="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>
    </div>
  )
}
