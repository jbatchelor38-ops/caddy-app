import { useEffect, useRef, useState } from 'react'
import type { Course, LngLat } from '../domain/types'
import { greenMiddle } from '../geo/geo'
import { elevationKey, elevations } from '../platform/elevation'
import { countSavedTiles, saveCourseMaps } from '../platform/offlineMaps'
import { prefetchHoleHeights } from './useCaddy'

export interface OfflineReady {
  /** Map photos really on the phone, counted, not remembered: the phone can clear them. */
  photos: number
  photosNeeded: number
  heights: number
  heightsNeeded: number
}

/** The spots whose height Save for No Signal keeps. */
export const heightSpots = (course: Course): LngLat[] =>
  course.nines.flatMap((n) => n.holes).flatMap((h) => [h.tee, h.green.front, greenMiddle(h.green), h.green.back]).filter((p): p is LngLat => Boolean(p))

export async function checkOffline(course: Course): Promise<OfflineReady> {
  const spots = heightSpots(course)
  await elevations.ready()
  const tiles = await countSavedTiles(course)
  return { photos: tiles.saved, photosNeeded: tiles.total, heights: spots.filter((p) => elevations.peek(elevationKey(p)) !== undefined).length, heightsNeeded: spots.length }
}

/** A photo or two short still shows the hole, and USGS has no height for some spots. */
export const isReady = (r: OfflineReady): boolean => r.photosNeeded > 0 && r.photos >= r.photosNeeded * 0.98

/** Save for No Signal: the map photos, then the tee and green heights. */
export function useSaveOffline(course: Course | undefined) {
  const [msg, setMsg] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(0)
  const abort = useRef<AbortController | undefined>(undefined)
  const id = course?.id
  useEffect(() => () => {
    // Another course picked, or the screen closed: stop this one.
    abort.current?.abort()
    abort.current = undefined
    setSaving(false)
    setMsg('')
  }, [id])

  const save = async () => {
    if (saving || !course) return
    const ctl = new AbortController()
    abort.current = ctl
    setSaving(true)
    setMsg('Saving map photos… Keep this screen open.')
    try {
      const maps = await saveCourseMaps(course, (n, all) => setMsg(`Saving map photos… ${Math.round((n / all) * 100)}%. Keep this screen open.`), ctl.signal)
      if (ctl.signal.aborted) return
      if (maps.tooBig) return setMsg(`That's ${maps.total} photos, far more than one course needs. A tee or green may be mapped in the wrong place.`)
      if (maps.noCache) return setMsg("This browser can't store map photos. Open the app from your Home Screen and try again.")
      const heights = await prefetchHoleHeights(course.nines.flatMap((n) => n.holes), ctl.signal, (n, all) => setMsg(`Saving tee and green heights… ${n} of ${all}. Keep this screen open.`))
      if (ctl.signal.aborted) return
      const mapped = course.nines.some((n) => n.holes.some((h) => greenMiddle(h.green)))
      const parts: string[] = []
      if (maps.saved === 0) parts.push("Couldn't reach the map server, so no photos were saved. Try again on Wi-Fi.")
      else if (maps.saved < maps.total) parts.push(`Saved ${maps.saved} of ${maps.total} map photos. Some spots may be blank, so try again on Wi-Fi.`)
      else parts.push(`Saved all ${maps.total} map photos.`)
      if (heights.total > 0) {
        parts.push(
          heights.known === heights.total
            ? 'Slope from the tees and to the greens works with no signal. Slope from mid-fairway still needs signal.'
            : `Saved ${heights.known} of ${heights.total} tee and green heights.`,
        )
      }
      if (!mapped && maps.saved > 0) parts.push('Only the area around the clubhouse is covered. Map the greens, then save again to cover every hole.')
      setMsg(parts.join(' '))
    } catch (e) {
      if (!ctl.signal.aborted) setMsg((e as Error).message)
    } finally {
      if (!ctl.signal.aborted) {
        setSaving(false)
        setDone((n) => n + 1)
      }
    }
  }
  return { save, saving, msg, done }
}
