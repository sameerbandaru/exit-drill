# Exit Drill release gates

**Verified locally, not published.** Convex ran locally; Chrome checks and 27 automated tests passed. The shared drill uses synthetic files only. The separate Compare your files utility checks local files in the browser, not in the shared ledger. It does not establish which file is original. A different browser key is not proof of a second person. A recorded state is not proof that an export was inspected.

## Before opening the anonymous demo

- [ ] Enforce server limits on reads, writes, new rooms and source actions per caller and deployment. Set a daily spend ceiling and kill switch. Test bursts and rotating room keys. Reading 50 events limits the response, not storage. Expire old rooms and cap events per room.
- [ ] Keep Firecrawl restricted to the fixed public article. Test concurrent checks, cache expiry and provider failure. The shared cooldown in convex/source.ts limits upstream calls, not requests to Convex.
- [ ] Use synthetic files only. Explain browser storage, server retention and deletion. Keep room links, reviewer keys and API secrets out of logs, analytics, screenshots and Git. Verify a clean browser can join without exposing the original reviewer key.

## Build Break submission evidence

Keyed live Firecrawl evidence is pending credentials. No standing authorization to deploy, spend, publish, or submit is recorded here. Obtain approval for the final destination and material before publishing.

- [ ] From a clean checkout run npm ci, npm test and npm run build. Record the tested commit, judge-accessible repository, live frontend and deployment status in hackathon.md. Confirm the published build uses the deployed Convex backend, not localhost.
- [ ] Convex: show two independent browsers observing one revision, rejection of a stale write and same-key approval, then successful second-key approval that survives reload. Capture redacted server events. Local fallback does not count.
- [ ] Firecrawl: record a successful uncached deployed request, provider receipt or log, exact article URL, matched excerpt and UTC check time. Show a cached repeat separately. A mock or 403 is not live proof. The article explains links, not the integrity of any agreement.

## Before enterprise use

- [ ] Require verified sign-in. Derive tenant and reviewer from trusted membership on every read and write. Enforce roles, revocation and distinct verifier and approver accounts. Test cross-tenant denial even with a valid room link.
- [ ] Replace client-declared verification in convex/drills.ts with server checks of immutable export bytes against a trusted, independently sourced manifest. Bind approval to tenant, export version, digest, verifier and revision. Reject missing or changed files and invalidate approval on replacement.
- [ ] Preserve tamper-evident audit records with provenance, timestamps and policy version. Verify access controls, retention, deletion and restore procedures before accepting customer data.

