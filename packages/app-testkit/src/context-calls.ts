import type { AppContext, CoreCalls } from "@meetsanctum/app-sdk";

// The calls a fake core answers behind each context it made, for a boxed app,
// whose own contexts are on the other end of a socket.

const calls = new WeakMap<AppContext, CoreCalls>();

export function keepCalls(ctx: AppContext, core: CoreCalls) {
  calls.set(ctx, core);
  return ctx;
}

export function callsBehind(ctx: AppContext) {
  const core = calls.get(ctx);
  if (!core) throw new Error("Only a driver core's context can start a box");
  const { query: _query, log: _log, ...rest } = core;
  return rest;
}
