/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as artifact from "../artifact.js";
import type * as demoSource from "../demoSource.js";
import type * as drills from "../drills.js";
import type * as fixture from "../fixture.js";
import type * as http from "../http.js";
import type * as offlineCheckScript from "../offlineCheckScript.js";
import type * as remoteCheck from "../remoteCheck.js";
import type * as source from "../source.js";
import type * as sourceTable from "../sourceTable.js";
import type * as transitions from "../transitions.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  artifact: typeof artifact;
  demoSource: typeof demoSource;
  drills: typeof drills;
  fixture: typeof fixture;
  http: typeof http;
  offlineCheckScript: typeof offlineCheckScript;
  remoteCheck: typeof remoteCheck;
  source: typeof source;
  sourceTable: typeof sourceTable;
  transitions: typeof transitions;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
