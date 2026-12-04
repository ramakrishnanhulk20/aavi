import type { EpaStep } from './types'

const BASIC = 'https://www.epa.gov/ground-water-and-drinking-water/basic-information-about-lead-drinking-water'
const BASIC_SOURCE = 'EPA, Basic Information about Lead in Drinking Water'

// The text is ours, in plain words. The quote is EPA's own sentence from the page at `url`, copied exactly and
// shown only as the link's tooltip, so a parent can see where each step comes from.
export const EPA_STEPS: readonly EpaStep[] = [
  {
    id: 'cold',
    text: 'Use only cold tap water for drinking, cooking and baby formula. If you need it hot, heat cold water on the stove.',
    quote: 'Use only cold water for drinking, cooking and making baby formula.',
    source: BASIC_SOURCE,
    url: BASIC,
  },
  {
    id: 'flush',
    text: 'If the water has sat in the pipes for hours, run it before you drink it. A shower, laundry or a load of dishes also flushes the pipes. Ask your utility how long to run it.',
    quote: "Before drinking, flush your home's pipes by running the tap, taking a shower, doing laundry, or doing a load of dishes.",
    source: BASIC_SOURCE,
    url: BASIC,
  },
  {
    id: 'boil',
    text: 'Boiling does not remove lead.',
    quote: 'Remember, boiling water does not remove lead from water.',
    source: BASIC_SOURCE,
    url: BASIC,
  },
  {
    id: 'filter',
    text: 'If you use a filter, check that the box says it is certified to NSF/ANSI Standard 53 for lead.',
    quote: 'NSF/ANSI 53 for lead reduction - this certification means it reduces lead, including dissolved lead.',
    source: 'EPA, Reduce your risk from lead using water filters',
    url: 'https://www.epa.gov/system/files/documents/2025-08/reduce-risk.pdf',
  },
  {
    id: 'aerator',
    text: 'Clean the small screen at the tip of your faucet, the aerator. Bits of lead can collect there.',
    quote: "Regularly clean your faucet's screen (also known as an aerator).",
    source: BASIC_SOURCE,
    url: BASIC,
  },
  {
    id: 'test',
    text: 'Only a water test shows whether lead is in your water. Ask your utility first: some states and utilities pay for the test.',
    quote: 'Testing your drinking water is the only way to confirm if lead is present.',
    source: 'EPA, Protect Your Tap',
    url: 'https://www.epa.gov/ground-water-and-drinking-water/protect-your-tap-quick-check-lead-0',
  },
  {
    id: 'doctor',
    text: 'Worried about a child? A doctor can do a blood lead test.',
    quote: 'A family doctor or pediatrician can perform a blood test for lead and provide information about the health effects of lead.',
    source: BASIC_SOURCE,
    url: BASIC,
  },
]
