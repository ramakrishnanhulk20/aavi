export const TIMED_OUT = 'timed-out' as const

// The engine owns the deadline arithmetic, so the count route and the lookup route share one copy.
export { startDeadline, remaining } from '@aavi/sources'
export type { Deadline } from '@aavi/sources'

// The timer is cleared as soon as the work settles, so nothing keeps the function alive after the reply.
export async function withBudget<T>(work: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expiry = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms)
  })
  try {
    return await Promise.race([work, expiry])
  } finally {
    clearTimeout(timer)
  }
}
