import { transitionError } from "./transitions";
import {
  mutationGeneric, queryGeneric,
  type DataModelFromSchemaDefinition, type GenericDatabaseReader,
} from "convex/server";
import { ConvexError, v } from "convex/values";
import { type default as schema, drillState } from "./schema";

const credentials = { room: v.string(), actor: v.string() };

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

async function identify({ room, actor }: { room: string; actor: string }) {
  const key = /^[a-f0-9]{64}$/;
  if (!key.test(room) || !key.test(actor) || room === actor) {
    throw new ConvexError("Invalid room or reviewer key");
  }
  return { roomHash: await digest(room), actorHash: await digest(room + ":" + actor) };
}

function latest(db: GenericDatabaseReader<DataModelFromSchemaDefinition<typeof schema>>, roomHash: string) {
  return db.query("drillEvents")
    .withIndex("by_room_revision", q => q.eq("roomHash", roomHash))
    .order("desc");
}

export const read = queryGeneric({
  args: credentials,
  handler: async ({ db }, args) => {
    const { roomHash, actorHash } = await identify(args);
    const rows = await latest(db, roomHash).take(50);
    const head = rows[0];
    return {
      revision: head?.revision ?? 0,
      state: head?.state ?? "ready",
      canApprove: head?.state === "verified" && head.actorHash !== actorHash,
      events: rows.reverse().map(({ at, state }) => ({ at, state })),
    };
  },
});

export const write = mutationGeneric({
  args: { ...credentials, expectedRevision: v.number(), state: drillState },
  handler: async ({ db }, args) => {
    const keys = await identify(args);
    // Reading the index head inside this mutation makes competing appends conflict.
    const head = await latest(db, keys.roomHash).first();
    const revision = head?.revision ?? 0;
    if (args.expectedRevision !== revision) {
      throw new ConvexError("Drill changed. Review the latest result.");
    }
    const error = transitionError(head?.state ?? "ready", args.state, head?.actorHash === keys.actorHash);
    if (error) throw new ConvexError(error);
    await db.insert("drillEvents", {
      ...keys, revision: revision + 1, state: args.state, at: Date.now(),
    });
    return { revision: revision + 1 };
  },
});
