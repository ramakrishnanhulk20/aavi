// Covers the meter report: the page plan (every line inside the margins and above the footer, even for the
// longest inputs), the text cleaning for the PDF's standard font, the file name, and a real PDF built and
// loaded back. It does not cover how a browser shows or saves the file, or how the photo picker makes a
// JPEG: the JPEG below is a fixed 96 by 64 picture.
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import type { MeterHandoff } from '../src/site/guide/handoff'
import { buildReport, planReport, reportFileName, winAnsi, type Measure } from '../src/site/meter/report'
import type { ReportInput } from '../src/site/meter/meterModel'

const TINY_JPEG_BASE64 = [
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7',
  'gYKBTmCNl4x9lnN+gXz/2wBDARUXFx4aHjshITt8U0ZTfHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8',
  'fHx8fHx8fHz/wAARCABAAGADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUF',
  'BAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVW',
  'V1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi',
  '4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAEC',
  'AxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVm',
  'Z2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq',
  '8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDeooopiCiiigAoorB1LUXmkaKFisSkgkH7/wD9amlcTdjeorkUdo2DIxVh0IODXQaZffa4',
  'ysmBKg5/2h603GwlK5eoooqSgooooAKpXGoeRM0flbsY53Y7fSrtYuof8fkn4fyFZVZOMbo1pRUpWZZ/tX/pj/49/wDWo/tX/pj/',
  'AOPf/WrOorn9rPudPsodjR/tX/pj/wCPf/WrBIwcHtV2o5Ig/I4Na0q9n7xjVoJr3SrVzTZ/s07SbN3y7euO4/wqEW7Z5IxUyqFG',
  'BWtWukrR3M6VBt3lsaf9q/8ATH/x7/61H9q/9Mf/AB7/AOtWdRXL7Wfc6vZQ7GnHqXmSInlY3EDO7/61X6wbb/j5i/3x/Ot6t6Un',
  'JO5z1YqLVgrF1D/j8k/D+QrarPurCWa4aRWQA46k+lOqm46CoyUZambRV3+zJv70f5n/AAo/syb+9H+Z/wAK5vZy7HV7SHcpUVd/',
  'syb+9H+Z/wAKP7Mm/vR/mf8ACj2cuwe0h3KVFXf7Mm/vR/mf8KP7Mm/vR/mf8KPZy7B7SHcpUVd/syb+9H+Z/wAKP7Mm/vR/mf8A',
  'Cj2cuwe0h3K1t/x8xf74/nW9WZFp0ySo5ZMKwJwT/hWnXRRi4p3OatJSasFFFFbGIUUUUAFFFFABRRRQAUUUUAFFFFAH/9k=',
].join('')

const tinyJpeg = (): Uint8Array => Uint8Array.from(Buffer.from(TINY_JPEG_BASE64, 'base64'))

const handoff: MeterHandoff = {
  matchedAddress: '2 WOODWARD AVE, DETROIT, MI, 48226',
  sourceKey: 'detroit',
  utility: 'Detroit Water and Sewerage Department',
  recordClass: 'unknown',
  recordWords: 'UNKNOWN',
  recordDate: 'Dec 3, 2026',
  sourceUrl: 'https://data.detroitmi.gov/datasets/lead-service-lines',
  lookedUpAt: '2026-12-04T15:00:00.000Z',
}

const full: ReportInput = {
  date: '2026-12-04',
  address: '2 Woodward Ave, Detroit',
  utility: 'Detroit Water and Sewerage Department',
  handoff,
  answers: { meter: 'found', line: 'found', look: 'grey', scratch: 'soft', magnet: 'no-stick' },
  finding: 'lead',
  sendTo: { url: 'https://app.smartsheet.com/b/form/a907177537ac44329b3dc8870b0613f8', phone: '(313) 267-8000' },
}

const LONG = 'A'.repeat(900)
const longest: ReportInput = {
  ...full,
  address: `${LONG} street`,
  utility: LONG,
  handoff: { ...handoff, recordWords: LONG, recordDate: LONG, sourceUrl: `https://example.org/${LONG}` },
  sendTo: { url: `https://example.org/${LONG}`, phone: '(313) 267-8000' },
}

