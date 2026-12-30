import { logoUrl } from '../domain/logo'
import { schemeFor } from '../domain/scheme'
import { useStore } from '../state/store'

/** The logo and the app's name, above a big title. */
export function BrandLine() {
  const { data } = useStore()
  return (
    <span className="brand-line">
      <img src={logoUrl(schemeFor(data.settings.scheme))} alt="" width={26} height={26} />
      Caddy
    </span>
  )
}
