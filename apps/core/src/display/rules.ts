import { livePath } from "@meetsanctum/auth-protocol";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { BlockList, isIP } from "node:net";

import { loginFlowPath } from "./home-assistant.js";

// What the display port answers, and whom. Wall displays reach the core there
// over plain HTTP, so it keeps to what a display needs, from the home's own
// networks only:
//
// - Private source addresses only, so a display on the home's IoT network
//   gets through and nothing from the internet does, even through a port
//   forwarded by mistake.
// - A Host that is an address or a .local name, never a web site's own, so a
//   page elsewhere can't reach the port by pointing its name at the home's
//   network (DNS rebinding).
// - Before a token, only what a pairing display calls and the shell it
//   loads. Claiming a home, signing in with a password, redeeming an invite
//   and an AI agent collecting its setup or calling the MCP endpoint are
//   refused there: a display joins with a code alone.
//
// Behind them, every route takes a display's token only (auth/clients.ts).

const homeNetworks = new BlockList();
homeNetworks.addSubnet("10.0.0.0", 8, "ipv4");
homeNetworks.addSubnet("172.16.0.0", 12, "ipv4");
homeNetworks.addSubnet("192.168.0.0", 16, "ipv4");
homeNetworks.addSubnet("169.254.0.0", 16, "ipv4");
homeNetworks.addSubnet("127.0.0.0", 8, "ipv4");
homeNetworks.addSubnet("fc00::", 7, "ipv6");
homeNetworks.addSubnet("fe80::", 10, "ipv6");
homeNetworks.addAddress("::1", "ipv6");

/** An address as people know it: an IPv4 one a dual-stack socket mapped into IPv6 comes out plain. */
export function plainAddress(address: string) {
  return /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] ?? address;
}

/** Whether an address is on a home's own networks, as a display's is. */
export function isHomeAddress(address: string | undefined) {
  if (!address) return false;
  const plain = plainAddress(address);
  const family = isIP(plain);
  if (family === 0) return false;
  return homeNetworks.check(plain, family === 4 ? "ipv4" : "ipv6");
}

/** Whether a Host names the host the way a display can: an address, or a .local name. */
export function isHostName(hostname: string | undefined) {
  if (!hostname) return false;
  const name = hostname.replace(/^\[(.*)\]$/, "$1").toLowerCase();
  return isIP(name) !== 0 || name === "localhost" || name.endsWith(".local");
}

/** The routes the display port answers without a token. */
export const displayOpenRoutes: ReadonlySet<string> = new Set([
  "/api/health",
  "/api/auth/status",
  "/api/auth/pair/request",
  "/api/auth/pair/poll",
  "/api/auth/pair/answer",
  "/api/auth/pair/bind",
  livePath,
  "/pages/:ticket/kit/:digest/*",
  "/pages/:ticket/apps/:appId/:digest/*",
  // The shell, which the display port serves itself (shell.ts).
  "/",
  "/*",
  // Home Assistant's check, answered only while compatibility is on
  // (home-assistant.ts).
  loginFlowPath,
]);

function refusal(request: FastifyRequest) {
  if (!isHomeAddress(request.socket.remoteAddress)) return 403;
  if (!isHostName(request.hostname)) return 421;
  const route = request.routeOptions;
  // The MCP endpoint is an agent's, and agents pair over HTTPS alone.
  if (route.config?.agent) return 404;
  if (route.config?.public && !displayOpenRoutes.has(route.url ?? "")) {
    return 404;
  }
  return null;
}

/** Registers the display port's rules, before any other hook that answers. */
export function registerDisplayRules(app: FastifyInstance) {
  app.addHook("onRequest", async (request, reply) => {
    const status = refusal(request);
    if (status === null) return;
    return reply
      .code(status)
      .header("cache-control", "no-store")
      .send({ error: status === 404 ? "not_found" : "forbidden" });
  });
}
