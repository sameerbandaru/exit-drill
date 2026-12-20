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
  beginRemoteCheck: makeFunctionReference<"mutation">("demoSource:beginRemoteCheck"),
  latestRemoteCheck: makeFunctionReference<"query">("demoSource:latestRemoteCheck"),
  runRemoteCheck: makeFunctionReference<"action">("remoteCheck:run"),
};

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
