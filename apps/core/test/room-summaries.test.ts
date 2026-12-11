import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { overviewDevice } from "../src/agents/overview.js";
import { lampsCore, radio, settled } from "./devices-support.js";
import { get, post, type TestCore } from "./support.js";

// Whether a sensor's readings count for its room's and the home's
// summaries: the household's choice for one on a pipe or in a fridge,
// kept with the device, said in the activity log and told to agents.

async function sensorCore() {
  const home = await lampsCore();
  await radio.add("sensor-1", "sensor", "Climate sensor");
  await settled();
  const sensor = (
    await get(home.core, "/api/devices", { token: home.maya.token })
  )
    .json()
    .find(
      (device: { driverName: string }) =>
        device.driverName === "Climate sensor",
    );
  return { ...home, sensor: sensor.id as string };
}

function deviceOf(core: TestCore, token: string, id: string) {
  return get(core, "/api/devices", { token })
    .then((answer) => answer.json())
    .then((devices) => devices.find((each: { id: string }) => each.id === id));
}

describe("a sensor in its room's summaries", () => {
  it("counts until the household leaves it out, and again once included", async () => {
    const { core, maya, sensor } = await sensorCore();
    expect(await deviceOf(core, maya.token, sensor)).not.toHaveProperty(
      "inRoomSummaries",
    );

    const include = (inRoomSummaries: unknown) =>
      post(core, "/api/devices/update", { id: sensor, inRoomSummaries }, maya);
    const left = await include(false);
    expect(left.statusCode).toBe(200);
    expect(left.json()).toMatchObject({ inRoomSummaries: false });
    expect(await deviceOf(core, maya.token, sensor)).toMatchObject({
      inRoomSummaries: false,
    });

    // Anything but a yes or a no is refused, and changes nothing.
    expect((await include("no")).statusCode).toBe(400);
    expect(await deviceOf(core, maya.token, sensor)).toMatchObject({
      inRoomSummaries: false,
    });

    await include(true);
    expect(await deviceOf(core, maya.token, sensor)).not.toHaveProperty(
      "inRoomSummaries",
    );
  });

  it("says in the activity log whether it was left out or included", async () => {
    const { core, maya, sensor } = await sensorCore();
    const include = (inRoomSummaries: boolean) =>
      post(core, "/api/devices/update", { id: sensor, inRoomSummaries }, maya);
    await include(false);
    await include(true);

    const page = (
      await get(core, `/api/activity?device=${sensor}`, { token: maya.token })
    ).json();
    expect(
      page.entries
        .filter(
          (entry: { action: string; detail?: Record<string, unknown> }) =>
            entry.action === "device.update" &&
            entry.detail &&
            "inRoomSummaries" in entry.detail,
        )
        .map((entry: { detail: unknown }) => entry.detail),
    ).toEqual([{ inRoomSummaries: true }, { inRoomSummaries: false }]);
  });

  it("is told to agents as not measuring its room once left out", () => {
    const sensor = {
      id: "device:pipe",
      name: "Heating Flow",
      type: "sensor",
      shownAs: null,
      roomId: "room:laundry",
      availability: "online",
      capabilities: [],
    } as unknown as DeviceInfo;
    expect(overviewDevice(sensor)).not.toHaveProperty("measuresRoom");
    expect(overviewDevice({ ...sensor, inRoomSummaries: false })).toMatchObject(
      { measuresRoom: false },
    );
  });
});
