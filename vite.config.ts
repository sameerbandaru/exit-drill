import { defineConfig, loadEnv } from 'vite'
import { sentryVitePlugin } from '@sentry/bundler-plugins/vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const authToken = process.env.SENTRY_AUTH_TOKEN || env.SENTRY_AUTH_TOKEN
  return {
    plugins: [
      ...(authToken
        ? [sentryVitePlugin({
            org: env.SENTRY_ORG || 'sk-ux',
            project: env.SENTRY_PROJECT || 'exit-drill',
            authToken,
            telemetry: false,
            release: { name: 'exit-drill@1.0.0', inject: false, setCommits: { auto: true } },
          })]
        : []),
    ],
  }
})
