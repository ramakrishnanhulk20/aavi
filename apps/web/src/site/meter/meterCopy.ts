import type { Answers, Finding, StepId } from './meterModel'

// Every line a visitor reads on the meter page lives here, so the words can be checked in one place.
// The EPA sentences are copied from EPA's Protect Your Tap guide and must never be reworded.

export const EPA_GUIDE_URL = 'https://www.epa.gov/ground-water-and-drinking-water/protect-your-tap-quick-check-lead-0'

export const PAGE_COPY = {
  eyebrow: 'At the meter',
  title: 'Check your pipe in two minutes',
  lead: 'Find out what the pipe into your home is made of with a coin, a key or a magnet, the way EPA describes it. Answer one question at a time and get a one-page report to send to your utility.',
  back: 'Back',
} as const

export const STEP_NAMES: Readonly<Record<StepId, string>> = {
  start: 'Before you start',
  meter: 'Find the meter',
  line: 'Find the pipe',
  look: 'Look at it',
  scratch: 'Scratch test',
  magnet: 'Magnet test',
  photos: 'Photos',
  result: 'Your result',
}

export type LookAnswer = NonNullable<Answers['look']>
export type ScratchAnswer = NonNullable<Answers['scratch']>

export const LOOK_TEXT: Readonly<Record<LookAnswer, string>> = {
  plastic: 'Plastic: white, blue, black or green',
  copper: 'Orange-brown metal, like a penny',
  grey: 'Dull grey or silver metal',
  'cant-tell': "I can't tell",
}

export const SCRATCH_TEXT: Readonly<Record<ScratchAnswer, string>> = {
  soft: 'It scratched easily and looks shiny silver underneath',
  hard: 'It was hard to scratch',
  copper: 'It is orange-brown underneath',
}

export interface AnswerOption {
  value: string
  text: string
}

export interface StepCopy {
  question: string
  help: string | null
  options: readonly AnswerOption[]
}

export const STEP_COPY: Readonly<Record<Exclude<StepId, 'result'>, StepCopy>> = {
  start: {
    question: 'Before you start',
    help: null,
    options: [{ value: 'start', text: 'Start the check' }],
  },
  meter: {
    question: 'Can you find your water meter?',
    help: 'Look in the basement, the crawlspace or the garage. If it is outside, it is usually between the street and the house, under a lid in the sidewalk or the yard.',
    options: [
      { value: 'found', text: 'Yes, I found it' },
      { value: 'not-found', text: "No, or I can't reach it" },
    ],
  },
  line: {
    question: 'Find the pipe that comes in from the street.',
    help: 'If your meter is inside, the pipe comes through the wall or the floor next to it. If your meter is outside, the pipe enters the home at the spot closest to it, usually on the side facing the street. It has a valve on it.',
    options: [
      { value: 'found', text: 'Found it' },
      { value: 'not-found', text: "I can't find it" },
    ],
  },
  look: {
    question: 'What does the pipe look like where it comes in?',
    help: null,
    options: [
      { value: 'plastic', text: LOOK_TEXT.plastic },
      { value: 'copper', text: LOOK_TEXT.copper },
      { value: 'grey', text: LOOK_TEXT.grey },
      { value: 'cant-tell', text: LOOK_TEXT['cant-tell'] },
    ],
  },
  scratch: {
    question: 'Scratch it gently with the edge of the coin or key.',
    help: 'Scratch close to where the pipe comes through the wall or the floor.',
    options: [
      { value: 'soft', text: SCRATCH_TEXT.soft },
      { value: 'hard', text: SCRATCH_TEXT.hard },
      { value: 'copper', text: SCRATCH_TEXT.copper },
    ],
  },
  magnet: {
    question: 'Now hold the magnet against the pipe. Does it stick?',
    help: null,
    options: [
      { value: 'sticks', text: 'It sticks' },
      { value: 'no-stick', text: "It doesn't stick" },
    ],
  },
  photos: {
    question: 'Add photos for your report',
    help: 'Optional. One of the pipe where it comes in, and one close-up of the scratch. Photos stay in this browser and go only into your report.',
    options: [{ value: 'continue', text: 'Continue' }],
  },
}

