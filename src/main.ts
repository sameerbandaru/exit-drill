import './flow.css'
import { mountFlow } from './flow'
import { initSentry } from './sentry'

initSentry()

const app = document.querySelector<HTMLElement>('#app')!
const apiBase = ((import.meta.env.VITE_SOURCE_URL || import.meta.env.VITE_CONVEX_SITE_URL) as string | undefined)?.trim() || 'http://127.0.0.1:8470'
mountFlow(app, apiBase)
