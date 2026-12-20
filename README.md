# Exit Drill

**Live app:** https://exit-drill-three.vercel.app
**Convex deployment:** https://exuberant-turtle-107.convex.cloud
**Demo video with narration:** [Watch the walkthrough](docs/demo.mp4) · [transcript](docs/demo-script.md)

Exit Drill lets you rehearse leaving your help desk. Choose a refund amount, export fictional tickets, cut access to the demo source, capture linked files, and download a portable single-file reader that opens offline. You can also inspect a supported Zendesk export privately on your device.

The Week 1 flow uses **Convex** for per-run demo source state, capture jobs, artifact storage, and remote-check results. A small Node server in `server/` mirrors the same HTTP API for local development without a Convex deployment.

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm test
npm run build
npm run test:offline
```

### Option A: Convex-backed source (primary path)

1. Start a Convex deployment in another terminal (`npx convex dev`).
2. Set `VITE_SOURCE_URL` to the deployment's `.convex.site` URL (HTTP actions live there, not `.convex.cloud`).
3. Start Vite:

```sh
npm run dev -- --host 127.0.0.1 --port 8462
```

The Convex HTTP routes under `/api/` implement run creation, export, manifest, attachments, cut/reset, capture jobs, artifact storage, acknowledgment, and remote check. Demo state survives restarts in Convex; tokens stay server-side.

### Option B: local Node source server (fallback)

```sh
npm run source
npm run dev -- --host 127.0.0.1 --port 8462
```

`npm run source` listens on `127.0.0.1:8470` by default. `VITE_SOURCE_URL` defaults to that URL. The local server keeps runs in memory; restarting it clears them. The remote Daytona check is only available on the Convex deployment.

## The Week 1 walkthrough

1. Pick a refund amount. A fictional inbox opens with eight tickets (`#4821`–`#4828`), including two different agreements with the same filename.
2. **Export tickets** saves ticket text and remote references only.
3. **Cut access** makes fresh attachment requests fail (`410`) while the export stays readable.
4. **Rehearse again** creates a new run with separate credentials; old links stay dead.
5. **Save linked files** fetches files while the source is active, compares them with the manifest, and records a capture job. A cut during capture marks the job stale and leaves unfinished files unresolved.
6. **Cut access** again and **Download archive** to get a single self-contained HTML reader. It contains no remote assets, scripts, fonts, or runtime requests; the archive embeds the case ID and digest.
7. Optionally click **Run fresh browser offline check**. With Convex + Daytona configured, a sandbox runs a fixed Playwright test against the exact stored artifact, returns checks, attempted requests, timestamps, and a screenshot through Convex. A passing or failing check creates a read-only shareable receipt at `/receipt/<id>` plus a downloadable verification report and copyable proof summary. Without `DAYTONA_API_KEY` the app shows **Remote check unavailable** and the local download still works. Results from an earlier revision/artifact are labeled historical.
8. Use **Leave this file behind** or **Alter a copy of A by one byte** to see the analysis respond to real changes.

The remote check is labeled **Fresh browser offline** because it uses Playwright browser-context offline emulation, not sandbox-wide network isolation.

## Optional: Daytona remote check

Set these Convex environment variables:

- `DAYTONA_API_KEY` — Daytona project API key
- `DAYTONA_IMAGE` — optional image with Node + Playwright/Chromium available (for example a Playwright image); if unset, Daytona's default image is tried

The action uploads the stored artifact, separately supplied expected values, and the fixed check script from `convex/offlineCheckScript.ts` into a sandbox, runs it, stores the screenshot in Convex file storage, and deletes the sandbox. It uses the `@daytona/sdk` v0 namespace because project API keys in this account authenticate there. It is one bounded job per run/artifact digest; retries deduplicate passed/failed/running results, and stale completions are rejected. A live remote check passed on the dev deployment through both the API and browser UI.

Reproduce the same fixed check locally (builds an edge-case fixture with duplicate filenames, altered bytes, a missing file, long text, and a non-Latin filename):

```sh
npm run test:offline
```

## Optional: Firecrawl source note

`convex/source.ts` keeps an operator-gated internal action that checks one fixed public Zendesk Help article through Firecrawl for wording about ticket exports containing attachment links. It is disabled unless `FIRECRAWL_OPERATOR_ENABLED=1` and `FIRECRAWL_API_KEY` are set on the deployment. Visitors can only read saved evidence. A live keyed check on the dev deployment succeeded at 2026-12-20T08:02:54Z and saved the verified excerpt; operator mode was disabled afterward. Tests mock the provider.

## Check my export privately

**Check my export privately** parses a Zendesk export in a browser worker in bounded chunks, with cancellation:

- Supported input: NDJSON (one ticket object per line), a JSON ticket array, or a JSON object with a `tickets` array. Wrapped ticket envelopes with `comments` attachments are also handled.
- Limits: export up to 50 MB; optional local attachment files up to 100 files and 50 MB combined.
- Association: by attachment ID (or an explicit manifest mapping in `inspectExport`), never by filename alone; duplicate filenames are flagged ambiguous.
- Integrity vs availability: a prior SHA-256 manifest separates matched/differs from missing/link-only; without a prior fingerprint a new digest is only a baseline for later.
- Unsupported records, malformed lines, and omitted comments are counted and shown. Malformed or empty input is reported as an error, never as zero missing files.
- Nothing is uploaded. The downloadable JSON report contains filenames and hashes, so keep it private.
- Synthetic Zendesk fixture shapes and expected outcomes live in `tests/fixtures/`.

## Monitoring

`src/sentry.ts` initializes Sentry when `VITE_SENTRY_DSN` is set, capturing browser errors, tracing, logs, Session Replay, and the User Feedback widget. Production builds upload hidden source maps for release `exit-drill@1.0.0` and associate commits when `SENTRY_AUTH_TOKEN` is set (`SENTRY_ORG=sk-ux`, `SENTRY_PROJECT=exit-drill` defaults in `vite.config.ts`). Convex HTTP CORS allows the `sentry-trace` and `baggage` headers used for trace propagation.

## Tests and scripts

- `npm test` — Vitest unit and Convex-function tests (including `convex-test` HTTP routes)
- `npm run build` — TypeScript check + Vite production build
- `npm run test:offline` — builds an edge-case reader and runs the fixed Playwright offline check in Chrome
- `npm run test:narrative` — browser check for the guided rehearsal copy, source note, rescue comparison, final verdict, shareable receipt, private sample, and mobile layout (set `APP_URL` to test the live app)
- `node scripts/demo-video.cjs` and `DEEPGRAM_API_KEY=... node scripts/demo-audio.cjs` — re-record the walkthrough and generate Deepgram Aura-2 narration into `docs/demo.mp4`
- `npm run reader` — generates a demo reader artifact in `artifacts/`
- `node scripts/flow-smoke.cjs` — browser walkthrough against a running app and source server

See [release gates](RELEASE.md) before public access. The sample workflow is not an identity or compliance check; a different browser key is not a verified person.
