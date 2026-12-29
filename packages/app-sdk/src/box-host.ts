import type { BoxCalls } from "./box-calls.js";

// The box's calls, taken from the global the box program left them on. The
// global goes, so only the SDK's modules hold them.

const scope = globalThis as { sanctumBox?: BoxCalls };
if (!scope.sanctumBox) throw new Error("This bundle runs only in a box");

export const box: BoxCalls = scope.sanctumBox;
delete scope.sanctumBox;
