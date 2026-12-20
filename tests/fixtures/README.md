# Zendesk export fixtures

Synthetic fixtures used to test the private on-device inspector against documented Zendesk export shapes. They contain no real customer data.

- `zendesk-export.ndjson` — one ticket JSON object per line, including comment attachments and top-level attachments.
- `zendesk-export.json` — a `{ "tickets": [...] }` JSON object export; one ticket omits `comments` to exercise the omitted-comment count.
- `zendesk-envelope.ndjson` — a wrapped `{ "ticket": {...}, "comments": [...] }` line.
- `attachments/` — unpacked synthetic files named `<attachment id>-<filename>` so the inspector associates them by attachment ID rather than filename alone.
- `prior-manifest.json` — a prior SHA-256 manifest: `9001` matches, `9002` differs, and other attachments are missing, unverified, or link-only.

Supported shapes and limits are documented in the project `README.md` under **Check my export privately**. `tests/zendesk-fixtures.test.ts` covers these fixtures, attachment-ID association, duplicate filenames, omitted comments, and incremental chunk parsing.
