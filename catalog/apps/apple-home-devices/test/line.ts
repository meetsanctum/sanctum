import { connect, createServer, type Server, type Socket } from "node:net";

import { listen } from "./network-box.js";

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

  private constructor(to: number) {
    this.#server = createServer((app) => {
      const box = connect(to, "127.0.0.1");
      let nth = 0;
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
      app.on("data", (bytes: Buffer) => {
        nth += 1;
        box.write(bytes);
      });
      box.on("data", (bytes: Buffer) => {
        const given = this.way ? this.way(bytes, app, nth) : bytes;
        if (given && !app.destroyed) app.write(given);
      });
    });
  }

  static async open(to: number) {
    const line = new Line(to);
    line.port = await listen(line.#server);
    return line;
  }

  close() {
    for (const socket of this.#sockets) socket.destroy();
    this.#server.close();
  }
}
