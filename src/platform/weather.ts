import type { Weather } from '../domain/playsLike'
import type { LngLat } from '../domain/types'

/**
 * Current wind and temperature from Open-Meteo (free, no key, no sign-up;
 * free use is for non-commercial apps, so this needs a paid plan or another
 * source before an App Store release that charges). Only the course's
 * rough centre is sent, never where you're standing.
 */
export const WEATHER_HOST = 'https://api.open-meteo.com'

export function weatherUrl(at: LngLat): string {
  // Two decimals is about a kilometre: plenty for weather, and vaguer than GPS.
  const q = new URLSearchParams({
    latitude: at[1].toFixed(2),
    longitude: at[0].toFixed(2),
    current: 'temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    wind_speed_unit: 'mph',
    temperature_unit: 'fahrenheit',
    timezone: 'GMT',
  })
  return `${WEATHER_HOST}/v1/forecast?${q}`
}

/** Reads Open-Meteo's answer, or returns undefined when it's not usable. */
export function parseWeather(json: unknown, now = Date.now()): Weather | undefined {
  const cur = (json as { current?: Record<string, unknown> } | null)?.current
  if (!cur) return undefined
  const num = (k: string) => (typeof cur[k] === 'number' && Number.isFinite(cur[k]) ? (cur[k] as number) : undefined)
  const windMph = num('wind_speed_10m')
  const windFromDeg = num('wind_direction_10m')
  if (windMph === undefined || windFromDeg === undefined || windMph < 0 || windMph > 120) return undefined
  // "time" is the start of the 15-minute slot, in GMT because we asked for it.
  const t = typeof cur.time === 'string' ? Date.parse(`${cur.time}Z`) : NaN
  return {
    windMph,
    windFromDeg,
    gustMph: num('wind_gusts_10m'),
    tempF: num('temperature_2m'),
    at: Number.isFinite(t) && t <= now + 60 * 60 * 1000 ? t : now,
  }
}

export async function fetchWeather(at: LngLat, signal?: AbortSignal): Promise<Weather | undefined> {
  const res = await fetch(weatherUrl(at), { signal, referrerPolicy: 'no-referrer' })
  if (!res.ok) throw new Error(`Weather service answered ${res.status}`)
  return parseWeather(await res.json())
}
