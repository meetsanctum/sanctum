import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";

import type { Sighting } from "@meetsanctum/app-sdk";
import { WebSocketServer, type WebSocket } from "ws";

// A Shelly device for the tests, answering Shelly's WebSocket RPC on a
// local port as one of the home's own did, from its recording: what it is,
// how it's set up, how it is, and what it sent while it was recorded. Its
// thermostat heats while it's on and below its target, as a Wall
// Display's does. It can stop answering, drop its connections, answer
// slowly, restart and ask for a password.

type Components = Record<string, Record<string, unknown>>;

export type Recording = {
  deviceInfo: Record<string, unknown>;
  status: Components;
  config: Components;
  methods: string[];
  updates: { at: number; method: string; params: Record<string, unknown> }[];
};

/** One of the recordings in test/recordings, as a copy of its own. */
export function recording(name: string): Recording {
  const file = new URL(`./recordings/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8")) as Recording;
}

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

export class FakeShelly {
  readonly info: Record<string, unknown>;
  readonly config: Components;
  readonly status: Components;
  readonly updates: Recording["updates"];
  /** Every call it was sent, in order. */
  readonly calls: { method: string; params: unknown }[] = [];
  /** Methods it receives but leaves unanswered. */
  readonly unanswered = new Set<string>();
  /** Requests received, including those still waiting for an answer. */
  received = 0;
  /** The password it asks for, or null for none. */
  password: string | null = null;
  /** Whether it answers at all. */
  reachable = true;
  /** How long it takes to answer each call. */
  answerMs = 0;
  /** The connections open to it. */
  readonly sockets = new Set<WebSocket>();
  #server: WebSocketServer | null = null;
  #port = 0;
  #nonce = randomBytes(8).toString("base64");
  // Those that named themselves, to whom it sends what changes.
  #listeners = new Set<WebSocket>();

  constructor(recorded: Recording, options: { id?: string } = {}) {
    this.info = structuredClone(recorded.deviceInfo);
    this.config = structuredClone(recorded.config);
    this.status = structuredClone(recorded.status);
    this.updates = recorded.updates;
    if (options.id) this.info.id = options.id;
  }

  /** Its Shelly id, as its key in Sanctum. */
  get key() {
    return String(this.info.id).toLowerCase();
  }

  get port() {
    return this.#port;
  }

  async start() {
    const server = new WebSocketServer({
      host: "127.0.0.1",
      port: this.#port,
      path: "/rpc",
    });
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    this.#server = server;
    this.#port = (server.address() as AddressInfo).port;
    server.on("connection", (socket) => {
      if (!this.reachable) {
        socket.terminate();
        return;
      }
      this.sockets.add(socket);
      socket.on("close", () => {
        this.sockets.delete(socket);
        this.#listeners.delete(socket);
      });
      socket.on("message", (data) => {
        const frame = JSON.parse(String(data)) as Record<string, unknown>;
        this.received += 1;
        setTimeout(() => this.#answer(socket, frame), this.answerMs);
      });
    });
    return this;
  }

  /** What the network announces of it. */
  sighting(): Sighting {
    const id = String(this.info.id);
    return {
      service: "_shelly._tcp",
      name: id,
      host: `${id}.local`,
      addresses: ["127.0.0.1"],
      port: this.#port,
      txt: {
        gen: String(this.info.gen ?? 2),
        app: String(this.info.app).replace(/V\d+$/, ""),
        ver: String(this.info.ver),
      },
    };
  }

  /** Stops answering, as when it's unplugged, its connections dropped. */
  unplug() {
    this.reachable = false;
    this.drop();
  }

  plugIn() {
    this.reachable = true;
  }

  /** Drops every connection, as a weak link does. */
  drop() {
    for (const socket of this.sockets) socket.terminate();
  }

  /** Restarts: its connections drop, and a password asks anew. */
  restart() {
    this.#nonce = randomBytes(8).toString("base64");
    this.drop();
  }

  /** Changes components' status, as the device does, and says so. */
  change(changes: Components) {
    for (const [key, value] of Object.entries(changes)) {
      this.status[key] = { ...this.status[key], ...value };
    }
    this.notify("NotifyStatus", changes);
  }

  /** Sends what it sent while it was recorded, in order. */
  replay() {
    for (const update of this.updates) {
      for (const socket of this.#listeners) {
        socket.send(
          JSON.stringify({
            src: this.info.id,
            dst: "listener",
            method: update.method,
            params: update.params,
          }),
        );
      }
    }
  }

  async stop() {
    this.drop();
    await new Promise<void>((resolve) =>
      this.#server ? this.#server.close(() => resolve()) : resolve(),
    );
    this.#server = null;
  }

  notify(method: string, params: Record<string, unknown>) {
    const frame = JSON.stringify({
      src: this.info.id,
      dst: "listener",
      method,
      params: { ts: Date.now() / 1000, ...params },
    });
    for (const socket of this.#listeners) socket.send(frame);
  }

  // Whether a call carries the right answer to its password's challenge,
  // as Shelly's documentation works it out.
  #authorised(auth: unknown) {
    if (this.password === null) return true;
    if (typeof auth !== "object" || auth === null) return false;
    const { realm, username, nonce, cnonce, nc, response } = auth as Record<
      string,
      unknown
    >;
    if (username !== "admin" || nonce !== this.#nonce) return false;
    const ha1 = sha256(`admin:${String(realm)}:${this.password}`);
    const ha2 = sha256("dummy_method:dummy_uri");
    const expected = sha256(
      `${ha1}:${this.#nonce}:${String(nc)}:${String(cnonce)}:auth:${ha2}`,
    );
    return realm === this.info.id && response === expected;
  }

  #answer(socket: WebSocket, frame: Record<string, unknown>) {
    if (!this.reachable || socket.readyState !== socket.OPEN) return;
    const { id, src, method, params } = frame;
    const reply = (body: Record<string, unknown>) =>
      socket.send(JSON.stringify({ id, src: this.info.id, dst: src, ...body }));
    if (!this.#authorised(frame.auth)) {
      reply({
        error: {
          code: 401,
          message: JSON.stringify({
            auth_type: "digest",
            nonce: this.#nonce,
            realm: this.info.id,
            algorithm: "SHA-256",
          }),
        },
      });
      return;
    }
    if (typeof src === "string") this.#listeners.add(socket);
    this.calls.push({ method: String(method), params });
    if (this.unanswered.has(String(method))) return;
    const result = this.#call(String(method), (params ?? {}) as never);
    if (result instanceof Error) {
      reply({ error: { code: -114, message: result.message } });
    } else {
      reply({ result });
    }
  }

  #call(
    method: string,
    params: { id?: number; on?: boolean; config?: Record<string, unknown> },
  ): unknown {
    const key = (type: string) => `${type}:${params.id ?? 0}`;
    switch (method) {
      case "Shelly.GetDeviceInfo":
        return this.info;
      case "Shelly.GetStatus":
        return this.status;
      case "Shelly.GetConfig":
        return this.config;
      case "Shelly.ListMethods":
        return { methods: [] };
      case "Thermostat.GetStatus":
        return this.status[key("thermostat")] ?? new Error("No thermostat");
      case "Switch.GetStatus":
        return this.status[key("switch")] ?? new Error("No switch");
      case "Thermostat.SetConfig": {
        const thermostat = this.status[key("thermostat")];
        if (!thermostat) return new Error("No thermostat");
        const { enable, target_C } = params.config ?? {};
        if (
          target_C !== undefined &&
          (typeof target_C !== "number" || target_C < 5 || target_C > 35)
        ) {
          return new Error("Target out of range");
        }
        this.config[key("thermostat")] = {
          ...this.config[key("thermostat")],
          ...(enable !== undefined && { enable }),
          ...(target_C !== undefined && { target_C }),
        };
        const on = (enable ?? thermostat.enable) as boolean;
        const target = (target_C ?? thermostat.target_C) as number;
        const now = {
          enable: on,
          target_C: target,
          output: on && Number(thermostat.current_C) < target,
        };
        this.change({ [key("thermostat")]: now });
        // Its relay follows.
        this.change({ "switch:0": { output: now.output } });
        return { restart_required: false };
      }
      case "Switch.Set": {
        if (!this.status[key("switch")]) return new Error("No switch");
        const was = this.status[key("switch")]!.output;
        this.change({
          [key("switch")]: { output: params.on, source: "WS_in" },
        });
        return { was_on: was };
      }
      default:
        return new Error(`No method ${method}`);
    }
  }
}
