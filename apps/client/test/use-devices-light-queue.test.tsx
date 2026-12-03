// @vitest-environment jsdom
import type { LightsResult } from "@meetsanctum/app-sdk";
import { act } from "react";
import { expect, it } from "vitest";

import { light } from "./place-pages-fixtures";
import { client, deferred, devices, places } from "./use-devices-harness";

const floor = { kind: "floor", id: "ground" } as const;
const room = { kind: "room", id: "room" } as const;

it.each([
  [floor, room],
  [room, floor],
])(
  "sends the off request for %j before the other place's on request",
  async (first, second) => {
    const lamp = light("lamp", "Lamp", room.id, true);
    await act(async () => {
      devices.apply({
        type: "places",
        places: {
          ...places,
          floors: [{ id: floor.id, name: "Ground floor", level: 0 }],
          rooms: [{ id: room.id, name: "Room", floorId: floor.id }],
        },
      });
      devices.apply({ type: "device", id: lamp.id, device: lamp });
    });

    const off = deferred<LightsResult>();
    client.lights
      .mockReturnValueOnce(off.promise)
      .mockResolvedValueOnce({ on: true, switched: 1, failed: [] });
    let turningOff!: Promise<LightsResult>;
    let turningOn!: Promise<LightsResult>;
    await act(async () => {
      turningOff = devices.switchLights(first, devices.tiles, "off");
    });
    expect(devices.tiles[0]?.on).toBe(false);
    await act(async () => {
      turningOn = devices.switchLights(second, devices.tiles, "on");
    });
    expect(client.lights.mock.calls).toEqual([[{ place: first, to: "off" }]]);

    await act(async () => {
      off.resolve({ on: false, switched: 1, failed: [] });
      await Promise.all([turningOff, turningOn]);
    });
    expect(client.lights.mock.calls).toEqual([
      [{ place: first, to: "off" }],
      [{ place: second, to: "on" }],
    ]);
  },
);
