import * as Sentry from '@sentry/browser'

const dsn = (import.meta.env.VITE_SENTRY_DSN as string | undefined)?.trim()

export const sentryEnabled = Boolean(dsn)

export function initSentry(): void {
  if (!dsn) return
  Sentry.init({
    dsn,
    release: 'exit-drill@1.0.0',
    environment: import.meta.env.PROD ? 'production' : 'development',
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({ maskAllText: true, blockAllMedia: true }),
      Sentry.feedbackIntegration({ colorScheme: 'system' }),
    ],
    tracesSampleRate: import.meta.env.PROD ? 0.1 : 1.0,
    tracePropagationTargets: ['localhost', /^https:\/\/exuberant-turtle-107\.convex\.site/],
    replaysSessionSampleRate: 0.1,
    replaysOnErrorSampleRate: 1.0,
  })
}

export function captureError(error: unknown, context?: Record<string, unknown>): void {
  if (!sentryEnabled) return
  Sentry.captureException(error, context ? { extra: context } : undefined)
}

export function logInfo(message: string, attributes?: Record<string, string | number | boolean>): void {
  if (!sentryEnabled) return
  Sentry.logger.info(message, attributes)
}
