# Hackathon log

- **Project:** Exit Drill
- **Event:** Build Break
- **What it does:** Rehearses leaving a help desk: export fictional tickets, cut access to the demo source, capture linked files, download a portable offline reader, and inspect a Zendesk export privately on-device.
- **Live app:** https://exit-drill-three.vercel.app
- **Repo:** https://github.com/sameerbandaru/exit-drill
- **Frontend:** Vercel
- **Convex deployment:** https://exuberant-turtle-107.convex.cloud
- **Components:** none
- **Partner stack:** convex, firecrawl, daytona, sentry
- **Convex features:** schema, tables, indexes, queries, mutations, actions, HTTP actions, file storage, realtime queries
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-15T18:27:22Z
- **Last updated:** 2026-12-20T13:42:52Z

## Partner evidence

- **Convex:** owns per-run demo source state, exports, revocable attachments, capture jobs, artifacts, acknowledgments, remote-check results, and read-only shareable receipts through HTTP actions and tables (`convex/schema.ts`, `convex/demoSource.ts`, `convex/http.ts`); the earlier browser drill subscribes to live updates (`convex/drills.ts`, `src/sync.ts`)
- **Firecrawl:** optional operator-gated internal action checks one fixed Zendesk help page for attachment-link wording through the Firecrawl v2 scrape API; a live keyed check on the dev deployment succeeded at 2026-12-20T08:02:54Z and saved the excerpt, operator mode is disabled afterward, and the live app now surfaces the saved excerpt and timestamp in its “Why links are not backups” source note (`convex/source.ts`, `convex/http.ts`, `src/flow.ts`, `tests/source.test.ts`)
- **Daytona:** optional sandbox action runs the fixed Playwright offline reader check through the `@daytona/sdk` v0 namespace and stores checks, attempted requests, and a screenshot through Convex; live checks passed on the dev deployment through both the HTTP API and browser UI (`convex/remoteCheck.ts`, `convex/offlineCheckScript.ts`, `package.json`)
- **Sentry:** browser SDK captures errors, tracing, logs, Session Replay, and the User Feedback widget; production test error `EXIT-DRILL-2` arrived with a readable source-mapped stack trace and replay, feedback reached Sentry as `EXIT-DRILL-3`, and the Vite build uploads hidden source maps and associates commits with release `exit-drill@1.0.0` (`src/sentry.ts`, `src/main.ts`, `vite.config.ts`, `package.json`)

## Log

### 2026-12-15 - working tree

Added a synthetic agreement and its expected SHA-256 hash to distinguish missing, changed, and intact files, plus a private browser-only comparison for real files that checks exact filenames and byte hashes (`src/archive.ts`, `src/compare.ts`, `src/personal.ts`, `tests/archive.test.ts`, `tests/compare.test.ts`). Convex queries and mutations track drill history with a room/revision index, reject stale revisions, and require a different reviewer key to approve a verified result (`convex/schema.ts`, `convex/drills.ts`, `convex/transitions.ts`, `tests/ledger.test.ts`).

Built the browser drill: the sample starts missing, a changed copy fails the fingerprint check, restoring the original verifies it, and a separate tab approves recovery and downloads a JSON receipt. The private comparison never attaches selected files or names to the shared drill and reports every original missing when **No copies recovered** is checked (`src/main.ts`, `src/sync.ts`, `src/personal.ts`, `scripts/smoke.cjs`, `scripts/compare.cjs`).

Local Convex served two tabs in Chrome for the walkthrough. Seventeen automated tests passed. One Firecrawl request without a key returned HTTP 403; a later keyed attempt reserved a check for the fixed public Zendesk Help page but did not save verified evidence, and a read-only provider activity lookup did not correlate a job. No retry, purchase, or private data transfer followed; the source check is restricted to operators and visitors only view saved evidence (`convex/source.ts`, `tests/source.test.ts`, `README.md`, `RELEASE.md`). The technical work used 16 AI specialists coordinated by an AI lead; these are not human contestants. The sample workflow is not an identity or compliance check.

### 2026-12-20 - 6dba53a

Added the eight-ticket synthetic fixture and answer key: eight readable tickets, seven attachment references, six unique attachments, two same-name agreements with different amounts, and missing, altered, and unverified cases (`src/fixture.ts`, `tests/fixture.test.ts`). Tests cover the baseline and post-capture counts, leaving attachment A behind, and altering a copy of A by one byte.

### 2026-12-20 - a6aaed5

