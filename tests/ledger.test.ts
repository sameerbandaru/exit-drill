/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { anyApi } from "convex/server";
import { expect, test } from "vitest";
import schema from "../convex/schema";

const setup = () => convexTest(schema, {
  "../convex/_generated/api.ts": async () => ({}),
  ...import.meta.glob("../convex/*.ts"),
});
const room = "1".repeat(64);
const first = { room, actor: "a".repeat(64) };
const second = { room, actor: "b".repeat(64) };
const { read, write } = anyApi.drills!;

test("approval is bound to latest verified revision and a different reviewer key", async () => {
  const t = setup();
  expect(await t.query(read!, first)).toEqual({
    state: "ready", revision: 0, canApprove: false, events: [],
  });
  const approve = { state: "approved", expectedRevision: 2 };
  await t.mutation(write!, { ...first, state: "missing", expectedRevision: 0 });
  await t.mutation(write!, { ...first, state: "verified", expectedRevision: 1 });
  expect((await t.query(read!, first)).canApprove).toBe(false);
  expect((await t.query(read!, second)).canApprove).toBe(true);
  await expect(t.mutation(write!, { ...first, ...approve })).rejects.toThrow(/different reviewer/);
  await t.mutation(write!, { ...second, ...approve });
  await expect(t.mutation(write!, { ...second, ...approve })).rejects.toThrow(/changed/);
  for (const state of ["ready", "missing", "changed", "verified", "approved"]) {
    await expect(t.mutation(write!, { ...first, state, expectedRevision: 3 })).rejects.toThrow();
  }
  const result = await t.query(read!, second);
  expect(result.events.map((e: { state: string }) => e.state)).toEqual(["missing", "verified", "approved"]);
  expect(Object.keys(result.events[0]).sort()).toEqual(["at", "state"]);
  expect((await t.query(read!, { ...second, room: "2".repeat(64) })).revision).toBe(0);
  const rows = await t.run(ctx => ctx.db.query("drillEvents").collect());
  for (const key of [room, first.actor, second.actor]) expect(JSON.stringify(rows)).not.toContain(key);
});

test("invalid keys and failed results cannot authorize approval", async () => {
  const t = setup();
  for (const actor of ["x", room, "A".repeat(64)]) {
    await expect(t.query(read!, { room, actor })).rejects.toThrow(/Invalid/);
  }
  for (const [expectedRevision, state] of ["missing", "changed"].entries()) {
    await t.mutation(write!, { ...first, state, expectedRevision });
    await expect(t.mutation(write!, {
      ...second, state: "approved", expectedRevision: expectedRevision + 1,
    })).rejects.toThrow(/different reviewer/);
  }
});

test("no skipping, rewinding or replacing verification, even with a second key", async () => {
  const t = setup();
  const steps = ["missing", "changed", "changed", "verified", "approved"];
  for (const [expectedRevision, state] of steps.entries()) {
    const blocked = [
      ["ready", "changed", "verified", "approved"],
      ["ready", "missing", "approved"],
      ["ready", "missing", "approved"],
      ["ready", "missing", "approved"],
      ["ready", "missing", "changed", "verified"],
    ][expectedRevision]!;
    for (const invalid of blocked) {
      await expect(t.mutation(write!, { ...second, state: invalid, expectedRevision })).rejects.toThrow();
    }
    await t.mutation(write!, { ...(state === "approved" ? second : first), state, expectedRevision });
  }
  expect((await t.query(read!, first)).revision).toBe(steps.length);
});
