import type { AnswerBody, LookupOutcome, NonAnswer } from '../client/types'

// The page reports elapsed time as an action. Nothing in this file reads a clock or the DOM.
export const STATUS_DELAY_MS = 2000
export const EMPTY_NOTE = 'Type a street address first.'
export const STATUS_LINE = "Finding your address with the US Census, then reading your utility's record. This can take up to 30 seconds."

export interface LookupRequest {
  id: number
  address: string
  confirm?: string
}

export type Screen =
  | { kind: 'idle' }
  | { kind: 'running'; request: LookupRequest; showStatus: boolean }
  | { kind: 'answer'; answer: AnswerBody; request: LookupRequest }
  | { kind: 'non-answer'; state: NonAnswer; request: LookupRequest }

export interface HomeState {
  input: string
  emptyNote: boolean
  screen: Screen
  nextId: number
}

export type HomeAction =
  | { type: 'input'; value: string }
  | { type: 'submit' }
  | { type: 'chip'; address: string }
  | { type: 'choose'; choice: string }
  | { type: 'elapsed'; id: number; ms: number }
  | { type: 'reply'; id: number; outcome: LookupOutcome }
  | { type: 'reset' }
  | { type: 'fix' }

export const initialHomeState: HomeState = { input: '', emptyNote: false, screen: { kind: 'idle' }, nextId: 1 }

function begin(state: HomeState, request: LookupRequest): HomeState {
  return {
    ...state,
    emptyNote: false,
    screen: { kind: 'running', request, showStatus: false },
    nextId: state.nextId + 1,
  }
}

function submit(state: HomeState): HomeState {
  if (state.screen.kind === 'running') return state
  const address = state.input.trim()
  if (address === '') return { ...state, emptyNote: true }
  return begin(state, { id: state.nextId, address })
}

function choose(state: HomeState, choice: string): HomeState {
  const { screen } = state
  if (screen.kind !== 'non-answer') return state
  const offered = screen.state
  if (offered.state !== 'confirm-address' && offered.state !== 'more-than-one-address') return state
  if (!offered.choices.includes(choice)) return state
  return begin(state, { id: state.nextId, address: screen.request.address, confirm: choice })
}

function elapsed(state: HomeState, id: number, ms: number): HomeState {
  const { screen } = state
  if (screen.kind !== 'running' || screen.request.id !== id) return state
  if (ms < STATUS_DELAY_MS || screen.showStatus) return state
  return { ...state, screen: { ...screen, showStatus: true } }
}

function reply(state: HomeState, id: number, outcome: LookupOutcome): HomeState {
  const { screen } = state
  if (screen.kind !== 'running' || screen.request.id !== id) return state
  const { request } = screen
  if (outcome.state === 'answer') return { ...state, screen: { kind: 'answer', answer: outcome, request } }
  return { ...state, screen: { kind: 'non-answer', state: outcome, request } }
}

export function homeReducer(state: HomeState, action: HomeAction): HomeState {
  switch (action.type) {
    case 'input':
      return { ...state, input: action.value, emptyNote: false }
    case 'submit':
      return submit(state)
    case 'chip':
      return state.screen.kind === 'running' ? state : submit({ ...state, input: action.address })
    case 'choose':
      return choose(state, action.choice)
    case 'elapsed':
      return elapsed(state, action.id, action.ms)
    case 'reply':
      return reply(state, action.id, action.outcome)
    case 'reset':
      return state.screen.kind === 'answer' || state.screen.kind === 'non-answer'
        ? { ...state, screen: { kind: 'idle' } }
        : state
    case 'fix':
      return state.screen.kind === 'non-answer' ? { ...state, screen: { kind: 'idle' } } : state
  }
}

export function inFlight(state: HomeState): LookupRequest | null {
  return state.screen.kind === 'running' ? state.screen.request : null
}

export function isBusy(state: HomeState): boolean {
  return state.screen.kind === 'running'
}

export function buttonText(state: HomeState): 'Look it up' | 'Looking up' {
  return isBusy(state) ? 'Looking up' : 'Look it up'
}
