// Does not cover: files outside src, app, content, scripts and test/fixtures; an address written with no house
// number; or a lowercase address with no street-type word, such as "12 elm".
// The address shape is a copy of the one in packages/sources/test/helpers/privacyScan.ts, not an import.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

// A street word is letters, or an ordinal such as 5th or 14TH, so numbered streets are seen.
const WORD = "(?:[A-Za-z][A-Za-z'.-]*|\\d+(?:[Ss][Tt]|[Nn][Dd]|[Rr][Dd]|[Tt][Hh])(?![A-Za-z]))"
// House number, optional letter or fraction, then street words on the same line.
const ADDRESS_SHAPE = new RegExp(`(?<![\\w./-])(\\d{1,6})(?:[A-Za-z]|\\/\\d+)?[ \\t]+(${WORD}(?:[ \\t]+${WORD})*)`, 'g')

const STREET_TYPES = new Set([
  'st', 'street', 'ave', 'avenue', 'rd', 'road', 'blvd', 'boulevard', 'dr', 'drive',
  'ln', 'lane', 'ct', 'court', 'pl', 'place', 'way', 'pkwy', 'parkway', 'hwy', 'ter', 'terrace',
])

interface Shape {
  number: string
  words: string
  whole: string
}

function squash(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase()
}

function looksLikeStreet(words: string, original: string, prose: boolean): boolean {
  if (/^\d/.test(original)) return true
  if (!prose && /^[A-Z]/.test(original)) return true
  return words.split(/[ .]+/).some((w) => STREET_TYPES.has(w))
}

