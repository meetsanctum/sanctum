// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CoreError, coreJson } from "../src/core-fetch";
import { RepairDevice } from "../src/repair-device";
import { problemLines } from "./problem-lines";
import { light } from "./settings-devices-fixtures";

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const device: DeviceInfo = {
  ...light("lamp", "Lamp"),
  problem: {
    id: "keyMismatch",
    words: "Its key doesn't match",
    repair: {
      help: null,
      asks: [
        {
          id: "key",
          label: "Key",
          kind: "secret",
          help: null,
          placeholder: null,
          refusals: { wrongKey: "That key doesn't match." },
          length: null,
          lasts: null,
        },
      ],
    },
  },
};

let root: Root;
let container: HTMLDivElement;
const onClose = vi.fn();
const onRepaired = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function show(device?: DeviceInfo, devices?: readonly DeviceInfo[]) {
  await act(async () =>
    root.render(
      <RepairDevice
        device={device}
        devices={devices}
        appName="Example"
        onClose={onClose}
        onRepaired={onRepaired}
      />,
    ),
  );
}

async function typeAnswer(value: string) {
  const input = document.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const button = (label: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => each.textContent === label,
  )!;
const submit = () => button("Repair");

const lost: DeviceInfo = {
  ...device,
  problem: {
    id: "pairingLost",
    words: "Its pairing was removed",
    repair: { help: "Pair it again.", asks: [] },
  },
};
const code = {
  id: "first",
  label: "Code on the TV (1 of 2)",
  kind: "code" as const,
  length: 4,
  help: null,
  placeholder: null,
  refusals: { wrongCode: "That code didn't match." },
  lasts: null,
};

describe("Repair's dialog", () => {
  it("names the device and its app when the repair request fails", async () => {
    vi.mocked(coreJson).mockRejectedValueOnce(new CoreError(500, "app_failed"));
    await show(device);
    await typeAnswer("new key");

    await act(async () => submit().click());
    expect(problemLines(document.querySelector("[role=alert]"))).toEqual([
      "Lamp wasn't repaired",
      "Example ran into a problem. Try again in a moment.",
    ]);
    expect(submit().disabled).toBe(false);
  });

  it.each(["secret", "text"] as const)(
    "uses the field type for a %s answer",
    async (kind) => {
      const question = device.problem!.repair!.asks[0]!;
      await show({
        ...device,
        problem: {
          ...device.problem!,
          repair: { help: null, asks: [{ ...question, kind }] },
        },
      });

      expect(document.querySelector("input")!.type).toBe(
        kind === "secret" ? "password" : "text",
      );
    },
  );

  it("starts a declared question named toString with an empty answer", async () => {
    const question = device.problem!.repair!.asks[0]!;
    await show({
      ...device,
      problem: {
        ...device.problem!,
        repair: { help: null, asks: [{ ...question, id: "toString" }] },
      },
    });

    expect(document.querySelector("input")!.value).toBe("");
    expect(submit().disabled).toBe(true);
  });

  it("ignores an earlier response after closing and reopening the same device", async () => {
    let finish!: (value: { repaired: DeviceInfo }) => void;
    vi.mocked(coreJson).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await show(device);
    await typeAnswer("earlier answer");
    await act(async () => submit().click());

    await show();
    await show(device);
    expect(document.querySelector("input")!.value).toBe("");
    await typeAnswer("new answer");
    await act(async () => finish({ repaired: { ...device, problem: null } }));

    expect(onRepaired).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.querySelector("input")!.value).toBe("new answer");
    expect(submit().disabled).toBe(false);
  });

  it("refreshes the driver's words while keeping an answer and its pending repair", async () => {
    let finish!: (value: {
      refused: { question: string; refusal: string };
    }) => void;
    vi.mocked(coreJson).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await show(device);
    await typeAnswer("new key");
    await act(async () => submit().click());

    const problem = device.problem!;
    const question = problem.repair!.asks[0]!;
    await show(device, [
      {
        ...device,
        problem: {
          ...problem,
          repair: {
            help: "Gib den Schlüssel ein.",
            asks: [
              {
                ...question,
                label: "Schlüssel",
                refusals: { wrongKey: "Der Schlüssel passt nicht." },
              },
            ],
          },
        },
      },
    ]);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Gib den Schlüssel ein.");
    expect(dialog.querySelector("label")?.textContent).toBe("Schlüssel");
    expect(dialog.querySelector("input")?.value).toBe("new key");

    await act(async () =>
      finish({ refused: { question: "key", refusal: "wrongKey" } }),
    );
    expect(dialog.textContent).toContain("Der Schlüssel passt nicht.");
    expect(submit().disabled).toBe(false);
  });

  it("asks each code once the repair has started, and ends it as the dialog closes", async () => {
    vi.mocked(coreJson)
      .mockResolvedValueOnce({
        attempt: "a",
        step: 1,
        asks: [code],
        withinMs: 180_000,
        lastsMs: null,
      })
      .mockResolvedValueOnce({ repaired: { ...lost, problem: null } });
    const sent = vi
      .spyOn(await import("../src/core-fetch"), "coreFetch")
      .mockResolvedValue(new Response("{}"));
    await show(lost);

    await act(async () => submit().click());
    expect(button("Continue").disabled).toBe(true);
    await typeAnswer("1234");
    await act(async () => button("Continue").click());

    expect(
      vi.mocked(coreJson).mock.calls.map(([, init]) => init!.json),
    ).toEqual([
      { id: lost.id, answers: {}, attempt: expect.any(String) },
      { id: lost.id, attempt: "a", step: 1, answers: { first: "1234" } },
    ]);
    expect(onRepaired).toHaveBeenCalled();
    // Repaired, nothing is left to end.
    expect(sent).not.toHaveBeenCalled();

    vi.mocked(coreJson).mockResolvedValueOnce({
      attempt: "b",
      step: 1,
      asks: [code],
      withinMs: 180_000,
      lastsMs: null,
    });
    await show(lost);
    await act(async () => submit().click());
    await show();
    expect(sent).toHaveBeenCalledWith("/api/devices/repair/cancel", {
      method: "POST",
      json: { id: lost.id, attempt: expect.any(String) },
      keepalive: true,
    });
  });

  it("shows why the second code ended pairing and offers Repair again", async () => {
    const timing = { withinMs: 180_000, lastsMs: null };
    const second = { ...code, id: "second", label: "Code on the TV (2 of 2)" };
    vi.mocked(coreJson)
      .mockResolvedValueOnce({ attempt: "a", step: 1, asks: [code], ...timing })
      .mockResolvedValueOnce({
        attempt: "a",
        step: 2,
        asks: [second],
        ...timing,
      })
      .mockResolvedValueOnce({
        refused: { question: "second", refusal: "wrongCode" },
      });
    await show(lost);
    await act(async () => submit().click());
    await typeAnswer("1234");
    await act(async () => button("Continue").click());
    await typeAnswer("9999");
    await act(async () => button("Continue").click());

    expect(document.querySelector("[role=dialog]")!.textContent).toContain(
      "That code didn't match.",
    );
    expect(document.querySelector("input")).toBeNull();
    expect(submit().disabled).toBe(false);
    expect(onRepaired).not.toHaveBeenCalled();
  });
});
