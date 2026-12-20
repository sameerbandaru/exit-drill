import {
  internalMutationGeneric,
  internalQueryGeneric,
  type GenericDatabaseReader,
  type GenericDatabaseWriter,
} from "convex/server";
import { ConvexError, v } from "convex/values";
import {
  AMOUNT_BOUNDS,
  createFixture,
  type AttachmentId,
} from "./fixture";
import { artifactDigestFromHtml } from "./artifact";

const TOKEN_RE = /^[a-f0-9]{48}$/;
const RUN_ID_RE = /^[A-F0-9]{8}$/;
const DIGEST_RE = /^[a-f0-9]{64}$/;
const ATTACHMENT_RE = /^[A-F]$/;

async function digestText(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

function randomHex(byteCount: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteCount));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

function newRunId(): string {
  return randomHex(4).toUpperCase();
}

function newToken(): string {
  return randomHex(24);
}

async function findRun(db: GenericDatabaseReader<any>, runId: string) {
  return db.query("demoRuns").withIndex("by_runId", (q: any) => q.eq("runId", runId)).unique();
}

async function requireRun(db: GenericDatabaseReader<any>, runId: string, token: string) {
  if (!RUN_ID_RE.test(runId) || !TOKEN_RE.test(token)) throw new ConvexError("Bad token.");
  const run = await findRun(db, runId);
  if (!run) throw new ConvexError("No such run.");
  if (run.token !== token) throw new ConvexError("Bad token.");
  return run;
}

async function findCapture(db: GenericDatabaseReader<any>, jobId: string) {
  return db.query("demoCaptures").withIndex("by_jobId", (q: any) => q.eq("jobId", jobId)).unique();
}

async function markCapturesStale(db: GenericDatabaseWriter<any>, runId: string, revision: number, at: number) {
  const jobs = await db.query("demoCaptures").withIndex("by_runId", (q: any) => q.eq("runId", runId)).collect();
  for (const job of jobs) {
    if (job.status === "in_progress") {
      await db.patch(job._id, { status: "stale", finishedAt: at });
    }
  }
  await db.insert("demoEvents", { runId, revision, kind: "captures_stale", at });
}

async function insertEvent(db: GenericDatabaseWriter<any>, runId: string, revision: number, kind: string, at: number) {
  await db.insert("demoEvents", { runId, revision, kind, at });
}

async function createRunRow(db: GenericDatabaseWriter<any>, amountCents: number, at: number) {
  if (!Number.isInteger(amountCents) || amountCents < AMOUNT_BOUNDS.minCents || amountCents > AMOUNT_BOUNDS.maxCents) {
    throw new ConvexError("Refund amount must be a whole number of cents within bounds.");
  }
  let runId = newRunId();
  for (let i = 0; i < 8 && (await findRun(db, runId)); i++) runId = newRunId();
  const token = newToken();
  await db.insert("demoRuns", {
    runId,
    token,
    amountCents,
    active: true,
    revision: 0,
    createdAt: at,
    cutAt: null,
    artifactDigest: null,
    acknowledgment: null,
  });
  await insertEvent(db, runId, 0, "created", at);
  return { runId, token, revision: 0 };
}

export const createRun = internalMutationGeneric({
  args: { amountCents: v.number() },
  handler: async ({ db }, { amountCents }) => createRunRow(db, amountCents, Date.now()),
});

export const cutRun = internalMutationGeneric({
  args: { runId: v.string(), token: v.string() },
  handler: async ({ db }, { runId, token }) => {
    const run = await requireRun(db, runId, token);
    if (!run.active) return { active: false, revision: run.revision };
    const at = Date.now();
    const revision = run.revision + 1;
    await db.patch(run._id, { active: false, cutAt: at, revision });
    await markCapturesStale(db, runId, revision, at);
    await insertEvent(db, runId, revision, "cut", at);
    return { active: false, revision };
  },
});

export const resetRun = internalMutationGeneric({
  args: { runId: v.string(), token: v.string() },
  handler: async ({ db }, { runId, token }) => {
    const old = await requireRun(db, runId, token);
    const at = Date.now();
    if (old.active) {
      const revision = old.revision + 1;
      await db.patch(old._id, { active: false, cutAt: at, revision });
      await markCapturesStale(db, runId, revision, at);
      await insertEvent(db, runId, revision, "cut_for_reset", at);
    }
    const fresh = await createRunRow(db, old.amountCents, at);
    await insertEvent(db, runId, old.revision, "reset", at);
    return fresh;
  },
});

