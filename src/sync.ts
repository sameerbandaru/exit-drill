/// <reference types="vite/client" />
import { ConvexClient } from 'convex/browser'
import { makeFunctionReference } from 'convex/server'

import { transitionError, type State } from '../convex/transitions'
export type { State }
export type Snapshot = {
  revision: number
  state: State
  canApprove: boolean
  events: { at: number; state: string }[]
}
type Evidence = { url: string; quote: string; at: number }

const endpoint = import.meta.env.VITE_CONVEX_URL?.trim()
const client = endpoint ? new ConvexClient(endpoint) : null
export const live = client !== null

function secret(candidate: string | null): string {
  if (candidate && /^[0-9a-f]{64}$/.test(candidate)) return candidate
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),
    byte => byte.toString(16).padStart(2, '0')).join('')
}

const room = secret(location.hash.slice(1))
const actorKey = 'exit-drill:actor'
const saved = sessionStorage.getItem(actorKey)
const actor = secret(saved === room ? null : saved)
sessionStorage.setItem(actorKey, actor)
const credentials = { room, actor }
const link = new URL(location.href)
link.hash = room
history.replaceState(history.state, '', link)
export function invite(): string { return link.href }

// Local mode is a same-origin demonstration, not an identity check.
// Never copy the session's actor secret to shared storage.
type LocalRecord = Omit<Snapshot, 'canApprove'> & { author: string }
const storageKey = 'exit-drill:local:' + room
const author = live ? '' : awaitAuthor()
function awaitAuthor() {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(room + ':' + actor))
    .then(bytes => Array.from(new Uint8Array(bytes)).join('.'))
}
const listeners = new Set<() => void>()

function readLocal(): LocalRecord {
  const raw = localStorage.getItem(storageKey)
  return raw === null ? { revision: 0, state: 'ready', events: [], author: '' } : JSON.parse(raw)
}

export function subscribe(next: (snapshot: Snapshot) => void, fail: () => void): () => void {
  if (client) {
    const read = makeFunctionReference<'query', typeof credentials, Snapshot>('drills:read')
    return client.onUpdate(read, credentials, next, fail)
  }
  const refresh = () => {
    Promise.resolve(author).then(id => {
      if (!listeners.has(refresh)) return
      const { author: last, ...snapshot } = readLocal()
      next({ ...snapshot, canApprove: snapshot.state === 'verified' && last !== id })
    }).catch(fail)
  }
  const changed = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) refresh()
  }
  listeners.add(refresh)
  window.addEventListener('storage', changed)
  refresh()
  return () => {
    listeners.delete(refresh)
    window.removeEventListener('storage', changed)
  }
}

export async function write(state: State, expectedRevision: number): Promise<void> {
  if (client) {
    const args = { ...credentials, state, expectedRevision }
    await client.mutation(makeFunctionReference<'mutation', typeof args>('drills:write'), args)
    return
  }
  const id = await author
  await navigator.locks.request(storageKey, () => {
    const head = readLocal()
    if (head.revision !== expectedRevision) throw new Error('Drill changed. Review the latest result.')
    const error = transitionError(head.state, state, head.author === id)
    if (error) throw new Error(error)
    const record: LocalRecord = {
      revision: head.revision + 1, state, author: id,
      events: [...head.events.slice(-49), { state, at: Date.now() }],
    }
    localStorage.setItem(storageKey, JSON.stringify(record))
    listeners.forEach(refresh => refresh())
  })
}

export async function readEvidence(): Promise<Evidence | null> {
  if (!client) throw new Error('Source inspection requires a Convex connection.')
  return client.query(makeFunctionReference<'query', {}, Evidence | null>('source:read'), {})
}
