# Hackathon log

- **Project:** Exit Drill
- **Event:** Build Break
- **What it does:** Checks whether a sample support ticket export includes an intact refund agreement before a second browser tab approves recovery, and compares real files privately on-device.
- **Live app:** not deployed
- **Repo:** none
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** none
- **Partner stack:** convex, firecrawl
- **Convex features:** schema, tables, indexes, queries, mutations, actions, realtime queries
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-15T18:27:22Z
- **Last updated:** 2026-12-15T19:19:19Z

## Partner evidence

- **Convex:** records drill events by hashed room and reviewer key with a room/revision index, and the browser subscribes to live updates (`convex/schema.ts`, `convex/drills.ts`, `src/sync.ts`)
- **Firecrawl:** optional operator-gated internal action checks one fixed Zendesk help page for attachment-link wording through the Firecrawl v2 scrape API; disabled by default, tests mock the provider and no live success is saved (`convex/source.ts`, `tests/source.test.ts`)

## Log

### 2026-12-15 - working tree

Added a synthetic agreement and its expected SHA-256 hash to distinguish missing, changed, and intact files, plus a private browser-only comparison for real files that checks exact filenames and byte hashes (`src/archive.ts`, `src/compare.ts`, `src/personal.ts`, `tests/archive.test.ts`, `tests/compare.test.ts`). Convex queries and mutations track drill history with a room/revision index, reject stale revisions, and require a different reviewer key to approve a verified result (`convex/schema.ts`, `convex/drills.ts`, `convex/transitions.ts`, `tests/ledger.test.ts`).

Built the browser drill: the sample starts missing, a changed copy fails the fingerprint check, restoring the original verifies it, and a separate tab approves recovery and downloads a JSON receipt. The private comparison never attaches selected files or names to the shared drill and reports every original missing when **No copies recovered** is checked (`src/main.ts`, `src/sync.ts`, `src/personal.ts`, `scripts/smoke.cjs`, `scripts/compare.cjs`).

Local Convex served two tabs in Chrome for the walkthrough. Thirty-three automated tests passed. One Firecrawl request without a key returned HTTP 403; a later keyed attempt reserved a check for the fixed public Zendesk Help page but did not save verified evidence, and a read-only provider activity lookup did not correlate a job. No retry, purchase, or private data transfer followed; the source check is restricted to operators and visitors only view saved evidence (`convex/source.ts`, `tests/source.test.ts`, `README.md`, `RELEASE.md`). The technical work used 16 AI specialists coordinated by an AI lead; these are not human contestants. The sample workflow is not an identity or compliance check.