export const getExport = internalQueryGeneric({
  args: { runId: v.string(), token: v.string(), baseUrl: v.string() },
  handler: async ({ db }, { runId, token, baseUrl }) => {
    const run = await requireRun(db, runId, token);
    const fixture = await createFixture(run.runId, run.amountCents);
    const base = baseUrl.replace(/\/$/, "");
    return {
      runId: run.runId,
      revision: run.revision,
      tickets: fixture.tickets.map(t => ({
        id: t.id,
        subject: t.subject,
        text: t.text,
        attachments: t.attachments.map(id => {
          const a = fixture.attachments[id];
          return {
            ticketId: t.id,
            attachmentId: id,
            filename: a.filename,
            url: a.source ? `${base}/api/runs/${run.runId}/attachments/${id}?token=${token}` : null,
            local: a.local ? new TextDecoder().decode(a.local) : null,
          };
        }),
      })),
    };
  },
});

export const getManifest = internalQueryGeneric({
  args: { runId: v.string(), token: v.string() },
  handler: async ({ db }, { runId, token }) => {
    const run = await requireRun(db, runId, token);
    const fixture = await createFixture(run.runId, run.amountCents);
    return Object.values(fixture.attachments).map(a => ({
      attachmentId: a.id,
      filename: a.filename,
      baseline: a.baseline,
      hasSource: a.source != null,
    }));
  },
});

export const getAttachment = internalQueryGeneric({
  args: { runId: v.string(), token: v.string(), attachmentId: v.string() },
  handler: async ({ db }, { runId, token, attachmentId }) => {
    const run = await requireRun(db, runId, token);
    if (!run.active) return { status: 410, body: "Source access was cut." };
    if (!ATTACHMENT_RE.test(attachmentId)) return { status: 404, body: "No such attachment." };
    const fixture = await createFixture(run.runId, run.amountCents);
    const a = fixture.attachments[attachmentId as AttachmentId];
    if (!a) return { status: 404, body: "No such attachment." };
    if (!a.source) return { status: 404, body: "No source copy." };
    return { status: 200, body: new TextDecoder().decode(a.source) };
  },
});

export const beginCapture = internalMutationGeneric({
  args: {
    runId: v.string(),
    token: v.string(),
    jobId: v.string(),
    expectedRevision: v.number(),
  },
  handler: async ({ db }, { runId, token, jobId, expectedRevision }) => {
    const run = await requireRun(db, runId, token);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(jobId)) throw new ConvexError("Invalid capture job id.");
    const existing = await findCapture(db, jobId);
    if (existing) {
      if (existing.runId !== runId) throw new ConvexError("Capture job belongs to another run.");
      return { jobId, revision: existing.revision, status: existing.status };
    }
    if (!run.active) throw new ConvexError("Source access was cut.");
    if (run.revision !== expectedRevision) throw new ConvexError("Run changed. Start a new capture.");
    const at = Date.now();
    await db.insert("demoCaptures", {
      jobId,
      runId,
      revision: run.revision,
      status: "in_progress",
      startedAt: at,
      finishedAt: null,
      results: [],
    });
    await insertEvent(db, runId, run.revision, "capture_started", at);
    return { jobId, revision: run.revision, status: "in_progress" as const };
  },
});

export const recordCapture = internalMutationGeneric({
  args: {
    runId: v.string(),
    token: v.string(),
    jobId: v.string(),
    revision: v.number(),
    attachmentId: v.string(),
    status: v.union(
      v.literal("matched"),
      v.literal("differs"),
      v.literal("unverified"),
      v.literal("unresolved"),
    ),
    digest: v.union(v.string(), v.null()),
  },
  handler: async ({ db }, args) => {
    const run = await requireRun(db, args.runId, args.token);
    const job = await findCapture(db, args.jobId);
    if (!job || job.runId !== args.runId) throw new ConvexError("No such capture job.");
    if (!ATTACHMENT_RE.test(args.attachmentId)) throw new ConvexError("Invalid attachment id.");
    if (args.digest !== null && !DIGEST_RE.test(args.digest)) throw new ConvexError("Invalid digest.");
    const at = Date.now();
    const existing = job.results.find((r: any) => r.attachmentId === args.attachmentId);
    if (existing) {
      if (existing.status === args.status && existing.digest === args.digest) {
        return { accepted: true, stale: false, status: job.status, results: job.results };
      }
      throw new ConvexError("Capture result already recorded for this attachment.");
    }
    if (job.status !== "in_progress") {
      return { accepted: false, stale: true, status: job.status, results: job.results };
    }
    if (!run.active || run.revision !== args.revision || job.revision !== args.revision) {
      await db.patch(job._id, { status: "stale", finishedAt: at });
      await insertEvent(db, args.runId, run.revision, "capture_stale", at);
      return { accepted: false, stale: true, status: "stale" as const, results: job.results };
    }
    const results = [
      ...job.results,
      { attachmentId: args.attachmentId, status: args.status, digest: args.digest, at },
    ];
    await db.patch(job._id, { results });
    return { accepted: true, stale: false, status: job.status, results };
  },
});

