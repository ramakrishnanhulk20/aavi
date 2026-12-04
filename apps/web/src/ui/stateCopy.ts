import type { NonAnswer } from '../client/types'

export interface StateContext {
  // How many utilities the cities list holds. Left out until that list has loaded.
  citiesCount?: number
}

export interface StateText {
  title: string
  body: string
}

// The words a card draws around its buttons and lists. They live here so every line of copy on the
// card is in one module with no DOM.
export const EXTRA_COPY = {
  fixIt: 'No, let me fix it',
  noneOfThese: 'None of these',
  waterSystems: 'Water systems that may serve this address:',
  epaId: (id: string) => `EPA ID ${id}`,
} as const

const EVERY_SYSTEM =
  'Every US community water system must keep a record of its service lines, so your utility can tell you about yours.'

// One title and one body for every state that is not an answer. No state here names a class,
// and nothing falls back to one.
export function stateCopy(state: NonAnswer, context: StateContext): StateText {
  switch (state.state) {
    case 'confirm-address':
      return { title: 'Is this your address?', body: '' }
    case 'more-than-one-address':
      return {
        title: 'Which one is your home?',
        body:
          state.choicesCut === true
            ? 'The list was cut short. If your home is not here, add your ZIP code and try again.'
            : '',
      }
    case 'not-covered': {
      const n = context.citiesCount
      if (n === undefined) return { title: 'Aavi does not read a record for this address yet.', body: EVERY_SYSTEM }
      const utilities = n === 1 ? 'water utility' : 'water utilities'
      return {
        title: 'Aavi does not read a record for this address yet.',
        body: `Aavi reads the public records of ${n} ${utilities} so far. ${EVERY_SYSTEM}`,
      }
    }
    case 'could-not-confirm-utility':
      return {
        title: 'More than one utility could serve this address.',
        body: "Aavi will not guess which record is yours. Each utility's own page:",
      }
    case 'address-not-found':
      return {
        title: 'The US Census could not find that address.',
        body: 'Check the spelling, and add the city, state and ZIP code.',
      }
    case 'no-exact-match':
      return {
        title: "Your utility's list has no record for exactly this address.",
        body: 'That says nothing about the pipe, either way. Your utility can look it up for you.',
      }
    case 'could-not-confirm-unique-match':
      return {
        title: 'Aavi could not narrow the record down to one home.',
        body: "Rather than risk showing you a neighbor's record, Aavi gives no answer. Your utility can look it up for you.",
      }
    case 'source-unavailable':
      return {
        title: "Your utility's server did not answer.",
        body: 'Aavi gives no answer rather than a guess. Try again in a minute.',
      }
    case 'source-changed':
      return {
        title: 'Your utility changed how it publishes this record.',
        body: 'Aavi stops answering for this utility until a person checks the change, so you never see a misread record. Your utility can tell you what its record says about your line, and the steps below lower lead from any pipe.',
      }
    case 'refused': {
      if (state.reason !== 'too-many-requests') {
        return { title: 'Aavi could not read that request.', body: 'Reload the page and try again.' }
      }
      const seconds = state.retryAfterSeconds
      return {
        title: 'Too many lookups from your connection.',
        body:
          seconds === null
            ? 'Wait a minute and try again.'
            : `Wait about ${seconds} ${seconds === 1 ? 'second' : 'seconds'} and try again.`,
      }
    }
    case 'offline':
      return { title: "Aavi's server did not answer.", body: 'Check your connection and try again.' }
    case 'unreadable':
      return { title: 'Aavi got an answer it could not read.', body: 'Try again. If it keeps happening, reload the page.' }
    case 'lab-no-saved-reply':
      return { title: 'No saved reply for this request.', body: 'The Lab only replays replies saved from the live site.' }
  }
}
