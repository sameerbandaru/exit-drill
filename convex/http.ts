import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { makeFunctionReference } from "convex/server";

const http = httpRouter();

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, sentry-trace, baggage",
  "cache-control": "no-store, no-cache, must-revalidate",
  pragma: "no-cache",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json; charset=utf-8" },
  });
}

function text(status: number, body: string): Response {
  return new Response(body, {
    status,
    headers: { ...CORS, "content-type": "text/plain; charset=utf-8" },
  });
}

function failure(err: unknown): Response {
  const message = err instanceof Error ? err.message : "Bad request";
  const status = /Bad token/.test(message) ? 403
    : /No such run/.test(message) ? 404
      : /changed|stale|already running/i.test(message) ? 409
        : 400;
  return json(status, { error: message });
}

async function body(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  } catch {
    throw new Error("Invalid JSON");
  }
}

const fn = {
  createRun: makeFunctionReference<"mutation">("demoSource:createRun"),
  cutRun: makeFunctionReference<"mutation">("demoSource:cutRun"),
  resetRun: makeFunctionReference<"mutation">("demoSource:resetRun"),
  getExport: makeFunctionReference<"query">("demoSource:getExport"),
  getManifest: makeFunctionReference<"query">("demoSource:getManifest"),
  getAttachment: makeFunctionReference<"query">("demoSource:getAttachment"),
  beginCapture: makeFunctionReference<"mutation">("demoSource:beginCapture"),
  recordCapture: makeFunctionReference<"mutation">("demoSource:recordCapture"),
  finishCapture: makeFunctionReference<"mutation">("demoSource:finishCapture"),
  getCapture: makeFunctionReference<"query">("demoSource:getCapture"),
  saveArtifact: makeFunctionReference<"mutation">("demoSource:saveArtifact"),
  acknowledge: makeFunctionReference<"mutation">("demoSource:acknowledge"),
  getState: makeFunctionReference<"query">("demoSource:getState"),
  getSourceEvidence: makeFunctionReference<"query">("source:read"),
  getReceipt: makeFunctionReference<"query">("demoSource:getReceipt"),
  beginRemoteCheck: makeFunctionReference<"mutation">("demoSource:beginRemoteCheck"),
  latestRemoteCheck: makeFunctionReference<"query">("demoSource:latestRemoteCheck"),
  runRemoteCheck: makeFunctionReference<"action">("remoteCheck:run"),
};

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function receiptHtml(receipt: any): string {
  const checks = (receipt.checks ?? []).map((c: any) =>
    `<li class="${c.ok ? "ok" : "bad"}"><strong>${c.ok ? "PASS" : "FAIL"}</strong> ${escapeHtml(c.name)}${c.detail ? ` — ${escapeHtml(c.detail)}` : ""}</li>`
  ).join("");
  const started = new Date(receipt.startedAt).toISOString();
  const finished = receipt.finishedAt ? new Date(receipt.finishedAt).toISOString() : "—";
  const screenshot = receipt.screenshotUrl
    ? `<h2>Screenshot</h2><img src="${escapeHtml(receipt.screenshotUrl)}" alt="Fresh browser offline check screenshot" style="max-width:100%;border:1px solid #ded7c8;border-radius:8px">`
    : "";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Exit Drill verification receipt</title><style>
body{margin:0;background:#f1ede2;color:#15231d;font:15px/1.55 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:860px;margin:0 auto;padding:32px 18px 60px}
.card{background:#fffdf8;border:1px solid #ded7c8;border-radius:12px;padding:24px;box-shadow:0 10px 30px rgba(16,45,36,.06)}
.eyebrow{margin:0;color:#1a4638;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase}
h1{font-size:28px;line-height:1.15;margin:6px 0 12px;color:#102d24}h2{font-size:14px;margin:22px 0 8px;color:#1a4638}
.pill{display:inline-block;padding:3px 9px;border-radius:4px;font-size:11px;font-weight:700;text-transform:uppercase;border:1px solid #c4ddcd;background:#e8f3ec;color:#1f6b45}
.pill.failed{border-color:#e6c5be;background:#f8e6e2;color:#9b2c2c}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px 14px;margin:16px 0;padding:12px;border:1px solid #ded7c8;border-radius:8px;background:#f8f5ed}
dt{font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#5f6d64}dd{margin:2px 0 0;font:11px/1.5 ui-monospace,Consolas,monospace;overflow-wrap:anywhere}
ul{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:5px;font-size:13px}li{padding:7px 9px;border:1px solid #ded7c8;border-radius:6px;background:#f8f5ed}.ok strong{color:#1f6b45}.bad strong{color:#9b2c2c}
.muted{color:#5f6d64;font-size:12px}a{color:#1a4638;font-weight:600}
</style></head><body><main><div class="card">
<p class="eyebrow">Exit Drill · Read-only verification receipt</p>
<h1>Fresh browser offline check <span class="pill ${receipt.status === "failed" ? "failed" : ""}">${escapeHtml(receipt.status)}</span></h1>
<dl>
<div><dt>Case ID</dt><dd>${escapeHtml(receipt.caseId)}</dd></div>
<div><dt>Archive</dt><dd>${escapeHtml(receipt.archive ?? "—")}</dd></div>
<div><dt>Artifact digest</dt><dd>${escapeHtml(receipt.artifactDigest)}</dd></div>
<div><dt>Sandbox</dt><dd>${escapeHtml(receipt.sandboxId ?? "not recorded")}</dd></div>
<div><dt>Started</dt><dd>${escapeHtml(started)}</dd></div>
<div><dt>Finished</dt><dd>${escapeHtml(finished)}</dd></div>
<div><dt>Receipt ID</dt><dd>${escapeHtml(receipt.receiptId)}</dd></div>
</dl>
<h2>Checks</h2><ul>${checks}</ul>
${receipt.error ? `<p class="muted">${escapeHtml(receipt.error)}</p>` : ""}
${screenshot}
<p class="muted">${escapeHtml(receipt.limits)}</p>
<p><a href="https://exit-drill-three.vercel.app">Open Exit Drill ↗</a></p>
</div></main></body></html>`;
}

http.route({
  pathPrefix: "/receipt/",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    try {
      const url = new URL(request.url);
      const receiptId = url.pathname.split("/").filter(Boolean)[1] ?? "";
      const receipt: any = await ctx.runQuery(fn.getReceipt, { receiptId });
      if (!receipt) return new Response("Receipt not found.", { status: 404, headers: { ...CORS, "content-type": "text/plain; charset=utf-8" } });
      return new Response(receiptHtml(receipt), {
        status: 200,
        headers: { ...CORS, "content-type": "text/html; charset=utf-8" },
      });
    } catch (err) {
      return failure(err);
    }
  }),
});

http.route({
  pathPrefix: "/api/",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: CORS })),
});

http.route({
  pathPrefix: "/api/",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    try {
      const url = new URL(request.url);
      const parts = url.pathname.split("/").filter(Boolean);
      const token = url.searchParams.get("token");
      const runId = parts[2] ?? "";
      if (parts.length === 2 && parts[1] === "source-evidence") {
        const result = await ctx.runQuery(fn.getSourceEvidence, {});
        return json(200, result);
      }
      if (parts[0] === "api" && parts[1] === "receipts" && parts.length === 3) {
        const result = await ctx.runQuery(fn.getReceipt, { receiptId: parts[2]! });
        return result ? json(200, result) : json(404, { error: "Receipt not found." });
      }
      if (parts[0] !== "api" || parts[1] !== "runs") return json(404, { error: "Not found" });
      if (parts.length === 4 && parts[3] === "export") {
        if (!token) return json(403, { error: "Bad token." });
        const result = await ctx.runQuery(fn.getExport, { runId, token, baseUrl: url.origin });
        return json(200, result);
      }
      if (parts.length === 4 && parts[3] === "manifest") {
        if (!token) return json(403, { error: "Bad token." });
        const result = await ctx.runQuery(fn.getManifest, { runId, token });
        return json(200, result);
      }
      if (parts.length === 5 && parts[3] === "attachments") {
        if (!token) return json(403, { error: "Bad token." });
        const result: any = await ctx.runQuery(fn.getAttachment, { runId, token, attachmentId: parts[4]! });
        return text(result.status, result.body);
      }
      if (parts.length === 4 && parts[3] === "capture") {
        if (!token) return json(403, { error: "Bad token." });
        const jobId = url.searchParams.get("jobId") ?? "";
        const result = await ctx.runQuery(fn.getCapture, { runId, token, jobId });
        return result ? json(200, result) : json(404, { error: "No such capture job." });
      }
      if (parts.length === 4 && parts[3] === "state") {
        if (!token) return json(403, { error: "Bad token." });
        const result = await ctx.runQuery(fn.getState, { runId, token });
        return json(200, result);
      }
      if (parts.length === 4 && parts[3] === "remote-check") {
        if (!token) return json(403, { error: "Bad token." });
        const result = await ctx.runQuery(fn.latestRemoteCheck, { runId, token });
        return json(200, result);
      }
      return json(404, { error: "Not found" });
    } catch (err) {
      return failure(err);
    }
  }),
});

http.route({
  pathPrefix: "/api/",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    try {
      const url = new URL(request.url);
      const parts = url.pathname.split("/").filter(Boolean);
      const token = url.searchParams.get("token");
      const runId = parts[2] ?? "";
      if (parts[0] !== "api" || parts[1] !== "runs") return json(404, { error: "Not found" });

      if (parts.length === 2) {
        const input = await body(request);
        const amount = Number(input.amountCents);
        if (!Number.isInteger(amount)) return json(400, { error: "amountCents must be an integer" });
        const result = await ctx.runMutation(fn.createRun, { amountCents: amount });
        return json(201, result);
      }
      if (!token) return json(403, { error: "Bad token." });

      if (parts.length === 4 && parts[3] === "cut") {
        const result = await ctx.runMutation(fn.cutRun, { runId, token });
        return json(200, result);
      }
      if (parts.length === 4 && parts[3] === "reset") {
        const result = await ctx.runMutation(fn.resetRun, { runId, token });
        return json(201, result);
      }
      if (parts.length === 4 && parts[3] === "capture") {
        const input = await body(request);
        const result = await ctx.runMutation(fn.beginCapture, {
          runId, token,
          jobId: String(input.jobId ?? ""),
          expectedRevision: Number(input.expectedRevision),
        });
        return json(201, result);
      }
      if (parts.length === 5 && parts[3] === "capture" && parts[4] === "record") {
        const input = await body(request);
        const result = await ctx.runMutation(fn.recordCapture, {
          runId, token,
          jobId: String(input.jobId ?? ""),
          revision: Number(input.revision),
          attachmentId: String(input.attachmentId ?? ""),
          status: input.status as any,
          digest: input.digest == null ? null : String(input.digest),
        });
        return json(200, result);
      }
      if (parts.length === 5 && parts[3] === "capture" && parts[4] === "finish") {
        const input = await body(request);
        const result = await ctx.runMutation(fn.finishCapture, {
          runId, token,
          jobId: String(input.jobId ?? ""),
          revision: Number(input.revision),
        });
        return json(200, result);
      }
      if (parts.length === 4 && parts[3] === "artifact") {
        const input = await body(request);
        const result = await ctx.runMutation(fn.saveArtifact, {
          runId, token,
          revision: Number(input.revision),
          digest: String(input.digest ?? ""),
          html: String(input.html ?? ""),
        });
        return json(200, result);
      }
      if (parts.length === 4 && parts[3] === "acknowledge") {
        const input = await body(request);
        const result = await ctx.runMutation(fn.acknowledge, {
          runId, token,
          revision: Number(input.revision),
          digest: String(input.digest ?? ""),
          reviewerKey: String(input.reviewerKey ?? ""),
        });
        return json(200, result);
      }
      if (parts.length === 4 && parts[3] === "remote-check") {
        const input = await body(request);
        await ctx.runAction(fn.runRemoteCheck, {
          runId, token,
          revision: Number(input.revision),
          digest: String(input.digest ?? ""),
        });
        const result = await ctx.runQuery(fn.latestRemoteCheck, { runId, token });
        return json(200, result);
      }
      return json(404, { error: "Not found" });
    } catch (err) {
      return failure(err);
    }
  }),
});

export default http;