function trimEnd(text: string): string {
  return text.replace(/[' .-]+$/, '')
}

function shapesIn(text: string, prose = false): Shape[] {
  return [...text.matchAll(ADDRESS_SHAPE)]
    .filter((m) => looksLikeStreet(squash(m[2] ?? ''), m[2] ?? '', prose))
    .map((m) => ({
      number: m[1] ?? '',
      words: trimEnd(squash(m[2] ?? '')),
      whole: trimEnd(squash(m[0])),
    }))
}

interface Entry {
  name: string
  address: string
  building: string
  // The spellings the US Census gave back for this building in the saved replies.
  replyForms: string[]
}

interface Chip {
  text: string
  submits: string
  ariaLabel: string
}

// The fourteen addresses the fixture saver sends. Each is a public building, or does not exist.
const ENTRIES: Entry[] = [
  {
    name: 'lead-detroit-store',
    address: '10062 Yosemite St, Detroit, MI 48204',
    building: 'a city-owned store',
    replyForms: [],
  },
  {
    name: 'unknown-detroit-library',
    address: '13651 E McNichols Rd, Detroit, MI 48205',
    building: 'a library parcel',
    replyForms: [],
  },
  {
    name: 'unknown-detroit-caymc',
    address: '2 Woodward Ave, Detroit, MI 48226',
    building: "the city's municipal center",
    replyForms: [],
  },
  {
    name: 'unknown-buffalo-cityhall',
    address: '65 Niagara Sq, Buffalo, NY 14202',
    building: 'Buffalo City Hall',
    replyForms: [],
  },
  {
    name: 'split-akron-cityhall',
    address: '166 S High St, Akron, OH 44308',
    building: 'Akron City Hall',
    replyForms: [],
  },
  {
    name: 'stlouis-cityhall',
    address: '1200 Market St, St. Louis, MO 63103',
    building: 'St. Louis City Hall',
    replyForms: [],
  },
  {
    name: 'nonlead-norfolk-cityhall',
    address: '810 Union St, Norfolk, VA 23510',
    building: 'Norfolk City Hall',
    replyForms: [],
  },
  {
    name: 'nonlead-dc-wilson',
    address: '1350 Pennsylvania Ave NW, Washington, DC 20004',
    building: "the city's government building",
    replyForms: [],
  },
  {
    name: 'nonlead-philadelphia-msb',
    address: '1400 John F Kennedy Blvd, Philadelphia, PA 19107',
    building: "the city's municipal services building",
    replyForms: [],
  },
  {
    name: 'nomatch-denver-cityhall',
    address: '1437 Bannock St, Denver, CO 80202',
    building: 'the Denver City and County Building',
    replyForms: [],
  },
  {
    name: 'sf-cityhall',
    address: '1 Dr Carlton B Goodlett Pl, San Francisco, CA 94102',
    building: 'San Francisco City Hall',
    replyForms: ['dr carlton p goodlett pl'],
  },
  {
    name: 'notfound-detroit',
    address: '99999 Nowhere Rd, Detroit, MI 48226',
    building: 'an address that does not exist',
    replyForms: [],
  },
  {
    name: 'galvanized-detroit-alumni-house',
    address: '5510 Woodward Ave, Detroit, MI 48202',
    building: 'Tierney Alumni House, Wayne State University',
    replyForms: [],
  },
  {
    name: 'more-than-one-philadelphia-carpenter',
    address: '601 Carpenter, Philadelphia, PA',
    building: 'two School District of Philadelphia schools, one on Carpenter Ln and one on Carpenter St',
    replyForms: ['carpenter ln', 'carpenter st'],
  },
]

// The three example chips on the first screen. The shown text is the ZIP-less form.
const CHIPS: Chip[] = [
  {
    text: '10062 Yosemite St, Detroit',
    submits: '10062 Yosemite St, Detroit, MI 48204',
    ariaLabel: 'Look up 10062 Yosemite St, Detroit, a city-owned building',
  },
  {
    text: '13651 E McNichols Rd, Detroit',
    submits: '13651 E McNichols Rd, Detroit, MI 48205',
    ariaLabel: 'Look up 13651 E McNichols Rd, Detroit, a library building',
  },
  {
    text: '810 Union St, Norfolk',
    submits: '810 Union St, Norfolk, VA 23510',
    ariaLabel: 'Look up 810 Union St, Norfolk, Norfolk City Hall',
  },
]

interface Form {
  number: string
  words: string
}

function typedForm(address: string): Form {
  const first = shapesIn(address)[0]
  if (first === undefined) throw new Error('an allowlist address has no house number and street')
  return { number: first.number, words: first.words }
}

const ENTRY_FORMS: Form[] = ENTRIES.flatMap((e) => {
  const typed = typedForm(e.address)
  return [typed, ...e.replyForms.map((words) => ({ number: typed.number, words }))]
})

const CHIP_FORMS: Form[] = CHIPS.map((c) => typedForm(c.submits))

// The entry list, the saved replies and the live proof script (which names the public buildings it
// pins) may hold every entry. The screens may hold the three chips. Every other scanned file holds
// no address at all.
function allowedIn(file: string): Form[] {
  const rel = relative(webRoot, file).split(sep).join('/')
  if (rel === 'scripts/fixture-entries.json' || rel === 'scripts/prove-live.ts') return ENTRY_FORMS
  if (rel.startsWith('test/fixtures/live/')) return ENTRY_FORMS
  if (rel.startsWith('src/') || rel.startsWith('app/')) return CHIP_FORMS
  return []
}

// SVG path data reads "800 C 430" and "770 L 820": a number, then one command letter. An address
// never has a street made only of single path letters, so that shape is drawing, not a place.
function isPathData(shape: Shape): boolean {
  return shape.words.split(' ').every((w) => /^[mlhvcsqtaz]$/.test(w))
}

// Prose may carry a building's address followed by more words, such as "810 Union St. Detroit is".
// That is allowed only when the form ends in a street type, and only on a word boundary.
function isForm(shape: Shape, form: Form): boolean {
  if (shape.number !== form.number) return false
  if (shape.words === form.words) return true
  const last = form.words.slice(form.words.lastIndexOf(' ') + 1)
  if (!STREET_TYPES.has(last) && last !== 'sq') return false
  return shape.words.startsWith(`${form.words} `) || shape.words.startsWith(`${form.words}. `)
}

interface Violation {
  file: string
  text: string
}

function violationsIn(file: string, text: string, allowed: readonly Form[]): Violation[] {
  const found: Violation[] = []
  for (const [index, line] of text.split('\n').entries()) {
    // A docs page is prose like a .md file: "06:00 UTC" is a time, and only a street word makes an address.
    for (const shape of shapesIn(line, /\.mdx?$/.test(file))) {
      if (allowed.some((f) => isForm(shape, f))) continue
      if (isPathData(shape)) continue
      found.push({ file, text: `line ${index + 1}: ${shape.whole}` })
    }
  }
  return found
}

const SCANNED = new Set(['.ts', '.tsx', '.js', '.mjs', '.json', '.css', '.svg', '.md', '.mdx', '.txt'])
const SKIPPED = new Set(['node_modules', '.next', '.next-verify'])

function listFiles(dir: string): string[] {
  const found: string[] = []
  for (const name of readdirSync(dir)) {
    if (SKIPPED.has(name)) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) found.push(...listFiles(full))
    else if (SCANNED.has(name.slice(name.lastIndexOf('.')))) found.push(full)
  }
  return found
}

function scan(directories: string[]): Violation[] {
  return directories.flatMap((dir) =>
    listFiles(dir).flatMap((file) => violationsIn(file, readFileSync(file, 'utf8'), allowedIn(file))),
  )
}

describe('address shapes in the site', () => {
  // Joined from parts, so this file holds no address that is not on the list above.
  const planted = ['31', 'Planted', 'St'].join(' ')

  it('reports a street address that is not on the allowlist', () => {
    const found = violationsIn(join(webRoot, 'src', 'ui', 'Example.tsx'), `const a = '${planted}, Nowhere'`, CHIP_FORMS)
    expect(found).toEqual([{ file: join(webRoot, 'src', 'ui', 'Example.tsx'), text: 'line 1: 31 planted st' }])
  })

  it('reads a docs page as prose: a time is not an address, a street is', () => {
    const page = join(webRoot, 'content', 'docs', 'example.mdx')
    expect(violationsIn(page, 'The census runs at 06:00 UTC under 40 CFR 141.84.', [])).toEqual([])
    expect(violationsIn(page, `Our office is at ${planted}.`, [])).toEqual([{ file: page, text: 'line 1: 31 planted st' }])
  })

  it('does not report an allowlisted address', () => {
    const text = `const chip = '${CHIPS[0]?.submits ?? ''}'`
    expect(violationsIn(join(webRoot, 'src', 'ui', 'Example.tsx'), text, CHIP_FORMS)).toEqual([])
  })

  it('lets a screen hold a chip address but not another entry address', () => {
    const akron = ENTRIES.find((e) => e.name === 'split-akron-cityhall')?.address ?? ''
    const file = join(webRoot, 'src', 'ui', 'Example.tsx')
    expect(violationsIn(file, `'${akron}'`, allowedIn(file))).toHaveLength(1)
    expect(violationsIn(file, `'${CHIPS[2]?.submits ?? ''}'`, allowedIn(file))).toEqual([])
  })

  it('does not take SVG path data for an address', () => {
    expect(violationsIn('Scene.tsx', 'd="M 338 800 C 430 800 450 770 540 770 L 820 770"', [])).toEqual([])
  })

  it('finds no house number and street outside the allowlist in src, app, content, scripts and test/fixtures', () => {
    const found = scan([
      join(webRoot, 'src'),
      join(webRoot, 'app'),
      join(webRoot, 'content'),
      join(webRoot, 'scripts'),
      join(webRoot, 'test', 'fixtures'),
    ])
    expect(found.map((v) => `${relative(webRoot, v.file).split(sep).join('/')}: ${v.text}`)).toEqual([])
  })
})

describe('the allowlist and the entry file', () => {
  const onDisk = JSON.parse(readFileSync(join(webRoot, 'scripts', 'fixture-entries.json'), 'utf8')) as {
    entries: { name: string; address: string; building: string }[]
    chips: Chip[]
  }

  it('holds the same fourteen entries, in the same order, as scripts/fixture-entries.json', () => {
    expect(ENTRIES).toHaveLength(14)
    expect(onDisk.entries).toEqual(ENTRIES.map(({ name, address, building }) => ({ name, address, building })))
  })

  it('holds the same three chips as scripts/fixture-entries.json', () => {
    expect(onDisk.chips).toEqual(CHIPS)
  })

  it('has a chip only for an address that is also an entry', () => {
    const addresses = new Set(ENTRIES.map((e) => e.address))
    for (const chip of CHIPS) expect(addresses.has(chip.submits), chip.text).toBe(true)
  })
})
