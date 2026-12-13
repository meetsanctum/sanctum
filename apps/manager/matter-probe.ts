// Runs once as the unprivileged user in the service's filtered network holder.
// Only the summary leaves this process. No device names, addresses or packets
// are logged, and no advertised destination receives a probe.
import { createSocket } from "node:dgram";
import { BlockList, isIPv6 } from "node:net";
import { networkInterfaces } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import dns from "dns-packet";

const matter = ["_matter._tcp.local", "_matterc._udp.local"];
const thread = "_meshcop._udp.local";
const browse = "_services._dns-sd._udp.local";
const query = dns.encode({
  type: "query",
  questions: [...matter, thread, browse].map((name) => ({
    name,
    type: "PTR" as const,
  })),
});

type Multicast = "observed" | "quiet" | "blocked" | "unavailable";

// PTR, SRV and AAAA can come in different packets. Only consider addresses
// linked to an actual Matter instance, never an unrelated additional record.
export function observations() {
  const instances = new Set<string>();
  const targets = new Map<string, string>();
  const addresses = new Map<string, Set<string>>();
  let borderRouter = false;
  let remaining = 1024;
  function receive(message: Buffer) {
    if (message.length < 12 || message.length > 9000 || remaining <= 0)
      return false;
    // Bound the decoder's work before it allocates arrays from DNS counts.
    let records = 0;
    for (let offset = 4; offset < 12; offset += 2)
      records += message.readUInt16BE(offset);
    if (records > 256) return false;
    try {
      const packet = dns.decode(message);
      if (
        packet.type !== "response" ||
        (packet.flags! & 15) !== 0 ||
        packet.flag_tc
      )
        return false;
      let relevant = false;
      for (const record of [
        ...(packet.answers ?? []),
        ...(packet.additionals ?? []),
      ]) {
        if (record.type === "OPT" || record.class !== "IN" || !record.ttl)
          continue;
        if (--remaining < 0) break;
        const name = record.name.toLowerCase();
        if (record.type === "PTR") {
          const instance = record.data.toLowerCase();
          if (name === browse && instance.endsWith(".local")) relevant = true;
          if (!instance.endsWith("." + name)) continue;
          if (name === thread) borderRouter = relevant = true;
          if (matter.includes(name)) {
            instances.add(instance);
            relevant = true;
          }
        } else if (record.type === "SRV" && record.data.port) {
          targets.set(name, record.data.target.toLowerCase());
        } else if (record.type === "AAAA" && isIPv6(record.data)) {
          const values = addresses.get(name) ?? new Set<string>();
          values.add(record.data);
          addresses.set(name, values);
        }
      }
      return relevant;
    } catch {
      return false;
    }
  }
  return {
    receive,
    router: () => borderRouter,
    peers: () => {
      const peers = new Set<string>();
      for (const instance of instances) {
        const target = targets.get(instance);
        if (target)
          for (const address of addresses.get(target) ?? []) peers.add(address);
      }
      return peers;
    },
  };
}

async function listen(
  type: "udp4" | "udp6",
  local: string[],
  seen: ReturnType<typeof observations>,
): Promise<Multicast> {
  const v6 = type === "udp6";
  const iface = v6 ? "::%eth0" : local.find((address) => !isIPv6(address));
  if (!iface || (v6 && !local.some(isIPv6))) return "unavailable";
  const group = v6 ? "ff02::fb" : "224.0.0.251";
  const socket = createSocket({ type, reuseAddr: true, ipv6Only: v6 });
  let result: Multicast = "unavailable";
  function fail(error: NodeJS.ErrnoException) {
    result =
      error.code === "EPERM" || error.code === "EACCES"
        ? "blocked"
        : "unavailable";
  }
  socket.on("error", fail);
  socket.on("message", (message, peer) => {
    if (peer.port !== 5353 || local.includes(peer.address.split("%")[0]!))
      return;
    if (seen.receive(message) && result === "quiet") result = "observed";
  });
  function ask() {
    socket.send(query, 5353, v6 ? group + "%eth0" : group, (error) => {
      if (error) fail(error);
    });
  }
  try {
    socket.bind(5353, () => {
      try {
        socket.addMembership(group, iface);
        socket.setMulticastInterface(iface);
        socket.setMulticastTTL(255);
        socket.setMulticastLoopback(false);
        result = "quiet";
        ask();
      } catch (error) {
        fail(error as NodeJS.ErrnoException);
      }
    });
    await delay(1000);
    if ((result as Multicast) === "quiet") ask();
    await delay(1200);
    return result;
  } finally {
    socket.close();
  }
}

// UDP connect asks the kernel for a route without sending data. A default
// route alone cannot make a destination outside the grant accessible.
export async function routes(peers: Set<string>, subnet: string) {
  const [prefix, bits] = subnet.split("/");
  const allowed = new BlockList();
  allowed.addSubnet(prefix!, Number(bits), "ipv6");
  allowed.addSubnet("fe80::", 10, "ipv6");
  const counts = { selected: 0, outsideNetwork: 0, unreachable: 0 };
  for (const address of peers) {
    if (!allowed.check(address, "ipv6")) {
      counts.outsideNetwork++;
      continue;
    }
    const socket = createSocket("udp6");
    try {
      const target = /^fe[89ab]/i.test(address) ? address + "%eth0" : address;
      const selected = await new Promise<boolean>((resolve) => {
        socket.once("error", () => resolve(false));
        socket.once("connect", () => resolve(true));
        socket.connect(5540, target);
      });
      if (selected) counts.selected++;
      else counts.unreachable++;
    } finally {
      socket.close();
    }
  }
  return counts;
}

if (import.meta.main) {
  const local = (networkInterfaces().eth0 ?? []).map((info) => info.address);
  const seen = observations();
  const [ipv4, ipv6] = await Promise.all([
    listen("udp4", local, seen),
    listen("udp6", local, seen),
  ]);
  const configured = local.includes(process.argv[2]!);
  const peers = seen.peers();
  console.log(
    JSON.stringify({
      ipv6: configured ? "configured" : "missing",
      multicast: { ipv4, ipv6 },
      thread: seen.router()
        ? "seen"
        : [ipv4, ipv6].includes("observed")
          ? "not-seen"
          : "unknown",
      routes:
        configured && peers.size ? await routes(peers, process.argv[3]!) : null,
    }),
  );
}