Added a portable single-file HTML reader with offline search, ticket views, text previews, downloads, manifest, digest, and unresolved list (`src/reader.ts`, `scripts/make-reader.ts`, `tests/reader.test.ts`). Added a controlled per-run demo source with token-protected attachment routes, no-store responses, cut/reset behavior, and tests for mid-capture cuts and simultaneous runs (`server/source.ts`, `server/http.ts`, `tests/source-server.test.ts`).

Wired the visitor flow from refund amount and ticket inbox through export, cut access, rehearse, save linked files, second cut, and archive download, with controls to leave A behind or alter a copy of A. Added a browser flow smoke test (`src/flow.ts`, `src/demo-api.ts`, `src/main.ts`, `scripts/flow-smoke.cjs`). The new demo source runs as a standalone Node HTTP server with in-memory runs, separate from the Convex functions in `convex/`.

### 2026-12-20 - 435c5cf

Added a private on-device Zendesk export inspector for NDJSON and documented JSON ticket forms (`src/export-inspector.ts`, `src/private-inspector.ts`, `tests/export-inspector.test.ts`). It associates local attachment files by attachment ID, flags ambiguous filenames instead of joining by name, separates availability from integrity using an optional prior SHA-256 manifest, records malformed/unknown/omitted-comment counts, and builds a rescue list plus downloadable JSON report. The inspector runs in the browser and does not upload data.

Current automated test suite: 49 tests passed (`npm test`).

### 2026-12-20 - working tree

Moved the demo source API into Convex HTTP actions and tables: per-run state and tokens, export/manifest/attachments, cut/reset with revision bumps, deduplicated capture jobs that reject stale results after a mid-capture cut, artifact digest storage, acknowledgment invalidation when the artifact changes, and shared state (`convex/demoSource.ts`, `convex/http.ts`, `convex/schema.ts`, `convex/fixture.ts`, `tests/demo-source.test.ts`). Updated the visitor flow and local fallback server to record capture jobs, save the downloaded artifact, and show remote-check state (`src/demo-api.ts`, `src/flow.ts`, `server/source.ts`, `server/http.ts`, `scripts/flow-smoke.cjs`).

Added an optional Daytona remote check using `@daytona/sdk`: one bounded sandbox job per artifact digest runs the fixed Playwright offline script, returns checks, attempted requests, timestamps, and a screenshot through Convex, and reports "Remote check unavailable" without `DAYTONA_API_KEY` (`convex/remoteCheck.ts`, `convex/offlineCheckScript.ts`, `package.json`). Not live-verified without Daytona credentials.

Hardened the private export inspector with a bounded incremental parser and Web Worker, cancellation, malformed/unknown/omitted-comment counts, wrapped ticket envelopes, and network-sentinel tests (`src/export-inspector.ts`, `src/export-worker.ts`, `src/export-worker-client.ts`, `src/private-inspector.ts`, `tests/export-parser.test.ts`). Added an offline edge-case reader check covering duplicate filenames, altered bytes, missing files, long text, and a non-Latin filename; 62 automated tests, the build, the local flow smoke, and the offline check passed (`scripts/offline-check.ts`, `tests/demo-source.test.ts`).

Deployed the Convex HTTP source to the dev deployment at https://exuberant-turtle-107.convex.cloud and the Vite frontend to Vercel at https://exit-drill-three.vercel.app. Verified the live flow in Chrome through export, cut, rescue, second cut, archive download, and the "Remote check unavailable" fallback; live Convex HTTP endpoints returned runs, exports, and attachments. Configured Daytona with a working project key and switched the action to the v0 namespace used by these keys. Live remote checks passed through the Convex HTTP API and the browser UI, storing checks, attempted requests, timestamps, digest, sandbox ID, and a screenshot in Convex (`convex/remoteCheck.ts`, `convex/offlineCheckScript.ts`, `src/flow.ts`).

Configured Firecrawl on the dev deployment and ran internal `source:inspect` successfully at 2026-12-20T08:02:54Z; the verified excerpt is saved and operator mode is disabled afterward (`convex/source.ts`).

Published the repository at https://github.com/sameerbandaru/exit-drill with the live app and deployment evidence in `hackathon.md`.

Redesigned the interface: editorial paper-and-forest design system, guided start screen with amount selection, four-step rehearsal progress, ticket inbox with status badges, evidence panel with explanations and previews, experiment toggles, collapsible remote-check results with screenshot, and a styled private inspector with back navigation (`src/flow.ts`, `src/flow.css`, `src/private-inspector.ts`, `index.html`). Verified desktop and 390px mobile layouts with no horizontal overflow or console errors, and the live flow smoke passed including the Daytona remote check (`scripts/flow-smoke.cjs`).

