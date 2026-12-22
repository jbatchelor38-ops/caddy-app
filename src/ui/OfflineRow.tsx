import { useEffect, useState } from 'react'
import type { Course } from '../domain/types'
import { useOnline } from '../platform/network'
import { mappedHoleCount } from '../state/maps'
import { checkOffline, isReady, useSaveOffline } from '../state/offline'
import type { OfflineReady } from '../state/offline'
import { ChevronRight } from './icons'

/** On New Round: whether this course will work with no signal, checked on the phone itself, and one tap to make it. */
export function OfflineRow({ course }: { course: Course }) {
  const { save, saving, msg, done } = useSaveOffline(course)
  const online = useOnline()
  const [found, setFound] = useState<{ id: string; ready?: OfflineReady }>()
  useEffect(() => {
    let off = false
    checkOffline(course)
      .then((ready) => !off && setFound({ id: course.id, ready }))
      .catch(() => !off && setFound({ id: course.id }))
    return () => {
      off = true
    }
  }, [course, done])
  // Nothing mapped: there are no yardages to keep, only the scorecard, which always works.
  if (course.unplaced || !mappedHoleCount(course)) return null
  const r = found?.id === course.id ? found.ready : undefined
  if (!r) return null
  const ready = isReady(r)
  const some = r.photos > 0
  return (
    <div className="group">
      {ready && !saving ? (
        <div className="row-item" role="status">
          <span className="stack">
            <span>Ready for No Signal</span>
            <span className="secondary small">Map photos are on this phone.{r.heights < r.heightsNeeded ? ` ${r.heights} of ${r.heightsNeeded} tee and green heights.` : ' So are tee and green heights.'} Wind still needs a signal.</span>
          </span>
        </div>
      ) : (
        <button className="row-item link" disabled={saving || !online} onClick={() => void save()}>
          <span className="stack">
            <span>{saving ? 'Saving…' : some ? 'Finish Saving for No Signal' : 'Save for No Signal'}</span>
            <span className="secondary small" role="status">
              {msg || (!online
                ? `No signal now. Yardages and scoring work without it${some ? `, with ${r.photos} of ${r.photosNeeded} map photos` : ', but the map may be blank'}.`
                : some ? `${r.photos} of ${r.photosNeeded} map photos are on this phone.` : 'Keeps this course\u2019s map on your phone. Best on Wi-Fi.')}
            </span>
          </span>
          {!saving && online && <ChevronRight size={16} />}
        </button>
      )}
    </div>
  )
}
