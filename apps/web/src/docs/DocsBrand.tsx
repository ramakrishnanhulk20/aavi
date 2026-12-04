import { Motif } from '../ui/Motif'

export function DocsBrand() {
  return (
    <span className="docs-brand">
      <Motif width={22} height={13} className="docs-brand-mark" />
      <span className="docs-brand-word">Aavi</span>
      <span className="docs-brand-rule" aria-hidden="true" />
      <span className="docs-brand-tag">Docs</span>
    </span>
  )
}
