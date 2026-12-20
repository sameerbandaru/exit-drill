import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

import { sources } from "./sourceTable";

export const drillState = v.union(
  v.literal("ready"),
  v.literal("missing"),
  v.literal("changed"),
  v.literal("verified"),
  v.literal("approved"),
);

export const captureStatus = v.union(
  v.literal("in_progress"),
  v.literal("completed"),
  v.literal("stale"),
);

export const captureResultStatus = v.union(
  v.literal("matched"),
  v.literal("differs"),
  v.literal("unverified"),
  v.literal("unresolved"),
);

export const remoteCheckStatus = v.union(
  v.literal("running"),
  v.literal("unavailable"),
  v.literal("passed"),
  v.literal("failed"),
);

export const remoteCheckItem = v.object({
  name: v.string(),
  ok: v.boolean(),
  detail: v.string(),
});

export const acknowledgment = v.object({
  reviewerHash: v.string(),
  revision: v.number(),
  digest: v.string(),
  at: v.number(),
});

export default defineSchema({
  sources,
  drillEvents: defineTable({
    roomHash: v.string(),
    actorHash: v.string(),
    revision: v.number(),
    state: drillState,
    at: v.number(),
  }).index("by_room_revision", ["roomHash", "revision"]),
  demoRuns: defineTable({
    runId: v.string(),
    token: v.string(),
    amountCents: v.number(),
    active: v.boolean(),
    revision: v.number(),
    createdAt: v.number(),
    cutAt: v.union(v.number(), v.null()),
    artifactDigest: v.union(v.string(), v.null()),
    acknowledgment: v.union(acknowledgment, v.null()),
  }).index("by_runId", ["runId"]),
  demoCaptures: defineTable({
    jobId: v.string(),
    runId: v.string(),
    revision: v.number(),
    status: captureStatus,
    startedAt: v.number(),
    finishedAt: v.union(v.number(), v.null()),
    results: v.array(v.object({
      attachmentId: v.string(),
      status: captureResultStatus,
      digest: v.union(v.string(), v.null()),
      at: v.number(),
    })),
  }).index("by_jobId", ["jobId"]).index("by_runId", ["runId"]),
  demoEvents: defineTable({
    runId: v.string(),
    revision: v.number(),
    kind: v.string(),
    at: v.number(),
  }).index("by_runId", ["runId"]),
  demoArtifacts: defineTable({
    runId: v.string(),
    revision: v.number(),
    digest: v.string(),
    html: v.string(),
    createdAt: v.number(),
  }).index("by_runId_revision", ["runId", "revision"]),
  remoteChecks: defineTable({
    runId: v.string(),
    revision: v.number(),
    artifactDigest: v.string(),
    label: v.string(),
    status: remoteCheckStatus,
    startedAt: v.number(),
    finishedAt: v.union(v.number(), v.null()),
    screenshotId: v.union(v.id("_storage"), v.null()),
    checks: v.array(remoteCheckItem),
    attemptedRequests: v.array(v.string()),
    error: v.union(v.string(), v.null()),
    sandboxId: v.union(v.string(), v.null()),
    receiptId: v.optional(v.union(v.string(), v.null())),
  }).index("by_runId", ["runId"]),
  receipts: defineTable({
    receiptId: v.string(),
    runId: v.string(),
    revision: v.number(),
    artifactDigest: v.string(),
    archiveFilename: v.union(v.string(), v.null()),
    label: v.string(),
    status: v.union(v.literal("passed"), v.literal("failed")),
    startedAt: v.number(),
    finishedAt: v.union(v.number(), v.null()),
    sandboxId: v.union(v.string(), v.null()),
    screenshotId: v.union(v.id("_storage"), v.null()),
    checks: v.array(remoteCheckItem),
    attemptedRequests: v.array(v.string()),
    error: v.union(v.string(), v.null()),
    createdAt: v.number(),
  }).index("by_receiptId", ["receiptId"]),
});
