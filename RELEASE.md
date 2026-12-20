# Exit Drill release gates

**Verified locally, not published.** The Convex demo-source functions, capture race, artifact acknowledgment, and remote-check state transitions are covered with `convex-test`. The local Node source server and the visitor flow were checked in Chrome. The fixed Playwright offline reader check passed against an edge-case artifact. No public deployment or live Daytona run is recorded yet.

## Before opening the anonymous demo

- [ ] Enforce server limits on reads, writes, new runs, capture jobs, artifacts, and remote checks per caller and deployment. Set a daily spend ceiling and kill switch. Test bursts and rotating run tokens. Expire old runs, artifacts, events, and screenshots.
- [ ] Keep Firecrawl restricted to the fixed public article. Test concurrent checks, cache expiry, and provider failure. The shared cooldown in `convex/source.ts` limits upstream calls, not requests to Convex.
- [ ] Use synthetic files only. Explain browser storage, server retention, and deletion. Keep run tokens, reviewer keys, and API secrets out of logs, analytics, screenshots, and Git.
- [ ] Confirm `DAYTONA_API_KEY` and `DAYTONA_IMAGE` work on the deployment, verify sandbox cleanup after success/failure/timeout, and confirm the remote-check rate limit. Until then the UI must keep saying **Remote check unavailable** and keep the local download usable.

## Build Break submission evidence

Keyed live Firecrawl evidence and live Daytona evidence are pending credentials. No standing authorization to deploy, spend, publish, or submit is recorded here. Obtain approval for the final destination and material before publishing.

- [ ] From a clean checkout run `npm ci`, `npm test`, `npm run build`, and `npm run test:offline`. Record the tested commit, judge-accessible repository, live frontend, and deployment status in `hackathon.md`. Confirm the published build uses the deployed Convex HTTP source URL (`.convex.site`), not localhost.
- [ ] Convex: show two independent visitors with different amounts not affecting each other, cut/reset behavior, stale capture rejection after a mid-capture cut, artifact acknowledgment invalidation on artifact change, and a remote-check result surviving reload. Local fallback does not count.
- [ ] Daytona: record a successful uncached remote check with artifact digest, separate expected values, checks, attempted requests, screenshot, timestamps, and sandbox cleanup. A mock or unavailable result is not live proof.
- [ ] Firecrawl: record a successful uncached deployed request, provider receipt or log, exact article URL, matched excerpt, and UTC check time. A mock or 403 is not live proof.

## Before enterprise use

- [ ] Require verified sign-in. Derive tenant and reviewer from trusted membership on every read and write. Enforce roles, revocation, and distinct verifier/approver accounts. A different browser key does not establish identity.
- [ ] Replace client-declared capture/verification results with server checks of immutable export bytes against a trusted, independently sourced manifest. Bind acknowledgment to tenant, export version, digest, verifier, and revision. Reject missing or changed files and invalidate acknowledgment on replacement.
- [ ] Preserve tamper-evident audit records with provenance, timestamps, and policy version. Verify access controls, retention, deletion, and restore procedures before accepting customer data.
- [ ] Review the private export inspector's format coverage against authorized redacted exports and test with a network recorder before claiming real-world compatibility. Private exports must never be sent to Daytona or Convex.
