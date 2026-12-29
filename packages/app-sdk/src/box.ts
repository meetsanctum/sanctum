import { z } from "zod";

import type { BoxEvent } from "./box-calls.js";
import { timerRan } from "./box-globals.js";
import { box } from "./box-host.js";
import { callStore } from "./box-promises.js";
import { defineApp } from "./index.js";
import { hostSession, type CoreConnection } from "./runner-session.js";
import { createAppStorage } from "./storage-calls.js";

// What a box runs: its bundle hosts the app's code through the box's calls, as
// runner.ts hosts it in a container.

type Listeners = Parameters<CoreConnection["listen"]>[0];
type Link = {
  connected: () => void;
  data: (bytes: Uint8Array) => void;
  closed: (error?: string) => void;
};

const links = new Map<number, Link>();

function connect() {
  return new Promise<CoreConnection>((resolve, reject) => {
    const id = box.connectCore();
    let on: Listeners | undefined;
    let isOpen = false;
    links.set(id, {
      connected() {
        isOpen = true;
        resolve({
          listen: (listeners) => (on = listeners),
          write: (line) => box.write(id, box.encodeUtf8(line)),
          destroy() {
            if (links.delete(id)) box.close(id);
          },
        });
      },
      data: ({ buffer, byteOffset, byteLength }) =>
        on?.data(Buffer.from(buffer, byteOffset, byteLength)),
      closed(error) {
        links.delete(id);
        if (!isOpen) {
          reject(new Error(error ?? "The connection closed"));
          return;
        }
        if (error) on?.error(new Error(error));
        on?.close();
      },
    });
  });
}

function openStorage(options: { appId: string; migrationsFolder?: string }) {
  box.openDatabase(options.migrationsFolder ?? null);
  return createAppStorage(
    {
      run: ({ sql, params, method }) =>
        box.query(sql, params as Parameters<typeof box.query>[1], method),
      inTransaction: () => box.inTransaction(),
      rollback: () => void box.query("ROLLBACK", [], "run"),
      checkpoint: () => box.syncDatabase(),
      close: () => box.closeDatabase(),
    },
    options.appId,
  );
}

const hex = (bytes: Uint8Array) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** `load` imports the app's entry, so it runs only once the core welcomes it. */
export function runBox(load: () => Promise<{ default?: unknown }>) {
  const { id, manifest } = box.app();
  const packaged = z
    .object({ id: z.string(), version: z.string() })
    .parse(JSON.parse(box.decodeUtf8(manifest)));
  if (packaged.id !== id) {
    box.end(1, `This package holds ${packaged.id}, not ${id}`);
    return;
  }
  let session: ReturnType<typeof hostSession> | undefined;
  box.listen((event: BoxEvent) => {
    switch (event.type) {
      case "timer":
        timerRan(event.timer);
        return;
      case "stop":
        void session?.shutdown(event.withinMs);
        return;
      case "connected":
        links.get(event.connection)?.connected();
        return;
      case "data":
        links.get(event.connection)?.data(event.bytes);
        return;
      case "closed":
        links.get(event.connection)?.closed(event.error);
    }
  });
  session = hostSession(
    { connect, openStorage, delivering: callStore() },
    {
      appId: id,
      package: {
        version: packaged.version,
        manifest: hex(box.sha256(manifest)),
        async load() {
          const { default: entry } = await load();
          if (!entry || typeof entry !== "object") {
            throw new Error("Its entry has no app as its default export");
          }
          const app = defineApp(entry as Parameters<typeof defineApp>[0]);
          return {
            app,
            ...(app.migrations ? { migrationsFolder: app.migrations } : {}),
          };
        },
      },
      log: (message) => box.log(message),
    },
  );
  void session.finished.then(({ code, reason }) => box.end(code, reason));
}
