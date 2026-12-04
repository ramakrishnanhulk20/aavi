'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { AsOfBody, Class } from '../../client/types'
import type { Load } from '../../ui/countModel'
import { CLASS_TAG, CLASS_TONE } from '../classWords'
import { SourceLink } from '../SourceLink'
import {
  cityLabel,
  drawProblemText,
  parseCheckReply,
  recordDateSentence,
  utcClock,
  type CheckPartBody,
  type CheckRowBody,
  type CityListEntry,
} from './checkReply'

// The route gives the city 25 seconds, so a shorter wait would cut off a slow but correct draw.
const DRAW_TIMEOUT_MS = 40_000
const STATUS_AFTER_MS = 2_000

type Draw =
  | { kind: 'idle' }
  | { kind: 'busy'; city: CityListEntry; showStatus: boolean }
  | { kind: 'rows'; city: CityListEntry; asOf: AsOfBody; rows: CheckRowBody[]; drawnAt: number }
  | { kind: 'problem'; text: string }

const OFFLINE_TEXT = 'No reply came back. Check your connection and try again.'

function ClassTag({ cls }: { cls: Class }) {
  return <span className={`ap-tag ap-tag--${CLASS_TONE[cls]}`}>{CLASS_TAG[cls]}</span>
}

function PartCell({ part, label }: { part: CheckPartBody | undefined; label: string }) {
  if (part === undefined) {
    return (
      <td data-label={label}>
        <div className="ap-acc-cell ap-acc-dim">Not published</div>
      </td>
    )
  }
  const blank = part.raw.trim() === ''
  return (
    <td data-label={label}>
      <div className="ap-acc-cell">
        <div className={blank ? 'ap-mono ap-acc-dim' : 'ap-mono'}>{blank ? '(blank)' : part.raw}</div>
        {part.class === null ? null : (
          <div className="ap-acc-cell-tag">
            <ClassTag cls={part.class} />
          </div>
        )}
      </div>
    </td>
  )
}

export function SampleDraw({ cities }: { cities: Load<CityListEntry[]> }) {
  const [pickedKey, setPickedKey] = useState<string | null>(null)
  const [draw, setDraw] = useState<Draw>({ kind: 'idle' })
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => () => controllerRef.current?.abort(), [])

  const list = cities.status === 'ok' ? cities.value : []
  const selected = list.find((c) => c.key === pickedKey) ?? list[0]
  const busy = draw.kind === 'busy'

  async function drawFive() {
    if (selected === undefined || busy) return
    const city = selected
    const label = cityLabel(city)
    const controller = new AbortController()
    controllerRef.current = controller
    setDraw({ kind: 'busy', city, showStatus: false })
    const statusTimer = setTimeout(() => setDraw((d) => (d.kind === 'busy' ? { ...d, showStatus: true } : d)), STATUS_AFTER_MS)
    const abortTimer = setTimeout(() => controller.abort(), DRAW_TIMEOUT_MS)
    let next: Draw
    try {
      const response = await fetch(`/api/check?source=${encodeURIComponent(city.key)}`, {
        cache: 'no-store',
        signal: controller.signal,
        headers: { accept: 'application/json' },
      })
      let json: unknown = null
      try {
        json = await response.json()
      } catch {
        // A body cut off by the timeout reads the same as a reply this page does not know.
        json = null
      }
      const reply = parseCheckReply(response.status, json, response.headers.get('retry-after'))
      if (reply.kind === 'rows') {
        // Rows labelled with another city's name would be a false statement, so a mismatch is not shown.
        next =
          reply.source === city.key
            ? { kind: 'rows', city, asOf: reply.asOf, rows: reply.rows, drawnAt: Date.now() }
            : { kind: 'problem', text: drawProblemText(label, { kind: 'unreadable' }) }
      } else {
        next = { kind: 'problem', text: drawProblemText(label, reply) }
      }
    } catch {
      next = { kind: 'problem', text: OFFLINE_TEXT }
    } finally {
      clearTimeout(statusTimer)
      clearTimeout(abortTimer)
    }
    setDraw(next)
  }

  return (
    <section aria-labelledby="acc-draw-title" className="ap-panel">
      <h2 id="acc-draw-title" className="ap-h2">
        Draw five records, live
      </h2>
      <p className="ap-muted ap-acc-draw-lead">
        Pick a utility. Aavi asks its feed for five random service lines and shows the raw values the utility published next to the class Aavi gives each one. Street addresses are left out.
      </p>

      {cities.status === 'loading' ? (
        <div className="ap-acc-pick" aria-hidden="true">
          {[96, 88, 112, 92].map((width) => (
            <span key={width} className="ap-skel" style={{ width, height: 36, borderRadius: 10 }} />
          ))}
        </div>
      ) : null}
      {cities.status === 'failed' ? (
        <p className="ap-panel ap-acc-problem ap-acc-problem-first" role="status">
          {OFFLINE_TEXT}
        </p>
      ) : null}
      {cities.status === 'ok' ? (
        <>
          <div className="ap-acc-pick" role="group" aria-label="Utility">
            {list.map((city) => (
              <button
                key={city.key}
                type="button"
                className="ap-button ap-button--quiet ap-button--small"
                aria-pressed={selected?.key === city.key}
                onClick={() => setPickedKey(city.key)}
              >
                {cityLabel(city)}
              </button>
            ))}
          </div>
          <button type="button" className="ap-button ap-acc-go" disabled={busy} onClick={() => void drawFive()}>
            {busy ? 'Drawing...' : 'Draw five records'}
          </button>
        </>
      ) : null}

      <div className="ap-acc-live" role="status">
        {draw.kind === 'busy' && draw.showStatus ? (
          <p className="ap-fine">{`Asking ${cityLabel(draw.city)}'s feed. This can take up to 25 seconds.`}</p>
        ) : null}
        {draw.kind === 'problem' ? <p className="ap-panel ap-acc-problem">{draw.text}</p> : null}
      </div>

      {draw.kind === 'rows' ? (
        <>
          <div className="ap-table-wrap ap-acc-table-wrap">
            <table className="ap-table ap-acc-draw-table" aria-labelledby="acc-draw-title">
              <thead>
                <tr>
                  <th scope="col">Record</th>
                  <th scope="col">Utility side</th>
                  <th scope="col">Home side</th>
                  <th scope="col">Whole line</th>
                  <th scope="col">Aavi&apos;s class</th>
                </tr>
              </thead>
              <tbody>
                {draw.rows.map((row, index) => (
                  <tr key={`${row.rowId}-${index}`} className="ap-acc-row" style={{ '--i': index } as CSSProperties}>
                    <td data-label="Record">
                      <div className="ap-acc-cell ap-mono">{row.rowId}</div>
                    </td>
                    <PartCell part={row.parts.utilitySide} label="Utility side" />
                    <PartCell part={row.parts.homeSide} label="Home side" />
                    <PartCell part={row.parts.wholeLine} label="Whole line" />
                    <td data-label="Aavi's class">
                      <div className="ap-acc-cell">
                        <ClassTag cls={row.class} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="ap-fine ap-acc-drawn-note">
            {`${recordDateSentence(cityLabel(draw.city), draw.asOf)} Drawn at ${utcClock(draw.drawnAt)} UTC.`}{' '}
            <SourceLink href={draw.city.publisherPage}>Utility&apos;s page</SourceLink>
          </p>
        </>
      ) : null}
    </section>
  )
}
