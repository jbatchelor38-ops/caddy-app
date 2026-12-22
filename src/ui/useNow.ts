import { useEffect, useState } from 'react'

/** A clock that ticks each minute, to say how old a reading is. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  return now
}
