import { useEffect } from 'react'
import { ChevronLeft } from './icons'

const link = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer">{text}</a>

/** What stays on the phone, what goes out and to whom, and who the maps and weather come from. */
export function AboutScreen({ onBack }: { onBack: () => void }) {
  useEffect(() => {
    document.querySelector('.app main')?.scrollTo(0, 0)
  }, [])
  return (
    <div className="page">
      <header className="page-head">
        <div className="nav-row"><button className="text-btn" onClick={onBack}><ChevronLeft size={22} /> Courses</button></div>
        <h1 className="large-title">Privacy &amp; Credits</h1>
      </header>

      <h2 className="group-label">Stays on This Phone</h2>
      <div className="card about-card">
        <p>Your rounds, scores, clubs, shots, notes, voice recordings and course maps. There&rsquo;s no account, no ads and no tracking, and Caddy has no server to send them to.</p>
        <p>They leave the phone only in a file you choose to share: a backup, a course map or a recap card.</p>
      </div>

      <h2 className="group-label">What Goes Out, and When</h2>
      <div className="card about-card">
        <p><b>Map photos.</b> Esri or the US Geological Survey sees which piece of the map you&rsquo;re looking at, not your GPS position.</p>
        <p><b>Weather.</b> During a round, and when you pick a tee time, Open-Meteo gets the course&rsquo;s location to about 1 km.</p>
        <p><b>Slope.</b> The US Geological Survey gets the tees, greens and targets it looks up, and where you&rsquo;re standing to about 10 m.</p>
        <p><b>Course search.</b> OpenStreetMap gets the words you type and roughly where to look, only when you search.</p>
        <p><b>Talking.</b> With the speech pack set up, nothing: this phone turns your voice into words by itself. Without it, your phone&rsquo;s own speech recognition does that, which may use Apple&rsquo;s or Google&rsquo;s servers.</p>
        <p>Like any website, each of these can see your internet address. Turn off wind, temperature and slope in Settings and those requests stop. In Tournament Mode they stop on their own.</p>
      </div>

      <h2 className="group-label">Maps and Data</h2>
      <div className="card about-card">
        <p>Satellite photos: {link('https://www.esri.com', 'Esri')}, Maxar, Earthstar Geographics, and the {link('https://www.usgs.gov/programs/national-geospatial-program', 'U.S. Geological Survey, National Geospatial Program')}.</p>
        <p>Course data: &copy; {link('https://www.openstreetmap.org/copyright', 'OpenStreetMap contributors')}, under the Open Database License.</p>
        <p>Weather: {link('https://open-meteo.com/', 'Weather data by Open-Meteo.com')}, under {link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}.</p>
        <p>Ground heights: U.S. Geological Survey.</p>
        <p>Speech: {link('https://alphacephei.com/vosk/', 'Vosk')} engine and English model by Alpha Cephei, built on {link('https://kaldi-asr.org/', 'Kaldi')} and {link('https://github.com/lichess-org/vosk-browser', 'vosk-browser')}, under the {link('https://www.apache.org/licenses/LICENSE-2.0', 'Apache License 2.0')}. The model is trimmed for this app.</p>
      </div>
      <p className="footnote">Yardages come from your phone&rsquo;s GPS and spots mapped by hand or by volunteers, so treat them as close, not exact.</p>
    </div>
  )
}
