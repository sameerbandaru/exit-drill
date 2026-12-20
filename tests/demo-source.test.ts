/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { afterEach, expect, test, vi } from "vitest";
import schema from "../convex/schema";
import { sha256 } from "../convex/fixture";
import { artifactDigestFromHtml } from "../convex/artifact";

const setup = () => convexTest(schema, {
  "../convex/_generated/api.ts": async () => ({}),
  ...import.meta.glob("../convex/*.ts"),
});

const createRun = makeFunctionReference<"mutation">("demoSource:createRun");
const cutRun = makeFunctionReference<"mutation">("demoSource:cutRun");
const resetRun = makeFunctionReference<"mutation">("demoSource:resetRun");
const getExport = makeFunctionReference<"query">("demoSource:getExport");
const getManifest = makeFunctionReference<"query">("demoSource:getManifest");
const getAttachment = makeFunctionReference<"query">("demoSource:getAttachment");
const beginCapture = makeFunctionReference<"mutation">("demoSource:beginCapture");
const recordCapture = makeFunctionReference<"mutation">("demoSource:recordCapture");
const finishCapture = makeFunctionReference<"mutation">("demoSource:finishCapture");
const getCapture = makeFunctionReference<"query">("demoSource:getCapture");
const saveArtifact = makeFunctionReference<"mutation">("demoSource:saveArtifact");
const acknowledge = makeFunctionReference<"mutation">("demoSource:acknowledge");
const getState = makeFunctionReference<"query">("demoSource:getState");
const beginRemoteCheck = makeFunctionReference<"mutation">("demoSource:beginRemoteCheck");
const finishRemoteCheck = makeFunctionReference<"mutation">("demoSource:finishRemoteCheck");
const latestRemoteCheck = makeFunctionReference<"query">("demoSource:latestRemoteCheck");
const getReceipt = makeFunctionReference<"query">("demoSource:getReceipt");
const runRemoteCheck = makeFunctionReference<"action">("remoteCheck:run");

afterEach(() => {
  vi.unstubAllEnvs();
});

async function makeRun(t: ReturnType<typeof setup>, amountCents = 2500) {
  const creds = await t.mutation(createRun, { amountCents });
  return creds as { runId: string; token: string; revision: number };
}

test("Convex owns per-run source state, export references, and no-store attachments", async () => {
  const t = setup();
  const a = await makeRun(t, 2500);
  const b = await makeRun(t, 9900);
  expect(a.revision).toBe(0);
  expect(a.runId).not.toBe(b.runId);

  const exp = await t.query(getExport, { runId: a.runId, token: a.token, baseUrl: "https://demo.convex.site" }) as any;
  expect(exp.tickets).toHaveLength(8);
  const raw = JSON.stringify(exp);
  expect(raw).not.toContain("$25.00");
  expect(raw).not.toContain("REFUND AGREEMENT");
  const ref = exp.tickets.find((x: any) => x.id === 4821).attachments[0];
  expect(ref.url).toContain(`https://demo.convex.site/api/runs/${a.runId}/attachments/A?token=${a.token}`);

  const attachment = await t.query(getAttachment, { runId: a.runId, token: a.token, attachmentId: "A" }) as any;
  expect(attachment.status).toBe(200);
  expect(attachment.body).toContain("$25.00");
  expect(attachment.body).toContain("EXD-" + a.runId);
  await expect(t.query(getAttachment, { runId: a.runId, token: b.token, attachmentId: "A" })).rejects.toThrow(/Bad token/);

  const manifest = await t.query(getManifest, { runId: a.runId, token: a.token }) as any[];
  expect(manifest).toHaveLength(6);
  expect(manifest.find(m => m.attachmentId === "E")?.hasSource).toBe(false);
});

