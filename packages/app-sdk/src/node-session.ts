import { AsyncLocalStorage } from "node:async_hooks";
import { connect } from "node:net";

import {
  hostSession,
  type CoreConnection,
  type SessionOptions,
} from "./runner-session.js";
import { openAppStorage } from "./storage.js";

// A runner's session in Node: the core's Unix socket and the app's file.

export type { RunnerEnd, RunnerPackage } from "./runner-session.js";

function connectSocket(path: string) {
  return new Promise<CoreConnection>((resolve, reject) => {
    const socket = connect(path);
    socket.once("error", reject);
    socket.once("connect", () => {
      socket.off("error", reject);
      resolve({
        listen(on) {
          socket.on("data", on.data);
          socket.on("error", on.error);
          socket.on("close", on.close);
        },
        write: (line) => void socket.write(line),
        destroy: () => void socket.destroy(),
      });
    });
  });
}

export function runSession(
  options: SessionOptions & {
    /** The core's socket. */
    socket: string;
    /** The app's database file. */
    database: string;
  },
) {
  return hostSession(
    {
      connect: () => connectSocket(options.socket),
      openStorage: (app) => openAppStorage(options.database, app),
      delivering: new AsyncLocalStorage(),
    },
    options,
  );
}
