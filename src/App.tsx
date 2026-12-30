import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { applyScheme, watchTheme } from './platform/theme'
import { applyUpdate, onUpdateReady } from './platform/updates'
import { LiveProvider } from './state/live'
import { activeRound, leftOver } from './state/round'
import { OldRound } from './ui/OldRound'
import { needsSetup } from './state/setup'
import { useStore } from './state/store'
import { inTournament } from './domain/tournament'
import { BagScreen } from './ui/BagScreen'
import { CaddyScreen } from './ui/CaddyScreen'
import { CoursesScreen } from './ui/CoursesScreen'
import { HoleScreen } from './ui/HoleScreen'
import { BagIcon, CardIcon, CloseIcon, FlagIcon, SparkleIcon, TabsIcon } from './ui/icons'
import { ScorecardScreen } from './ui/ScorecardScreen'
import { Setup } from './ui/Setup'

type Tab = 'hole' | 'caddy' | 'card' | 'bag'
const TABS: [Tab, string, ReactNode][] = [
  ['hole', 'Hole', <FlagIcon key="h" />],
  ['caddy', 'Caddy', <SparkleIcon key="c" />],
  ['card', 'Card', <CardIcon key="s" />],
  ['bag', 'Game', <BagIcon key="b" />],
]

export default function App() {
  const { data, ready, incomplete, storageError, notice, dismissNotice } = useStore()
  const [tab, setTab] = useState<Tab>('hole')
  const [courses, setCourses] = useState(false)
  // A course to open straight away, from New Round's Find button.
  const [courseToOpen, setCourseToOpen] = useState<string | undefined>()
  const [checkCourse, setCheckCourse] = useState(false)
  const openCourses = (id?: string, check = false) => {
    setCourseToOpen(id)
    setCheckCourse(check)
    setCourses(true)
  }
  // On the map, the tab bar shrinks to one button (the way iOS minimizes it) until you tap it.
  const [tabsOpen, setTabsOpen] = useState(false)
  // A round from another day you chose to go on with. Asked again each time the app is opened.
  const [resumed, setResumed] = useState<string>()
  const [updateReady, setUpdateReady] = useState(false)
  useEffect(() => onUpdateReady(setUpdateReady), [])
  const appearance = data.settings.appearance
  useEffect(() => (ready ? watchTheme(appearance) : undefined), [ready, appearance])
  const scheme = data.settings.scheme
  useEffect(() => { if (ready) applyScheme(scheme) }, [ready, scheme])
  // Decided once, when the saved data has loaded, so nothing entered in the
  // welcome cuts it short. Data that couldn't be read isn't a new golfer.
  const [welcome, setWelcome] = useState<boolean>()
  if (ready && welcome === undefined) setWelcome(!incomplete && needsSetup(data))
  if (!ready) return <div className="page">Loading…</div>
  if (welcome) {
    return (
      <Setup
        onDone={() => setWelcome(false)}
        onCourse={(id, check) => { setWelcome(false); openCourses(id, check) }}
      />
    )
  }

  const live = activeRound(data)
  const inRound = Boolean(live)
  const go = (t: Tab) => {
    setCourses(false)
    setTab(t)
    setTabsOpen(false)
  }
  const old = live && leftOver(live.round) && resumed !== live.round.id ? live : undefined
  const onMap = tab === 'hole' && inRound && !old && !courses
  const saver = Boolean(data.settings.batterySaver)
  const weatherOn = (data.settings.useWind || data.settings.useTemperature) && !inTournament(live?.round)
  const photoTab = !courses && tab !== 'hole'

  return (
    <LiveProvider
      active={inRound}
      saver={saver}
      resting={saver && (courses || tab === 'card' || tab === 'bag')}
      center={weatherOn ? live?.course.unplaced ? undefined : live?.course.center : undefined}
    >
      <div className={onMap ? (tabsOpen ? 'app on-map menu-open' : 'app on-map') : 'app'}>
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
        {/* The non-map tabs each sit on their own course photo. */}
        {photoTab && <div className={`photo-bg bg-${tab}`} aria-hidden="true" />}
        {/* A new key starts each tab, and the map, at the top: the same scroll area would keep the last one's place. */}
        <main key={courses ? 'courses' : onMap ? 'map' : tab} className={photoTab ? 'photo-scope' : undefined}>
          {courses ? (
            <CoursesScreen key={courseToOpen ?? ''} initialOpen={courseToOpen} initialCheck={checkCourse} onBack={() => setCourses(false)} />
          ) : (
            <>
              {tab === 'hole' && old && <OldRound round={old.round} course={old.course} onKeep={() => setResumed(old.round.id)} />}
              {tab === 'hole' && !old && <HoleScreen onAskCaddy={() => go('caddy')} onCourses={openCourses} onCard={() => go('card')} onMenuClose={() => setTabsOpen(false)} />}
              {tab === 'caddy' && <CaddyScreen onCourses={() => openCourses()} />}
              {tab === 'card' && <ScorecardScreen onPlay={() => go('hole')} onCourses={() => openCourses()} />}
              {tab === 'bag' && <BagScreen />}
            </>
          )}
        </main>
        {onMap && (
          <button
            className={tabsOpen ? 'tab-mini glass circle on' : 'tab-mini glass circle'}
            aria-expanded={tabsOpen}
            aria-controls="main-tabs"
            aria-label={tabsOpen ? 'Close menu' : 'Menu: tabs and map tools'}
            onClick={() => setTabsOpen(!tabsOpen)}
          >
            {tabsOpen ? <CloseIcon size={18} /> : <TabsIcon />}
          </button>
        )}
        {onMap && tabsOpen && <div className="tab-scrim" onClick={() => setTabsOpen(false)} aria-hidden="true" />}
        <nav id="main-tabs" className={onMap ? (tabsOpen ? 'tabbar glass minimizable open' : 'tabbar glass minimizable') : 'tabbar glass'} aria-label="Main">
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