test("cut increments revision, makes fresh requests fail, and reset leaves old links dead", async () => {
  const t = setup();
  const run = await makeRun(t, 5000);
  const before = await t.query(getExport, { runId: run.runId, token: run.token, baseUrl: "https://demo.convex.site" }) as any;
  const cut = await t.mutation(cutRun, { runId: run.runId, token: run.token }) as any;
  expect(cut).toEqual({ active: false, revision: 1 });
  expect((await t.query(getAttachment, { runId: run.runId, token: run.token, attachmentId: "A" }) as any).status).toBe(410);
  const after = await t.query(getExport, { runId: run.runId, token: run.token, baseUrl: "https://demo.convex.site" }) as any;
  expect(after.tickets).toEqual(before.tickets);
  expect(after.revision).toBe(1);
  expect(await t.mutation(cutRun, { runId: run.runId, token: run.token })).toEqual({ active: false, revision: 1 });

  const fresh = await t.mutation(resetRun, { runId: run.runId, token: run.token }) as any;
  expect(fresh.runId).not.toBe(run.runId);
  expect(fresh.token).not.toBe(run.token);
  expect(fresh.revision).toBe(0);
  expect((await t.query(getAttachment, { runId: run.runId, token: run.token, attachmentId: "A" }) as any).status).toBe(410);
  const freshAttachment = await t.query(getAttachment, { runId: fresh.runId, token: fresh.token, attachmentId: "A" }) as any;
  expect(freshAttachment.body).toContain("$50.00");
});

test("capture jobs deduplicate retries and reject stale completions after a mid-capture cut", async () => {
  const t = setup();
  const run = await makeRun(t);
  const jobId = "cap_test_job_1";
  const started = await t.mutation(beginCapture, { runId: run.runId, token: run.token, jobId, expectedRevision: 0 }) as any;
  expect(started.status).toBe("in_progress");
  expect(await t.mutation(beginCapture, { runId: run.runId, token: run.token, jobId, expectedRevision: 0 })).toEqual(started);

  const bytes = new TextEncoder().encode("hello");
  const digest = await sha256(bytes);
  const first = await t.mutation(recordCapture, {
    runId: run.runId, token: run.token, jobId, revision: 0,
    attachmentId: "A", status: "matched", digest,
  }) as any;
  expect(first.accepted).toBe(true);
  expect(first.results).toHaveLength(1);
  // Same retry is idempotent and does not duplicate the result.
  const retry = await t.mutation(recordCapture, {
    runId: run.runId, token: run.token, jobId, revision: 0,
    attachmentId: "A", status: "matched", digest,
  }) as any;
  expect(retry.accepted).toBe(true);
  expect(retry.results).toHaveLength(1);
  await expect(t.mutation(recordCapture, {
    runId: run.runId, token: run.token, jobId, revision: 0,
    attachmentId: "A", status: "differs", digest,
  })).rejects.toThrow(/already recorded/);

  // Access is cut mid-capture. B never gets recorded and stays unresolved.
  await t.mutation(cutRun, { runId: run.runId, token: run.token });
  const stale = await t.mutation(recordCapture, {
    runId: run.runId, token: run.token, jobId, revision: 0,
    attachmentId: "B", status: "matched", digest,
  }) as any;
  expect(stale.accepted).toBe(false);
  expect(stale.stale).toBe(true);
  expect(stale.results).toHaveLength(1);
  expect(await t.mutation(finishCapture, { runId: run.runId, token: run.token, jobId, revision: 0 })).toMatchObject({ status: "stale" });
  const job = await t.query(getCapture, { runId: run.runId, token: run.token, jobId }) as any;
  expect(job.status).toBe("stale");
  expect(job.results.map((r: any) => r.attachmentId)).toEqual(["A"]);

  await expect(t.mutation(beginCapture, {
    runId: run.runId, token: run.token, jobId: "cap_after_cut", expectedRevision: 0,
  })).rejects.toThrow(/cut/);
});

