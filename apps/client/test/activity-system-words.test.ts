import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { ActivityInfo } from "@meetsanctum/app-sdk";
import { expect, it } from "vitest";
import { activityWords } from "../src/activity/entries";
import { entry } from "./activity-fixtures";

const clock = homeClock();

it("says how the system's things went, in the household's words", () => {
  const system = (fields: Partial<ActivityInfo>) =>
    activityWords(
      "en",
      clock,
      entry({
        kind: "system",
        source: "manager",
        who: { kind: "sanctum" },
        ...fields,
      }),
    );
  expect(
    system({
      action: "update.end",
      outcome: "failed",
      detail: { version: "0.4.3", from: "0.4.2", outcome: "rolled-back" },
    }),
  ).toMatchObject({
    title: "The update to 0.4.3 didn't work",
    detail: expect.stringContaining("went back to 0.4.2"),
    problem: true,
  });
  expect(
    system({
      action: "service.wait",
      outcome: "failed",
      detail: {
        service: "zigbee2mqtt",
        problem: "No Zigbee coordinator is plugged in",
      },
    }),
  ).toMatchObject({
    title: "Zigbee couldn't start",
    detail:
      "No Zigbee adapter is plugged in. Plug it in, and Zigbee starts by itself.",
  });
  expect(
    system({
      action: "service.wait",
      outcome: "failed",
      detail: {
        service: "zigbee2mqtt",
        problem: "Choose the adapter type of the Zigbee coordinator /dev/x",
      },
    }),
  ).toMatchObject({
    title: "Zigbee couldn't start",
    detail:
      "Sanctum doesn't recognise this Zigbee adapter's type by itself. Open Zigbee and choose the adapter type under Zigbee adapter.",
  });
  expect(
    system({
      action: "service.wait",
      outcome: "failed",
      detail: {
        service: "parakeet",
        problem: "Not enough memory beside the apps",
      },
    }),
  ).toMatchObject({
    title: "Parakeet couldn't start",
    detail:
      "It needs more memory and will keep trying to start. Turning off an app you don't use may help.",
  });
  expect(
    system({
      source: "sanctum",
      action: "sanctum.start",
      at: "2026-10-31T03:20:00",
      detail: {
        version: "1.0.0",
        stoppedAt: "2026-10-31T01:10:00",
        unexpected: false,
      },
    }).detail,
  ).toBe("It was off from 01:10, for 2 h 10 min");
});
