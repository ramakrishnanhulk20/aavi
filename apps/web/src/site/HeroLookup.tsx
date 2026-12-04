'use client'

import type { Dispatch, FormEvent, Ref } from 'react'
import type { CitiesBody, CountBody } from '../client/types'
import type { Load } from '../ui/countModel'
import { EMPTY_NOTE, buttonText, type HomeAction, type HomeState } from '../ui/homeState'
import { Motif } from '../ui/Motif'
import { MAX_ADDRESS_CHARS } from './addressLimit'
import { EXAMPLES } from './examples'
import { MaterialChip } from './MaterialChip'
import { RecordChip, recordFacts, utcClock } from './RecordChip'

const LEAD_IN =
  "Type your address. Aavi reads your water utility's own public record and shows you what it says about the pipe that carries water from the street into your home."

const PRIVACY_NOTE =
  "Your address goes to the US Census and to your utility's record to look it up. Aavi never saves it."

const META_ITEMS = ["Your utility's own record", 'Read live', 'Free', 'Nothing saved']

const grouped = new Intl.NumberFormat('en-US')

// The badge counts utilities, so one utility reads in the singular. Before the list loads it names no number.
export function badgeText(utilityCount: number | undefined): string {
  if (utilityCount === undefined) return "Reads US water utilities' own records"
  const owner = utilityCount === 1 ? "utility's" : "utilities'"
  return `Reads ${utilityCount} US water ${owner} own records`
}

export function countSentence(city: string, leadLines: number, readAt: string): string {
  const lines = leadLines === 1 ? 'line' : 'lines'
  const clock = utcClock(readAt)
  const read = clock === null ? '' : `, read live from the utility at ${clock}`
  return `${city}'s own record lists ${grouped.format(leadLines)} lead service ${lines}${read}.`
}

export interface HeroLookupProps {
  state: HomeState
  busy: boolean
  count: Load<CountBody>
  cities: Load<CitiesBody>
  inputRef: Ref<HTMLInputElement>
  dispatch: Dispatch<HomeAction>
}

export function HeroLookup({ state, busy, count, cities, inputRef, dispatch }: HeroLookupProps) {
  const facts = recordFacts(count, cities)
  const badge = badgeText(cities.status === 'ok' ? cities.value.cities.length : undefined)

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    dispatch({ type: 'submit' })
  }

  return (
    <div className="ap-hero" id="top">
      <p className="ap-badge">
        <span className="ap-badge-tag">LIVE</span>
        <span>{badge}</span>
      </p>
      <h1 className="ap-title">
        <span className="ap-title-line">
          Is there lead <MaterialChip /> in the pipe
        </span>{' '}
        <span className="ap-title-line">
          to your home? <RecordChip facts={facts} />
        </span>
      </h1>
      {facts.kind === 'ready' && (
        <p className="ap-sr">{countSentence(facts.city, facts.leadLines, facts.readAt)}</p>
      )}
      <p className="ap-lead">{LEAD_IN}</p>
      <form className="ap-form" onSubmit={onSubmit} noValidate>
        <label htmlFor="address" className="ap-sr">
          Your street address
        </label>
        <div className="ap-field">
          <input
            id="address"
            ref={inputRef}
            className="ap-input"
            type="text"
            placeholder="Street address, city, state"
            autoComplete="street-address"
            enterKeyHint="search"
            maxLength={MAX_ADDRESS_CHARS}
            value={state.input}
            onChange={(event) => dispatch({ type: 'input', value: event.target.value })}
            aria-invalid={state.emptyNote || undefined}
            aria-describedby={state.emptyNote ? 'empty-note' : undefined}
          />
          {busy && <span className="ap-bar" aria-hidden="true" />}
        </div>
        <button type="submit" className="ap-submit" disabled={busy}>
          {buttonText(state)}
        </button>
      </form>
      {state.emptyNote && (
        <p id="empty-note" className="ap-empty-note">
          {EMPTY_NOTE}
        </p>
      )}
      <div className="ap-examples">
        <p className="ap-examples-note">Or try a public building:</p>
        <ul className="ap-example-list" role="list">
          {EXAMPLES.map((example) => (
            <li key={example.text}>
              <button
                type="button"
                className="ap-example"
                aria-label={example.ariaLabel}
                onClick={() => dispatch({ type: 'chip', address: example.submits })}
              >
                <Motif width={12} height={7} className="ap-example-mark" />
                <span>{example.text}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <p className="ap-privacy">{PRIVACY_NOTE}</p>
      <ul className="ap-meta" role="list">
        {META_ITEMS.map((item, index) => (
          <li key={item}>
            {index > 0 && <Motif width={8} height={5} className="ap-meta-mark" />}
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