### 2026-12-20 - guided rehearsal UX

Reframed the product around a support lead cancelling a fictional Zendesk account and recovering the signed agreement on ticket #4821. The launcher now explains the export → cut → rescue experiment and what it proves. The workspace keeps a persistent scenario strip, narrates each stage with outcomes and next actions, makes the first-cut lesson explicit (the conversation survives while the remote agreement fails), reports live rescue counts, and explains evidence statuses in context. A downloaded archive now produces a final verdict comparing export-only and rescued counts, with readable/matched/unresolved totals, filename, case ID, full SHA-256 digest, conclusion, and synthetic/identity/compliance limitations. The private NDJSON/JSON inspector is more prominent, while operational search, launcher error recovery, busy feedback, and accessible selection states remain intact (`src/flow.ts`, `src/flow.css`).

Verified at 1440×960 and 390×844 with Playwright captures for the launcher, private inspector, inbox, first cut, rescue, and final verdict; all stage-copy/count/digest assertions passed with no horizontal overflow or console errors. `npm test` passed all 62 tests, `npm run build` passed, `scripts/flow-smoke.cjs` passed, and the offline reader passed all 13 checks. One remote-check test hit its five-second timeout during a parallel build/browser run; the unchanged test passed in an isolated rerun. Evidence is under `test-results/narrative/` (ignored).

### 2026-12-20 - evidence and comparison polish

Added an explicit source-state indicator, an original-export-versus-rescued-archive comparison for the selected attachment, and a downloadable remote-verification report with case ID, full digest, sandbox ID, timestamps, checks, screenshot URL, and limits. The private export inspector now has a one-click synthetic sample that demonstrates matched, differs, and missing results without uploading files. Verified the compare panel, verification report, and sample inspector in Chrome; `npm test` passed all 62 tests, `npm run build` passed, and the offline reader passed all 13 checks (`src/flow.ts`, `src/flow.css`, `src/private-inspector.ts`).

### 2026-12-20 - sentry monitoring

Added the Sentry browser SDK with error capture, tracing, logs, and Session Replay, initialized before the app mounts (`src/sentry.ts`, `src/main.ts`). Configured the Vite build to upload hidden source maps and associate them with release `exit-drill@1.0.0` (`vite.config.ts`), set production DSN and auth token on Vercel, and allowed `sentry-trace` and `baggage` headers in the Convex and local source CORS responses (`convex/http.ts`, `server/http.ts`). Confirmed a real local browser error reached Sentry as `EXIT-DRILL-1`, and a production browser error reached Sentry as `EXIT-DRILL-2` with a readable source-mapped stack trace and replay; the temporary error trigger was removed and the live flow smoke passed. Resolved both test issues, enabled the Sentry Feedback widget and verified a submission reached Sentry as `EXIT-DRILL-3`, associated the git commit history with release `exit-drill@1.0.0`, and recorded a production deploy (`src/sentry.ts`, `vite.config.ts`).

### 2026-12-20 - proof surface and demo

Surfaced the saved Firecrawl Zendesk excerpt and verification timestamp in the live app’s “Why links are not backups” note, served from Convex (`convex/http.ts`, `src/flow.ts`, `src/demo-api.ts`). Added read-only shareable verification receipts: passing or failing remote checks create a receipt ID, expose JSON at `/api/receipts/<id>` and a public HTML receipt at `/receipt/<id>` with case ID, digest, sandbox, timestamps, checks, and screenshot, and the remote-check panel offers receipt link, copy-link, and copy-proof-summary actions (`convex/schema.ts`, `convex/demoSource.ts`, `convex/http.ts`, `src/flow.ts`, `tests/demo-source.test.ts`).

Recorded and committed a narrated walkthrough at `docs/demo.mp4` with Deepgram Aura-2 TTS narration (`scripts/demo-video.cjs`, `scripts/demo-audio.cjs`, transcript in `docs/demo-script.md`). Added synthetic Zendesk NDJSON/JSON/envelope fixtures with attachments and a prior manifest under `tests/fixtures/` plus fixture tests (`tests/zendesk-fixtures.test.ts`), and committed a narrative browser check (`scripts/narrative-check.cjs`, `npm run test:narrative`). Verified live: source note shows the saved Firecrawl excerpt, narrative check passed including shareable receipt page and mobile layout, `npm test` passed 67 tests, and `npm run build` passed. No fifth partner was added because none of the remaining partners fit the workflow without artificial integration or missing credentials.
