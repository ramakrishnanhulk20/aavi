// Does not cover: the button that runs the rules in the browser, how a result is shown, or the lazy import.
// It runs each rule against the real classifier, then against a broken stand-in that must be caught.
import { classify, engineKeyFor, overallClass } from '@aavi/sources/classify'
import { describe, expect, it } from 'vitest'
import type { Class } from '../src/client/types'
import { RULES } from '../src/site/accuracy/breakItRules'
import { HOSTILE } from '../src/site/accuracy/hostileInputs'

const RUNS = 200

function rule(id: string) {
  const found = RULES.find((r) => r.id === id)
  if (found === undefined) throw new Error(`no rule ${id}`)
  return found
}

describe('the three rules', () => {
  it('are these three, in this order, with this text', () => {
    expect(RULES.map((r) => [r.id, r.text])).toEqual([
      ['unlisted', "A value the utility's map does not list is read as unknown, never as a milder class."],
      ['lead-wins', 'Lead on any part makes the whole line lead.'],
      ['broken-map', 'A class map with one bad entry is never trusted.'],
    ])
  })

  it.each(['unlisted', 'lead-wins', 'broken-map'])('%s holds on the real classifier', (id) => {
    const result = rule(id).run(RUNS)
    expect(result.ok).toBe(true)
    expect(result.runs).toBe(RUNS)
    expect(result.ms).toBeGreaterThanOrEqual(0)
  })

  it('runs only the number of cases it is asked for', () => {
    expect(rule('unlisted').run(25).runs).toBe(25)
    expect(rule('lead-wins').run(25).runs).toBe(25)
    expect(rule('broken-map').run(25).runs).toBe(25)
  })
})

describe('each rule catches a broken stand-in', () => {
  it('unlisted: a classifier that reads an unlisted value as non-lead', () => {
    const milder = (raw: unknown, map: unknown): Class => {
      const key = engineKeyFor(raw)
      if (key === null || !Object.hasOwn(map as object, key)) return 'non-lead'
      return classify(raw, map)
    }
    const result = rule('unlisted').run(RUNS, { classify: milder })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.counterexample.length).toBeGreaterThan(0)
  })

  it('lead-wins: an overall class that ignores lead', () => {
    const ignoresLead = (classes: readonly Class[]): Class => {
      const rest = classes.filter((c) => c !== 'lead')
      return overallClass(rest.length > 0 ? rest : classes)
    }
    const result = rule('lead-wins').run(RUNS, { overallClass: ignoresLead })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.counterexample.length).toBeGreaterThan(0)
  })

  it('broken-map: a classifier that trusts a map with a bad entry', () => {
    const trusting = (raw: unknown, map: unknown): Class => {
      const key = engineKeyFor(raw)
      if (key === null || !Object.hasOwn(map as object, key)) return 'unknown'
      return (map as Record<string, Class>)[key] as Class
    }
    const result = rule('broken-map').run(RUNS, { classify: trusting })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.counterexample.length).toBeGreaterThan(0)
  })

  it('a stand-in passed for one function leaves the other function real', () => {
    const alwaysLead = (): Class => 'lead'
    expect(rule('lead-wins').run(RUNS, { classify: alwaysLead }).ok).toBe(true)
    expect(rule('unlisted').run(RUNS, { overallClass: () => 'non-lead' }).ok).toBe(true)
  })

  it('a stand-in that throws is a broken rule, not a crash', () => {
    const throws = (): Class => {
      throw new Error('boom')
    }
    expect(rule('unlisted').run(RUNS, { classify: throws }).ok).toBe(false)
  })
})

describe('the hostile addresses', () => {
  it('are exactly these six', () => {
    expect(HOSTILE).toEqual([
      { label: 'SQL in the street name', address: "1 Main St'; DROP TABLE lines; --" },
      { label: 'A script tag', address: '<script>alert(1)</script> Detroit MI' },
      { label: '2,000 characters', address: 'A'.repeat(2000) },
      { label: 'A hidden control character', address: '100 Main St\u0000 Detroit MI' },
      { label: 'A file path', address: '../../../etc/passwd' },
      { label: 'A wildcard trick', address: "%' OR '1'='1" },
    ])
  })
})
