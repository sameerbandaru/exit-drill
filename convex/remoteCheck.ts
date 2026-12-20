"use node";

import { Daytona } from "@daytona/sdk";
import { internalActionGeneric, makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import { formatUsd, secondAmount } from "./fixture";
import { OFFLINE_CHECK_SCRIPT } from "./offlineCheckScript";

const fn = {
  beginRemoteCheck: makeFunctionReference<"mutation">("demoSource:beginRemoteCheck"),
  finishRemoteCheck: makeFunctionReference<"mutation">("demoSource:finishRemoteCheck"),
  getArtifact: makeFunctionReference<"query">("demoSource:getArtifact"),
};

type FinishArgs = {
  runId: string;
  revision: number;
  artifactDigest: string;
  status: "unavailable" | "passed" | "failed";
  finishedAt: number;
  screenshotId: any;
  checks: { name: string; ok: boolean; detail: string }[];
  attemptedRequests: string[];
  error: string | null;
  sandboxId: string | null;
};

export const run = internalActionGeneric({
  args: {
    runId: v.string(),
    token: v.string(),
    revision: v.number(),
    digest: v.string(),
  },
  handler: async (ctx, args) => {
    const begun: any = await ctx.runMutation(fn.beginRemoteCheck, {
      runId: args.runId,
      token: args.token,
      revision: args.revision,
      digest: args.digest,
    });
    if (begun.existing) {
      return { status: begun.status, existing: true };
    }

    const artifact: any = await ctx.runQuery(fn.getArtifact, {
      runId: args.runId,
      token: args.token,
      revision: args.revision,
      digest: args.digest,
    });
    if (!artifact) {
      await ctx.runMutation(fn.finishRemoteCheck, {
        runId: args.runId,
        revision: args.revision,
        artifactDigest: args.digest,
        status: "failed",
        finishedAt: Date.now(),
        screenshotId: null,
        checks: [],
        attemptedRequests: [],
        error: "Artifact not found.",
        sandboxId: null,
      });
      return { status: "failed", existing: false };
    }

    const apiKey = process.env.DAYTONA_API_KEY?.trim();
    if (!apiKey) {
      await ctx.runMutation(fn.finishRemoteCheck, {
        runId: args.runId,
        revision: args.revision,
        artifactDigest: args.digest,
        status: "unavailable",
        finishedAt: Date.now(),
        screenshotId: null,
        checks: [],
        attemptedRequests: [],
        error: "Remote check unavailable: DAYTONA_API_KEY is not configured.",
        sandboxId: null,
      });
      return { status: "unavailable", existing: false };
    }

    const amountA = formatUsd(artifact.amountCents);
    const amountB = formatUsd(secondAmount(artifact.amountCents));
    const expected = {
      digest: args.digest,
      amounts: { "4821": amountA, "4822": amountB },
      tickets: {
        "4821": { filename: "refund-agreement.txt", amount: amountA, otherAmount: amountB },
        "4822": { filename: "refund-agreement.txt", amount: amountB, otherAmount: amountA },
      },
      missing: { ticketId: "4825", filename: "statement-4825.txt" },
    };

    let daytona: Daytona | null = null;
    let sandbox: any = null;
    let screenshotId: any = null;
    let sandboxId: string | null = null;
    let finishArgs: FinishArgs = {
      runId: args.runId,
      revision: args.revision,
      artifactDigest: args.digest,
      status: "failed",
      finishedAt: Date.now(),
      screenshotId: null,
      checks: [],
      attemptedRequests: [],
      error: "Remote check did not complete.",
      sandboxId: null,
    };

    try {
      daytona = new Daytona({ apiKey, requestTimeoutSeconds: 60 });
      const image = process.env.DAYTONA_IMAGE?.trim();
      // Daytona project API keys in this account authenticate against the v0 API.
      sandbox = image
        ? await daytona.v0.create({ image }, { timeout: 120 })
        : await daytona.v0.create(undefined, { timeout: 120 });
      sandboxId = typeof sandbox.id === "string" ? sandbox.id : null;

      await sandbox.fs.uploadFile(Buffer.from(artifact.html, "utf8"), "/tmp/exit-drill-artifact.html");
      await sandbox.fs.uploadFile(Buffer.from(JSON.stringify(expected), "utf8"), "/tmp/exit-drill-expected.json");
      await sandbox.fs.uploadFile(Buffer.from(OFFLINE_CHECK_SCRIPT, "utf8"), "/tmp/exit-drill-offline-check.cjs");

      const command = [
        "cd /tmp",
        "(node -e \"require('playwright')\" >/dev/null 2>&1 || npm install --no-save playwright@1.66.1 --no-audit --no-fund >/dev/null 2>&1)",
        "node /tmp/exit-drill-offline-check.cjs /tmp/exit-drill-artifact.html /tmp/exit-drill-expected.json /tmp/out",
      ].join(" && ");
      const execution = await sandbox.process.executeCommand(command, undefined, undefined, 240);

      let parsed: any = null;
      try {
        const resultBuffer = await sandbox.fs.downloadFile("/tmp/out/result.json");
        parsed = JSON.parse(Buffer.from(resultBuffer).toString("utf8"));
      } catch {
        parsed = null;
      }

      let screenshotBytes: Uint8Array | null = null;
      try {
        const screenshotBuffer = await sandbox.fs.downloadFile("/tmp/out/offline.png");
        screenshotBytes = new Uint8Array(screenshotBuffer);
      } catch {
        screenshotBytes = null;
      }
      if (screenshotBytes && screenshotBytes.length > 0) {
        const copy = new Uint8Array(screenshotBytes.byteLength);
        copy.set(screenshotBytes);
        screenshotId = await ctx.storage.store(new Blob([copy.buffer], { type: "image/png" }));
      }

      if (parsed && Array.isArray(parsed.checks)) {
        finishArgs = {
          runId: args.runId,
          revision: args.revision,
          artifactDigest: args.digest,
          status: parsed.ok ? "passed" : "failed",
          finishedAt: Date.now(),
          screenshotId,
          checks: parsed.checks.map((c: any) => ({
            name: String(c?.name ?? "check"),
            ok: Boolean(c?.ok),
            detail: String(c?.detail ?? "").slice(0, 500),
          })),
          attemptedRequests: Array.isArray(parsed.attemptedRequests)
            ? parsed.attemptedRequests.map((u: any) => String(u).slice(0, 500)).slice(0, 50)
            : [],
          error: parsed.ok ? null : "One or more offline checks failed.",
          sandboxId,
        };
      } else {
        const output = (execution?.result || execution?.artifacts?.stdout || "").toString();
        finishArgs = {
          ...finishArgs,
          status: "failed",
          finishedAt: Date.now(),
          screenshotId,
          error: ("Remote check failed (exit " + String(execution?.exitCode ?? "unknown") + "): " + output).slice(0, 500),
          sandboxId,
        };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      finishArgs = {
        ...finishArgs,
        status: "failed",
        finishedAt: Date.now(),
        screenshotId,
        error: ("Remote check unavailable or failed: " + message).slice(0, 500),
        sandboxId,
      };
    } finally {
      if (daytona && sandbox) {
        try { await daytona.v0.delete(sandbox, 60, true); } catch {}
      }
      if (daytona) {
        try { await daytona.close(); } catch {}
      }
    }

    try {
      await ctx.runMutation(fn.finishRemoteCheck, finishArgs);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!/stale/i.test(message)) throw err;
      return { status: "stale", existing: false };
    }
    return { status: finishArgs.status, existing: false };
  },
});