export const finishCapture = internalMutationGeneric({
  args: { runId: v.string(), token: v.string(), jobId: v.string(), revision: v.number() },
  handler: async ({ db }, args) => {
    const run = await requireRun(db, args.runId, args.token);
    const job = await findCapture(db, args.jobId);
    if (!job || job.runId !== args.runId) throw new ConvexError("No such capture job.");
    if (job.status === "completed") return { status: "completed" as const, revision: job.revision };
    const at = Date.now();
    if (job.status === "stale" || !run.active || run.revision !== args.revision || job.revision !== args.revision) {
      if (job.status !== "stale") {
        await db.patch(job._id, { status: "stale", finishedAt: at });
        await insertEvent(db, args.runId, run.revision, "capture_stale", at);
      }
      return { status: "stale" as const, revision: job.revision };
    }
    await db.patch(job._id, { status: "completed", finishedAt: at });
    await insertEvent(db, args.runId, run.revision, "capture_completed", at);
    return { status: "completed" as const, revision: job.revision };
  },
});

export const getCapture = internalQueryGeneric({
  args: { runId: v.string(), token: v.string(), jobId: v.string() },
  handler: async ({ db }, args) => {
    await requireRun(db, args.runId, args.token);
    const job = await findCapture(db, args.jobId);
    if (!job || job.runId !== args.runId) return null;
    return {
      jobId: job.jobId,
      revision: job.revision,
      status: job.status,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      results: job.results,
    };
  },
});

export const saveArtifact = internalMutationGeneric({
  args: {
    runId: v.string(),
    token: v.string(),
    revision: v.number(),
    digest: v.string(),
    html: v.string(),
  },
  handler: async ({ db }, args) => {
    const run = await requireRun(db, args.runId, args.token);
    if (run.revision !== args.revision) throw new ConvexError("Run changed. Rebuild the artifact.");
    if (!DIGEST_RE.test(args.digest)) throw new ConvexError("Invalid artifact digest.");
    if (args.html.length > 2_000_000) throw new ConvexError("Artifact is too large.");
    const actual = await artifactDigestFromHtml(args.html);
    if (actual !== args.digest) throw new ConvexError("Artifact digest does not match its contents.");
    const rows = await db.query("demoArtifacts")
      .withIndex("by_runId_revision", (q: any) => q.eq("runId", args.runId).eq("revision", args.revision))
      .collect();
    const existing = rows.find((r: any) => r.digest === args.digest);
    if (existing) {
      return { digest: existing.digest, revision: existing.revision, acknowledgment: run.acknowledgment ?? null };
    }
    const at = Date.now();
    await db.insert("demoArtifacts", {
      runId: args.runId,
      revision: args.revision,
      digest: args.digest,
      html: args.html,
      createdAt: at,
    });
    let acknowledgment = run.acknowledgment ?? null;
    if (acknowledgment && acknowledgment.digest !== args.digest) {
      acknowledgment = null;
    }
    await db.patch(run._id, { artifactDigest: args.digest, acknowledgment });
    await insertEvent(db, args.runId, args.revision, "artifact_saved", at);
    return { digest: args.digest, revision: args.revision, acknowledgment };
  },
});

export const acknowledge = internalMutationGeneric({
  args: {
    runId: v.string(),
    token: v.string(),
    revision: v.number(),
    digest: v.string(),
    reviewerKey: v.string(),
  },
  handler: async ({ db }, args) => {
    const run = await requireRun(db, args.runId, args.token);
    if (args.reviewerKey.length < 8 || args.reviewerKey.length > 256) throw new ConvexError("Invalid reviewer key.");
    if (run.revision !== args.revision) throw new ConvexError("Run changed.");
    if (run.artifactDigest !== args.digest) throw new ConvexError("Artifact changed. Rebuild the artifact.");
    const at = Date.now();
    const value = {
      reviewerHash: await digestText(args.runId + ":" + args.reviewerKey),
      revision: args.revision,
      digest: args.digest,
      at,
    };
    await db.patch(run._id, { acknowledgment: value });
    await insertEvent(db, args.runId, args.revision, "acknowledged", at);
    return value;
  },
});

