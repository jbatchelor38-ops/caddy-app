// Builds src/data/starHillMap.ts from a Caddy backup or course maps file, so the app ships
// with Star Hill already mapped. Only tee, fairway, green and hazard points
// are copied: nothing about rounds, clubs or the golfer.
// Usage: node scripts/bake-star-hill-map.mjs path/to/caddy-backup.json
import { readFileSync, writeFileSync } from 'node:fs'

const file = process.argv[2]
if (!file) throw new Error('Pass the backup file')
const backup = JSON.parse(readFileSync(file, 'utf8'))
if (!['caddy', 'caddy-courses'].includes(backup.app)) throw new Error('Not a caddy backup')
const course = backup.data.courses.find((c) => c.id === 'star-hill-cape-carteret')
if (!course) throw new Error('No Star Hill in this backup')

const pt = (p) => (Array.isArray(p) && p.length === 2 ? p.map((n) => Math.round(n * 1e7) / 1e7) : undefined)
const nines = course.nines.map((n) => ({
  name: n.name,
  holes: n.holes
    .map((h) => {
      const out = { number: h.number, green: {} }
      for (const k of ['front', 'middle', 'back']) if (pt(h.green?.[k])) out.green[k] = pt(h.green[k])
      if (pt(h.tee)) out.tee = pt(h.tee)
      if (pt(h.fairway)) out.fairway = pt(h.fairway)
      const hz = (h.hazards ?? []).map((z, i) => ({ id: `star-hill-${n.name.toLowerCase()}-${h.number}-${i + 1}`, kind: z.kind, a: pt(z.a), ...(pt(z.b) ? { b: pt(z.b) } : {}) })).filter((z) => z.a)
      if (hz.length) out.hazards = hz
      return out
    })
    .filter((h) => h.tee || h.fairway || h.hazards || Object.keys(h.green).length),
}))
const mapped = nines.reduce((n, x) => n + x.holes.length, 0)

const src = readFileSync('src/data/starHillMap.ts', 'utf8')
const head = src.slice(0, src.indexOf('export const STAR_HILL_MAP'))
writeFileSync('src/data/starHillMap.ts', `${head}export const STAR_HILL_MAP: { name: string; holes: BakedHole[] }[] = ${JSON.stringify(nines, null, 1)}\n`)
console.log(`Baked ${mapped} mapped holes from ${file}`)