test("artifact digest, acknowledgment invalidation, and shared state", async () => {
  const t = setup();
  const run = await makeRun(t);
  const html = '<!DOCTYPE html><script id="data" type="application/json">{"caseId":"TEST"}</script>';
  const digest = (await artifactDigestFromHtml(html))!;
  const saved = await t.mutation(saveArtifact, { runId: run.runId, token: run.token, revision: 0, digest, html }) as any;
  expect(saved.digest).toBe(digest);
  expect(saved.acknowledgment).toBeNull();
  expect(await t.mutation(saveArtifact, { runId: run.runId, token: run.token, revision: 0, digest, html })).toEqual(saved);

  const ack = await t.mutation(acknowledge, {
    runId: run.runId, token: run.token, revision: 0, digest, reviewerKey: "reviewer-key-1",
  }) as any;
  expect(ack.digest).toBe(digest);
  expect(ack.reviewerHash).toHaveLength(64);

  // A different artifact clears the acknowledgment for that revision.
  const html2 = '<!DOCTYPE html><script id="data" type="application/json">{"caseId":"CHANGED"}</script>';
  const digest2 = (await artifactDigestFromHtml(html2))!;
  const saved2 = await t.mutation(saveArtifact, { runId: run.runId, token: run.token, revision: 0, digest: digest2, html: html2 }) as any;
  expect(saved2.acknowledgment).toBeNull();
  await expect(t.mutation(acknowledge, {
    runId: run.runId, token: run.token, revision: 0, digest, reviewerKey: "reviewer-key-1",
  })).rejects.toThrow(/Artifact changed/);

  const state = await t.query(getState, { runId: run.runId, token: run.token }) as any;
  expect(state.revision).toBe(0);
  expect(state.artifactDigest).toBe(digest2);
  expect(state.events.map((e: any) => e.kind)).toContain("artifact_saved");
  expect(JSON.stringify(state)).not.toContain(run.token);
});

test("remote check is one bounded job per artifact, rejects stale results, and deduplicates", async () => {
  const t = setup();
  const run = await makeRun(t);
  const html = '<!DOCTYPE html><script id="data" type="application/json">{"caseId":"REMOTE"}</script>';
  const digest = (await artifactDigestFromHtml(html))!;
  await t.mutation(saveArtifact, { runId: run.runId, token: run.token, revision: 0, digest, html });

  const begun = await t.mutation(beginRemoteCheck, { runId: run.runId, token: run.token, revision: 0, digest }) as any;
  expect(begun).toEqual({ existing: false, status: "running" });
  expect(await t.mutation(beginRemoteCheck, { runId: run.runId, token: run.token, revision: 0, digest })).toEqual({ existing: true, status: "running" });

  const finishArgs = {
    runId: run.runId, revision: 0, artifactDigest: digest,
    status: "passed" as const, finishedAt: 123, screenshotId: null,
    checks: [{ name: "digest matches expected artifact", ok: true, detail: "ok" }],
    attemptedRequests: [], error: null, sandboxId: "sbx_test",
  };
  const finished = await t.mutation(finishRemoteCheck, finishArgs) as any;
  expect(finished.receiptId).toMatch(/^[a-f0-9]{16}$/);
  expect(await t.mutation(beginRemoteCheck, { runId: run.runId, token: run.token, revision: 0, digest })).toEqual({ existing: true, status: "passed" });
  const latest = await t.query(latestRemoteCheck, { runId: run.runId, token: run.token }) as any;
  expect(latest.status).toBe("passed");
  expect(latest.label).toBe("Fresh browser offline");
  expect(latest.isCurrent).toBe(true);
  expect(latest.checks).toHaveLength(1);
  expect(latest.receiptId).toBe(finished.receiptId);

  const receipt = await t.query(getReceipt, { receiptId: finished.receiptId }) as any;
  expect(receipt).toMatchObject({
    receiptId: finished.receiptId,
    caseId: run.runId,
    status: "passed",
    archive: "exit-drill-" + run.runId + ".html",
    sandboxId: "sbx_test",
  });
  expect(JSON.stringify(receipt)).not.toContain(run.token);
  const receiptApi = await t.fetch(`/api/receipts/${finished.receiptId}`);
  expect(receiptApi.status).toBe(200);
  expect((await receiptApi.json() as any).artifactDigest).toBe(digest);
  const receiptPage = await t.fetch(`/receipt/${finished.receiptId}`);
  expect(receiptPage.status).toBe(200);
  expect(receiptPage.headers.get("content-type")).toContain("text/html");
  const receiptHtmlText = await receiptPage.text();
  expect(receiptHtmlText).toContain("Read-only verification receipt");
  expect(receiptHtmlText).toContain(digest);
  expect(receiptHtmlText).toContain("sbx_test");
  expect(receiptHtmlText).not.toContain(run.token);
  expect((await t.fetch("/receipt/0000000000000000")).status).toBe(404);

  // A cut changes revision; a completion carrying the old revision is stale.
  await t.mutation(cutRun, { runId: run.runId, token: run.token });
  await expect(t.mutation(finishRemoteCheck, { ...finishArgs, finishedAt: 124 })).rejects.toThrow(/stale/);
  expect((await t.query(latestRemoteCheck, { runId: run.runId, token: run.token }) as any).isCurrent).toBe(false);

  // Unavailable can be retried later once credentials are configured.
  const run2 = await makeRun(t);
  await t.mutation(saveArtifact, { runId: run2.runId, token: run2.token, revision: 0, digest, html });
  await t.mutation(beginRemoteCheck, { runId: run2.runId, token: run2.token, revision: 0, digest });
  await t.mutation(finishRemoteCheck, { ...finishArgs, runId: run2.runId, status: "unavailable", error: "not configured", sandboxId: null });
  expect(await t.mutation(beginRemoteCheck, { runId: run2.runId, token: run2.token, revision: 0, digest })).toEqual({ existing: false, status: "running" });
});

