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

export default defineSchema({
  sources,
  drillEvents: defineTable({
    roomHash: v.string(),
    actorHash: v.string(),
    revision: v.number(),
    state: drillState,
    at: v.number(),
  }).index("by_room_revision", ["roomHash", "revision"]),
});
