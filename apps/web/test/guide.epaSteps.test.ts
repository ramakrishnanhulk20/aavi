// Does not cover whether EPA's pages still carry these lines. The quotes were copied from the pages on 3 Dec 2026.
import { describe, expect, it } from 'vitest'
import { EPA_STEPS } from '../src/site/guide/epaSteps'

const BASIC = 'https://www.epa.gov/ground-water-and-drinking-water/basic-information-about-lead-drinking-water'

describe('the EPA steps for tonight', () => {
  it('are exactly seven, in this order', () => {
    expect(EPA_STEPS.map((step) => step.id)).toEqual(['cold', 'flush', 'boil', 'filter', 'aerator', 'test', 'doctor'])
  })

  it('link only to https pages on epa.gov', () => {
    for (const step of EPA_STEPS) {
      const url = new URL(step.url)
      expect(url.protocol, step.id).toBe('https:')
      expect(url.hostname, step.id).toBe('www.epa.gov')
    }
  })

  it('carry a non-empty text, quote and source each', () => {
    for (const step of EPA_STEPS) {
      expect(step.text.trim(), step.id).not.toBe('')
      expect(step.quote.trim(), step.id).not.toBe('')
      expect(step.source.trim(), step.id).not.toBe('')
    }
  })

  it('read the same words as the design spec', () => {
    expect(EPA_STEPS[0]).toEqual({
      id: 'cold',
      text: 'Use only cold tap water for drinking, cooking and baby formula. If you need it hot, heat cold water on the stove.',
      quote: 'Use only cold water for drinking, cooking and making baby formula.',
      source: 'EPA, Basic Information about Lead in Drinking Water',
      url: BASIC,
    })
    expect(EPA_STEPS[2]?.text).toBe('Boiling does not remove lead.')
    expect(EPA_STEPS[2]?.quote).toBe('Remember, boiling water does not remove lead from water.')
    expect(EPA_STEPS[3]?.source).toBe('EPA, Reduce your risk from lead using water filters')
    expect(EPA_STEPS[3]?.url).toBe('https://www.epa.gov/system/files/documents/2025-08/reduce-risk.pdf')
    expect(EPA_STEPS[5]?.source).toBe('EPA, Protect Your Tap')
    expect(EPA_STEPS[5]?.url).toBe('https://www.epa.gov/ground-water-and-drinking-water/protect-your-tap-quick-check-lead-0')
    expect(EPA_STEPS[6]?.text).toBe('Worried about a child? A doctor can do a blood lead test.')
  })

  it('use the basic information page for the steps that name it', () => {
    for (const id of ['cold', 'flush', 'boil', 'aerator', 'doctor']) {
      const step = EPA_STEPS.find((s) => s.id === id)
      expect(step?.url, id).toBe(BASIC)
      expect(step?.source, id).toBe('EPA, Basic Information about Lead in Drinking Water')
    }
  })

  it('hold no em-dash', () => {
    expect(JSON.stringify(EPA_STEPS)).not.toContain(String.fromCharCode(0x2014))
  })
})
