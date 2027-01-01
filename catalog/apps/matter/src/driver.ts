import {
  ActionError,
  NotReady,
  attemptMs,
  type AppContext,
  type DriverAdd,
  type DriverAddResult,
  type DriverCancelAdd,
  type DriverCommand,
  type DriverRemoval,
} from "@meetsanctum/app-sdk";
import {
  createFoundList,
  takeOwnDevices,
} from "@meetsanctum/app-sdk/driver-kit";
import { eq } from "drizzle-orm";
import { connect, Rejected, type Controller } from "./controller.js";
import {
  candidates,
  inventory,
  interview,
  manual,
  nodeData,
  nodeId,
  outlet,
  registration,
  update,
  type Candidate,
  type NodeData,
} from "./protocol.js";
import { words } from "./words.js";
import { joining, plugs } from "./schema.js";

type Plug = typeof plugs.$inferSelect;
type Pending = typeof joining.$inferSelect;
type Session = {
  controller: Controller;
  fabric: string;
  nodes: Map<string, NodeData>;
};
export type Options = { scanMs?: number; retryMs?: number };

const refuse = (refusal: string) => ({ refused: { refusal } });
const wrong = () => ({
  asks: ["code"],
  refused: { question: "code", refusal: "wrong" },
});
const known = (id?: number) => (id !== undefined && id > 0 ? id : null);

