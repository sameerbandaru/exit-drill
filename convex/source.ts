import { internalActionGeneric, internalMutationGeneric, makeFunctionReference, queryGeneric } from "convex/server";
import { ConvexError, v } from "convex/values";

const url = "https://support.zendesk.com/hc/en-us/articles/4408821088282-How-can-I-download-all-attachments-in-a-ticket";
const statement = "JSON export of tickets, which contains links to the various attachments";
function isArticle(value: unknown): boolean {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const target = new URL(value);
    return target.origin === "https://support.zendesk.com" &&
      !target.username && !target.password &&
      /^\/hc\/en-us\/articles\/4408821088282(?:-[A-Za-z0-9-]+)?\/?$/.test(target.pathname);
  } catch {
    return false;
  }
}

function supportsStatement(markdown: string): boolean {
  if (markdown.length > 500_000) return false;
  const visible = markdown
    .replace(/<!--[^]*?-->|^[ \t]*```[^\n]*\n[^]*?^[ \t]*```[^\n]*$/gm, " ")
    .replace(/!?\[([^\]\n]{1,300})\]\([^()\n]{1,1200}\)/g, (_, label: string, offset: number, input: string) =>
      input[offset] === "!" ? " " : label)
    .replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g, "$1$2");
  return visible.split(/\r?\n[ \t]*\r?\n/).some((paragraph) =>
    paragraph.replace(/\s+/g, " ").includes("can perform a " + statement + " as "));
}

const evidence = v.object({ url: v.string(), quote: v.string(), at: v.number() });

// One fixed article for the whole deployment. A transactional read and write
// reserves the next provider call even if two browsers check simultaneously.
export const reserve = internalMutationGeneric({
  args: {},
  handler: async ({ db }) => {
    const row = await db.query("sources").unique();
    const at = Date.now();
    if (row) {
      const age = at - row.attemptedAt;
      if (row.quote === statement && age < 86400000) {
        return { at: row.attemptedAt, quote: statement };
      }
      if (age < 900000) throw new ConvexError("Source check pending or recently attempted. Try again later.");
      await db.replace(row._id, { attemptedAt: at });
    } else {
      await db.insert("sources", { attemptedAt: at });
    }
    return { at, quote: null };
  },
});

export const record = internalMutationGeneric({
  args: { at: v.number() },
  handler: async ({ db }, { at }) => {
    const row = await db.query("sources").unique();
    if (!row || row.attemptedAt !== at) throw new ConvexError("Source check expired.");
    await db.patch(row._id, { quote: statement });
  },
});

export const read = queryGeneric({
  args: {},
  returns: v.union(evidence, v.null()),
  handler: async ({ db }) => {
    const row = await db.query("sources").unique();
    return row?.quote === statement ? { url, quote: statement, at: row.attemptedAt } : null;
  },
});

const fail = (reason: string) => new ConvexError("Could not verify Zendesk attachment evidence: " + reason + ".");

export const inspect = internalActionGeneric({
  args: {},
  returns: evidence,
  handler: async (ctx) => {
    if (process.env.FIRECRAWL_OPERATOR_ENABLED !== "1") throw new ConvexError("Operator refresh is disabled.");
    const key = process.env.FIRECRAWL_API_KEY?.trim();
    if (!key) throw new ConvexError("Source checking is not configured.");
    const { at, quote } = await ctx.runMutation(makeFunctionReference<"mutation">("source:reserve"), {});
    if (quote) return { url, quote, at };
    let response: Response;
    try {
      response = await fetch("https://api.firecrawl.dev/v2/scrape", {
        method: "POST", redirect: "error",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({ url, formats: ["markdown"], proxy: "basic", onlyMainContent: true, maxAge: 0, timeout: 20000 }),
      });
    } catch (err) {
      throw fail(err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError") ? "request timeout" : "request failed");
    }
    if (!response.ok) {
      throw fail(response.status === 408 || response.status === 504 ? "request timeout (HTTP " + response.status + ")" : "HTTP " + response.status);
    }
    let result;
    try {
      result = await response.json();
    } catch {
      throw fail("malformed response");
    }
    const data = result?.data;
    const meta = data?.metadata;
    if (result?.success !== true || typeof data?.markdown !== "string" || !meta || typeof meta !== "object") throw fail("invalid scrape response");
    if (typeof meta.statusCode !== "number") throw fail("missing page status");
    if (meta.statusCode !== 200) throw fail("unexpected page status");
    if (meta.error) throw fail("provider reported a page error");
    if (!isArticle(meta.url ?? meta.sourceURL) || (meta.sourceURL != null && !isArticle(meta.sourceURL))) throw fail("unexpected source URL");
    if (!supportsStatement(data.markdown)) throw fail("supporting phrase missing");
    await ctx.runMutation(makeFunctionReference<"mutation">("source:record"), { at });
    return { url, quote: statement, at };
  },
});