test("remote check action reports unavailable without a Daytona key and stays retryable", async () => {
  vi.stubEnv("DAYTONA_API_KEY", "");
  const t = setup();
  const run = await makeRun(t);
  const html = '<!DOCTYPE html><script id="data" type="application/json">{"caseId":"REMOTE"}</script>';
  const digest = (await artifactDigestFromHtml(html))!;
  await t.mutation(saveArtifact, { runId: run.runId, token: run.token, revision: 0, digest, html });
  const result = await t.action(runRemoteCheck, { runId: run.runId, token: run.token, revision: 0, digest }) as any;
  expect(result).toMatchObject({ status: "unavailable", existing: false });
  const latest = await t.query(latestRemoteCheck, { runId: run.runId, token: run.token }) as any;
  expect(latest.status).toBe("unavailable");
  expect(latest.isCurrent).toBe(true);
  expect(latest.error).toContain("Remote check unavailable");
  // Retry is allowed after an unavailable result.
  expect(await t.mutation(beginRemoteCheck, { runId: run.runId, token: run.token, revision: 0, digest })).toEqual({ existing: false, status: "running" });
});

test("HTTP actions expose the demo source with CORS and no-store headers", async () => {
  const t = setup();
  const created = await t.fetch("/api/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amountCents: 2500 }),
  });
  expect(created.status).toBe(201);
  expect(created.headers.get("access-control-allow-origin")).toBe("*");
  expect(created.headers.get("cache-control")).toContain("no-store");
  const creds = await created.json() as { runId: string; token: string; revision: number };

  const exportRes = await t.fetch(`/api/runs/${creds.runId}/export?token=${creds.token}`);
  expect(exportRes.status).toBe(200);
  expect(exportRes.headers.get("cache-control")).toContain("no-store");
  const exp = await exportRes.json() as any;
  expect(exp.tickets).toHaveLength(8);

  const attachment = await t.fetch(`/api/runs/${creds.runId}/attachments/A?token=${creds.token}`);
  expect(attachment.status).toBe(200);
  expect(attachment.headers.get("cache-control")).toContain("no-store");
  expect(await attachment.text()).toContain("$25.00");

  const cut = await t.fetch(`/api/runs/${creds.runId}/cut?token=${creds.token}`, { method: "POST" });
  expect(cut.status).toBe(200);
  expect((await cut.json() as any).revision).toBe(1);
  expect((await t.fetch(`/api/runs/${creds.runId}/attachments/A?token=${creds.token}`)).status).toBe(410);
  expect((await t.fetch(`/api/runs/${creds.runId}/export?token=bad`)).status).toBe(403);

  const options = await t.fetch("/api/runs", { method: "OPTIONS" });
  expect(options.status).toBe(204);
  expect(options.headers.get("access-control-allow-methods")).toContain("POST");
  const sourceEvidence = await t.fetch("/api/source-evidence");
  expect(sourceEvidence.status).toBe(200);
  expect(await sourceEvidence.json()).toBeNull();
});
