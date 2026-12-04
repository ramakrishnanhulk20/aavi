'use client'

import type { Load } from '../../ui/countModel'
import { formatDay } from '../../ui/dayText'
import { GITHUB_URL } from '../nav'
import { SourceLink } from '../SourceLink'
import runData from './accuracyRun.json'
import { cityLabel, type CityListEntry } from './checkReply'

interface RunCity {
  key: string
  drawn: number
  answered: number
  sameRecord: number
  wrongRecord: number
  classMoreSevere: number
  classMoreSevereMultiRecord: number
  medianMs: number
}

export interface RunTotals {
  drawn: number
  answered: number
  sameRecord: number
  wrongRecord: number
  classMoreSevere: number
}

const RUN_CITIES: readonly RunCity[] = runData.cities

export function sumRun(cities: readonly RunCity[]): RunTotals {
  const totals: RunTotals = { drawn: 0, answered: 0, sameRecord: 0, wrongRecord: 0, classMoreSevere: 0 }
  for (const city of cities) {
    totals.drawn += city.drawn
    totals.answered += city.answered
    totals.sameRecord += city.sameRecord
    totals.wrongRecord += city.wrongRecord
    totals.classMoreSevere += city.classMoreSevere
  }
  return totals
}

// 2880 reads "2.9 s".
export function secondsText(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`
}

function whole(n: number): string {
  return n.toLocaleString('en-US')
}

// Zero wrong records is the result the test is looking for, so only a non-zero count is drawn as a warning.
function WrongCell({ count }: { count: number }) {
  return <span className={`ap-tag ${count === 0 ? 'ap-tag--ok' : 'ap-tag--bad'}`}>{whole(count)}</span>
}

export function AccuracyRun({ cities }: { cities: Load<CityListEntry[]> }) {
  const totals = sumRun(RUN_CITIES)
  const names = new Map<string, string>()
  if (cities.status === 'ok') for (const city of cities.value) names.set(city.key, cityLabel(city))

  const title = `The last full test: ${whole(totals.answered)} answers, ${whole(totals.wrongRecord)} wrong records`
  // The run is stamped in UTC, so its first ten characters are the day it ran.
  const lead = `On ${formatDay(runData.run.slice(0, 10))}, Aavi drew ${whole(totals.drawn)} random records from the ${whole(RUN_CITIES.length)} feeds, up to ${whole(runData.rowsPerCity)} from each, looked each one up by its address the way a visitor would, and checked that the answer came back to the same record.`

  return (
    <section aria-labelledby="acc-run-title">
      <h2 id="acc-run-title" className="ap-h2">
        {title}
      </h2>
      <p className="ap-muted ap-acc-run-lead">{lead}</p>
      <div className="ap-table-wrap ap-acc-table-wrap">
        <table className="ap-table" aria-labelledby="acc-run-title">
          <thead>
            <tr>
              <th scope="col">City</th>
              <th scope="col" className="num">
                Drawn
              </th>
              <th scope="col" className="num">
                Answered
              </th>
              <th scope="col" className="num">
                Same record
              </th>
              <th scope="col" className="num">
                Wrong record
              </th>
              <th scope="col" className="num">
                Stricter class
              </th>
              <th scope="col" className="num">
                Median time
              </th>
            </tr>
          </thead>
          <tbody>
            {RUN_CITIES.map((city) => (
              <tr key={city.key}>
                <td>{names.get(city.key) ?? city.key}</td>
                <td className="num">{whole(city.drawn)}</td>
                <td className="num">{whole(city.answered)}</td>
                <td className="num">{whole(city.sameRecord)}</td>
                <td className="num">
                  <WrongCell count={city.wrongRecord} />
                </td>
                <td className="num">{whole(city.classMoreSevere)}</td>
                <td className="num">{secondsText(city.medianMs)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="ap-acc-total">
              <td>All cities</td>
              <td className="num">{whole(totals.drawn)}</td>
              <td className="num">{whole(totals.answered)}</td>
              <td className="num">{whole(totals.sameRecord)}</td>
              <td className="num">
                <WrongCell count={totals.wrongRecord} />
              </td>
              <td className="num">{whole(totals.classMoreSevere)}</td>
              <td className="num" />
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="ap-fine ap-acc-note">
        Not every draw is answered: when an address matches more than one record or cannot be confirmed, the lookup stops and asks rather than guess.
      </p>
      <p className="ap-fine ap-acc-note-2">
        Stricter class means the address holds more than one record, and the answer shows the most severe class among them.
      </p>
      <p className="ap-acc-report">
        <SourceLink href={`${GITHUB_URL}/blob/main/docs/accuracy.md`}>Full report on GitHub</SourceLink>
      </p>
    </section>
  )
}
