import { useEffect, useMemo, useRef, useState } from 'react'
import { loadSafetyCopy, loadSetAside, saveSafetyCopy } from '../platform/safetyCopy'
import type { SafetyCopy, SetAside } from '../platform/safetyCopy'
import type { AppData } from '../state/data'
import { sanitize } from '../state/data'
import { MAX_BACKUP_BYTES, backupFileName, backupJson, backupNudge, coursesJson, dataCounts, parseBackup, restoredData, userDataSignature } from '../state/backup'
import type { ReadBackup } from '../state/backup'
import { STAR_HILL_ID } from '../data/starHill'
import { mappedHoleCount, restoreMaps } from '../state/maps'
import { useStore } from '../state/store'

/** Checks a backup file, and says what's wrong in words when it can't be used. */
async function readBackup(f: File): Promise<ReadBackup> {
  if (f.size > MAX_BACKUP_BYTES) throw new Error('it is far too big to be a Caddy backup.')
  return parseBackup(await f.text())
}

const cantUse = (e: unknown) => `Nothing was changed. That file can't be used: ${(e as Error).message}`
const NOT_ALL_HERE = "Some saved data didn't open, so this isn't safe right now. Close the app fully, open it again, then try once more."

/** Opens the share sheet with a file, or downloads it where there isn't one. False when the user backs out. */
async function shareFile(file: File, title: string): Promise<'shared' | 'downloaded' | 'canceled'> {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'canceled'
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  return 'downloaded'
}

/**
 * Saves a backup file. On iPhone this opens the share sheet, so it can go to
 * Files, iCloud Drive, AirDrop or email. Elsewhere it downloads the file.
 */
function useSaveBackup() {
  const { data, incomplete, update } = useStore()
  const [msg, setMsg] = useState('')
  const save = async () => {
    setMsg('')
    if (incomplete) return setMsg(NOT_ALL_HERE)
    const file = new File([backupJson(data)], backupFileName(), { type: 'application/json' })
    const how = await shareFile(file, 'Caddy backup')
    if (how === 'canceled') return setMsg('Backup not saved.')
    const sig = userDataSignature(data)
    update((d) => ({ ...d, settings: { ...d.settings, lastBackupAt: Date.now(), lastBackupSig: sig } }))
    setMsg(how === 'shared' ? 'Backup saved. Keep it somewhere off this phone, like iCloud Drive.' : 'Backup saved to Downloads.')
  }
  return { save, msg }
}

/** Fills unmapped holes from a backup's maps. Returns how many holes it filled. */
function useAddMaps() {
  const { data, update } = useStore()
  return (backup: AppData) => {
    const mapped = backup.courses.filter((c) => mappedHoleCount(c) > 0)
    const { restored } = restoreMaps(data.courses, mapped)
    if (restored) update((d) => ({ ...d, courses: restoreMaps(d.courses, mapped).courses }))
    return restored
  }
}

