import { ExportCancelledError, type ExportParserOptions, type ParseResult } from './export-inspector'

const CHUNK_BYTES = 256 * 1024

export type WorkerParseHandle = {
  promise: Promise<ParseResult>
  cancel: () => void
}

/** Parse a File in a module worker, streaming bounded chunks. No network access. */
export function parseExportFile(file: File, options: ExportParserOptions, onProgress?: (bytes: number) => void): WorkerParseHandle {
  let worker: Worker | null = null
  let rejectPromise: (reason: unknown) => void = () => {}
  let settled = false

  const cleanup = () => {
    if (worker) {
      worker.terminate()
      worker = null
    }
  }

  const promise = new Promise<ParseResult>((resolve, reject) => {
    rejectPromise = (reason) => {
      if (settled) return
      settled = true
      cleanup()
      reject(reason)
    }
    try {
      worker = new Worker(new URL('./export-worker.ts', import.meta.url), { type: 'module' })
    } catch {
      rejectPromise(new Error('This browser cannot start the private parser worker.'))
      return
    }

    worker.onmessage = (event: MessageEvent) => {
      const message = event.data
      if (message?.type === 'progress') {
        onProgress?.(Number(message.bytes) || 0)
        return
      }
      if (message?.type === 'result') {
        if (settled) return
        settled = true
        cleanup()
        resolve(message.result as ParseResult)
        return
      }
      if (message?.type === 'error') {
        rejectPromise(new Error(String(message.message || 'Could not inspect the export.')))
        return
      }
      if (message?.type === 'cancelled') {
        rejectPromise(new ExportCancelledError())
      }
    }
    worker.onerror = () => {
      rejectPromise(new Error('The private parser worker stopped unexpectedly.'))
    }

    const active = worker
    active.postMessage({ type: 'start', options })
    void (async () => {
      try {
        for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
          if (settled) return
          const buffer = await file.slice(offset, offset + CHUNK_BYTES).arrayBuffer()
          if (settled) return
          active.postMessage({ type: 'chunk', buffer }, [buffer])
        }
        if (!settled) active.postMessage({ type: 'end' })
      } catch (err) {
        rejectPromise(err instanceof Error ? err : new Error('Could not read the export file.'))
      }
    })()
  })

  return {
    promise,
    cancel: () => {
      if (settled) return
      if (worker) {
        try { worker.postMessage({ type: 'cancel' }) } catch {}
      }
      rejectPromise(new ExportCancelledError())
    },
  }
}
