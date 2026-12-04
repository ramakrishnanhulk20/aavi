'use client'

import { useState } from 'react'
import { flushSync } from 'react-dom'
import { lookup } from '../../client/lookup'
import type { ParsedReply } from '../../client/types'
import { HOSTILE } from './hostileInputs'
import type { RuleResult } from './breakItRules'

const RUNS_PER_RULE = 1000
const COUNTEREXAMPLE_CHARS = 200
const ADDRESS_CHARS = 48

// The rule text is typed here so it shows before the first click. breakItRules, which holds the same
// texts, is imported only on click so fast-check stays out of the first load. A test keeps the two equal.
export const RULE_LIST: readonly { id: string; text: string }[] = [
  { id: 'unlisted', text: "A value the utility's map does not list is read as unknown, never as a milder class." },
  { id: 'lead-wins', text: 'Lead on any part makes the whole line lead.' },
  { id: 'broken-map', text: 'A class map with one bad entry is never trusted.' },
]

type RuleState = { kind: 'idle' } | { kind: 'running' } | { kind: 'done'; result: RuleResult }

function RuleStatus({ state }: { state: RuleState }) {
  if (state.kind === 'idle') return <span className="ap-tag ap-tag--quiet">Not run</span>
  if (state.kind === 'running') return <span className="ap-tag ap-tag--quiet">Running...</span>
  if (state.result.ok) {
    return (
      <>
        <span className="ap-tag ap-tag--ok">{`Held for ${state.result.runs.toLocaleString('en-US')} cases`}</span>
        <span className="ap-fine">{`${state.result.ms} ms`}</span>
      </>
    )
  }
  return (
    <>
      <span className="ap-tag ap-tag--bad">Broke</span>
      <span className="ap-mono ap-acc-counterexample">{state.result.counterexample.slice(0, COUNTEREXAMPLE_CHARS)}</span>
    </>
  )
}

// Lets the browser paint between two rules, so each row shows its state while the next one runs.
function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

const IDLE_STATES: Record<string, RuleState> = Object.fromEntries(RULE_LIST.map((rule) => [rule.id, { kind: 'idle' } as RuleState]))

export type HostileVerdict = { tone: 'ok' | 'bad' | 'quiet'; text: string }

// The lookup should refuse a hostile address or find nothing. Only an answer with a record is a failure.
export function hostileVerdict(reply: ParsedReply | { state: 'offline' }): HostileVerdict {
  switch (reply.state) {
    case 'answer':
      return { tone: 'bad', text: 'Answered with a record' }
    case 'refused':
      // The rate limit answers before the address is read, so that refusal proves nothing about the input.
      if (reply.reason === 'too-many-requests') return { tone: 'quiet', text: 'Not tested: too many lookups, try again in a minute' }
      return { tone: 'ok', text: `Refused: ${reply.reason}` }
    case 'offline':
    case 'unreadable':
      return { tone: 'quiet', text: 'No reply: check your connection and send it again' }
    default:
      return { tone: 'ok', text: `No record: ${reply.state}` }
  }
}

// A control character is invisible and would be dropped by the page's own HTML, so it is shown as its code.
export function shownAddress(address: string): string {
  // eslint-disable-next-line no-control-regex
  const visible = address.replace(/[\u0000-\u001f\u007f]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)
  return visible.length > ADDRESS_CHARS ? `${visible.slice(0, ADDRESS_CHARS)}…` : visible
}

type Sent = { kind: 'sending' } | { kind: 'done'; verdict: HostileVerdict }

export function BreakIt() {
  const [rules, setRules] = useState<Record<string, RuleState>>(IDLE_STATES)
  const [running, setRunning] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [sent, setSent] = useState<Record<number, Sent>>({})

  async function runRules() {
    if (running) return
    setRunning(true)
    setLoadFailed(false)
    setRules(IDLE_STATES)
    try {
      const { RULES } = await import('./breakItRules')
      for (const rule of RULES) {
        flushSync(() => setRules((current) => ({ ...current, [rule.id]: { kind: 'running' } })))
        await nextTask()
        const result = rule.run(RUNS_PER_RULE)
        flushSync(() => setRules((current) => ({ ...current, [rule.id]: { kind: 'done', result } })))
        await nextTask()
      }
    } catch {
      // The code for the rules did not load. Every row goes back to "Not run" and a line says why, so the button can be tried again.
      setRules(IDLE_STATES)
      setLoadFailed(true)
    } finally {
      setRunning(false)
    }
  }

  async function send(index: number, address: string) {
    setSent((current) => ({ ...current, [index]: { kind: 'sending' } }))
    const reply = await lookup(address)
    setSent((current) => ({ ...current, [index]: { kind: 'done', verdict: hostileVerdict(reply) } }))
  }

  return (
    <section aria-labelledby="acc-break-title">
      <h2 id="acc-break-title" className="ap-h2">
        Try to break it
      </h2>
      <p className="ap-muted ap-acc-break-lead">Two attacks you can run from this page. Both run against the real code.</p>

      <div className="ap-panel ap-acc-part-a">
        <h3 className="ap-h3">The classifier&apos;s rules, in your browser</h3>
        <p className="ap-muted ap-acc-part-lead">
          These are property tests: a random generator makes up thousands of records and class maps and checks that three rules hold for every one. The code is the same classifier the live lookup uses, loaded into this page.
        </p>
        <button type="button" className="ap-button ap-acc-go" disabled={running} onClick={() => void runRules()}>
          Run 3,000 random cases
        </button>
        {loadFailed ? (
          <p className="ap-fine" role="status">
            The test code did not load. Check your connection, then press the button again.
          </p>
        ) : null}
        <ul className="ap-acc-rules" aria-live="polite">
          {RULE_LIST.map((rule) => (
            <li key={rule.id} className="ap-acc-rule">
              <p className="ap-acc-rule-text">{rule.text}</p>
              <div className="ap-acc-rule-status">
                <RuleStatus state={rules[rule.id] ?? { kind: 'idle' }} />
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="ap-panel ap-acc-part-b">
        <h3 className="ap-h3">Hostile addresses</h3>
        <p className="ap-muted ap-acc-part-lead">
          Each button sends one address straight to the live lookup. The lookup should refuse it or find nothing. It should never answer with a record.
        </p>
        <ul className="ap-acc-hostile">
          {HOSTILE.map((item, index) => {
            const state = sent[index]
            return (
              <li key={item.label} className="ap-tile ap-acc-hostile-tile">
                <p className="ap-acc-hostile-label">{item.label}</p>
                <p className="ap-mono ap-acc-hostile-address">{shownAddress(item.address)}</p>
                <div className="ap-acc-hostile-row">
                  <button
                    type="button"
                    className="ap-button ap-button--quiet ap-button--small"
                    disabled={state?.kind === 'sending'}
                    onClick={() => void send(index, item.address)}
                  >
                    {state?.kind === 'sending' ? 'Sending...' : 'Send it'}
                  </button>
                  <div aria-live="polite">
                    {state?.kind === 'done' ? <span className={`ap-tag ap-tag--${state.verdict.tone}`}>{state.verdict.text}</span> : null}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
