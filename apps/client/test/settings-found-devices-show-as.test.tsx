// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { light } from "./settings-devices-fixtures";
import { admin, requests, show } from "./settings-devices-harness";
import {
  answerAdding,
  answerRoute,
  dialog,
  found,
  pressAdd,
  register,
  withFound,
} from "./settings-found-devices-support";

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
  coreFetch: vi.fn(async () => new Response(null)),
}));

describe("Show as while placing a device found on the network", () => {
  it("saves a plug's grouped choice and clears it when its own type is chosen", async () => {
    const plug = light("plug", "Kitchen Plug", {
      type: "plug",
      ownType: "plug",
      capabilities: [],
    });
    withFound(found(plug.name, { type: "plug" }));
    answerAdding(() => register(plug));
    answerRoute("/api/devices/update", (json) => ({
      ...plug,
      shownAs: json.shownAs,
      type: json.shownAs ?? "plug",
    }));
    await show(admin, "switches");
    await pressAdd(plug.name);

    const label = [...dialog()!.querySelectorAll("label")].find(
      (each) => each.textContent === "Show as",
    )!;
    const select = document.getElementById(label.htmlFor) as HTMLSelectElement;
    expect(select.value).toBe("plug");
    expect(
      [...select.querySelectorAll("optgroup")].map((group) => group.label),
    ).toEqual(["Light", "Appliances", "Always on"]);

    const pick = (value: string) =>
      act(async () => {
        select.value = value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
    await pick("fridge");
    expect(requests.at(-1)).toEqual({
      path: "/api/devices/update",
      json: { id: plug.id, shownAs: "fridge" },
    });
    expect(select.value).toBe("fridge");
    expect(select.selectedOptions[0]!.textContent).toBe("Fridge");

    await pick("plug");
    expect(requests.at(-1)).toEqual({
      path: "/api/devices/update",
      json: { id: plug.id, shownAs: null },
    });
    expect(select.value).toBe("plug");
    expect(select.selectedOptions[0]!.textContent).toBe("Plug");
    expect(
      requests.filter(({ path }) => path === "/api/devices/update"),
    ).toHaveLength(2);
  });
});
