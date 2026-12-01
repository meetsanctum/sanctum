// @vitest-environment jsdom
import type { AttemptEnd } from "@meetsanctum/app-sdk";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { appSettingsPage } from "../src/system-apps";
import { zigbee } from "./settings-devices-fixtures";
import {
  admin,
  button,
  live,
  pairing,
  requests,
  show,
  type,
} from "./settings-devices-harness";
import {
  addRequests,
  answerAdding,
  apple,
  code,
  dialog,
  field,
  pendingReply,
  pressAdd,
  prompt,
  tv,
  withFound,
} from "./settings-found-devices-support";

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
  // Best-effort cleanup if the dialog unmounts with an attempt open.
  coreFetch: vi.fn(async () => new Response(null)),
}));

// The add dialog where adding ends with no press of its own: its app stops
// or restarts while the TV's code is on show, its time runs out, or another
// screen starts it again. The core says so over the live feed, and the
// dialog shows it at once.

const driver = { ...zigbee, id: apple, name: "Apple Home Devices" };

// Opens the dialog at the TV's first code, answering what it starts.
async function atFirstCode(apps = [driver]) {
  withFound(tv);
  answerAdding((json) => prompt(json.attempt, 1, code("airplayCode")));
  const open = vi.fn();
  await show(admin, "media", open, apps);
  await pressAdd(tv.name);
  const { attempt } = addRequests()[0]!.json as { attempt: string };
  return { attempt, open };
}

const ended = (attempt: string, why: AttemptEnd) =>
  act(async () => live.publish({ type: "attempt.ended", attempt, ended: why }));

describe("Adding that ends between presses", () => {
  it.each([false, true])(
    "handles a driver stopping during pairing (restarted: %s)",
    async (restarted) => {
      const open = vi.fn();
      withFound(tv);
      answerAdding((json) =>
        json.step === undefined
          ? prompt(json.attempt, 1, code("airplayCode"))
          : { ended: "stopped" },
      );
      await show(admin, "media", open, [driver]);
      await pressAdd(tv.name);
      await show(admin, "media", open, [{ ...driver, state: "off" }]);
      await type(field(), "1234");
      await act(async () => button("Continue").click());

      expect(button("Add again")).toBeUndefined();
      expect(dialog()!.textContent).toContain("Apple Home Devices stopped.");
      const openApp = button("Open Apple Home Devices");
      expect(openApp).toBeDefined();
      if (restarted) {
        await show(admin, "media", open, [driver]);
        expect(button("Open Apple Home Devices")).toBeUndefined();
        expect(dialog()!.textContent).toContain(
          "Apple Home Devices restarted.",
        );
        await act(async () => button("Add again").click());
        expect(dialog()!.textContent).toContain("Code on the TV");
        expect(addRequests()).toHaveLength(3);
        expect(open).not.toHaveBeenCalled();
      } else {
        await act(async () => openApp.click());
        expect(dialog()).toBeNull();
        expect(open).toHaveBeenCalledWith(appSettingsPage, { id: apple });
        expect(addRequests()).toHaveLength(2);
      }
    },
  );

  it("says its app stopped at once, and offers to open it", async () => {
    const { attempt, open } = await atFirstCode();
    field().focus();
    await show(admin, "media", open, [{ ...driver, state: "off" }]);

    await ended(attempt, "stopped");

    expect(dialog()!.textContent).not.toContain("Code on the TV");
    expect(dialog()!.textContent).toContain("Couldn't add Living Room");
    expect(dialog()!.textContent).toContain("Apple Home Devices stopped.");
    expect(dialog()!.querySelector("[role=alert]")).not.toBeNull();
    // Focus is on the dialog, so a key meant for the code presses nothing.
    expect(document.activeElement).toBe(dialog());
    await act(async () => button("Open Apple Home Devices").click());
    expect(open).toHaveBeenCalledWith(appSettingsPage, { id: apple });
    expect(addRequests()).toHaveLength(1);
  });

  it("waits for its restarted app to list the device before adding again", async () => {
    const { attempt } = await atFirstCode();

    await act(async () =>
      live.publish({ type: "pairing", pairing: { ...pairing, found: [] } }),
    );
    await ended(attempt, "stopped");

    expect(dialog()!.textContent).toContain("Apple Home Devices restarted.");
    expect(button("Open Apple Home Devices")).toBeUndefined();
    expect(button("Add again").disabled).toBe(true);
    await act(async () => button("Add again").click());
    expect(addRequests()).toHaveLength(1);

    await act(async () => live.publish({ type: "pairing", pairing }));
    expect(button("Add again").disabled).toBe(false);
    await act(async () => button("Add again").click());
    expect(dialog()!.textContent).toContain("Code on the TV");
    const again = addRequests()[1]!.json as { attempt: string };
    expect(again.attempt).not.toBe(attempt);
  });

  it("says another screen started it again, with nothing to retry", async () => {
    const { attempt } = await atFirstCode();

    await ended(attempt, "replaced");

    expect(dialog()!.textContent).toContain(
      "Adding was started again on another screen.",
    );
    expect(
      [...dialog()!.querySelectorAll("button")].map((each) => each.textContent),
    ).toEqual(["Cancel"]);
  });

  it("ignores another attempt's end and applies its own before showing another question", async () => {
    const { attempt } = await atFirstCode();
    await ended("another-attempt", "stopped");
    expect(dialog()!.textContent).toContain("Code on the TV");

    const reply = pendingReply<unknown>();
    answerAdding(() => reply.promise);
    await type(field(), "1234");
    await act(async () => button("Continue").click());
    await ended(attempt, "stopped");
    expect(button("Checking…")).toBeDefined();
    expect(dialog()!.textContent).not.toContain("restarted");

    await act(async () =>
      reply.resolve(prompt(attempt, 2, code("companionCode"))),
    );
    expect(dialog()!.textContent).not.toContain("Code on the TV");
    expect(dialog()!.textContent).toContain("Apple Home Devices restarted.");
    expect(requests.at(-1)?.path).toBe("/api/devices/add");
  });

  it("hears the end of an attempt before its first question arrives", async () => {
    withFound(tv);
    const reply = pendingReply<unknown>();
    answerAdding(() => reply.promise);
    await show(admin, "media", vi.fn(), [driver]);
    await pressAdd(tv.name);
    const { attempt } = addRequests()[0]!.json as { attempt: string };

    await ended(attempt, "replaced");
    await act(async () =>
      reply.resolve(prompt(attempt, 1, code("airplayCode"))),
    );

    expect(dialog()!.querySelector("input")).toBeNull();
    expect(dialog()!.textContent).toContain(
      "Adding was started again on another screen.",
    );
  });

  it("uses a terminal reply when an end notice arrives first", async () => {
    const { attempt } = await atFirstCode();
    const reply = pendingReply<unknown>();
    answerAdding(() => reply.promise);
    await type(field(), "1234");
    await act(async () => button("Continue").click());

    await ended(attempt, "stopped");
    await act(async () => reply.resolve({ ended: "time" }));

    expect(dialog()!.textContent).toContain("Adding stopped after 3 minutes.");
    expect(dialog()!.textContent).not.toContain("restarted");
  });
});
