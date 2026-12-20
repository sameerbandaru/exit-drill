import { defineTable } from "convex/server";
import { v } from "convex/values";

export const sources = defineTable({
  attemptedAt: v.number(),
  quote: v.optional(v.string()),
});
