import { describeDriver } from "@meetsanctum/app-testkit";

import { createAppleHomeDevicesApp } from "../src/index.js";
import { createFakeBoxes, FakeBox } from "./fake-boxes.js";
import { networkApp, onNetwork, plugIn } from "./homes.js";

// The capability test suite, with each Apple TV played by a fake box, found
// on the network and added with both of its codes.

const fake = createFakeBoxes();
const boxes = new Map<string, FakeBox>();
let made = 0;

const timings = {
  offlineMs: 60,
  firstRetryMs: 20,
  lastRetryMs: 80,
  wakeOpenMs: 5,
  wakeRetryMs: 10,
  gatherMs: 5,
  settleMs: 100,
};

describeDriver({
  app: onNetwork
    ? networkApp({ timings })
    : createAppleHomeDevicesApp({ boxes: fake.boxes, timings }),
  kinds: ["media"],
  async add(_kind, core) {
    made += 1;
    const box = new FakeBox({
      deviceId: `AA:BB:CC:00:00:${made.toString(16).padStart(2, "0").toUpperCase()}`,
      name: `Room ${made}`,
    });
    if (onNetwork) await plugIn(box);
    else fake.add(box);
    boxes.set(box.key, box);
    await core.discovered({ found: box.sightings(), lost: [] });
    const attempt = await core.startAdd(box.key);
    await attempt.answer({ airplayCode: box.code("airplay") });
    await attempt.answer({ companionCode: box.code("companion") });
    // Its state can come from the player before the app has the connection
    // that takes commands.
    await core.until(
      () => core.availability.get(box.key) === "online",
      `${box.name} online`,
    );
    await core.until(
      () => core.latest(box.key, "media") !== undefined,
      `${box.name} said its state`,
    );
    return box.key;
  },
  async unplug(key) {
    const box = boxes.get(key)!;
    box.reachable = false;
    box.dropAll();
  },
});
