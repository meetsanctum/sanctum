import { createServer, type AddressInfo, type Socket } from "node:net";
import { afterEach, beforeEach, expect, it } from "vitest";

import { newKey } from "./fake-device.js";
import { add, online, startHome } from "./homes.js";
import { keyOf, nextMac } from "./support.js";

// Devices that break off their handshake or send nonsense in it, as anything
// on the network that answers under a device's name could: adding one fails
// within its time, and the app goes on with its other devices.

let home: Awaited<ReturnType<typeof startHome>>;
beforeEach(async () => {
  // The library looks for silence once a second at most, so a test's short
  // times would end the good device's connection too.
  home = await startHome({ pingMs: 20_000, offlineMs: 90_000 });
});
afterEach(() => home.stop());

const frame = (...body: number[]) =>
  Buffer.from([1, body.length >> 8, body.length & 255, ...body]);
const bytes = (length: number) =>
  Array.from({ length }, (_, at) => (at * 167 + 13) & 255);
const hello = frame(1, ...Buffer.from("broken\0AABBCC000000\0"));

// What each does once the app has said hello.
const ways: Record<string, (socket: Socket) => void> = {
  "hangs up at once": (socket) => socket.end(),
  "hangs up halfway": (socket) => socket.end(hello),
  "resets the connection halfway": (socket) =>
    socket.write(hello, () => socket.resetAndDestroy()),
  "falls silent halfway": (socket) => socket.write(hello),
  "never ends a frame": (socket) =>
    socket.write(Buffer.concat([hello, Buffer.from([1, 255, 255, 0, 7])])),
  "sends another's handshake": (socket) =>
    socket.write(Buffer.concat([hello, frame(0, ...bytes(48))])),
  "sends a key that makes no secret": (socket) =>
    socket.write(Buffer.concat([hello, frame(0, ...bytes(48).fill(0, 0, 32))])),
  "sends a handshake too short": (socket) =>
    socket.write(Buffer.concat([hello, frame(0, 1, 2, 3)])),
  "sends empty frames": (socket) =>
    socket.write(Buffer.concat([frame(), frame(), frame()])),
  "sends nonsense": (socket) => socket.write(Buffer.from(bytes(4_096))),
  "sends a megabyte of nonsense": (socket) =>
    socket.write(Buffer.from(bytes(1024 * 1024))),
};

// A handshake that can't be read is what a wrong key looks like.
const takesKeyForWrong = new Set([
  "sends another's handshake",
  "sends a key that makes no secret",
]);

it.each(Object.entries(ways))("goes on when a device %s", async (name, way) => {
  const good = await home.plugIn({ kind: "light" });
  await add(home.core, good);
  await online(home.core, good);

  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => undefined);
    socket.once("data", () => way(socket));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const mac = nextMac();
    const { port } = server.address() as AddressInfo;
    await home.core.discovered({
      found: [
        {
          ...good.sighting(),
          name: "broken",
          host: "broken.local",
          port,
          txt: {
            ...good.sighting().txt,
            mac: mac.replaceAll(":", "").toLowerCase(),
          },
        },
      ],
      lost: [],
    });
    const adding = home.core.add(keyOf(mac), { key: newKey() });
    if (takesKeyForWrong.has(name)) {
      expect(await adding).toEqual({
        refused: { question: "key", refusal: "wrongKey" },
      });
    } else {
      await expect(adding).rejects.toThrow("It didn't answer");
    }
    expect(home.core.registered.has(keyOf(mac))).toBe(false);
    const key = keyOf(good.options.mac);
    await home.core.command(key, "light-bulb", "light", { on: true });
    await home.core.until(
      () => good.commands.at(-1)?.fields.state === true,
      "the other device's light on",
    );
  } finally {
    for (const socket of sockets) socket.destroy();
    server.close();
  }
});
