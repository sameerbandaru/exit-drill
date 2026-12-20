# Exit Drill

The export says 8,000 tickets saved. A customer disputes a refund. Can you still open the agreement on ticket #4821 after losing access to the help desk?

Exit Drill tests **one synthetic attachment**. It never connects to a customer account or switches anything off.

## Run locally

Use Node.js 24 and npm. From a fresh checkout, leave `VITE_CONVEX_URL` unset in both your shell and local env files. No API keys are needed.

```sh
npm ci
npm test
npm run build
npm run dev -- --host 127.0.0.1 --port 8462
```

Open [127.0.0.1:8462](http://127.0.0.1:8462/). Look for **Local tabs only**. Keep both tabs in the same browser profile and on the same origin.

## One-minute walkthrough

1. **0:00** Choose **Simulate disconnect**. The ticket still has a link, but the archive has no agreement.
2. **0:15** Choose **Restore sample & retest**. The browser compares the restored bytes with the original SHA-256 fingerprint. **Read sample** shows what matched.
3. **0:30** Choose **Open reviewer tab**, then **Approve recovery** in that tab. Return to the first tab to see the decision.
4. **0:45** Open **Drill history** and **Download receipt**. The JSON records the expected fingerprint, state, revision and up to 50 recent events.

To see a mismatch, save the sample, change a word, start a new drill, simulate disconnect and choose **Check local file**. Use synthetic files only, up to 1 MB. File contents stay in the browser.

A match does not verify signatures or any other ticket. Approval requires a different tab key, not a verified person. Anyone with the room link can participate. The receipt records a browser-reported result, not an independent audit.

## Optional: real Convex sync

**Use an isolated environment only.** The local anonymous Convex backend binds to all network interfaces. Restrict inbound access before starting it. Vite's loopback setting does not protect Convex.

In a separate PowerShell terminal at the project root:

```powershell
$env:CONVEX_AGENT_MODE = 'anonymous'
npx convex dev
```

Keep that process running. In `.env.local`, set `VITE_CONVEX_URL` to the local deployment URL printed by the CLI, not the dashboard or site URL. Preserve other CLI-generated entries. Restart Vite and look for **Convex sync**. Repeat the walkthrough to exercise server-backed history and approval. To return to local tabs, unset the URL and restart Vite. Rebuild if serving compiled assets.

## Optional: check the public source

The source tests mock Firecrawl. Neither the walkthrough nor a passing test proves a live scrape succeeded.

The read-only **View Firecrawl evidence** button never spends credits. It shows only a saved timestamp and verified excerpt from the fixed Zendesk article, if one exists. The first keyed attempt was inconclusive; no excerpt was saved.

An authorized operator can set server-side `FIRECRAWL_API_KEY` and temporarily set `FIRECRAWL_OPERATOR_ENABLED=1` for an approved check, then use the authenticated Convex dashboard or CLI to run internal `source:inspect`. Do not enable this in a public demo. Never expose the key to Vite or use it as a command argument. The action accepts no URL or file input and only targets the fixed public article. It reuses successful results for 24 hours and reserves a 15-minute cooldown after an attempt.

## Optional browser smoke test

With Vite running at the URL above, Google Chrome installed and Playwright available to Node, run `node scripts/smoke.cjs`. Playwright is separate from the app dependencies. For an external installation, set `NODE_PATH` to its containing `node_modules` directory first.

See [release gates](RELEASE.md) before considering public access.
## Compare real files privately

Use **Compare your files** to compare up to 100 original files with up to 100 copies, 50 MB combined. This tool is separate from the synthetic drill. It checks exact filenames and SHA-256 hashes in the browser. No uploaded data or filenames are added to the shared sample. A renamed file appears as missing plus extra. Close the comparison to clear its results. A saved JSON report contains filenames and hashes, so keep it private.

With Playwright and Chrome available as above, run `node scripts/compare.cjs` for the real-file browser check.
If no copies survived, select the originals and check **No copies recovered**. This clears any previously selected copies. Selecting copies again unchecks it. Every original with no corresponding copy appears as missing.

### Local network note

For the verified Windows preview, the Convex CLI first generated a local anonymous deployment. The CLI and its backend were then stopped. The matching local backend executable was restarted with its original project database, storage, credentials and port arguments plus `--interface 127.0.0.1`. Both backend ports (3210 and 3211) and Vite (8462) were verified as loopback only. This manual process is not persistent across reboot. The default CLI may bind all interfaces on restart. Use an isolated environment for it. Never publish the generated local credentials or copy the backend command line into logs.
