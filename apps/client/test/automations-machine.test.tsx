// @vitest-environment jsdom
import type {
  CapabilityInfo,
  DeviceInfo,
  PieceInfo,
} from "@meetsanctum/app-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { deviceKindsFor } from "../src/automations/chooser";
import { namesOf } from "../src/automations/data";
import { EditorPage } from "../src/automations/editor";
import { degreesText } from "../src/thermostat";
import { places } from "./automations-fixtures";
import { device, plug } from "./device-tiles-fixtures";

// A machine in Automations: Starts and Finishes are offered for a washing
// machine, a dryer or a dishwasher whose plug measures, and its device
// picker lists those alone.

const cycleTrigger: PieceInfo = {
  kind: "trigger",
  app: null,
  id: "cycle",
  title: "A machine starts or finishes",
  icon: null,
  sentence: "{device} {event}",
  card: { name: "{device}", specifics: "{event}" },
  needs: [],
  group: null,
  presets: (["starts", "finishes"] as const).map((event) => ({
    title: event === "starts" ? "Starts" : "Finishes",
    sentence: `{device} ${event}`,
    card: {
      name: "{device}",
      specifics: event === "starts" ? "Starts" : "Finishes",
    },
    config: { event },
  })),
  config: {
    type: "object",
    properties: {
      device: { type: "string", names: "device", machine: true },
      event: {
        type: "string",
        enum: ["starts", "finishes"],
        labels: { starts: "starts", finishes: "finishes" },
      },
    },
    required: ["device", "event"],
  },
};

const meter: CapabilityInfo = {
  id: "meter",
  kind: "power",
  features: { energy: false },
  state: { power: 2 },
  observed: { power: 2 },
  desired: null,
  sync: "synced",
  setBy: null,
  changedAt: null,
  readingError: false,
};

const machine = (
  id: string,
  name: string,
  capabilities: CapabilityInfo[],
): DeviceInfo => ({
  ...device(id, name, "office", capabilities),
  type: "washing-machine",
  shownAs: "washing-machine",
  ownType: "plug",
});

const washer = machine("washer", "Washing Machine", [
  plug("power", true),
  meter,
]);
// Its plug doesn't measure, so its programme can't be told.
const oldWasher = machine("old", "Old Washing Machine", [plug("power", true)]);
// It measures, but runs no programme.
const deskPlug = device("desk", "Desk Plug", "office", [
  plug("power", true),
  meter,
]);
const devices = [washer, oldWasher, deskPlug];

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it("picks a machine's programme by its meter", () => {
  expect(deviceKindsFor(cycleTrigger, { event: "finishes" })).toEqual([
    "power",
  ]);
});

it("offers Starts and Finishes for a machine that measures, and picks only those", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const buttons = (within: ParentNode) =>
    [...within.querySelectorAll("button")].map((button) =>
      button.textContent?.trim(),
    );
  const press = async (label: string, within: ParentNode = document) => {
    const button = [...within.querySelectorAll("button")].find(
      (each) => each.textContent?.trim() === label,
    );
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };

  try {
    await act(async () =>
      root.render(
        <EditorPage
          id={undefined}
          automations={{
            workflows: [],
            pieces: [cycleTrigger],
            entities: [],
            people: [],
            problem: undefined,
            load: vi.fn(),
            add: vi.fn(),
            update: vi.fn(),
            remove: vi.fn(),
            run: vi.fn(),
            runs: vi.fn(),
          }}
          apps={[]}
          home={{ places, devices, entities: [] }}
          names={namesOf(
            places,
            devices,
            [],
            [],
            (wall) => wall,
            (celsius) => degreesText("en", "celsius", celsius),
          )}
          back={vi.fn()}
          ask={vi.fn()}
        />,
      ),
    );
    await press("Add a trigger");
    const chooser = document.querySelector('[role="dialog"]')!;
    const offered = buttons(chooser).filter((label) =>
      devices.some(({ name }) => label?.startsWith(`${name} `)),
    );
    expect(offered).toEqual([
      "Washing Machine starts",
      "Washing Machine finishes",
    ]);
    // The piece itself, filled in on its card, as a device trigger's is.
    expect(buttons(chooser)).toContain("A machine starts or finishes");

    await press("Washing Machine finishes", chooser);
    await press("Washing Machine", container);
    const picker = document.querySelector(
      '[role="listbox"][aria-label="Device"]',
    )!;
    expect(buttons(picker)).toEqual(["Washing Machine"]);
  } finally {
    act(() => root.unmount());
  }
});
