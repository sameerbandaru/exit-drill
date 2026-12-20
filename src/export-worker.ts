import { ExportCancelledError, ExportParseSession } from './export-inspector'

let session: ExportParseSession | null = null
let decoder: TextDecoder | null = null
let bytes = 0

function post(message: unknown): void {
  ;(self as any).postMessage(message)
}

function fail(err: unknown): void {
  if (err instanceof ExportCancelledError) post({ type: 'cancelled' })
  else post({ type: 'error', message: err instanceof Error ? err.message : 'Could not inspect the export.' })
}

;(self as any).onmessage = (event: MessageEvent) => {
  const message = event.data
  try {
    if (message?.type === 'start') {
      session = new ExportParseSession(message.options ?? {})
      decoder = new TextDecoder('utf-8')
      bytes = 0
      post({ type: 'started' })
      return
    }
    if (message?.type === 'chunk') {
      if (!session || !decoder) throw new Error('Parser was not started.')
      const chunk = new Uint8Array(message.buffer)
      bytes += chunk.byteLength
      const text = decoder.decode(chunk, { stream: true })
      session.push(text)
      post({ type: 'progress', bytes })
      return
    }
    if (message?.type === 'end') {
      if (!session || !decoder) throw new Error('Parser was not started.')
      const tail = decoder.decode()
      if (tail) session.push(tail)
      const result = session.finish()
      post({ type: 'result', result, bytes })
      return
    }
    if (message?.type === 'cancel') {
      session?.cancel()
      post({ type: 'cancelled' })
    }
  } catch (err) {
    fail(err)
  }
}
