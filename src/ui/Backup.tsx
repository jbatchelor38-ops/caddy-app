import { useRef, useState } from 'react'
import type { AppData } from '../state/data'
import { sanitize } from '../state/data'
import { BACKUP_APP, backupFileName, backupJson, backupNudge, userDataSignature } from '../state/backup'
import { STAR_HILL_ID } from '../data/starHill'
import { mappedHoleCount, restoreMaps } from '../state/maps'
import { useStore } from '../state/store'

/** Reads a backup file, keeping only the parts that look right. */
async function readBackup(f: File) {
  const parsed = JSON.parse(await f.text()) as { app?: string; data?: unknown }
  if (parsed.app !== BACKUP_APP || typeof parsed.data !== 'object') throw new Error('not a caddy backup')
  return sanitize(parsed.data)
}

/**
 * Saves a backup file. On iPhone this opens the share sheet, so it can go to
 * Files, iCloud Drive, AirDrop or email. Elsewhere it downloads the file.
 */
function useSaveBackup() {
  const { data, update } = useStore()
  const [msg, setMsg] = useState('')
  const markSaved = () => {
    const sig = userDataSignature(data)
    update((d) => ({ ...d, settings: { ...d.settings, lastBackupAt: Date.now(), lastBackupSig: sig } }))
  }
  const download = (file: File) => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file)
    a.download = file.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    markSaved()
    setMsg('Backup saved to Downloads.')
  }
  const save = async () => {
    setMsg('')
    const file = new File([backupJson(data)], backupFileName(), { type: 'application/json' })
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: 'Caddy backup' })
        markSaved()
        setMsg('Backup saved. Keep it somewhere off this phone, like iCloud Drive.')
      } catch (e) {
        if ((e as Error).name === 'AbortError') setMsg('Backup not saved.')
        else download(file)
      }
      return
    }
    download(file)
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
  const { data, update } = useStore()
  const addMaps = useAddMaps()
  const { save, msg: saveMsg } = useSaveBackup()
  const file = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const [pending, setPending] = useState<{ data: AppData; summary: string } | undefined>()
  const last = data.settings.lastBackupAt

  const load = async (f: File) => {
    setMsg('')
    try {
      const { data: clean, dropped } = await readBackup(f)
      const finished = clean.rounds.filter((r) => r.finishedAt).length
      const holes = clean.courses.flatMap((c) => c.nines.flatMap((n) => n.holes))
      const mapped = holes.filter((h) => h.green.middle || h.green.front || h.green.back).length
      const hazards = holes.reduce((n, h) => n + (h.hazards?.length ?? 0), 0)
      setPending({
        data: clean,
        summary:
          `This backup has ${clean.courses.length} course(s) with ${mapped} mapped green(s), ` +
          `${finished} finished round(s) and ${clean.bag.length} clubs` +
          (hazards ? `, ${hazards} mapped hazard(s)` : '') +
          (clean.shots.length ? `, ${clean.shots.length} logged shot(s)` : '') +
          (clean.history.length ? `, ${clean.history.length} past round(s)` : '') +
          (clean.log.length ? `, ${clean.log.length} Caddy Log note(s)` : '') +
          '.' +
          (dropped.length ? ` Skipping damaged parts: ${dropped.join(', ')}.` : ''),
      })
    } catch (e) {
      setMsg(`Couldn't read that file: ${(e as Error).message}`)
    }
  }

  return (
    <>
      <div className="group">
        <button className="row-item link" onClick={() => void save()}>
          <span>Save Backup…</span>
          <span className="secondary small">{last ? `Last: ${new Date(last).toLocaleDateString()}` : 'Never'}</span>
        </button>
        <button className="row-item link" onClick={() => file.current?.click()}><span>Restore Backup…</span></button>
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
      {pending && (
        <div className="group confirm">
          <p>
            {pending.summary} Replacing swaps in everything from the backup. Add maps only
            fills in holes that aren't mapped here and changes nothing else.
          </p>
          <div className="btn-row">
            <button
              className="btn-destructive"
              onClick={() => {
                const restored = pending.data
                update(() => ({
                  ...restored,
                  settings: { ...restored.settings, lastBackupAt: Date.now(), lastBackupSig: userDataSignature(restored) },
                }))
                setPending(undefined)
                setMsg('Backup restored.')
              }}
            >Replace my data</button>
            <button
              className="btn-tinted"
              onClick={() => {
                const restored = addMaps(pending.data)
                setPending(undefined)
                setMsg(restored ? `Added the maps for ${restored} hole(s). Everything else is as it was.` : 'Every hole in that backup is already mapped here.')
              }}
            >Add maps only</button>
            <button className="btn-tinted" onClick={() => setPending(undefined)}>Cancel</button>
          </div>
        </div>
      )}
      {(msg || saveMsg) && <p className="footnote">{msg || saveMsg}</p>}
    </>
  )
}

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
      setMsg(`Couldn't read that file: ${(e as Error).message}`)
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