export const getState = internalQueryGeneric({
  args: { runId: v.string(), token: v.string() },
  handler: async ({ db }, args) => {
    const run = await requireRun(db, args.runId, args.token);
    const captures = await db.query("demoCaptures")
      .withIndex("by_runId", (q: any) => q.eq("runId", args.runId))
      .order("desc").take(10);
    const events = await db.query("demoEvents")
      .withIndex("by_runId", (q: any) => q.eq("runId", args.runId))
      .order("desc").take(50);
    const artifacts = await db.query("demoArtifacts")
      .withIndex("by_runId_revision", (q: any) => q.eq("runId", args.runId).eq("revision", run.revision))
      .collect();
    return {
      runId: run.runId,
      amountCents: run.amountCents,
      active: run.active,
      revision: run.revision,
      createdAt: run.createdAt,
      cutAt: run.cutAt,
      artifactDigest: run.artifactDigest,
      acknowledgment: run.acknowledgment,
      artifacts: artifacts.map((a: any) => ({ digest: a.digest, revision: a.revision, createdAt: a.createdAt })),
      captures: captures.map((c: any) => ({
        jobId: c.jobId, revision: c.revision, status: c.status,
        startedAt: c.startedAt, finishedAt: c.finishedAt, results: c.results,
      })),
      events: events.reverse().map((e: any) => ({ revision: e.revision, kind: e.kind, at: e.at })),
    };
  },
});

export const getArtifact = internalQueryGeneric({
  args: { runId: v.string(), token: v.string(), revision: v.number(), digest: v.string() },
  handler: async ({ db }, args) => {
    const run = await requireRun(db, args.runId, args.token);
    if (!DIGEST_RE.test(args.digest)) throw new ConvexError("Invalid artifact digest.");
    const rows = await db.query("demoArtifacts")
      .withIndex("by_runId_revision", (q: any) => q.eq("runId", args.runId).eq("revision", args.revision))
      .collect();
    const artifact = rows.find((r: any) => r.digest === args.digest);
    if (!artifact) return null;
    return {
      runId: run.runId,
      revision: args.revision,
      digest: artifact.digest,
      html: artifact.html,
      amountCents: run.amountCents,
    };
  },
});

export const beginRemoteCheck = internalMutationGeneric({
  args: { runId: v.string(), token: v.string(), revision: v.number(), digest: v.string() },
  handler: async ({ db }, args) => {
    const run = await requireRun(db, args.runId, args.token);
    if (run.revision !== args.revision) throw new ConvexError("Run changed.");
    if (run.artifactDigest !== args.digest) throw new ConvexError("Artifact changed.");
    const artifactRows = await db.query("demoArtifacts")
      .withIndex("by_runId_revision", (q: any) => q.eq("runId", args.runId).eq("revision", args.revision))
      .collect();
    if (!artifactRows.some((r: any) => r.digest === args.digest)) throw new ConvexError("Artifact not found.");
    const checks = await db.query("remoteChecks")
      .withIndex("by_runId", (q: any) => q.eq("runId", args.runId))
      .order("desc").take(10);
    const existing = checks.find((c: any) => c.revision === args.revision && c.artifactDigest === args.digest);
    if (existing && existing.status !== "unavailable") {
      return { existing: true, status: existing.status };
    }
    const at = Date.now();
    if (existing) {
      await db.patch(existing._id, {
        status: "running", startedAt: at, finishedAt: null,
        checks: [], attemptedRequests: [], error: null, screenshotId: null, sandboxId: null,
      });
      return { existing: false, status: "running" as const };
    }
    await db.insert("remoteChecks", {
      runId: args.runId,
      revision: args.revision,
      artifactDigest: args.digest,
      label: "Fresh browser offline",
      status: "running",
      startedAt: at,
      finishedAt: null,
      screenshotId: null,
      checks: [],
      attemptedRequests: [],
      error: null,
      sandboxId: null,
    });
    await insertEvent(db, args.runId, args.revision, "remote_check_started", at);
    return { existing: false, status: "running" as const };
  },
});

