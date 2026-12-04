import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { reportLines, scaleToFit, type ReportInput } from './meterModel'

// One US Letter page. Every position is planned first, with real font widths, and only then drawn, so the
// plan can be checked without reading a PDF back. Points are PDF points, measured from the bottom left.
const PAGE_WIDTH = 612
const PAGE_HEIGHT = 792
const LEFT = 48
const RIGHT = PAGE_WIDTH - 48
const TEXT_WIDTH = RIGHT - LEFT
const TITLE_BASELINE = PAGE_HEIGHT - 48 - 22
// Nothing but the two footer lines goes below this line.
const CONTENT_BOTTOM = 70
const PHOTO_MAX = 160
const PHOTO_GAP = 12
const MAX_PHOTOS = 3
// A label sits above its value; this is the room from the end of one fact to the label of the next.
const FACT_GAP = 23

const INK = rgb(0x15 / 255, 0x18 / 255, 0x1b / 255)
const GREY = rgb(0x5a / 255, 0x62 / 255, 0x6b / 255)
const RULE = rgb(0xe1 / 255, 0xe6 / 255, 0xea / 255)

// The characters Helvetica's WinAnsi table can draw, after the plain ASCII and Latin-1 blocks.
const WIN_ANSI_EXTRA: ReadonlySet<number> = new Set([
  0x152, 0x153, 0x160, 0x161, 0x178, 0x17d, 0x17e, 0x192, 0x2c6, 0x2dc, 0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c,
  0x201d, 0x201e, 0x2020, 0x2021, 0x2022, 0x2026, 0x2030, 0x2039, 0x203a, 0x20ac, 0x2122,
])

// The standard fonts throw on a character outside WinAnsi, and an address typed by a visitor can hold any
// character, so each one the font cannot draw becomes a question mark.
export function winAnsi(text: string): string {
  let out = ''
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0
    const drawable = (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || WIN_ANSI_EXTRA.has(cp)
    out += drawable ? ch : '?'
  }
  return out
}

export function reportFileName(date: string): string {
  return `aavi-pipe-check-${date}.pdf`
}

export type Measure = (text: string, size: number, bold: boolean) => number

export interface PlannedText {
  text: string
  x: number
  y: number
  size: number
  bold: boolean
  color: 'ink' | 'grey'
  width: number
}

export interface PlannedImage {
  index: number
  x: number
  // The bottom edge of the picture.
  y: number
  width: number
  height: number
}

export interface ReportPlan {
  texts: PlannedText[]
  images: PlannedImage[]
  ruleY: number
  contentBottom: number
}

function breakWord(word: string, measure: Measure, size: number, bold: boolean, width: number): string[] {
  if (measure(word, size, bold) <= width) return [word]
  const chunks: string[] = []
  let chunk = ''
  for (const ch of word) {
    if (chunk !== '' && measure(chunk + ch, size, bold) > width) {
      chunks.push(chunk)
      chunk = ch
    } else {
      chunk += ch
    }
  }
  if (chunk !== '') chunks.push(chunk)
  return chunks
}

// Fills each line as far as it goes. A word longer than a line, such as a web address, is cut where it
// runs out. Text past the line limit ends in three dots, so one long value cannot push the page into a second one.
function wrap(text: string, measure: Measure, size: number, bold: boolean, width: number, maxLines: number): string[] {
  const pieces = text
    .split(/\s+/)
    .filter((word) => word !== '')
    .flatMap((word) => breakWord(word, measure, size, bold, width))
  const lines: string[] = []
  let current = ''
  for (const piece of pieces) {
    const candidate = current === '' ? piece : `${current} ${piece}`
    if (current === '' || measure(candidate, size, bold) <= width) {
      current = candidate
    } else {
      lines.push(current)
      current = piece
    }
  }
  if (current !== '') lines.push(current)
  if (lines.length === 0) return ['']
  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  let last = kept[maxLines - 1] ?? ''
  while (last !== '' && measure(`${last}...`, size, bold) > width) last = last.slice(0, -1).trimEnd()
  kept[maxLines - 1] = `${last}...`
  return kept
}

function trimmed(text: string | null): string | null {
  const value = text === null ? '' : text.trim()
  return value === '' ? null : value
}

