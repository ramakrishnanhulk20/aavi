// Covers the first paint of the Cities page and the list part built from the saved /api/cities reply: the head, the
// loading skeleton, the failed panel, the totals, one tile per utility with its health tag, the trend words and the
// flags. It renders to static markup, so it does not cover the fetch, the bar and line animations, or how a browser
// lays the page out. Every expected line of copy is typed here from the design spec.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CitiesFailed, CitiesPage, CitiesView } from '../src/site/cities/CitiesPage'
import { parseCityEntries, type CityEntry } from '../src/site/cities/citiesModel'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const saved = JSON.parse(readFileSync(join(webRoot, 'test', 'fixtures', 'live', 'cities.json'), 'utf8')) as { body: unknown }
const entries = parseCityEntries(saved.body) as CityEntry[]

const LONG_DASH = String.fromCharCode(0x2014)

function plain(markup: string): string {
  return markup
    .replace(/<!-- -->/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function tilesIn(markup: string): string[] {
  return markup.split('<article ').slice(1).map((chunk) => chunk.slice(0, chunk.indexOf('</article>')))
}

function countOf(markup: string, needle: string): number {
  return markup.split(needle).length - 1
}

const pending = renderToString(createElement(CitiesPage))
const view = renderToString(createElement(CitiesView, { entries }))

describe('the page while the list loads', () => {
  it('has the eyebrow and the title without a number', () => {
    expect(pending).toContain('<h1 class="ap-page-title">Water utilities, counted every day</h1>')
    expect(plain(pending.slice(pending.indexOf('ap-eyebrow'), pending.indexOf('</p>', pending.indexOf('ap-eyebrow'))))).toBe(
      'ap-eyebrow">Cities',
    )
    expect(pending).not.toMatch(/<h1[^>]*>[^<]*\d/)
  })

  it('has the lead word for word', () => {
    expect(plain(pending)).toContain(
      "Aavi reads each utility's own service line inventory live when you look up an address. Once a day the Crew App also counts every record in every inventory, so you can see what each city knows, how that changes, and whether a source has gone quiet.",
    )
  })

  it('shows the skeleton: a panel of three bars and four tiles of placeholder blocks, and no real tile', () => {
    expect(pending).toContain('aria-busy="true"')
    expect(countOf(pending, 'ap-cities-skel-sentence')).toBe(1)
    expect(countOf(pending, 'ap-cities-skel-bar')).toBe(1)
    expect(countOf(pending, 'ap-cities-skel-legend')).toBe(1)
    expect(countOf(pending, 'ap-cities-skel-title')).toBe(4)
    expect(countOf(pending, 'ap-cities-skel-stats')).toBe(4)
    expect(pending).not.toContain('data-city=')
    expect(plain(pending)).not.toContain('City by city')
  })

  it('keeps the explanation of the daily count under the list area', () => {
    const text = plain(pending)
    expect(text).toContain('How the daily count works')
    expect(text).toContain(
      "Every morning a scheduled job in the Crew App asks each utility's feed for its total and its count in each class, with the same field map the lookup uses. It stores those counts and a fingerprint of the feed's list of fields. It never stores an address.",
    )
    expect(text).toContain(
      'A source with no good count for 36 hours turns stale here. A changed field list is marked on its card, because a renamed field is how a feed silently breaks.',
    )
    expect(pending).toMatch(/<a class="ap-cite ap-cities-how-link" href="https:\/\/github\.com\/ramakrishnanhulk20\/aavi-watch" target="_blank" rel="noopener noreferrer">The Crew App on GitHub/)
  })
})

describe('the failed panel', () => {
  const markup = renderToString(createElement(CitiesFailed, { onRetry: () => undefined }))

  it('says what happened and offers the retry button', () => {
    expect(plain(markup)).toBe(
      'The city list did not load.Aavi could not reach its count store just now. Try again in a minute.Try again',
    )
    expect(markup).toMatch(/<button type="button" class="ap-button ap-button--quiet ap-cities-retry">Try again<\/button>/)
  })
})

describe('the totals', () => {
  it('opens with the share of unknown lines, worked out by hand from the saved reply', () => {
    expect(plain(view)).toContain('39.3% of these 8,268,905 lines have no recorded material.')
  })

  it('shows the big number, its label and the fine print', () => {
    expect(view).toContain('<span class="ap-cities-bignum-n">8,268,905</span>')
    expect(view).toContain('<span class="ap-cities-bignum-label">service lines on record</span>')
    expect(plain(view)).toContain(
      "Sum of each utility's latest daily count, 10 of 10 utilities. Counts use each utility's own classes.",
    )
  })

  it('draws the legend in class order with each count and percent', () => {
    const legend = view.slice(view.indexOf('ap-cities-legend'), view.indexOf('</ul>', view.indexOf('ap-cities-legend')))
    expect(plain(legend)).toBe(
      'ap-cities-legend">Lead510,9946.2%Galvanized, needs replacing61,7400.7%Unknown3,252,24339.3%Non-lead4,443,92853.7%',
    )
  })

  it('draws one bar segment per class that has lines', () => {
    const bar = view.slice(view.indexOf('class="ap-cities-bar"'), view.indexOf('</div>', view.indexOf('class="ap-cities-bar"')))
    expect(countOf(bar, 'ap-cities-seg ')).toBe(4)
    expect(bar).toContain('transition-delay:0ms')
    expect(bar).toContain('transition-delay:240ms')
  })
})

describe('the list of tiles', () => {
  const tiles = tilesIn(view)

  it('has one tile per utility, in order of unknown lines', () => {
    expect(tiles).toHaveLength(10)
    expect(tiles.map((tile) => /data-city="([^"]+)"/.exec(tile)?.[1])).toEqual([
      'nys', 'pittsburgh', 'dallas', 'philadelphia', 'detroit', 'stlouis', 'denver', 'norfolk', 'dc', 'akron',
    ])
    expect(plain(view)).toContain('City by city')
    expect(plain(view)).toContain('Sorted by how many lines are still unknown.')
  })

  it('gives every tile a health tag, and all ten of the saved reply read Healthy', () => {
    for (const tile of tiles) expect(tile).toContain('<span class="ap-tag ap-tag--ok">Healthy</span>')
    expect(plain(view)).not.toContain('Needs a look')
  })

  it('titles a tile by city and state, or by the utility name when the reply has no city', () => {
    const detroit = tiles.find((t) => t.includes('data-city="detroit"')) as string
    const nys = tiles.find((t) => t.includes('data-city="nys"')) as string
    expect(detroit).toContain('<h3 class="ap-h3">Detroit, MI</h3>')
    const nysName = entries.find((e) => e.key === 'nys')!.name
    expect(nys).toContain(`<h3 class="ap-h3">${nysName}</h3>`)
  })

  it('links the source in a new tab and names the utility beside it', () => {
    const detroit = tiles.find((t) => t.includes('data-city="detroit"')) as string
    expect(detroit).toMatch(/Detroit Water and Sewerage Department<\/span><span aria-hidden="true">·<\/span><a class="ap-cite" href="https:\/\/detroitmi\.gov\/LSLR" target="_blank" rel="noopener noreferrer">Source/)
  })

  it('shows the four counts with their shares', () => {
    const detroit = plain(tiles.find((t) => t.includes('data-city="detroit"')) as string)
    expect(detroit).toContain('Lead16,9376.7%')
    expect(detroit).toContain('Galvanized, needs replacing1,7730.7%')
    expect(detroit).toContain('Unknown203,28880.0%')
    expect(detroit).toContain('Non-lead31,95912.6%')
  })

  it('leaves a class with no lines out of the tile bar', () => {
    const denver = tiles.find((t) => t.includes('data-city="denver"')) as string
    const bar = denver.slice(denver.indexOf('ap-cities-bar--small'), denver.indexOf('</div>', denver.indexOf('ap-cities-bar--small')))
    expect(countOf(bar, 'ap-cities-seg ')).toBe(3)
  })

  it('words the trend from the first to the last good day', () => {
    const detroit = tiles.find((t) => t.includes('data-city="detroit"')) as string
    const text = plain(detroit)
    expect(text).toContain('Unknown lines, Nov 17, 2026 to Dec 3, 2026')
    expect(text).toContain('Unknown lines went from 203,645 on Nov 17, 2026 to 203,288 on Dec 3, 2026.')
    expect(text).toContain('Down 357 since Nov 17, 2026')
    expect(detroit).toContain('viewBox="0 0 300 48"')
    expect(detroit).toContain('preserveAspectRatio="none"')
    expect(detroit).toContain('aria-hidden="true" focusable="false"')
  })

  it('says no change when the unknown count did not move', () => {
    const denver = plain(tiles.find((t) => t.includes('data-city="denver"')) as string)
    expect(denver).toContain('No change since Nov 28, 2026')
  })

  it('says when each utility was last counted', () => {
    const detroit = plain(tiles.find((t) => t.includes('data-city="detroit"')) as string)
    expect(detroit).toContain('Last counted Dec 3, 2026, 06:49 UTC')
  })

  it('marks a changed field list only where the reply lists one', () => {
    for (const tile of tiles) {
      const key = /data-city="([^"]+)"/.exec(tile)?.[1]
      const listed = entries.find((e) => e.key === key)!.fieldsChangedOn
      expect(tile.includes('Field list changed'), key).toBe(listed.length > 0)
      expect(tile.includes('Count fell sharply'), key).toBe(false)
    }
  })
})

