'use client'

import { contrastRatio } from '../../src/ui/contrast'

interface Token {
  name: string
  hex: string
}

export function TypeSheet({ tokens }: { tokens: Token[] }) {
  const nightHex = tokens.find((token) => token.name === 'night-0')?.hex

  return (
    <section aria-labelledby="type-and-colour" className="mt-12">
      <h2 id="type-and-colour" className="t-title text-ink">
        Type and colour
      </h2>

      <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
        {tokens.map(({ name, hex }) => (
          <li key={name} className="overflow-hidden rounded-md border border-rule">
            <div className="h-12" style={{ background: hex }} />
            <div className="p-2">
              <p className="t-record">{name}</p>
              <p className="t-record text-ink-3">{hex}</p>
              {nightHex === undefined ? null : (
                <p className="t-note">{`${contrastRatio(hex, nightHex).toFixed(2)}:1 on night-0`}</p>
              )}
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-10">
        <p className="t-label text-ink-3 mb-2">Hero headline</p>
        <p className="t-display-hero text-ink">
          <span className="block">
            IS THERE <span className="outline-word">LEAD</span>
          </span>
          <span className="block">IN THE PIPE</span>
          <span className="block">TO YOUR HOME?</span>
        </p>
      </div>

      <div className="mt-10">
        <p className="t-label text-ink-3 mb-2">Class words</p>
        <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
          <p className="t-display-class c-lead">LEAD</p>
          <p className="t-display-class c-grr">GALVANIZED</p>
          <p className="t-display-class c-unknown">UNKNOWN</p>
          <p className="t-display-class c-nonlead">NON-LEAD</p>
        </div>
      </div>

      <div className="mt-10">
        <p className="t-label text-ink-3 mb-2">Body</p>
        <p className="t-body">Type your address. Aavi reads your water utility's own public record.</p>
      </div>

      <div className="mt-6">
        <p className="t-label text-ink-3 mb-2">Note</p>
        <p className="t-note">Your address goes to the US Census and to your utility's record to look it up.</p>
      </div>

      <div className="mt-6">
        <p className="t-label text-ink-3 mb-2">Label</p>
        <p className="t-label">YOUR UTILITY'S OWN RECORD</p>
      </div>

      <div className="mt-6">
        <p className="t-label text-ink-3 mb-2">Record</p>
        <p className="t-record">POEServiceMaterialType</p>
      </div>
    </section>
  )
}
