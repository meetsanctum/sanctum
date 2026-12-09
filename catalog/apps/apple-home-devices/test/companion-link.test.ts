import { expect, it, vi } from "vitest";

import { PairingLost, type Link } from "@meetsanctum/apple-home-connect";
import {
  createCompanionLink,
  type CompanionTimings,
} from "../src/companion-link.js";
import { createSightings } from "../src/sightings.js";
import { createFakeBoxes, FakeBox } from "./fake-boxes.js";

async function remote(
  timings: Partial<CompanionTimings> = { firstRetryMs: 20 },
) {
  const box = new FakeBox({ deviceId: "6E:D2:21:38:B4:95", name: "TV" });
  const sightings = createSightings();
  sightings.take({ found: box.sightings(), lost: [] });
  const endpoint = sightings.boxes().get(box.key);
  if (endpoint?.kind !== "tv") throw new Error("No TV endpoint");
  const keys = await box.pair("companion").finish(box.code("companion"));
  const { boxes } = createFakeBoxes(box);
  const news = {
    online: vi.fn(),
    state: vi.fn(),
    lost: vi.fn(),
    log: vi.fn(),
  };
  const connection = createCompanionLink({
    key: box.key,
    boxes,
    news,
    timings,
    random: () => 0.5,
  });
  return { box, boxes, connection, endpoint, keys, news };
}

it("keeps the verified link and retries its address if a new one rejects the pairing", async () => {
  const { box, boxes, connection, endpoint, keys, news } = await remote();
  const candidate = { ...endpoint, companionAddress: "192.168.1.50" };
  const connect = boxes.connect;
  const dial = vi
    .spyOn(boxes, "connect")
    .mockImplementation((at, withKeys) =>
      at.companionAddress === candidate.companionAddress
        ? Promise.reject(new PairingLost("Pairing was rejected"))
        : connect(at, withKeys),
    );

  try {
    connection.seen(endpoint);
    connection.start(keys);
    await vi.waitFor(() => expect(connection.connected).toBe(true));
    const original = box.links[0];
    connection.seen(candidate);
    await vi.waitFor(() => expect(news.log).toHaveBeenCalledOnce());
    expect(box.links).toEqual([original]);
    await connection.volume("up");

    box.dropAll();
    await vi.waitFor(() => expect(connection.connected).toBe(true));
    expect(dial).toHaveBeenLastCalledWith(endpoint, keys);
    expect(news.lost).not.toHaveBeenCalledWith(true);
  } finally {
    connection.stop();
  }
});

it("discards a pending link when the TV is seen at a newer address", async () => {
  const { box, boxes, connection, endpoint, keys, news } = await remote();
  const moved = { ...endpoint, companionAddress: "192.168.1.50" };
  let resolve!: (link: Link) => void;
  const pending = new Promise<Link>((done) => {
    resolve = done;
  });
  const dial = vi.spyOn(boxes, "connect").mockReturnValueOnce(pending);
  const original = await createFakeBoxes(box).boxes.connect(endpoint, keys);
  const close = vi.spyOn(original, "close");
  try {
    connection.seen(endpoint);
    connection.start(keys);
    connection.seen(moved);
    resolve(original);

    await vi.waitFor(() => expect(connection.connected).toBe(true));
    expect(close).toHaveBeenCalledOnce();
    expect(dial).toHaveBeenLastCalledWith(moved, keys);
    expect(news.online).toHaveBeenCalledExactlyOnceWith(true);
  } finally {
    connection.stop();
  }
});

it("ignores a pending rejection for superseded pairing keys", async () => {
  const { box, boxes, connection, endpoint, keys, news } = await remote();
  const replacement = await box.pair("companion").finish(box.code("companion"));
  let reject!: (error: Error) => void;
  const pending = new Promise<Link>((_, fail) => {
    reject = fail;
  });
  const dial = vi.spyOn(boxes, "connect").mockReturnValueOnce(pending);
  try {
    connection.seen(endpoint);
    connection.start(keys);
    connection.rekey(replacement, endpoint);
    reject(new PairingLost("Previous pairing was rejected"));

    await vi.waitFor(() => expect(connection.connected).toBe(true));
    expect(dial).toHaveBeenLastCalledWith(endpoint, replacement);
    expect(news.lost).not.toHaveBeenCalledWith(true);
  } finally {
    connection.stop();
  }
});

it("waits between pairing refusals and doubles the retry delay", async () => {
  const { box, boxes, connection, endpoint, keys, news } = await remote({
    firstRetryMs: 15_000,
  });
  box.known.get("companion")!.clear();
  const dial = vi.spyOn(boxes, "connect");
  vi.useFakeTimers();
  try {
    connection.seen(endpoint);
    connection.start(keys);
    await vi.advanceTimersByTimeAsync(0);
    expect(dial).toHaveBeenCalledTimes(1);
    expect(news.lost).toHaveBeenCalledExactlyOnceWith(true);

    await vi.advanceTimersByTimeAsync(14_999);
    expect(dial).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(dial).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(29_999);
    expect(dial).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(dial).toHaveBeenCalledTimes(3);
  } finally {
    connection.stop();
    vi.useRealTimers();
  }
});

it("tries a link that dropped after a while again at once, and one that dropped at once later", async () => {
  const { box, boxes, connection, endpoint, keys } = await remote({
    firstRetryMs: 15_000,
  });
  const dial = vi.spyOn(boxes, "connect");
  vi.useFakeTimers({
    toFake: ["Date", "performance", "setTimeout", "clearTimeout"],
  });
  try {
    connection.seen(endpoint);
    connection.start(keys);
    await vi.advanceTimersByTimeAsync(0);
    expect(connection.connected).toBe(true);

    await vi.advanceTimersByTimeAsync(60_000);
    vi.setSystemTime(Date.now() - 120_000);
    dial.mockRejectedValueOnce(new Error("Connection refused"));
    box.dropAll();
    expect(connection.connected).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(dial).toHaveBeenCalledTimes(2);
    expect(connection.connected).toBe(false);

    await vi.advanceTimersByTimeAsync(14_999);
    expect(dial).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(dial).toHaveBeenCalledTimes(3);
    expect(connection.connected).toBe(true);

    box.dropAll();
    await vi.advanceTimersByTimeAsync(14_000);
    expect(connection.connected).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(connection.connected).toBe(true);
  } finally {
    connection.stop();
    vi.useRealTimers();
  }
});
