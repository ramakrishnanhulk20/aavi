// A replacement for fetch that makes no network call. It records every
// request and answers from a queue, one step per call.

export interface RecordedCall {
  url: string
  method: string
  headers: Record<string, string>
  body: string | undefined
  redirect: string | undefined
}

export type Step =
  | { kind: 'respond'; response: () => Response; delayMs?: number }
  | { kind: 'reject'; error: unknown }
  | { kind: 'never' }

export function respond(make: () => Response, delayMs?: number): Step {
  return delayMs === undefined ? { kind: 'respond', response: make } : { kind: 'respond', response: make, delayMs }
}

export function reject(error: unknown): Step {
  return { kind: 'reject', error }
}

export function never(): Step {
  return { kind: 'never' }
}

export interface FakeFetch {
  fetch: typeof fetch
  calls: RecordedCall[]
}

function abortError(): Error {
  return new DOMException('The operation was aborted.', 'AbortError')
}

function headersToRecord(init: ConstructorParameters<typeof Headers>[0] | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (init === undefined) return out
  new Headers(init).forEach((value, key) => {
    out[key] = value
  })
  return out
}

// A call with no step left is a bug in the test, so it fails loudly.
export function createFakeFetch(steps: Step[]): FakeFetch {
  const queue = [...steps]
  const calls: RecordedCall[] = []

  const impl = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input)
    calls.push({
      url,
      method: init?.method ?? 'GET',
      headers: headersToRecord(init?.headers),
      body: typeof init?.body === 'string' ? init.body : undefined,
      redirect: init?.redirect,
    })

    const step = queue.shift()
    if (step === undefined) return Promise.reject(new Error('fakeFetch: no step queued for this call'))
    if (step.kind === 'reject') return Promise.reject(step.error)

    const signal = init?.signal ?? undefined
    return new Promise<Response>((resolve, rejectPromise) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const onAbort = () => {
        if (timer !== undefined) clearTimeout(timer)
        rejectPromise(abortError())
      }
      if (signal?.aborted) {
        onAbort()
        return
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      if (step.kind === 'never') return
      const deliver = () => {
        signal?.removeEventListener('abort', onAbort)
        resolve(step.response())
      }
      if (step.delayMs === undefined) deliver()
      else timer = setTimeout(deliver, step.delayMs)
    })
  }

  return { fetch: impl as typeof fetch, calls }
}

export function jsonResponse(text: string, init: ResponseInit = {}): Response {
  return new Response(text, { status: 200, headers: { 'content-type': 'application/json' }, ...init })
}

// A body that has not been asked for any bytes yet. `reads()` counts pulls, so
// a test can show that a declared size over the cap stopped the read.
export function countingBody(chunk: Uint8Array): { stream: ReadableStream<Uint8Array>; reads: () => number } {
  let pulls = 0
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        pulls += 1
        controller.enqueue(chunk)
        controller.close()
      },
    },
    { highWaterMark: 0 },
  )
  return { stream, reads: () => pulls }
}
