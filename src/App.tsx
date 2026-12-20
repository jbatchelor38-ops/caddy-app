import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { watchTheme } from './platform/theme'
import { applyUpdate, onUpdateReady } from './platform/updates'
import { LiveProvider } from './state/live'
import { activeRound } from './state/round'
import { useStore } from './state/store'
import { BagScreen } from './ui/BagScreen'
import { CaddyScreen } from './ui/CaddyScreen'
import { CoursesScreen } from './ui/CoursesScreen'
import { HoleScreen } from './ui/HoleScreen'
import { BagIcon, CardIcon, FlagIcon, SparkleIcon } from './ui/icons'
import { ScorecardScreen } from './ui/ScorecardScreen'

type Tab = 'hole' | 'caddy' | 'card' | 'bag'
const TABS: [Tab, string, ReactNode][] = [
  ['hole', 'Hole', <FlagIcon key="h" />],
  ['caddy', 'Caddy', <SparkleIcon key="c" />],
  ['card', 'Card', <CardIcon key="s" />],
  ['bag', 'Bag', <BagIcon key="b" />],
]

export default function App() {
  const { data, ready, storageError, notice, dismissNotice } = useStore()
  const [tab, setTab] = useState<Tab>('hole')
  const [courses, setCourses] = useState(false)
  // A course to open straight away, from New Round's Find button.
  const [courseToOpen, setCourseToOpen] = useState<string | undefined>()
  const openCourses = (id?: string) => {
    setCourseToOpen(id)
    setCourses(true)
  }
  const [updateReady, setUpdateReady] = useState(false)
  useEffect(() => onUpdateReady(setUpdateReady), [])
  const appearance = data.settings.appearance
  useEffect(() => (ready ? watchTheme(appearance) : undefined), [ready, appearance])
  if (!ready) return <div className="page">Loading…</div>

  const live = activeRound(data)
  const inRound = Boolean(live)
  const go = (t: Tab) => {
    setCourses(false)
    setTab(t)
  }
  const onMap = tab === 'hole' && inRound && !courses

  return (
    <LiveProvider
      active={inRound}
      center={data.settings.useWind || data.settings.useTemperature ? live?.course.center : undefined}
    >
      <div className={onMap ? 'app on-map' : 'app'}>
        {storageError && <div className="banner warn" role="alert">{storageError}</div>}
        {notice && !storageError && !updateReady && (
          <div className="banner" role="status">
            <span>{notice}</span>
            <button className="btn-small" onClick={dismissNotice}>OK</button>
          </div>
        )}
        {updateReady && (
          <div className="banner">
            <span>A new version is ready.</span>
            <button className="btn-small" onClick={applyUpdate}>Update{data.activeRoundId ? ' (scores are kept)' : ''}</button>
          </div>
        )}
        <main>
          {courses ? (
            <CoursesScreen key={courseToOpen ?? ''} initialOpen={courseToOpen} onBack={() => setCourses(false)} />
          ) : (
            <>
              {tab === 'hole' && <HoleScreen onAskCaddy={() => go('caddy')} onCourses={openCourses} />}
              {tab === 'caddy' && <CaddyScreen onHole={() => go('hole')} onCourses={() => openCourses()} />}
              {tab === 'card' && <ScorecardScreen onPlay={() => go('hole')} />}
              {tab === 'bag' && <BagScreen onCourses={() => openCourses()} />}
            </>
          )}
        </main>
        <nav className="tabbar glass" aria-label="Main">
          {TABS.map(([id, label, icon]) => (
            <button key={id} aria-current={tab === id && !courses ? 'page' : undefined} onClick={() => go(id)}>
              {icon}
              {/* With no round going, the first tab starts one. */}
              <span>{id === 'hole' && !inRound ? 'Play' : label}</span>
            </button>
          ))}
        </nav>
      </div>
    </LiveProvider>
  )
}
