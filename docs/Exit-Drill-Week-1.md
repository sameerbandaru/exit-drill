# Exit Drill • Week 1 build brief

**Can you still settle a refund dispute after your help desk is gone?**

Build a working exit rehearsal for a support lead about to cancel Zendesk. Let a visitor alter the source, make a backup, switch the source off and examine what survives. Give them the exact archive that passed or failed. Let them repeat the exercise on their own export privately.

This is a product specification based on the builder's project description. All behaviors and release checks below are targets. Confirm the actual repository, inputs and deployed behavior before making claims.

## The first minute

| Moment | Visitor action | Observable result |
| --- | --- | --- |
| 0–8 s | Open the live URL. Pick a refund amount or keep the randomized one. | A fictional support inbox is already open at #4821. Only the signed-off agreement contains the exact amount. A second ticket has a file with the same name and a different amount. |
| 8–16 s | Select **Export tickets**. | Two independently inspectable facts appear. The ticket text is saved. The agreement is a remote reference. Opening the link works while the demo source is online. |
| 16–25 s | Select **Cut access**. | The demo source actually stops serving that run's files. The ticket stays readable. The link fails. The customer asks “What refund did you agree to?” Show the failure at the attachment. |
| 25–40 s | Select **Rehearse again**. A fresh rehearsal starts from the same fixture with access restored. Choose **Save linked files**. | The app retrieves the bytes while it has access, compares against a pre-existing demo manifest, and packages the records and files. One deliberately unavailable file elsewhere remains unresolved. |
| 40–50 s | Cut access again. | The original export and rescued copy sit side by side. Select the same attachment in both. One fails. The other opens the exact agreement. |
| 50–60 s | Download the archive and open it offline. | Search #4821. Read the amount. Search the second ticket and see a different amount under the same filename. A clean-browser check can run in parallel. |

Timing is a usability target. Never put an artificial countdown or progress animation in the way. Make “Rehearse again” explicitly a demo reset. Real cancellation may be irreversible. Never imply recovery from a dead link alone.

## Design the product around the ticket

Open on a working, fictional support inbox. Use a compact left column for searchable tickets, a wide paper-colored conversation pane, and a narrow evidence panel with the file, source and local-copy status. The source switch remains in the same position throughout. Put **Check my export privately** beside the demo entry, visible without scrolling.

During the cut, fade only content that depended on the disconnected source. Keep ticket text and local files steady. A single line connects each selected reference to its remote or packaged file. Selecting a failure reveals its ticket, why it failed, and what can still be done. Preserve selection across the original and rescued views. Offer a keyboard-accessible stacked comparison on narrow screens. Pair color with words and icons. Respect reduced motion.

Use plain copy. “You saved the conversation. The agreement still lives in the old help desk.” After rescue use “Open the copy with Wi-Fi off.” Show a persistent **Synthetic workspace** label. Keep the technical run log, hashes, second-tab review and JSON receipt under **Inspect run**.

## A small dataset with a precise answer key

Generate these synthetic records per run. Compute the UI from actual inspection. Keep the expected answers in tests separate from the implementation. Use an integer amount in cents, safe preset bounds, and a run-specific reference printed inside the plain-text file. Do not solicit personal information or secrets.

| Ticket | Input | First offline pass | After capture |
| --- | --- | --- | --- |
| #4821 | Remote agreement A, amount chosen by visitor | Link only | Matches A |
| #4822 | Different remote agreement B, same filename as A | Link only | Matches B |
| #4823 | Local copy of invoice C, baseline supplied | Matches C | Matches C |
| #4824 | Local file D with one byte altered, correct source available | Differs | Matches D after explicit replacement in the new copy |
| #4825 | File E absent locally and unavailable at source | Missing | Missing |
| #4826 | Local file F with no historical fingerprint | Present, unverified | Present, unverified |
| #4827 | Second reference to A | Link only | Matches A |
| #4828 | Conversation with no attachment | Text readable | Text readable |

Expected totals with all optional repairs accepted, including D, are eight readable tickets, seven attachment references, six unique attachments, one of six unique files matching a baseline before capture, and four of six after. E remains missing and F remains unverified. A contributes once to the file count and affects two tickets. Link-only describes the reference in the export. Report separately whether opening it succeeded. Extra files are listed outside the denominator. Never treat unreadable input as zero missing files.

**Let the visitor break the fix.** Offer “Leave this file behind” before rebuilding. Excluding A must immediately affect both #4821 and #4827 while B stays correct. A second control alters a copy of A by one byte and reruns the check. Preserve the original. These two experiments distinguish real analysis from a scripted reveal.

## Implementation order and completion checks

### 1. Make the artifact work first

Start with the baseline fixture, recovery output and automated browser test. Generate a single portable HTML reader with embedded local assets for the bounded sample. Include search, ticket details, attachment previews for plain text, downloads for other supported types, a file manifest and a clear list of unresolved items. No remote assets, fonts, scripts, runtime requests, account, build step or local server. Include the case ID and artifact digest in the external result so users can tell which download was tested. Never embed the chosen value in app chrome, ticket text, filenames or a fallback answer.

Open the file directly in a fresh offline browser profile. Make the test use the visible search box and open the attachment. Compare bytes and the displayed amount with the source fixture. Try the two same-name files. Delete A from a test copy, regenerate the package and require that the test fail. Capture actual screenshots of both outcomes. Never render imported ticket HTML as active content. Escape embedded data, restrict previews to safe types and treat filenames as untrusted text.

### 2. Replace the status toggle with a real controlled source