export const SKIP_PHOTOS_TEXT = 'Skip photos'

export const START_COPY = {
  yourAddress: 'Your address',
  clearHandoff: 'Not your address? Clear it',
  addressLabel: 'Your address, for the report (optional)',
  utilityLabel: 'Your water utility (optional)',
  utilityUnknown: "I don't know",
  utilityOther: 'Another utility',
  need: 'You need a coin or a key, and a magnet. A fridge magnet works.',
  careful: 'Careful',
  safety:
    "Scratch gently and never use anything sharp: you could puncture the pipe. EPA's guidance for utilities suggests wearing gloves.",
  stays: 'Your answers and photos stay in this browser tab. Aavi keeps nothing.',
} as const

export const PHOTO_COPY = {
  add: 'Add a photo',
  remove: 'Remove',
  unreadable: 'That file could not be read as a photo.',
} as const

export type FindingTone = 'lead' | 'grr' | 'nonlead' | 'unknown'

export interface FindingCopy {
  word: string
  tone: FindingTone
  // The visitor sees every paragraph. The report prints the first one.
  paragraphs: readonly string[]
  // True when the paragraphs are EPA's own words and the page links to EPA.
  epa: boolean
}

const NOT_CLEAR =
  'This check did not give a clear answer. Your utility can inspect the line for you, and only a water test shows whether lead is in your water.'

export const FINDINGS: Readonly<Record<Finding, FindingCopy>> = {
  lead: {
    word: 'MAY BE LEAD',
    tone: 'lead',
    paragraphs: [
      "If your pipe can be easily scratched and a magnet doesn't stick to it then it may be made of lead.",
      'There is no safe level of lead in drinking water.',
    ],
    epa: true,
  },
  galvanized: {
    word: 'LIKELY GALVANIZED STEEL',
    tone: 'grr',
    paragraphs: [
      'Galvanized steel pipes can trap lead on their inside surface and periodically release those bits of lead, even after lead plumbing is removed.',
    ],
    epa: true,
  },
  copper: {
    word: 'LIKELY COPPER',
    tone: 'nonlead',
    paragraphs: ['Copper is not a source of lead in drinking water.', 'You still may have lead elsewhere in your plumbing.'],
    epa: true,
  },
  plastic: {
    word: 'PLASTIC',
    tone: 'nonlead',
    paragraphs: [
      'Plastic is not a source of lead in drinking water.',
      'There still might be lead in other parts of your plumbing.',
    ],
    epa: true,
  },
  unclear: { word: 'NOT CLEAR', tone: 'unknown', paragraphs: [NOT_CLEAR], epa: false },
  'cant-tell': { word: "CAN'T TELL YET", tone: 'unknown', paragraphs: [NOT_CLEAR], epa: false },
  'not-reached': {
    word: 'NOT CHECKED YET',
    tone: 'unknown',
    paragraphs: [
      'You could not reach the pipe this time. Your utility can inspect the line for you, and the steps for tonight still help.',
    ],
    epa: false,
  },
}

export const RESULT_COPY = {
  resultHeading: 'Your result',
  epaLink: 'EPA',
  limits:
    'A coin and a magnet cannot see inside the pipe, and only the part you can see was checked. Some galvanized pipes are lined with lead. Only a water test confirms lead.',
  recordSays: (recordWords: string) => `Your utility's record says ${recordWords}.`,
  checkSays: (words: string) => `Your check says ${words}.`,
  newEvidence: 'Your check is new evidence. Send it to the utility.',
  disagree: 'Your check and the record disagree. Send the report to the utility and ask them to inspect the line.',
  addToFile: 'Send the report to the utility to add your check to their file.',
  sendTo: (utility: string) => `Send it to ${utility}`,
  sendToGeneric: 'Send it to your water utility',
  sendToHelp:
    "Your water bill shows the utility's name and phone number. Ask how they take a customer's report of their pipe material.",
  openForm: 'Open their form',
  download: 'Download your report (PDF)',
  downloading: 'Making your report...',
  startOver: 'Start over',
  kept: 'Aavi kept no copy of your answers, your photos or your report.',
  reportFailed: 'The report could not be made. Try again.',
} as const
