import type { Infer } from "convex/values";
import type { drillState } from "./schema";

export type State = Infer<typeof drillState>;

export function transitionError(from: State, to: State, sameActor: boolean): string | null {
  if (to === "approved") {
    return from === "verified" && !sameActor
      ? null : "A different reviewer must approve a verified result.";
  }
  if (from === "ready" && to === "missing") return null;
  if ((from === "missing" || from === "changed") &&
      (to === "changed" || to === "verified")) return null;
  return "Invalid drill transition. Review the latest result or start a new drill.";
}
