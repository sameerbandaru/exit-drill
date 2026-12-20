/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { afterEach, expect, test, vi } from "vitest";
import schema from "../convex/schema";
import { inspect as inspectDefinition } from "../convex/source";

const setup = () => convexTest(schema, {
  "../convex/_generated/api.ts": async () => ({}),
  ...import.meta.glob("../convex/*.ts"),
});
const inspect = makeFunctionReference<"action">("source:inspect");
const read = makeFunctionReference<"query">("source:read");
const url = "https://support.zendesk.com/hc/en-us/articles/4408821088282-How-can-I-download-all-attachments-in-a-ticket";
const quote = "JSON export of tickets, which contains links to the various attachments";
const markdown = "Accounts can perform a " + quote + " as an API URL.";
function provider(text = markdown, destination = url, statusCode = 200) {
  vi.stubEnv("FIRECRAWL_OPERATOR_ENABLED", "1");
  vi.stubEnv("FIRECRAWL_API_KEY", "mock");
  const request = vi.fn(async () => Response.json({
    success: true, data: { markdown: text, metadata: { statusCode, url: destination } },
  }));
  vi.stubGlobal("fetch", request);
  return request;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("checks only Zendesk, caches only the matching excerpt", async () => {
  const t = setup();
  const request = provider();
  expect(await t.query(read, {})).toBeNull();
  expect(request).not.toHaveBeenCalled();
  const first = await t.action(inspect, {});
  expect(await t.query(read, {})).toEqual(first);
  expect(first).toEqual({ at: expect.any(Number), url, quote });
  expect(await t.action(inspect, {})).toEqual(first);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith("https://api.firecrawl.dev/v2/scrape", expect.objectContaining({
    body: expect.stringContaining(url),
  }));
});
test.each([
  ["Export available", url, 200],
  [markdown, "https://example.org", 200],
  [markdown, url, 403],
] as const)("rejects unsupported evidence and throttles retries %s %s %d", async (text, target, status) => {
  const t = setup();
  const request = provider(text, target, status);
  await expect(t.action(inspect, {})).rejects.toThrow(/Could not verify/);
  await expect(t.action(inspect, {})).rejects.toThrow(/recently attempted/);
  expect(request).toHaveBeenCalledTimes(1);
});

test("inspection is internal and requires explicit operator opt-in", async () => {
  expect(inspectDefinition.isInternal).toBe(true);
  const t = setup();
  const request = provider();
  vi.stubEnv("FIRECRAWL_OPERATOR_ENABLED", "0");
  await expect(t.action(inspect, {})).rejects.toThrow(/Operator refresh is disabled/);
  expect(await t.query(read, {})).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

test("reports HTTP status without exposing the response payload", async () => {
  const t = setup();
  provider();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("private-provider-error", { status: 403 })));
  const failure = t.action(inspect, {});
  await expect(failure).rejects.toThrow(/HTTP 403/);
  await expect(failure).rejects.not.toThrow(/private-provider-error/);
  expect(await t.query(read, {})).toBeNull();
});

test("accepts canonical variants of the same article and visible inline formatting", async () => {
  const t = setup();
  provider("Accounts can perform a **JSON export of tickets**, which contains links to the various\n attachments as an API URL.",
    "https://support.zendesk.com/hc/en-us/articles/4408821088282/");
  expect(await t.action(inspect, {})).toMatchObject({ url, quote });
});

test("does not verify a phrase that appears only in an HTML comment", async () => {
  const t = setup();
  provider("<!-- " + markdown + " -->");
  await expect(t.action(inspect, {})).rejects.toThrow(/supporting phrase missing/);
});
