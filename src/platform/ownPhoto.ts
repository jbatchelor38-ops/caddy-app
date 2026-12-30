import { useSyncExternalStore } from 'react'
import { fitInside, keepBrightness } from '../domain/brightness'
import { createStorage } from './storage'

/**
 * Your own photo behind the Play, Caddy, Card and Game tabs. Kept on this
 * phone in its own key, apart from rounds and maps, so nothing about it can
 * touch them. Drawing it again smaller also leaves out where it was taken.
 */
const KEY = 'ownPhoto'
const LONGEST = 1800

const storage = createStorage()
let url: string | undefined
const listeners = new Set<() => void>()

function show(blob: Blob | undefined) {
  if (url) URL.revokeObjectURL(url)
  url = blob && URL.createObjectURL(blob)
  const root = document.documentElement
  if (url) {
    root.style.setProperty('--own-photo', `url("${url}")`)
    root.dataset.photo = 'own'
  } else {
    root.style.removeProperty('--own-photo')
    delete root.dataset.photo
  }
  listeners.forEach((f) => f())
}

/** Shows the saved photo, if there is one. The app's own photos stay when it can't be read. */
export async function loadOwnPhoto(): Promise<void> {
  try {
    const saved = await storage.get<{ bytes: ArrayBuffer; type: string }>(KEY)
    if (saved?.bytes instanceof ArrayBuffer) show(new Blob([saved.bytes], { type: saved.type }))
  } catch {
    // Not worth a warning: the course photo is still there.
  }
}

async function open(file: Blob): Promise<HTMLImageElement> {
  const src = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = src
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(src)
  }
}

/** Shrinks the photo, darkens it if it's bright, then saves and shows it. Throws with plain words. */
export async function saveOwnPhoto(file: Blob): Promise<void> {
  let img: HTMLImageElement
  try {
    img = await open(file)
  } catch {
    throw new Error('That file didn\u2019t open as a photo. Try another one.')
  }
  const { w, h } = fitInside(img.naturalWidth, img.naturalHeight, LONGEST)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  const small = document.createElement('canvas')
  small.width = 12
  small.height = 12
  const peek = small.getContext('2d', { willReadFrequently: true })
  if (!ctx || !peek) throw new Error('This browser can\u2019t change photos.')
  // White behind it, so a see-through picture is measured as the light one it looks like.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)
  peek.imageSmoothingQuality = 'high'
  // In two steps: one big shrink skips most of the photo.
  const mid = document.createElement('canvas')
  mid.width = 96
  mid.height = 96
  const half = mid.getContext('2d')
  if (half) {
    half.imageSmoothingQuality = 'high'
    half.drawImage(canvas, 0, 0, 96, 96)
  }
  peek.drawImage(half ? mid : canvas, 0, 0, 12, 12)
  const px = peek.getImageData(0, 0, 12, 12).data
  const patches: number[] = []
  for (let i = 0; i < px.length; i += 4) patches.push(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2])
  ctx.fillStyle = `rgba(0, 0, 0, ${1 - keepBrightness(patches)})`
  ctx.fillRect(0, 0, w, h)
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82))
  if (!blob) throw new Error('The photo couldn\u2019t be saved. Try another one.')
  try {
    // Plain bytes: some iPhone versions lose saved image files.
    await storage.set(KEY, { bytes: await blob.arrayBuffer(), type: blob.type })
  } catch {
    throw new Error('There wasn\u2019t room to save the photo on this phone.')
  }
  show(blob)
}

export async function removeOwnPhoto(): Promise<void> {
  await storage.remove(KEY)
  show(undefined)
}

export function useOwnPhoto(): string | undefined {
  return useSyncExternalStore((f) => {
    listeners.add(f)
    return () => listeners.delete(f)
  }, () => url)
}
