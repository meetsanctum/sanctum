import { connect, createServer, type Server, type Socket } from "node:net";

import { parseHTTPMessage } from "../node_modules/@meetsanctum/apple-home-connect/dist/airplay/http-message.js";

import { listen } from "./network-box.js";

type Protocol = "airplay" | "companion";

/** Keeps TCP's cuts out of the pairing steps, and frames the sealed traffic too. */
function readMessages(protocol: Protocol, take: (message: Buffer) => void) {
  let waiting: Buffer = Buffer.alloc(0);
  return (bytes: Buffer) => {
    waiting = Buffer.concat([waiting, bytes]);
    while (waiting.length >= 2) {
      let size: number;
      if (protocol === "companion") {
        if (waiting.length < 4) return;
        size = 4 + waiting.readUIntBE(1, 3);
      } else if (waiting[1]! <= 4) {
        // A sealed AirPlay record has a two-byte length of at most 1024,
        // followed by its body and a 16-byte tag. HTTP starts with text.
        size = 2 + waiting.readUInt16LE(0) + 16;
      } else {
        const message = parseHTTPMessage(waiting, 1024 * 1024);
        if (!message) return;
        size = message.totalSize;
      }
      if (waiting.length < size) return;
      const message = waiting.subarray(0, size);
      waiting = waiting.subarray(size);
      take(message);
    }
  };
}

/**
 * What happens to an answer of the box's on its way: given on as it is
 * returned, or not at all. `nth` counts what the app asked on the connection.
 */
export type Way = (
  answer: Buffer,
  toApp: Socket,
  nth: number,
) => Buffer | undefined;

/** A stretch of network before one port of a box, where a test cuts in. */
export class Line {
  way: Way | undefined;
  port = 0;
  readonly #sockets = new Set<Socket>();
  readonly #server: Server;

  private constructor(to: number, protocol: Protocol) {
    this.#server = createServer((app) => {
      const box = connect(to, "127.0.0.1");
      let nth = 0;
      const pending: number[] = [];
      for (const [one, other] of [
        [app, box],
        [box, app],
      ] as const) {
        this.#sockets.add(one);
        one.on("error", () => {});
        one.on("close", () => {
          this.#sockets.delete(one);
          other.destroy();
        });
      }
      app.on(
        "data",
        readMessages(protocol, (message) => {
          pending.push(++nth);
          box.write(message);
        }),
      );
      box.on(
        "data",
        readMessages(protocol, (message) => {
          // Companion may precede its pairing answer with an empty frame.
          if (protocol === "companion" && message.length === 4) {
            if (!app.destroyed) app.write(message);
            return;
          }
          const step = pending.shift() ?? nth;
          const given = this.way ? this.way(message, app, step) : message;
          if (given && !app.destroyed) app.write(given);
        }),
      );
    });
  }

  static async open(to: number, protocol: Protocol) {
    const line = new Line(to, protocol);
    line.port = await listen(line.#server);
    return line;
  }

  close() {
    for (const socket of this.#sockets) socket.destroy();
    this.#server.close();
  }
}