Create a per-run mock help desk with a revocable attachment endpoint and no-store responses. The demo source owns the bytes and baseline. Only deliver the ordinary ticket export and references to the export reader. The recovery path must explicitly fetch files while the source is available. A previously opened remote preview must be cleared on disconnect. Verify an actual failed fresh request after the cut and an unchanged original export. A reset creates a new run with the same fixture parameters and separate credentials. An old link stays dead.

Use Convex to own the demo source state, capture jobs, snapshot revisions, result events and optional shared observer view. Keep secrets server-side. Carry run ID, revision and artifact digest through every asynchronous result. Reject stale completions and deduplicate retries. Challenge the race where access is revoked mid-capture. Leave unfinished files marked unresolved. Retain the existing review mechanism as an optional acknowledgment of a specific revision. Invalidate it when the artifact changes. A different key does not establish identity.

### 3. Give a second machine the exact download

Use Daytona to run a fixed Playwright test against the same synthetic artifact the visitor downloads. Supply expected values separately to the test process. Check the digest on arrival. Open the artifact in a clean browser context with offline mode enabled before navigation, block service workers and record attempted external requests. Search for both tickets, open the files and compare their contents. Return the actual screenshot, timestamps, check results, and digest through Convex. Make the check inspectable and reproducible with a documented local command.

Label the test “Fresh browser offline” when using browser emulation. Only claim sandbox-wide network isolation when the account supports it and a control test confirms it. Use one bounded job per run with rate limits, cleanup and timeout. An unavailable runner must say “Remote check unavailable” and keep the local download usable. A previous result may be viewed only as a labeled historical run. Never send private exports to this runner. Only process server-generated demo artifacts.

### 4. Give a real support lead a useful tool

Keep the private comparison tool. Add an on-device Zendesk ticket export inspector for documented NDJSON and only the specific JSON forms covered by fixtures. Accept an optional local attachment folder and optional prior manifest. Start with unpacked files. Document the supported shapes and browser limits. Test an authorized redacted export before claiming real-world compatibility. Publish synthetic fixtures and the exact format coverage.

Parse incrementally in a worker with cancellation, bounded resource use, malformed-line counts and understandable errors. Associate references by account and attachment ID when available, then by explicit manifest mapping. Flag ambiguous names. Never silently join by filename alone. Separate availability from integrity. Without a trusted prior fingerprint, a newly computed digest creates a baseline for later comparisons. It cannot establish the historical original. Distinguish omitted comments, unknown records and unsupported input from successfully checked records.

Offer a prioritized rescue list grouped by affected ticket, manual import of recovered copies, rerun, portable reader and local JSON report. Never fetch arbitrary URLs found in a private export. Keep private data, names, URLs, fingerprints and contents out of Convex, analytics, crash reports and AI services. Test with a network recorder and unique sentinel strings. Make the private route work with the network disabled after loading. Explicitly warn that a downloaded archive contains readable customer data.

### 5. Add integrations only where a real task benefits

Convex and Daytona form the proposed primary path. Keep the existing Firecrawl documentation lookup in a source note if useful. A stronger optional integration is a fictional store's public returns policy linked from #4821. Capture the permitted page with Firecrawl while available, store a timestamped snapshot with attribution and let the reader open it offline. Demonstrate the difference between the current policy and the captured version. Never claim the snapshot establishes historical terms before its capture. Only list integrations that ran successfully and have inspectable evidence.

Use high-throughput inference during development to generate messy fixture variants, review the parser against the format contract and find failure cases. A customer-facing model is optional. If used, restrict it to proposing questions about synthetic tickets, with cited evidence and an explicit “cannot determine” outcome. All pass/fail decisions and counts come from deterministic checks.

## Launch review

- [ ] A stranger on the production URL completes the two passes without signing in, reading documentation, opening a reviewer tab or receiving spoken instructions.
- [ ] Two simultaneous visitors choose different amounts. Neither run affects the other. Refresh, reconnect, double clicks, stale results and mid-capture revocation are covered.
- [ ] The actual downloadable reader opens from disk with Wi-Fi off in two fresh desktop browsers. Search, duplicate names, altered bytes, missing files, unsupported input, long text and non-Latin filenames are tested.
- [ ] Re-run existing tests and add fixtures for all rows above. Verify no private identifiers leave the browser. Record actual results, failures and supported limits.
- [ ] Test the public URL from a signed-out phone and desktop. Measure time to first interaction, first failed file, completed reader and remote result. Keep local interactions usable during a cold start.
- [ ] Publish an accurate root hackathon.md and README with a short uncut demo, live URL, public repository, setup steps, fixtures, partner implementation paths, reproducible test command and limitations. Keep secrets and real customer records out of the repo.
- [ ] Confirm the app meets the event start-date rule. Preserve a reproducible Week 1 version. Verify the submitted URL and repository from a fresh session.

## Submission copy to use once verified

**Exit Drill lets you rehearse leaving your help desk.** Choose a refund amount, export the tickets and switch off a fictional support system. Watch the conversation survive while the agreement disappears. Run it again with the linked files saved, then open the recovered agreement with Wi-Fi off. You can also inspect a supported Zendesk export privately in your browser.

## References for the builder

- [Build Break rules and submission requirements](https://buildbreak.sh/)
- [Zendesk full JSON exports and NDJSON](https://support.zendesk.com/hc/en-us/articles/4408886165402-Exporting-ticket-user-or-organization-data-from-your-account)
- [Zendesk attachment retrieval](https://support.zendesk.com/hc/en-us/articles/4408821088282-How-can-I-download-all-attachments-in-a-ticket)
- [Zendesk attachment fields](https://developer.zendesk.com/api-reference/ticketing/tickets/ticket-attachments/)
- [Playwright browser offline mode](https://playwright.dev/docs/api/class-browsercontext#browser-context-set-offline)
- [Daytona network policy and account limits](https://www.daytona.io/docs/en/network-limits/)