describe('a list with every kind of health', () => {
  const day = (n: number, unknown: number) => ({
    day: `2026-12-0${n}`,
    status: 'ok',
    total: unknown + 10,
    counts: { lead: 5, 'galvanized-requiring-replacement': 0, unknown, 'non-lead': 5 },
  })
  const base = {
    publisherPage: 'https://example.gov/lead',
    state: 'XX',
    fieldsChangedOn: [] as string[],
    countDrops: [] as string[],
  }
  const failedDay = { day: '2026-12-03', status: 'feed-error', total: null, counts: null }
  // B's latest day failed but the route marks it stale: false, so the note must not count it. C is stale with no days
  // at all, so the note must count it.
  const mixed: CityEntry[] = [
    { ...base, key: 'a', name: 'A Water', city: 'Alpha', status: 'ok', takenAt: '2026-12-03T06:05:00.000Z', stale: true, days: [day(2, 50), day(3, 40)] },
    { ...base, key: 'b', name: 'B Water', city: null, status: 'feed-error', takenAt: '2026-12-03T07:30:00.000Z', stale: false, days: [day(2, 30), failedDay], fieldsChangedOn: ['2026-12-02', '2026-12-03'], countDrops: ['2026-12-03'] },
    { ...base, key: 'c', name: 'C Water', city: 'Gamma', status: null, takenAt: null, stale: true, days: [] },
    { ...base, key: 'd', name: 'D Water', city: 'Delta', status: 'ok', takenAt: '2026-12-03T06:05:00.000Z', stale: false, days: [day(3, 20)] },
  ]
  const markup = renderToString(createElement(CitiesView, { entries: mixed }))
  const text = plain(markup)

  it('shows the note with how many sources are stale', () => {
    expect(markup).toContain('<span class="ap-tag ap-tag--warn">Needs a look</span>')
    expect(text).toContain('2 of 4 sources have no fresh count in the last 36 hours. Lookups still read each utility live.')
  })

  it('counts a stale source with no days, and leaves out a failed latest day that is not stale', () => {
    const failedTwice = [{ ...mixed[1]!, key: 'e' }, { ...mixed[1]!, key: 'f' }, mixed[2]!]
    const counted = plain(renderToString(createElement(CitiesView, { entries: failedTwice })))
    expect(counted).toContain('1 of 3 sources have no fresh count in the last 36 hours. Lookups still read each utility live.')
    const none = plain(renderToString(createElement(CitiesView, { entries: [mixed[1]!, mixed[3]!] })))
    expect(none).not.toContain('Needs a look')
  })

  it('shows the right tag and words for each health', () => {
    expect(markup).toContain('<span class="ap-tag ap-tag--warn">Stale</span>')
    expect(markup).toContain('<span class="ap-tag ap-tag--bad">Last count failed</span>')
    expect(markup).toContain('<span class="ap-tag ap-tag--quiet">No counts yet</span>')
    expect(markup).toContain('<span class="ap-tag ap-tag--ok">Healthy</span>')
    expect(text).toContain('No count yet.')
    expect(text).toContain('Not counted yet')
    expect(text).toContain('One day counted so far.')
  })

  it('lists the days of a changed field list and a sharp fall, and titles a city-less entry by its name', () => {
    expect(text).toContain('Field list changedDec 2, 2026, Dec 3, 2026')
    expect(text).toContain('Count fell sharplyDec 3, 2026')
    expect(markup).toContain('<h3 class="ap-h3">B Water</h3>')
    expect(markup).toContain('<h3 class="ap-h3">Alpha, XX</h3>')
  })

  it('counts a utility with no good day out of the totals', () => {
    expect(text).toContain("Sum of each utility's latest daily count, 3 of 4 utilities.")
  })

  it('writes the up and down words from the change in unknown lines', () => {
    const up = renderToString(
      createElement(CitiesView, { entries: [{ ...mixed[0]!, days: [day(2, 40), day(3, 50)] }] }),
    )
    expect(plain(up)).toContain('Up 10 since Dec 2, 2026')
  })
})

describe('the words the page never uses', () => {
  it('holds no em-dash and none of the banned words in any state', () => {
    for (const markup of [pending, view]) {
      expect(markup).not.toContain(LONG_DASH)
      expect(plain(markup)).not.toMatch(/\b(safe|no lead|lead-free|clean|seamless|robust|leverage|unlock|empower)\b/i)
    }
  })
})

describe('a source with no single city', () => {
  it('names its state under the title instead of repeating the publisher', () => {
    const nys = entries.find((e) => e.key === 'nys')
    expect(nys?.city).toBeNull()
    const tile = /<article[^>]*data-city="nys"[^>]*>([\s\S]*?)<\/article>/.exec(view)?.[1] ?? ''
    const row2 = /<p class="ap-muted ap-cities-row2">([\s\S]*?)<\/p>/.exec(tile)?.[1] ?? ''
    expect(row2).toContain(`<span>${nys?.state}</span>`)
    expect(row2).not.toContain(nys?.name ?? 'missing')
  })
})
