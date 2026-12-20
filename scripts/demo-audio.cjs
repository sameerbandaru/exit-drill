// Generates narration with Deepgram Aura TTS and muxes it onto docs/demo.mp4.
// Usage: DEEPGRAM_API_KEY=... node scripts/demo-audio.cjs
// Reads scene timestamps from test-results/demo-timeline.json.
const { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, renameSync } = require('node:fs')
const { spawnSync } = require('node:child_process')
const { join } = require('node:path')

const KEY = process.env.DEEPGRAM_API_KEY
if (!KEY) { console.error('DEEPGRAM_API_KEY is required'); process.exit(1) }
const timelineFile = join('test-results', 'demo-timeline.json')
if (!existsSync(timelineFile)) { console.error('Run scripts/demo-video.cjs first'); process.exit(1) }
const { duration, timeline } = JSON.parse(readFileSync(timelineFile, 'utf8'))
const audioDir = join('test-results', 'demo-audio')
mkdirSync(audioDir, { recursive: true })

const MODEL = process.env.DEEPGRAM_TTS_MODEL || 'aura-2-thalia-en'
const segments = [
  { key: 'intro', start: 0.45, text: 'Exit Drill rehearses leaving your help desk. Can you still open a refund agreement after it is gone?' },
  { key: 'inbox', offset: 0.25, text: 'Pick a refund amount to open a fictional support inbox.' },
  { key: 'inspect', offset: 0.2, text: 'The refund agreement is only a remote link.' },
  { key: 'exported', offset: 0.15, text: 'Export saves text. The agreement stays a link.' },
  { key: 'cut', offset: 0.75, text: 'Cut access. Conversation survived. Link failed.' },
  { key: 'rehearsed', offset: 0.85, text: 'Rehearse again with a fresh run, then save linked files while access still exists.' },
  { key: 'rescued', offset: 0.15, text: 'Four of six unique files now match. The rescued copy opens.' },
  { key: 'cut2', offset: 0.1, text: 'Cut again. Rescued copies survived.' },
  { key: 'verdict', offset: 0.25, text: 'Download the archive. A ticket export alone was not enough.' },
  { key: 'private', offset: 0.1, text: 'Check your own export privately.' },
  { key: 'sample', offset: 0.15, text: 'Try a sample export. Matched, differs, missing.' },
].map((s, i) => {
  const base = s.start != null ? s.start : (timeline[s.key] ?? 0) + (s.offset ?? 0)
  return { ...s, index: i, start: Number(base.toFixed(2)), file: join(audioDir, `seg-${String(i).padStart(2, '0')}.mp3`) }
})

async function tts(segment) {
  const res = await fetch(`https://api.deepgram.com/v1/speak?model=${encodeURIComponent(MODEL)}`, {
    method: 'POST',
    headers: { Authorization: `Token ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: segment.text }),
  })
  if (!res.ok) throw new Error(`Deepgram TTS failed for ${segment.key}: HTTP ${res.status} ${await res.text().catch(() => '')}`)
  writeFileSync(segment.file, Buffer.from(await res.arrayBuffer()))
}

function probe(file) {
  const out = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file], { encoding: 'utf8' })
  return Number(out.stdout.trim())
}

async function main() {
  for (const segment of segments) {
    await tts(segment)
    segment.duration = probe(segment.file)
    console.log(`${segment.key.padEnd(10)} start=${segment.start.toFixed(2)}s duration=${segment.duration.toFixed(2)}s end=${(segment.start + segment.duration).toFixed(2)}s`)
  }
  for (let i = 0; i < segments.length - 1; i++) {
    const end = segments[i].start + segments[i].duration
    if (end > segments[i + 1].start + 0.15) console.log(`WARN overlap: ${segments[i].key} ends ${end.toFixed(2)} after ${segments[i + 1].key} starts ${segments[i + 1].start}`)
  }

  const inputs = segments.flatMap(s => ['-i', s.file])
  const delays = segments.map((s, i) => `[${i}:a]adelay=${Math.round(s.start * 1000)}:all=1[a${i}]`).join(';')
  const mix = segments.map((_, i) => `[a${i}]`).join('')
  const filter = `${delays};${mix}amix=inputs=${segments.length}:normalize=0:duration=longest,apad=whole_dur=${duration}[out]`
  const audioOut = join(audioDir, 'narration.m4a')
  const mixRun = spawnSync('ffmpeg', [
    '-y', ...inputs, '-filter_complex', filter, '-map', '[out]',
    '-ar', '44100', '-ac', '1', '-c:a', 'aac', '-b:a', '128k', audioOut,
  ], { encoding: 'utf8' })
  if (mixRun.status !== 0) { console.error(mixRun.stderr.slice(-2000)); process.exit(1) }

  const videoOut = join('docs', 'demo-with-audio.mp4')
  const mux = spawnSync('ffmpeg', [
    '-y', '-i', join('docs', 'demo.mp4'), '-i', audioOut,
    '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k',
    '-shortest', '-movflags', '+faststart', videoOut,
  ], { encoding: 'utf8' })
  if (mux.status !== 0) { console.error(mux.stderr.slice(-2000)); process.exit(1) }
  renameSync(videoOut, join('docs', 'demo.mp4'))
  const probeOut = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size', '-of', 'default=noprint_wrappers=1', join('docs', 'demo.mp4')], { encoding: 'utf8' })
  console.log(probeOut.stdout.trim())
  console.log(JSON.stringify({ model: MODEL, segments: segments.map(s => ({ key: s.key, start: s.start, duration: Number(s.duration.toFixed(2)), text: s.text })) }, null, 2))
  console.log('video bytes:', statSync(join('docs', 'demo.mp4')).size)
}

main().catch(err => { console.error(err); process.exit(1) })