export function Backup() {
  const { data, incomplete, update } = useStore()
  const addMaps = useAddMaps()
  const { save, msg: saveMsg } = useSaveBackup()
  const file = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const [pending, setPending] = useState<ReadBackup | undefined>()
  const [busy, setBusy] = useState(false)
  const [safety, setSafety] = useState<SafetyCopy | undefined>()
  const [setAside, setSetAside] = useState<SetAside[]>([])
  const [confirmBack, setConfirmBack] = useState(false)
  const last = data.settings.lastBackupAt
  useEffect(() => {
    void loadSafetyCopy().then(setSafety)
    void loadSetAside().then(setSetAside)
  }, [])

  const load = async (f: File) => {
    setMsg('')
    setPending(undefined)
    try {
      setPending(await readBackup(f))
    } catch (e) {
      setMsg(cantUse(e))
    }
  }

  /** Swaps in other data, but only once a copy of what's here now is safely kept. */
  const replaceWith = async (next: AppData, done: string) => {
    if (busy) return
    setBusy(true)
    try {
      await saveSafetyCopy(data)
    } catch {
      setMsg("Nothing was changed. The phone couldn't keep a safety copy first, which can happen when it's low on space.")
      setBusy(false)
      return
    }
    update(() => next)
    setSafety(await loadSafetyCopy())
    setPending(undefined)
    setConfirmBack(false)
    setMsg(done)
    setBusy(false)
  }

  const shareCourses = async () => {
    setMsg('')
    if (incomplete) return setMsg(NOT_ALL_HERE)
    const how = await shareFile(new File([coursesJson(data)], backupFileName(new Date(), 'caddy-course-maps'), { type: 'application/json' }), 'Caddy course maps')
    setMsg(how === 'canceled' ? 'Course maps not saved.' : 'Course maps saved. This file has no scores, clubs or shots, so it is not a backup of your golf.')
  }

  const before = dataCounts(data)
  const inFile = pending ? dataCounts(pending.data) : []
  const fewer = inFile.filter((x, i) => x.n < before[i].n).map((x) => x.name.replace(/^[A-Z](?=[a-z])/, (l) => l.toLowerCase()))
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  const safetyData = useMemo(() => (safety ? sanitize(safety.data).data : undefined), [safety])

  return (
    <>
      <div className="group">
        <button className="row-item link" onClick={() => void save()}>
          <span>Save Backup…</span>
          <span className="secondary small">{last ? `Last: ${new Date(last).toLocaleDateString()}` : 'Never'}</span>
        </button>
        <button className="row-item link" onClick={() => (incomplete ? setMsg(NOT_ALL_HERE) : file.current?.click())}><span>Restore Backup…</span></button>
        {mappedAnywhere(data) && <button className="row-item link" onClick={() => void shareCourses()}><span>Share Course Maps Only…</span></button>}
        {safety && safetyData && (
          <button className="row-item link" onClick={() => setConfirmBack(true)}>
            <span>Undo Restore…</span>
            <span className="secondary small">{day(safety.at)}</span>
          </button>
        )}
        {setAside.length > 0 && (
          <button
            className="row-item link"
            onClick={() => void shareFile(new File([JSON.stringify(setAside, null, 1)], backupFileName(new Date(), 'caddy-damaged-items'), { type: 'application/json' }), 'Caddy damaged items')}
          >
            <span>Save Damaged Items…</span>
          </button>
        )}
      </div>
      <input
        ref={file}
        type="file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          // Reset so picking the same file again still fires a change.
          e.target.value = ''
          if (f) void load(f)
        }}
      />
      {confirmBack && safety && safetyData && (
        <div ref={showIt} className="group confirm" role="alert">
          <p>
            Go back to how everything was just before the restore on {day(safety.at)}? Anything added since then is
            swapped out, and you can undo this the same way.
          </p>
          <div className="btn-row">
            <button className="btn-destructive" disabled={busy} onClick={() => void replaceWith(safetyData, 'Everything is back the way it was before the restore.')}>Undo Restore</button>
            <button className="btn-tinted" onClick={() => setConfirmBack(false)}>Cancel</button>
          </div>
        </div>
      )}
      {pending && (
        <div ref={showIt} className="group confirm" role="alert">
          <p>
            <strong>{pending.kind === 'full' ? 'Backup' : 'Course maps'}{pending.savedAt ? ` from ${day(pending.savedAt)}` : ''}</strong>
          </p>
          {pending.warnings.map((w) => <p key={w} className="restore-warn">{w}</p>)}
          {pending.kind === 'full' && (
            <table className="restore-table">
              <thead><tr><td /><th scope="col">Now</th><th scope="col">Backup</th></tr></thead>
              <tbody>
                {inFile.map((x, i) => (x.n || before[i].n) ? (
                  <tr key={x.name}><th scope="row">{x.name}</th><td>{before[i].n}</td><td className={x.n < before[i].n ? 'fewer' : undefined}>{x.n}</td></tr>
                ) : null)}
              </tbody>
            </table>
          )}
          {pending.kind === 'full' && fewer.length > 0 && (
            <p className="restore-warn">The backup has fewer of these than this phone: {fewer.join(', ')}. Replacing would swap yours out.</p>
          )}
          <p>
            {pending.kind === 'full'
              ? "Replace swaps in everything from the backup and keeps a copy of what's here, so you can undo it. Add Maps only fills in holes that aren't mapped here."
              : `This file maps ${inFile[0].n} hole(s). Adding them only fills in holes that aren't mapped here, and changes nothing else.`}
          </p>
          <div className="btn-row">
            {pending.kind === 'full' && (
              <button className="btn-destructive" disabled={busy} onClick={() => void replaceWith(restoredData(pending), 'Backup restored. To take it back, use Undo Restore.')}>Replace My Data</button>
            )}
            <button
              className="btn-tinted"
              onClick={() => {
                const restored = addMaps(pending.data)
                setPending(undefined)
                setMsg(restored ? `Added the maps for ${restored} hole(s). Everything else is as it was.` : 'Every hole in that file is already mapped here.')
              }}
            >{pending.kind === 'full' ? 'Add Maps Only' : 'Add Maps'}</button>
            <button className="btn-tinted" onClick={() => setPending(undefined)}>Cancel</button>
          </div>
        </div>
      )}
      {(msg || saveMsg) && <p key={msg || saveMsg} ref={showIt} className="footnote" role="status">{msg || saveMsg}</p>}
    </>
  )
}