// The standard fonts measure text without a file, so a throwaway document gives the real widths.
async function measureWithHelvetica(): Promise<Measure> {
  const doc = await PDFDocument.create()
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  return (text, size, isBold) => (isBold ? bold : regular).widthOfTextAtSize(text, size)
}

const photoShapes = [
  { width: 96, height: 64 },
  { width: 64, height: 96 },
  { width: 1600, height: 1200 },
]

describe('reportFileName', () => {
  it('names the file from the date', () => {
    expect(reportFileName('2026-12-04')).toBe('aavi-pipe-check-2026-12-04.pdf')
  })
})

describe('winAnsi', () => {
  it('leaves plain text alone', () => {
    expect(winAnsi("2 Woodward Ave, Detroit. It's fine: 100%")).toBe("2 Woodward Ave, Detroit. It's fine: 100%")
  })

  it('replaces what the standard font cannot draw with a question mark', () => {
    expect(winAnsi('Zürich Ω')).toBe('Zürich ?')
    expect(winAnsi('a\u0000b\nc\td')).toBe('a?b?c?d')
    expect(winAnsi('pipe \u{1F4A7}')).toBe('pipe ?')
    expect(winAnsi('中文')).toBe('??')
  })

  it('agrees with the font itself on every code point in the first three blocks', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    for (let cp = 0; cp < 0x2200; cp += 1) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue
      const ch = String.fromCodePoint(cp)
      let drawable = true
      try {
        font.widthOfTextAtSize(ch, 10)
      } catch {
        drawable = false
      }
      expect(winAnsi(ch) === ch, `U+${cp.toString(16)}`).toBe(drawable)
      if (!drawable) expect(winAnsi(ch)).toBe('?')
    }
  })
})