export const finishRemoteCheck = internalMutationGeneric({
  args: {
    runId: v.string(),
    revision: v.number(),
    artifactDigest: v.string(),
    status: v.union(v.literal("unavailable"), v.literal("passed"), v.literal("failed")),
    finishedAt: v.number(),
    screenshotId: v.union(v.id("_storage"), v.null()),
    checks: v.array(v.object({ name: v.string(), ok: v.boolean(), detail: v.string() })),
    attemptedRequests: v.array(v.string()),
    error: v.union(v.string(), v.null()),
    sandboxId: v.union(v.string(), v.null()),
  },
  handler: async ({ db }, args) => {
    const run = await findRun(db, args.runId);
    if (!run) throw new ConvexError("No such run.");
    if (run.revision !== args.revision || run.artifactDigest !== args.artifactDigest) {
      throw new ConvexError("Remote check result is stale.");
    }
    const checks = await db.query("remoteChecks")
      .withIndex("by_runId", (q: any) => q.eq("runId", args.runId))
      .order("desc").take(10);
    const row = checks.find((c: any) => c.revision === args.revision && c.artifactDigest === args.artifactDigest);
    if (!row) throw new ConvexError("Remote check was not started.");
    let receiptId: string | null = row.receiptId ?? null;
    if (!receiptId && (args.status === "passed" || args.status === "failed")) {
      receiptId = randomHex(8);
      await db.insert("receipts", {
        receiptId,
        runId: args.runId,
        revision: args.revision,
        artifactDigest: args.artifactDigest,
        archiveFilename: "exit-drill-" + args.runId + ".html",
        label: "Fresh browser offline",
        status: args.status,
        startedAt: row.startedAt,
        finishedAt: args.finishedAt,
        sandboxId: args.sandboxId,
        screenshotId: args.screenshotId,
        checks: args.checks,
        attemptedRequests: args.attemptedRequests,
        error: args.error,
        createdAt: Date.now(),
      });
    }
    await db.patch(row._id, {
      status: args.status,
      finishedAt: args.finishedAt,
      screenshotId: args.screenshotId,
      checks: args.checks,
      attemptedRequests: args.attemptedRequests,
      error: args.error,
      sandboxId: args.sandboxId,
      receiptId,
    });
    await insertEvent(db, args.runId, args.revision, "remote_check_" + args.status, args.finishedAt);
    return { status: args.status, revision: args.revision, artifactDigest: args.artifactDigest, receiptId };
  },
});

export const latestRemoteCheck = internalQueryGeneric({
  args: { runId: v.string(), token: v.string() },
  handler: async ({ db, storage }, args) => {
    const run = await requireRun(db, args.runId, args.token);
    const row = await db.query("remoteChecks")
      .withIndex("by_runId", (q: any) => q.eq("runId", args.runId))
      .order("desc").first();
    if (!row) return null;
    const screenshotUrl = row.screenshotId ? await storage.getUrl(row.screenshotId) : null;
    return {
      runId: row.runId,
      revision: row.revision,
      artifactDigest: row.artifactDigest,
      label: row.label,
      status: row.status,
      startedAt: row.startedAt,
      finishedAt: row.finishedAt,
      checks: row.checks,
      attemptedRequests: row.attemptedRequests,
      error: row.error,
      sandboxId: row.sandboxId,
      screenshotUrl,
      receiptId: row.receiptId ?? null,
      isCurrent: row.revision === run.revision && row.artifactDigest === run.artifactDigest,
    };
  },
});

export const getReceipt = internalQueryGeneric({
  args: { receiptId: v.string() },
  handler: async ({ db, storage }, { receiptId }) => {
    if (!/^[a-f0-9]{16}$/.test(receiptId)) return null;
    const row = await db.query("receipts")
      .withIndex("by_receiptId", (q: any) => q.eq("receiptId", receiptId))
      .unique();
    if (!row) return null;
    const screenshotUrl = row.screenshotId ? await storage.getUrl(row.screenshotId) : null;
    return {
      receiptId: row.receiptId,
      caseId: row.runId,
      revision: row.revision,
      archive: row.archiveFilename,
      artifactDigest: row.artifactDigest,
      label: row.label,
      status: row.status,
      startedAt: row.startedAt,
      finishedAt: row.finishedAt,
      sandboxId: row.sandboxId,
      checks: row.checks,
      attemptedRequests: row.attemptedRequests,
      error: row.error,
      screenshotUrl,
      createdAt: row.createdAt,
      limits: "Synthetic sample with browser-reported results; not a real Zendesk account, identity check, or compliance verification.",
    };
  },
});