export function createDriver(ctx: AppContext, options: Options) {
  const db = ctx.storage.db;
  const owned = new Map<string, Plug>();
  const attempts = new Map<string, string>();
  let found = new Map<string, Candidate>();
  let pending: Pending | undefined;
  let busy = false;
  let stopped = false;
  let connection: Controller | undefined;
  let session: Session | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let scan: ReturnType<typeof setTimeout> | undefined;
  let path: string;
  const list = createFoundList(ctx, () =>
    [...found]
      .filter(([key]) => !owned.has(key))
      .map(([key, entry]) => ({
        key,
        type: "plug" as const,
        name: entry.device_name?.trim().slice(0, 120) || "Matter",
        secureOnly: "secure",
      })),
  );

  // Keep reports in wire order, including across a fresh inventory.
  let reports = Promise.resolve();
  function enqueue<T>(work: () => Promise<T>) {
    const result = reports.then(work);
    reports = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  function current(s: Session) {
    return !stopped && session === s && !s.controller.closed;
  }
  async function report(s: Session, plug: Plug) {
    if (!current(s) || owned.get(plug.key) !== plug) return;
    const node = s.nodes.get(plug.node);
    const on = node?.attributes[plug.endpoint + "/6/0"];
    if (
      s.fabric !== plug.fabric ||
      !node?.available ||
      outlet(node) !== plug.endpoint ||
      typeof on !== "boolean"
    ) {
      await ctx.devices.report({ key: plug.key, availability: "offline" });
    } else {
      await ctx.devices.report({
        key: plug.key,
        availability: "online",
        states: { switch: { on } },
      });
    }
  }
  async function forget(key: string) {
    owned.delete(key);
    await db.delete(plugs).where(eq(plugs.key, key));
  }
  async function clearPending() {
    await db.delete(joining).where(eq(joining.id, 1));
    pending = undefined;
  }

  async function finish(s: Session, attempt: Pending, node: NodeData) {
    if (
      !current(s) ||
      attempt !== pending ||
      attempt.fabric !== s.fabric ||
      attempt.before.includes(node.node_id)
    )
      return refuse("changed");
    const endpoint = outlet(node);
    if (endpoint === undefined) return refuse("unsupported");
    const plug = {
      key: attempt.key,
      node: node.node_id,
      fabric: s.fabric,
      endpoint,
    };
    await db
      .insert(plugs)
      .values(plug)
      .onConflictDoUpdate({ target: plugs.key, set: plug });
    await ctx.devices.register(registration(plug.key, node));
    owned.set(plug.key, plug);
    await clearPending();
    found.delete(plug.key);
    attempts.delete(plug.key);
    await list.list();
    await report(s, plug);
  }

  // The controller is exclusive to this app. After a lost reply, only a
  // single new node on the original fabric can complete the saved attempt.
  function matches(attempt: Pending, node: NodeData) {
    return (
      (attempt.vendor === null ||
        node.attributes["0/40/2"] === attempt.vendor) &&
      (attempt.product === null ||
        node.attributes["0/40/4"] === attempt.product)
    );
  }
  async function rollback(s: Session, node: NodeData, attempt: Pending) {
    try {
      await s.controller.call("remove_node", { node_id: node.node_id });
      await clearPending();
    } catch {
      // Retry only within the saved attempt's deadline. A refused cleanup
      // must not stop saved plugs from starting, or expose pairing details.
      ctx.log("Could not remove the newly joined unsupported Matter device");
      if (Date.now() - attempt.started >= attemptMs) await clearPending();
    }
  }
  async function recover(s: Session) {
    const attempt = pending;
    if (!attempt || busy || !current(s)) return;
    if (attempt.fabric !== s.fabric) return clearPending();
    const added = [...s.nodes.values()].filter(
      (node) => !attempt.before.includes(node.node_id),
    );
    if (added.length === 1) {
      const node = added[0]!;
      if (matches(attempt, node)) {
        const result = interview(node);
        if (typeof result === "number") {
          await finish(s, attempt, node);
          return;
        }
        if (result === "unsupported") return rollback(s, node, attempt);
      }
    }
    if (Date.now() - attempt.started >= attemptMs) await clearPending();
  }

  async function event(s: Session, name: string, data: unknown) {
    if (!current(s)) return;
    let id: string;
    if (name === "node_updated" || name === "node_added") {
      const node = nodeData.parse(data);
      id = node.node_id;
      s.nodes.set(id, node);
    } else if (name === "node_removed") {
      id = nodeId.parse(data);
      s.nodes.delete(id);
    } else if (name === "attribute_updated") {
      const [nodeId, path, value] = update.parse(data);
      id = nodeId;
      const node = s.nodes.get(id);
      if (!node || (!/^\d+\/(6|29)\/0$/.test(path) && path !== "0/29/3"))
        return;
      node.attributes[path] = value;
    } else return;
    for (const plug of owned.values())
      if (plug.node === id) await report(s, plug);
    if (pending) await recover(s);
  }

  async function discover(s: Session) {
    const next = candidates(
      await s.controller.call("discover_commissionable_nodes"),
    );
    if (!current(s)) return;
    found = next;
    for (const key of attempts.keys())
      if (!found.has(key)) attempts.delete(key);
    await list.list();
  }

  async function poll(s: Session) {
    try {
      if (!busy) {
        if (pending) await enqueue(() => recover(s));
        await discover(s);
      }
    } catch {
      if (current(s)) {
        found.clear();
        await list.list();
      }
    } finally {
      if (current(s))
        scan = setTimeout(() => void poll(s), options.scanMs ?? 12000);
    }
  }

  function reconnect() {
    if (stopped || retry) return;
    retry = setTimeout(() => {
      retry = undefined;
      void open().catch(reconnect);
    }, options.retryMs ?? 5000);
  }

  async function open() {
    const socket: Controller = connect(
      path,
      (name, data) => {
        const s = session;
        if (s?.controller === socket)
          void enqueue(() => event(s, name, data)).catch(() => socket.close());
      },
      () => {
        if (connection !== socket) return;
        session = undefined;
        attempts.clear();
        found.clear();
        clearTimeout(scan);
        if (!stopped) {
          void list.list();
          void enqueue(async () => {
            for (const key of owned.keys())
              await ctx.devices.report({ key, availability: "offline" });
          });
          reconnect();
        }
      },
    );
    connection = socket;
    try {
      const fabric = await socket.ready;
      const s: Session = { controller: socket, fabric, nodes: new Map() };
      session = s;
      await enqueue(async () => {
        const initial = await socket.call("start_listening");
        if (!current(s)) return;
        for (const node of inventory.parse(initial))
          s.nodes.set(node.node_id, node);
        for (const plug of owned.values()) await report(s, plug);
        await recover(s);
      });
      if (current(s)) void poll(s);
    } catch (error) {
      socket.close();
      throw error;
    }
  }

  async function add({
    key,
    answers,
    attempt,
  }: DriverAdd): Promise<DriverAddResult> {
    const s = session;
    if (!s || !current(s) || !attempt || owned.has(key) || !found.has(key))
      return refuse("changed");
    if (busy || pending) return refuse("busy");
    if (answers.code === undefined) {
      attempts.set(key, attempt);
      return { asks: ["code"] };
    }
    if (attempts.get(key) !== attempt) return refuse("changed");
    const code = answers.code.replace(/[ -]/g, "");
    if (!/^\d{11}$/.test(code)) return wrong();
    busy = true;
    try {
      const decoded = manual.parse(
        await s.controller.call("parse_onboarding_payload", { code }),
      );
      await discover(s);
      const candidate = found.get(key);
      if (!candidate || attempts.get(key) !== attempt || !current(s))
        return refuse("changed");
      if (candidate.long_discriminator >> 8 !== decoded.short_discriminator)
        return wrong();
      const record: Pending = {
        id: 1,
        key,
        fabric: s.fabric,
        before: [...s.nodes.keys()],
        vendor: known(candidate.vendor_id),
        product: known(candidate.product_id),
        started: Date.now(),
      };
      await db.insert(joining).values(record);
      pending = record;
      if (!current(s) || attempts.get(key) !== attempt) {
        await clearPending();
        return refuse("changed");
      }
      const node = nodeData.parse(
        await s.controller.call(
          "commission_on_network",
          {
            setup_pin_code: decoded.setup_pin_code,
            filter_type: 2,
            filter: candidate.long_discriminator,
            discovery_timeout_s: 15,
          },
          40000,
        ),
      );
      return await enqueue(async () => {
        if (!current(s)) return refuse("changed");
        if (record.before.includes(node.node_id)) {
          await clearPending();
          return refuse("changed");
        }
        // Missing identity attributes can also be part of an unfinished interview.
        const identityMissing =
          (record.vendor !== null && node.attributes["0/40/2"] === undefined) ||
          (record.product !== null && node.attributes["0/40/4"] === undefined);
        const result = interview(node);
        if (
          result === "unsupported" ||
          (!identityMissing && !matches(record, node))
        ) {
          // Undo only our own newly commissioned membership.
          await rollback(s, node, record);
          return refuse("unsupported");
        }
        // A change can arrive between node_added and the command reply.
        if (!s.nodes.has(node.node_id)) s.nodes.set(node.node_id, node);
        if (result === "incomplete" || identityMissing) return refuse("failed");
        return finish(s, record, node);
      });
    } catch (error) {
      if (error instanceof Rejected) {
        if (pending) await clearPending();
        if (error.badCode) return wrong();
        return refuse("failed");
      }
      return refuse("failed");
    } finally {
      busy = false;
    }
  }

  return {
    async start() {
      const socket = (await ctx.services.connection("matter-server")).unix;
      if (!socket) throw new Error("Missing Matter Server socket");
      path = socket.path;
      pending = await db.select().from(joining).get();
      const saved = new Map(
        (await db.select().from(plugs)).map((plug) => [plug.key, plug]),
      );
      await takeOwnDevices(ctx, {
        take: async ({ key }) => {
          const plug = saved.get(key);
          if (plug) owned.set(key, plug);
          else await ctx.devices.report({ key, availability: "offline" });
        },
        removed: ({ key }) => forget(key),
      });
      await open().catch(() => {
        throw new NotReady(words("waiting"));
      });
    },
    async stop() {
      stopped = true;
      clearTimeout(scan);
      clearTimeout(retry);
      connection?.close();
      await list.stop();
      await reports;
    },
    async resume() {
      const s = session;
      if (s)
        await enqueue(async () => {
          for (const plug of owned.values()) await report(s, plug);
        });
      await list.list();
    },
    add,
    async cancelAdd({ attempt, key }: DriverCancelAdd) {
      if (attempts.get(key) === attempt) attempts.delete(key);
    },
    async command({ key, capability, kind, command }: DriverCommand) {
      const plug = owned.get(key);
      if (
        !plug ||
        kind !== "switch" ||
        capability !== "switch" ||
        !("on" in command) ||
        typeof command.on !== "boolean"
      )
        throw new ActionError("not_found", "Unknown switch");
      const s = session;
      const node = s?.nodes.get(plug.node);
      if (
        !s ||
        !current(s) ||
        plug.fabric !== s.fabric ||
        !node?.available ||
        outlet(node) !== plug.endpoint
      )
        throw new Error("Plug unavailable");
      await s.controller.call("device_command", {
        node_id: plug.node,
        endpoint_id: plug.endpoint,
        cluster_id: 6,
        command_name: command.on ? "On" : "Off",
        payload: {},
        response_type: null,
      });
      const attribute_path = plug.endpoint + "/6/0";
      await s.controller.call(
        "read_attribute",
        { node_id: plug.node, attribute_path },
        8000,
        (read) =>
          enqueue(async () => {
            if (!current(s) || !read || typeof read !== "object")
              throw new Error("Plug unavailable");
            const value = (read as Record<string, unknown>)[attribute_path];
            if (typeof value !== "boolean")
              throw new Error("Missing switch state");
            await event(s, "attribute_updated", [
              plug.node,
              attribute_path,
              value,
            ]);
          }),
      );
    },
    async remove({ key, force }: DriverRemoval) {
      const s = session;
      const plug = owned.get(key);
      if (!plug) return;
      if (
        s &&
        current(s) &&
        s.fabric === plug.fabric &&
        s.nodes.has(plug.node)
      ) {
        try {
          await s.controller.call("remove_node", { node_id: plug.node });
        } catch {
          if (!force) throw new Error("Could not remove the plug");
        }
      } else if (!force) throw new Error("Plug unavailable");
      await forget(key);
    },
  };
}
