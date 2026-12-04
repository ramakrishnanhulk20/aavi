import { classify, engineKeyFor, overallClass, SEVERITY_ORDER } from '@aavi/sources/classify'
import fc from 'fast-check'
import type { Class } from '../../client/types'

export type RuleResult =
  | { ok: true; runs: number; ms: number }
  | { ok: false; runs: number; ms: number; counterexample: string }

// A test can hand in a broken stand-in for either function and see the rule catch it.
export interface ClassifierFunctions {
  classify: (raw: unknown, classMap: unknown) => Class
  overallClass: (classes: readonly Class[]) => Class
}

export interface Rule {
  id: string
  text: string
  run(numRuns: number, functions?: Partial<ClassifierFunctions>): RuleResult
}

const REAL: ClassifierFunctions = { classify, overallClass }

const classMap = fc.dictionary(fc.string(), fc.constantFrom(...SEVERITY_ORDER))
const classList = fc.array(fc.constantFrom(...SEVERITY_ORDER), { minLength: 1, maxLength: 8 })
const rawValue = fc.oneof(fc.string(), fc.integer(), fc.double(), fc.constant(null), fc.boolean(), fc.object())

// A value that is not one of the four class names: another word, a number, null or a nested object.
const notAClass: fc.Arbitrary<unknown> = fc.oneof(
  fc.string().filter((s) => !(SEVERITY_ORDER as readonly string[]).includes(s)),
  fc.double(),
  fc.constant(null),
  fc.object(),
)

// A computed key makes "__proto__" an own entry of the map, never a change to its prototype.
const brokenMapCase = fc
  .tuple(classMap, fc.string(), notAClass, fc.string(), fc.nat(2))
  .map(([base, badKey, bad, text, pick]) => {
    const map: Record<string, unknown> = { ...base, [badKey]: bad }
    const raw = pick === 0 ? text : pick === 1 ? badKey : Object.keys(map)[0]
    return { map, raw }
  })

function measure<Args>(numRuns: number, property: fc.IProperty<Args>): RuleResult {
  const started = performance.now()
  const details = fc.check(property, { numRuns })
  const ms = Math.round(performance.now() - started)
  if (!details.failed) return { ok: true, runs: details.numRuns, ms }
  const shown = details.counterexample === null ? String(details.errorInstance) : fc.stringify(details.counterexample)
  return { ok: false, runs: details.numRuns, ms, counterexample: shown }
}

export const RULES: readonly Rule[] = [
  {
    id: 'unlisted',
    text: "A value the utility's map does not list is read as unknown, never as a milder class.",
    run(numRuns, functions = {}) {
      const read = functions.classify ?? REAL.classify
      return measure(
        numRuns,
        fc.property(classMap, rawValue, (map, raw) => {
          const key = engineKeyFor(raw)
          fc.pre(key === null || !Object.hasOwn(map, key))
          return read(raw, map) === 'unknown'
        }),
      )
    },
  },
  {
    id: 'lead-wins',
    text: 'Lead on any part makes the whole line lead.',
    run(numRuns, functions = {}) {
      const overall = functions.overallClass ?? REAL.overallClass
      return measure(
        numRuns,
        fc.property(classList, (classes) => {
          const result = overall(classes)
          const mostSevere = SEVERITY_ORDER.find((c) => classes.includes(c))
          if (classes.includes('lead') && result !== 'lead') return false
          return result === mostSevere
        }),
      )
    },
  },
  {
    id: 'broken-map',
    text: 'A class map with one bad entry is never trusted.',
    run(numRuns, functions = {}) {
      const read = functions.classify ?? REAL.classify
      return measure(
        numRuns,
        fc.property(brokenMapCase, ({ map, raw }) => read(raw, map) === 'unknown'),
      )
    },
  },
]
