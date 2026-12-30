import type {
  AppContext,
  AppDefinition,
  MediaState,
} from "@meetsanctum/app-sdk";
import { createDriverCore, type DriverCore } from "@meetsanctum/app-testkit";
import { boxedDriver } from "@meetsanctum/app-testkit/boxed-driver";
import { fileURLToPath } from "node:url";
import { afterEach, expect } from "vitest";

import { createAppleHomeDevicesApp } from "../src/index.js";
import type { DriverOptions } from "../src/driver.js";
import { createFakeBoxes, FakeBox } from "./fake-boxes.js";
import { NetworkBox } from "./network-box.js";

// Homes for the tests: a test core running the app against fake Apple TVs,
// each stopped once its test ends.

export const timings = {
  offlineMs: 60,
  firstRetryMs: 20,
  lastRetryMs: 80,
  wakeTriesMs: 100,
  wakeRetryMs: 10,
  wakeMs: 100,
  sleepMs: 50,
  wakeOpenMs: 5,
  holdMs: 100,
  settleMs: 100,
  pictureWaitMs: 50,
  gatherMs: 5,
};

// With the box program's path in SANCTUM_BOX the app is its bundle in a real
// box, and its Apple TVs and HomePods are on the network: `pnpm test:box`.
const program = process.env.SANCTUM_BOX;

/** The app with real connections, in this process or in the box program. */
export function networkApp(options: Pick<DriverOptions, "timings">) {
  const app = createAppleHomeDevicesApp({ ...options, random: () => 0.5 });
  if (!program) return app;
  return boxedDriver({
    program,
    packageDir: fileURLToPath(new URL("..", import.meta.url)),
    entry: "test/box-entry.ts",
    options,
    app,
  });
}

/** Puts boxes on the network, until the test is over. */
const networked: NetworkBox[] = [];
export async function plugIn(...boxes: FakeBox[]) {
  for (const box of boxes) networked.push(await NetworkBox.open(box));
}

/**
 * Whether the app under test reaches its boxes over the network. With
 * FAKE_NETWORK set it does in this process too, which tells a fault of the box
 * program's from one of the boxes here.
 */
export const onNetwork =
  program !== undefined || process.env.FAKE_NETWORK !== undefined;

export type Home = {
  core: DriverCore;
  boxes: FakeBox[];
};

/** The homes made in a test, stopped after it. */
export const homes: Home[] = [];

afterEach(async () => {
  for (const home of homes.splice(0)) await home.core.stop();
  for (const box of networked.splice(0)) await box.close();
});

export function livingRoom() {
  return new FakeBox({ deviceId: "6E:D2:21:38:B4:95", name: "Living Room" });
}

export function gym() {
  return new FakeBox({
    deviceId: "EE:18:90:EF:56:78",
    name: "Gym",
    model: "AppleTV6,2",
    address: "192.168.1.41",
  });
}

export async function home(...boxes: FakeBox[]): Promise<Home> {
  return homeWith(boxes);
}

export async function homeWith(
  boxes: FakeBox[],
  onStart?: (ctx: AppContext) => void,
  /** Longer where a test would fail once a busy computer let it run out. */
  more: Partial<typeof timings> = {},
): Promise<Home> {
  const its = { ...timings, ...more };
  if (onNetwork) {
    await plugIn(...boxes);
    return homeOf(networkApp({ timings: its }), boxes, onStart);
  }
  const app = createAppleHomeDevicesApp({
    boxes: createFakeBoxes(...boxes).boxes,
    timings: its,
    random: () => 0.5,
  });
  return homeOf(app, boxes, onStart);
}

/** A home with this app, which has seen its boxes. */
export async function homeOf(
  app: AppDefinition,
  boxes: FakeBox[],
  onStart?: (ctx: AppContext) => void,
): Promise<Home> {
  const core = createDriverCore({
    ...app,
    async start(ctx, info) {
      onStart?.(ctx);
      await app.start!(ctx, info);
    },
  });
  await core.start();
  await core.discovered({
    found: boxes.flatMap((box) => box.sightings()),
    lost: [],
  });
  const made = { core, boxes };
  homes.push(made);
  return made;
}

/** Adds a box with both of its codes, as someone reading them off the TV. */
export async function added(core: DriverCore, box: FakeBox) {
  const attempt = await core.startAdd(box.key);
  await attempt.answer({ airplayCode: box.code("airplay") });
  const state = await attempt.answer({ companionCode: box.code("companion") });
  expect(state.kind).toBe("done");
  await core.until(() => box.links.length === 1, "connected");
  // Over the network, the app hears of it after the box.
  await core.until(() => core.availability.get(box.key) === "online", "online");
}

/** What the core last heard of a box's media state. */
export function stateOf(core: DriverCore, box: FakeBox) {
  return core.latest(box.key, "media") as MediaState | undefined;
}