export function planReport(
  input: ReportInput,
  photos: readonly { width: number; height: number }[],
  measure: Measure,
  origin: string,
): ReportPlan {
  const texts: PlannedText[] = []
  const put = (text: string, x: number, y: number, size: number, bold: boolean, color: 'ink' | 'grey'): void => {
    texts.push({ text, x, y, size, bold, color, width: measure(text, size, bold) })
  }

  const date = winAnsi(input.date)
  put('Service line check', LEFT, TITLE_BASELINE, 22, true, 'ink')
  put('Aavi', RIGHT - measure('Aavi', 12, true), TITLE_BASELINE, 12, true, 'ink')
  put(date, RIGHT - measure(date, 10, false), TITLE_BASELINE - 14, 10, false, 'grey')
  const ruleY = TITLE_BASELINE - 24

  // y is always the baseline the next label will take.
  let y = ruleY - 24
  for (const { label, value } of reportLines(input)) {
    put(winAnsi(label).toUpperCase(), LEFT, y, 8.5, true, 'grey')
    if (label === 'What the check found') {
      const [word = '', ...rest] = value.split('\n')
      y -= 17
      put(winAnsi(word), LEFT, y, 15, true, 'ink')
      wrap(winAnsi(rest.join(' ')), measure, 10.5, false, TEXT_WIDTH, 3).forEach((line, index) => {
        y -= index === 0 ? 15 : 13
        put(line, LEFT, y, 10.5, false, 'ink')
      })
    } else {
      const maxLines = label === "The utility's record" ? 4 : 2
      wrap(winAnsi(value), measure, 11.5, false, TEXT_WIDTH, maxLines).forEach((line, index) => {
        y -= index === 0 ? 15 : 14
        put(line, LEFT, y, 11.5, false, 'ink')
      })
    }
    y -= FACT_GAP
  }

  const url = trimmed(input.sendTo.url)
  const phone = trimmed(input.sendTo.phone)
  const sendLines: string[] = []
  if (url !== null || phone !== null) {
    if (url !== null) sendLines.push(...wrap(winAnsi(url), measure, 11.5, false, TEXT_WIDTH, 2))
    if (phone !== null) sendLines.push(winAnsi(`Phone: ${phone}`))
  } else {
    sendLines.push(
      ...wrap('Your water utility. Your water bill shows its name and phone number.', measure, 11.5, false, TEXT_WIDTH, 2),
    )
  }
  // The lowest the send label may sit so its last line and the letters' tails stay above the footer.
  const sendLabelLowest = CONTENT_BOTTOM + 3 + 15 + 14 * (sendLines.length - 1)

  const images: PlannedImage[] = []
  const shown = photos.slice(0, MAX_PHOTOS)
  if (shown.length > 0) {
    const top = y + 6
    // Room under the facts, less the caption, the gap, and the send block. The picture shrinks from 160 only as far as it must.
    const box = Math.min(PHOTO_MAX, Math.floor(top - (11 + FACT_GAP) - sendLabelLowest))
    if (box >= 24) {
      shown.forEach((photo, index) => {
        const fit = scaleToFit(photo.width, photo.height, box, box)
        const x = LEFT + index * (box + PHOTO_GAP)
        const bottom = top - fit.height
        images.push({ index, x, y: bottom, width: fit.width, height: fit.height })
        put(`Photo ${index + 1}`, x, bottom - 11, 8, false, 'grey')
      })
      y = top - box - 11 - FACT_GAP
    }
  }

  put('WHERE TO SEND THIS', LEFT, y, 8.5, true, 'grey')
  sendLines.forEach((line, index) => {
    y -= index === 0 ? 15 : 14
    put(line, LEFT, y, 11.5, false, 'ink')
  })

  const made =
    origin === ''
      ? `Made on ${date} with Aavi from EPA's Protect Your Tap steps.`
      : `Made on ${date} with Aavi (${winAnsi(origin)}) from EPA's Protect Your Tap steps.`
  put(made, LEFT, 50, 8, false, 'grey')
  put('A visual check is not a water test. Aavi kept no copy of this report.', LEFT, 40, 8, false, 'grey')

  return { texts, images, ruleY, contentBottom: CONTENT_BOTTOM }
}

export async function buildReport(input: ReportInput, photos: Uint8Array[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle('Service line check')
  doc.setProducer('Aavi')
  doc.setCreator('Aavi')
  const page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const pictures = []
  for (const bytes of photos.slice(0, MAX_PHOTOS)) pictures.push(await doc.embedJpg(bytes))

  const origin = typeof location === 'undefined' ? '' : location.origin
  const plan = planReport(
    input,
    pictures.map((picture) => ({ width: picture.width, height: picture.height })),
    (text, size, isBold) => (isBold ? bold : regular).widthOfTextAtSize(text, size),
    origin,
  )

  page.drawLine({ start: { x: LEFT, y: plan.ruleY }, end: { x: RIGHT, y: plan.ruleY }, thickness: 0.75, color: RULE })
  for (const item of plan.texts) {
    if (item.text === '') continue
    page.drawText(item.text, {
      x: item.x,
      y: item.y,
      size: item.size,
      font: item.bold ? bold : regular,
      color: item.color === 'ink' ? INK : GREY,
    })
  }
  for (const item of plan.images) {
    const picture = pictures[item.index]
    if (picture !== undefined) page.drawImage(picture, { x: item.x, y: item.y, width: item.width, height: item.height })
  }
  return doc.save()
}

// A temporary link carries the file to the visitor's disk. The address is let go a few seconds later, not
// at once, because some browsers read it only after the click returns.
export function saveReport(bytes: Uint8Array, fileName: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