/** Backup sits at the end of a long page, so bring what it says clear of the tab bar. */
const showIt = (el: HTMLElement | null) => {
  el?.scrollIntoView({ block: 'center' })
}

const mappedAnywhere = (d: AppData) => d.courses.some((c) => mappedHoleCount(c) > 0)

/** A reminder card shown when the user's maps or clubs have no recent backup. */
export function BackupNudge() {
  const { data } = useStore()
  const { save, msg } = useSaveBackup()
  const [hidden, setHidden] = useState(false)
  const nudge = backupNudge(data)
  if (msg) return <p className="footnote">{msg}</p>
  if (!nudge || hidden) return null
  return (
    <div className="card nudge">
      <p>
        <strong>Back up your maps and clubs.</strong>{' '}
        {nudge === 'never'
          ? "They're saved on this phone only. A backup file keeps them safe if Safari's data is cleared or you get a new phone."
          : "You've changed things since your last backup."}
      </p>
      <div className="btn-row">
        <button className="btn-filled" onClick={() => void save()}>Save Backup…</button>
        <button className="btn-tinted" onClick={() => setHidden(true)}>Not Now</button>
      </div>
    </div>
  )
}

/**
 * Shown on New Round when a course has nothing mapped: one tap to fill its
 * holes from a backup file, without touching rounds, clubs or anything else.
 */
export function RestoreMapsCard({ courseId }: { courseId: string }) {
  const { data } = useStore()
  const addMaps = useAddMaps()
  const file = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const [hidden, setHidden] = useState(false)
  const course = data.courses.find((c) => c.id === courseId)
  if (msg) return <p className="footnote">{msg}</p>
  // Star Hill is the course mapped on this phone before; another course only
  // once you've saved a backup, so courses you've never mapped stay quiet.
  if (hidden || !course || mappedHoleCount(course) > 0 || (course.id !== STAR_HILL_ID && !data.settings.lastBackupAt)) return null
  const pick = async (f: File) => {
    try {
      const { data: backup } = await readBackup(f)
      const restored = addMaps(backup)
      setMsg(restored ? `Brought back ${restored} mapped hole(s) from your backup.` : 'That backup has no maps for holes missing here.')
    } catch (e) {
      setMsg(cantUse(e))
    }
  }
  return (
    <div className="card nudge">
      <p>
        <strong>{course.name} has no holes mapped.</strong> If you mapped it before, bring the maps
        back from your backup file. Rounds and clubs stay as they are.
      </p>
      <div className="btn-row">
        <button className="btn-filled" onClick={() => file.current?.click()}>Restore Maps…</button>
        <button className="btn-tinted" onClick={() => setHidden(true)}>Not Now</button>
      </div>
      <input
        ref={file}
        type="file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void pick(f)
        }}
      />
    </div>
  )
}
