import type { Ref } from 'react'
import type { NonAnswer } from '../client/types'
import type { AnswerView } from '../ui/answerModel'
import type { StateContext } from '../ui/stateCopy'

export type WindowScreen =
  | { kind: 'idle' }
  | { kind: 'busy'; showStatus: boolean }
  | { kind: 'notice'; state: NonAnswer; context: StateContext; requestId: number }
  | { kind: 'answer'; view: AnswerView; requestId: number }

export interface RecordWindowProps {
  screen: WindowScreen
  reducedMotion: boolean
  onChoose: (choice: string) => void
  onFix: () => void
  onAnother: () => void
  headingRef: Ref<HTMLHeadingElement>
  windowRef: Ref<HTMLElement>
}
