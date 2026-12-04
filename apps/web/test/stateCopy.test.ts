// Does not cover: the choice buttons, the lists and the links a card draws under its text, or the
// Lab's own "no saved reply" card beyond its title.
import { describe, expect, it } from 'vitest'
import type { NonAnswer } from '../src/client/types'
import { EXTRA_COPY, stateCopy } from '../src/ui/stateCopy'
import { readLiveByName } from './helpers/liveFixtures'

const saved = (name: string) => readLiveByName(name).body as NonAnswer

describe('state copy, word for word', () => {
  it('asks to confirm the one address the US Census gave back', () => {
    expect(stateCopy(saved('stlouis-cityhall'), {})).toEqual({ title: 'Is this your address?', body: '' })
  })

  it('asks which home when there is more than one address', () => {
    expect(stateCopy(saved('more-than-one-philadelphia-carpenter'), {})).toEqual({ title: 'Which one is your home?', body: '' })
  })

  it('says the list was cut short only when it was', () => {
    const body = saved('more-than-one-philadelphia-carpenter') as { state: 'more-than-one-address'; choices: string[] }
    expect(stateCopy({ ...body, choicesCut: true }, {})).toEqual({
      title: 'Which one is your home?',
      body: 'The list was cut short. If your home is not here, add your ZIP code and try again.',
    })
  })

  it('says not covered, before the list of cities has loaded', () => {
    expect(stateCopy(saved('sf-cityhall-confirmed'), {})).toEqual({
      title: 'Aavi does not read a record for this address yet.',
      body: 'Every US community water system must keep a record of its service lines, so your utility can tell you about yours.',
    })
  })

  it('says not covered with the number of utilities, once the list has loaded', () => {
    expect(stateCopy(saved('sf-cityhall-confirmed'), { citiesCount: 10 })).toEqual({
      title: 'Aavi does not read a record for this address yet.',
      body: 'Aavi reads the public records of 10 water utilities so far. Every US community water system must keep a record of its service lines, so your utility can tell you about yours.',
    })
  })

  it('writes one utility in the singular', () => {
    expect(stateCopy({ state: 'not-covered' }, { citiesCount: 1 }).body).toBe(
      'Aavi reads the public records of 1 water utility so far. Every US community water system must keep a record of its service lines, so your utility can tell you about yours.',
    )
  })

  it('says more than one utility could serve the address', () => {
    expect(stateCopy({ state: 'could-not-confirm-utility', utilities: [] }, {})).toEqual({
      title: 'More than one utility could serve this address.',
      body: "Aavi will not guess which record is yours. Each utility's own page:",
    })
  })

  it('says the address was not found', () => {
    expect(stateCopy(saved('notfound-detroit'), {})).toEqual({
      title: 'The US Census could not find that address.',
      body: 'Check the spelling, and add the city, state and ZIP code.',
    })
  })

  it('says there is no record for exactly this address', () => {
    expect(stateCopy(saved('nomatch-denver-cityhall'), {})).toEqual({
      title: "Your utility's list has no record for exactly this address.",
      body: 'That says nothing about the pipe, either way. Your utility can look it up for you.',
    })
  })

  it('says the record could not be narrowed to one home', () => {
    expect(stateCopy({ state: 'could-not-confirm-unique-match' }, {})).toEqual({
      title: 'Aavi could not narrow the record down to one home.',
      body: "Rather than risk showing you a neighbor's record, Aavi gives no answer. Your utility can look it up for you.",
    })
  })

  it("says the utility's server did not answer", () => {
    expect(stateCopy({ state: 'source-unavailable' }, {})).toEqual({
      title: "Your utility's server did not answer.",
      body: 'Aavi gives no answer rather than a guess. Try again in a minute.',
    })
  })

  it('says the utility changed how it publishes', () => {
    expect(stateCopy({ state: 'source-changed' }, {})).toEqual({
      title: 'Your utility changed how it publishes this record.',
      body: 'Aavi stops answering for this utility until a person checks the change, so you never see a misread record. Your utility can tell you what its record says about your line, and the steps below lower lead from any pipe.',
    })
  })

  it('says to wait the seconds the server named', () => {
    expect(stateCopy({ state: 'refused', reason: 'too-many-requests', retryAfterSeconds: 30 }, {})).toEqual({
      title: 'Too many lookups from your connection.',
      body: 'Wait about 30 seconds and try again.',
    })
  })

  it('says to wait a minute when the server named no time', () => {
    expect(stateCopy({ state: 'refused', reason: 'too-many-requests', retryAfterSeconds: null }, {})).toEqual({
      title: 'Too many lookups from your connection.',
      body: 'Wait a minute and try again.',
    })
  })

  it('writes one second in the singular', () => {
    expect(stateCopy({ state: 'refused', reason: 'too-many-requests', retryAfterSeconds: 1 }, {}).body).toBe(
      'Wait about 1 second and try again.',
    )
  })

  it('gives one fixed card for every other refusal', () => {
    for (const reason of ['bad-body', 'origin', 'no-client', '', 'anything else']) {
      expect(stateCopy({ state: 'refused', reason, retryAfterSeconds: 12 }, {})).toEqual({
        title: 'Aavi could not read that request.',
        body: 'Reload the page and try again.',
      })
    }
  })

  it("says Aavi's server did not answer when the connection failed", () => {
    expect(stateCopy({ state: 'offline' }, {})).toEqual({
      title: "Aavi's server did not answer.",
      body: 'Check your connection and try again.',
    })
  })

  it('says the answer could not be read', () => {
    expect(stateCopy({ state: 'unreadable' }, {})).toEqual({
      title: 'Aavi got an answer it could not read.',
      body: 'Try again. If it keeps happening, reload the page.',
    })
  })

  it('names the Lab card for a request with no saved reply', () => {
    expect(stateCopy({ state: 'lab-no-saved-reply' }, {}).title).toBe('No saved reply for this request.')
  })
})

describe('the words a card draws around its lists', () => {
  it('are the ones in the brief', () => {
    expect(EXTRA_COPY.fixIt).toBe('No, let me fix it')
    expect(EXTRA_COPY.noneOfThese).toBe('None of these')
    expect(EXTRA_COPY.waterSystems).toBe('Water systems that may serve this address:')
    expect(EXTRA_COPY.epaId('MI0001800')).toBe('EPA ID MI0001800')
  })
})