describe('planReport', () => {
  it('prints the header, the nine facts, the send note and the two footer lines', async () => {
    const plan = planReport(full, [], await measureWithHelvetica(), 'https://aavi.example')
    const lines = plan.texts.map((t) => t.text)
    expect(lines).toContain('Service line check')
    expect(lines).toContain('Aavi')
    expect(lines).toContain('2026-12-04')
    for (const label of [
      'ADDRESS',
      'WATER UTILITY',
      "THE UTILITY'S RECORD",
      'WHAT THE CHECK FOUND',
      'WATER METER FOUND',
      'PIPE FOUND',
      'HOW IT LOOKED',
      'SCRATCH TEST',
      'MAGNET TEST',
      'WHERE TO SEND THIS',
    ]) {
      expect(lines, label).toContain(label)
    }
    expect(lines).toContain('MAY BE LEAD')
    expect(lines).toContain("Made on 2026-12-04 with Aavi (https://aavi.example) from EPA's Protect Your Tap steps.")
    expect(lines).toContain('A visual check is not a water test. Aavi kept no copy of this report.')
  })

  it('sets the finding word at 15 points and the footer at 8', async () => {
    const plan = planReport(full, [], await measureWithHelvetica(), 'https://aavi.example')
    expect(plan.texts.find((t) => t.text === 'MAY BE LEAD')).toMatchObject({ size: 15, bold: true })
    expect(plan.texts.find((t) => t.text.startsWith('Made on'))).toMatchObject({ size: 8, y: 50 })
    expect(plan.texts.find((t) => t.text.startsWith('A visual check'))).toMatchObject({ size: 8, y: 40 })
    expect(plan.texts.find((t) => t.text === 'Service line check')).toMatchObject({ size: 22, bold: true, x: 48 })
  })

  it('names the form and the phone when the utility takes self reports, and the water bill otherwise', async () => {
    const measure = await measureWithHelvetica()
    const withForm = planReport(full, [], measure, '').texts.map((t) => t.text)
    expect(withForm.some((t) => t.startsWith('https://app.smartsheet.com'))).toBe(true)
    expect(withForm).toContain('Phone: (313) 267-8000')
    const without = planReport({ ...full, sendTo: { url: null, phone: null } }, [], measure, '').texts.map((t) => t.text)
    expect(without).toContain('Your water utility. Your water bill shows its name and phone number.')
  })

  it('leaves the address out of the footer line when the page has no origin', async () => {
    const plan = planReport(full, [], await measureWithHelvetica(), '')
    expect(plan.texts.map((t) => t.text)).toContain("Made on 2026-12-04 with Aavi from EPA's Protect Your Tap steps.")
  })

  it('captions the photos and fits each inside 160 points when there is room', async () => {
    const plan = planReport(full, photoShapes, await measureWithHelvetica(), '')
    expect(plan.images).toHaveLength(3)
    expect(plan.texts.map((t) => t.text)).toEqual(expect.arrayContaining(['Photo 1', 'Photo 2', 'Photo 3']))
    for (const image of plan.images) {
      expect(image.width).toBeLessThanOrEqual(160 + 1e-9)
      expect(image.height).toBeLessThanOrEqual(160 + 1e-9)
    }
    expect(plan.images[0]?.width).toBeCloseTo(plan.images[0] ? (plan.images[0].height * 96) / 64 : 0, 6)
  })

  it('keeps everything inside the margins and above the footer, for short and for the longest input', async () => {
    const measure = await measureWithHelvetica()
    for (const input of [full, longest, { ...longest, handoff: null }, { ...full, address: null, utility: null, handoff: null }]) {
      for (const photos of [[], photoShapes.slice(0, 1), photoShapes]) {
        const plan = planReport(input, photos, measure, 'https://aavi.example')
        for (const t of plan.texts) {
          expect(t.x, t.text).toBeGreaterThanOrEqual(48 - 1e-9)
          expect(t.x + t.width, t.text).toBeLessThanOrEqual(564 + 1e-9)
          if (t.y !== 50 && t.y !== 40) expect(t.y - 3, t.text).toBeGreaterThanOrEqual(plan.contentBottom)
        }
        for (const image of plan.images) {
          expect(image.x).toBeGreaterThanOrEqual(48)
          expect(image.x + image.width).toBeLessThanOrEqual(564 + 1e-9)
          expect(image.y).toBeGreaterThanOrEqual(plan.contentBottom)
        }
        expect(plan.contentBottom).toBeGreaterThan(58)
      }
    }
  })

  it('does not draw two lines of text on top of each other', async () => {
    const measure = await measureWithHelvetica()
    const plan = planReport(longest, photoShapes, measure, 'https://aavi.example')
    const rows = plan.texts.filter((t) => t.x === 48).map((t) => t.y)
    const sorted = [...rows].sort((a, b) => b - a)
    for (let i = 1; i < sorted.length; i += 1) expect((sorted[i - 1] ?? 0) - (sorted[i] ?? 0)).toBeGreaterThanOrEqual(8)
  })

  it('cuts a very long value with three dots instead of running past its line', async () => {
    const plan = planReport(longest, [], await measureWithHelvetica(), '')
    expect(plan.texts.some((t) => t.text.endsWith('...'))).toBe(true)
  })
})

describe('buildReport', () => {
  it('makes one US Letter page from a full input with one photo', async () => {
    const bytes = await buildReport(full, [tinyJpeg()])
    const loaded = await PDFDocument.load(bytes)
    expect(loaded.getPageCount()).toBe(1)
    const { width, height } = loaded.getPage(0).getSize()
    expect(width).toBe(612)
    expect(height).toBe(792)
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-')
  })

  it('embeds the photo', async () => {
    const withPhoto = await buildReport(full, [tinyJpeg()])
    const without = await buildReport(full, [])
    expect(withPhoto.length).toBeGreaterThan(without.length + 800)
  })

  it('makes one page with three photos and the longest input', async () => {
    const bytes = await buildReport(longest, [tinyJpeg(), tinyJpeg(), tinyJpeg()])
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1)
  })

  it('makes one page with no hand-off and no photos', async () => {
    const bytes = await buildReport(
      { ...full, handoff: null, address: null, utility: null, finding: 'not-reached', answers: { meter: 'not-found' }, sendTo: { url: null, phone: null } },
      [],
    )
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1)
  })

  it('draws text the font cannot hold as question marks without failing', async () => {
    const bytes = await buildReport({ ...full, address: 'Zürich Ω \u{1F4A7}\u0000' }, [])
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1)
  })

  it('uses at most three photos', async () => {
    const bytes = await buildReport(full, [tinyJpeg(), tinyJpeg(), tinyJpeg(), tinyJpeg()])
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1)
  })
})
