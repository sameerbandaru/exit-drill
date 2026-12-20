# Exit Drill demo narration

Video: `docs/demo.mp4` (49.9 seconds, H.264 + AAC).

Narration was generated with Deepgram Aura-2 TTS using model `aura-2-thalia-en`. The API key is supplied through the `DEEPGRAM_API_KEY` environment variable and is not stored in the repository.

| Start | Narration |
| --- | --- |
| 0.45s | Exit Drill rehearses leaving your help desk. Can you still open a refund agreement after it is gone? |
| 8.15s | Pick a refund amount to open a fictional support inbox. |
| 11.51s | The refund agreement is only a remote link. |
| 14.80s | Export saves text. The agreement stays a link. |
| 18.83s | Cut access. Conversation survived. Link failed. |
| 23.20s | Rehearse again with a fresh run, then save linked files while access still exists. |
| 29.71s | Four of six unique files now match. The rescued copy opens. |
| 34.54s | Cut again. Rescued copies survived. |
| 38.24s | Download the archive. A ticket export alone was not enough. |
| 43.27s | Check your own export privately. |
| 45.62s | Try a sample export. Matched, differs, missing. |

## Regenerate

```sh
# Record the walkthrough and write test-results/demo-timeline.json
APP_URL=https://exit-drill-three.vercel.app/ node scripts/demo-video.cjs

# Generate Deepgram narration segments and mux them into docs/demo.mp4
DEEPGRAM_API_KEY=... node scripts/demo-audio.cjs
```
