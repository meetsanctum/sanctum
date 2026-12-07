// @vitest-environment jsdom
import type {
  CapabilityInfo,
  DeviceInfo,
  PieceInfo,
  ThermostatRange,
} from "@meetsanctum/app-sdk";
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { activityWords } from "../src/activity/entries";
import {
  deviceCommandFor,
  deviceKindsFor,
  withDevice,
} from "../src/automations/chooser";
import { namesOf } from "../src/automations/data";
import { EditorPage } from "../src/automations/editor";
import { TemperatureControl } from "../src/automations/number-fields";
import {
  fieldKind,
  fieldsOf,
  formatValue,
  matchesCapability,
  plain,
  sentenceParts,
} from "../src/automations/sentences";
import { degreesText } from "../src/thermostat";
import { entry } from "./activity-fixtures";
import { places } from "./automations-fixtures";
import { device, thermostatCapability } from "./device-tiles-fixtures";

// Thermostats in Automations and Activity: the heating's trigger, condition
// and steps are offered for thermostats alone, a temperature reads and is
// chosen in the home's unit on the thermostat's own steps, and what was
// sent to one reads as its heating.

const deviceTrigger: PieceInfo = {
  kind: "trigger",
  app: null,
  id: "device",
  title: "A device changes",
  icon: null,
  sentence: "{device} changes",
  card: null,
  needs: [],
  group: null,
  presets: [
    {
      title: "Starts heating",
      sentence: "{device} starts heating",
      config: {
        kind: "thermostat",
        field: "action",
        operator: "equals",
        value: "heating",
        fromKnown: true,
      },
    },
  ],
  config: {
    type: "object",
    properties: {
      device: { type: "string", names: "device" },
      capability: { type: "string", partOf: "device" },
      kind: { type: "string" },
      field: { type: "string" },
      operator: { type: "string" },
    },
  },
};

const deviceCondition: PieceInfo = {
  ...deviceTrigger,
  kind: "condition",
  title: "A device is",
  sentence: null,
  presets: [
    {
      title: "Is heating",
      sentence: "{device} is heating",
      config: { field: "action", operator: "equals", value: "heating" },
    },
    {
      title: "Heating is off",
      sentence: "{device}'s heating is off",
      config: { field: "mode", operator: "equals", value: "off" },
    },
  ],
};

const deviceStep: PieceInfo = {
  ...deviceTrigger,
  kind: "step",
  title: "Command a device",
  sentence: null,
  presets: [
    {
      title: "Turn heating on",
      sentence: "Turn on {device}'s heating",
      deviceKind: "thermostat",
      config: { command: { mode: "heat" } },
    },
    {
      title: "Turn heating off",
      sentence: "Turn off {device}'s heating",
      deviceKind: "thermostat",
      config: { command: { mode: "off" } },
    },
  ],
  config: {
    type: "object",
    properties: {
      device: { type: "string", names: "device" },
      capability: { type: "string", partOf: "device" },
      command: { type: "object" },
    },
  },
};

const temperatureStep: PieceInfo = {
  kind: "step",
  app: null,
  id: "temperature",
  title: "Heat to a temperature",
  icon: null,
  sentence: "Heat {device} to {target}",
  card: null,
  needs: [],
  group: null,
  presets: [{ title: "Heat to a temperature", config: { target: 20 } }],
  config: {
    type: "object",
    properties: {
      device: {
        type: "string",
        names: "device",
        sends: { mode: "heat", target: 20 },
      },
      capability: { type: "string", partOf: "device" },
      target: {
        type: "number",
        minimum: -50,
        maximum: 100,
        temperature: true,
        title: "Temperature",
      },
    },
    required: ["device", "capability", "target"],
  },
};

const state = {
  mode: "heat" as const,
  temperature: 19.5,
  heatTarget: 20,
  coolTarget: null,
  action: "heating" as const,
};
const stat = thermostatCapability(state);
// One that heats whatever it is told: it has no off.
const alwaysOn = thermostatCapability(state, ["heat"]);
const lamp = { id: "light", kind: "light", features: {} } as CapabilityInfo;
const office = device("office-stat", "Office Thermostat", "office", [stat]);

const officeWithRange = (heat: ThermostatRange): DeviceInfo => ({
  ...office,
  capabilities: office.capabilities.map((capability) =>
    capability.kind === "thermostat"
      ? { ...capability, features: { ...capability.features, heat } }
      : capability,
  ),
});

function offers(piece: PieceInfo, title: string, capability: CapabilityInfo) {
  const config = piece.presets.find((each) => each.title === title)!.config;
  return matchesCapability(
    capability,
    deviceKindsFor(piece, config),
    config.field,
    deviceCommandFor(piece, config),
    config.value,
    config.operator,
  );
}

const names = (unit: "celsius" | "fahrenheit") =>
  namesOf(
    { ...places, home: { ...places.home, temperatureUnit: unit } },
    [office],
    [],
    [],
    (wall) => wall,
    (celsius) => degreesText("en", unit, celsius),
  );

describe("a thermostat's pieces", () => {
  it("watch and check only thermostats", () => {
    expect(
      deviceKindsFor(deviceTrigger, deviceTrigger.presets[0]!.config),
    ).toEqual(["thermostat"]);
    for (const preset of deviceCondition.presets) {
      expect(deviceKindsFor(deviceCondition, preset.config)).toEqual([
        "thermostat",
      ]);
    }
  });

  it("turn heating on and off, off only for one that has it", () => {
    expect(offers(deviceStep, "Turn heating on", stat)).toBe(true);
    expect(offers(deviceStep, "Turn heating off", stat)).toBe(true);
    expect(offers(deviceStep, "Turn heating off", alwaysOn)).toBe(false);
    expect(offers(deviceStep, "Turn heating on", lamp)).toBe(false);
  });

  it("check that heating is off only on one that can be off", () => {
    expect(offers(deviceCondition, "Heating is off", stat)).toBe(true);
    expect(offers(deviceCondition, "Heating is off", alwaysOn)).toBe(false);
    expect(offers(deviceCondition, "Is heating", alwaysOn)).toBe(true);
  });

  it.each(["equals", "not_equals", undefined])(
    "selects a matching part for a mode comparison with %s",
    (operator) => {
      const heatOnly = { ...alwaysOn, id: "heat-only" };
      expect(
        withDevice(
          deviceCondition,
          { field: "mode", operator, value: "off" },
          { ...office, capabilities: [heatOnly, stat] },
        ),
      ).toMatchObject({
        capability: operator === "equals" ? stat.id : heatOnly.id,
      });
    },
  );

  it.each(["equals", "not_equals"])(
    "filters thermostats in the condition chooser and device picker for %s",
    async (operator) => {
      const heatOnly = device("heat-only", "Heat Only Thermostat", "office", [
        alwaysOn,
      ]);
      const devices = [office, heatOnly];
      const piece: PieceInfo = {
        ...deviceCondition,
        presets: deviceCondition.presets.map((preset) => ({
          ...preset,
          config: { ...preset.config, operator },
        })),
      };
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
                pieces: [piece],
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
        await press("Add a condition");
        const chooser = document.querySelector('[role="dialog"]')!;
        expect(buttons(chooser)).toContain(
          "Office Thermostat's heating is off",
        );
        expect(
          buttons(chooser).includes("Heat Only Thermostat's heating is off"),
        ).toBe(operator === "not_equals");
        await press("Office Thermostat's heating is off", chooser);
        await press("Office Thermostat", container);
        const picker = document.querySelector(
          '[role="listbox"][aria-label="Device"]',
        )!;
        expect(buttons(picker)).toEqual(
          operator === "equals"
            ? ["Office Thermostat"]
            : ["Heat Only Thermostat", "Office Thermostat"],
        );
      } finally {
        act(() => root.unmount());
        container.remove();
        vi.unstubAllGlobals();
      }
    },
  );

  it("heat a thermostat to a temperature, turning it on", () => {
    expect(deviceKindsFor(temperatureStep, { target: 20 })).toEqual([
      "thermostat",
    ]);
    expect(deviceCommandFor(temperatureStep, { target: 21.5 })).toEqual({
      mode: "heat",
    });
    expect(offers(temperatureStep, "Heat to a temperature", stat)).toBe(true);
    expect(offers(temperatureStep, "Heat to a temperature", lamp)).toBe(false);
    expect(
      withDevice(
        temperatureStep,
        { target: 20 },
        {
          ...office,
          capabilities: [lamp, stat],
        },
      ),
    ).toMatchObject({ device: "office-stat", capability: "thermostat" });
  });

  it.each([
    [{ min: 4.5, max: 30, step: 1 }, 20.5],
    [{ min: 22, max: 30, step: 1 }, 22],
    [{ min: 5, max: 18, step: 1 }, 18],
  ])(
    "offers a thermostat with range %j and snaps its initial target",
    (range, target) => {
      const device = officeWithRange(range);
      expect(
        offers(
          temperatureStep,
          "Heat to a temperature",
          device.capabilities[0]!,
        ),
      ).toBe(true);
      for (const config of [{}, { target: 20 }]) {
        expect(withDevice(temperatureStep, config, device)).toEqual({
          device: office.id,
          capability: "thermostat",
          target,
        });
      }
    },
  );

  it("keeps a chosen target on the selected thermostat's steps", () => {
    const device = officeWithRange({ min: 4.5, max: 30, step: 1 });
    expect(withDevice(temperatureStep, { target: 21.5 }, device).target).toBe(
      21.5,
    );
    expect(withDevice(temperatureStep, { target: 22 }, device).target).toBe(
      22.5,
    );
  });

  it("snaps every temperature the device field sends, by its own key", () => {
    const target = fieldsOf(temperatureStep.config).target!;
    const piece: PieceInfo = {
      ...temperatureStep,
      config: {
        type: "object",
        properties: {
          device: {
            type: "string",
            names: "device",
            sends: { mode: "heat", temperature: 20, other: 18 },
          },
          capability: { type: "string", partOf: "device" },
          temperature: target,
          other: target,
          target,
        },
      },
    };
    const device = officeWithRange({ min: 4.5, max: 30, step: 1 });
    expect(deviceCommandFor(piece)).toEqual({ mode: "heat" });
    expect(withDevice(piece, {}, device)).toEqual({
      device: office.id,
      capability: "thermostat",
      temperature: 20.5,
      other: 18.5,
    });
    expect(
      withDevice(piece, { temperature: 22, other: 0, target: 13 }, device),
    ).toEqual({
      device: office.id,
      capability: "thermostat",
      temperature: 22.5,
      other: 4.5,
      target: 13,
    });
  });

  it("read a temperature in the home's unit", () => {
    const field = fieldsOf(temperatureStep.config).target!;
    expect(fieldKind("en", field)).toEqual({ kind: "temperature" });
    expect(formatValue("en", field, 21, names("celsius"), "sentence")).toBe(
      "21°",
    );
    const read = (unit: "celsius" | "fahrenheit") =>
      plain(
        sentenceParts(
          "en",
          temperatureStep.sentence!,
          temperatureStep,
          { device: "office-stat", capability: "thermostat", target: 21 },
          names(unit),
        ),
      );
    expect(read("celsius")).toBe("Heat Office Thermostat to 21°");
    expect(read("fahrenheit")).toBe("Heat Office Thermostat to 69.8°");
  });
});

describe("a temperature's control", () => {
  const roots: Root[] = [];
  afterEach(() => {
    act(() => roots.splice(0).forEach((root) => root.unmount()));
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  async function render(
    unit: "celsius" | "fahrenheit",
    value: number,
    device = office,
  ) {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.append(container);
    const changed: unknown[] = [];
    const root = createRoot(container);
    roots.push(root);
    await act(async () =>
      root.render(
        <TemperatureControl
          field={fieldsOf(temperatureStep.config).target!}
          value={value}
          context={{
            home: {
              places: {
                ...places,
                home: { ...places.home, temperatureUnit: unit },
              },
              devices: [device],
              entities: [],
            },
            config: { device: "office-stat", capability: "thermostat" },
          }}
          onChange={(next) => changed.push(next)}
        />,
      ),
    );
    const press = (label: string) =>
      act(async () =>
        [...container.querySelectorAll("button")]
          .find(
            (each) =>
              each.getAttribute("aria-label") === label ||
              each.textContent === label,
          )!
          .click(),
      );
    return { container, changed, press };
  }

  it("steps by the thermostat's own steps and offers the usual ones", async () => {
    const { container, changed, press } = await render("celsius", 21);

    expect(container.querySelector("output")?.textContent).toBe("21°");
    expect(container.textContent).toContain(
      "Office Thermostat is set to 20° now",
    );
    await press("Raise to 21.5°");
    await press("Lower to 20.5°");
    await press("18°");
    expect(changed).toEqual([21.5, 20.5, 18]);
  });

  it("offers Fahrenheit's usual temperatures on the thermostat's steps", async () => {
    const { container, changed, press } = await render("fahrenheit", 21);

    expect(container.querySelector("output")?.textContent).toBe("69.8°");
    const chips = [...container.querySelectorAll("[role=radio]")].map(
      (each) => each.textContent,
    );
    // Half degrees Celsius are 0.9° apart: 70° is 69.8° on its steps.
    expect(chips).toEqual(["64.4°", "66.2°", "68°", "69.8°", "71.6°"]);
    await press("68°");
    expect(changed).toEqual([20]);
  });

  it("uses different limits and snaps the usual temperatures to the device's steps", async () => {
    const device = officeWithRange({ min: 16, max: 24, step: 2 });
    const { container, changed, press } = await render("celsius", 20, device);
    expect(
      [...container.querySelectorAll("[role=radio]")].map(
        (each) => each.textContent,
      ),
    ).toEqual(["18°", "20°", "22°"]);
    await press("Raise to 22°");
    await press("Lower to 18°");
    await press("22°");
    expect(changed).toEqual([22, 18, 22]);
  });

  it.each([
    [16, "Lower to 16°", "Raise to 18°", 18],
    [24, "Raise to 24°", "Lower to 22°", 22],
  ] as const)(
    "stops at the device's limit of %s°",
    async (value, blocked, allowed, next) => {
      const device = officeWithRange({ min: 16, max: 24, step: 2 });
      const { container, changed, press } = await render(
        "celsius",
        value,
        device,
      );
      expect(
        container.querySelector<HTMLButtonElement>(
          `button[aria-label="${blocked}"]`,
        )?.disabled,
      ).toBe(true);
      await press(blocked);
      expect(changed).toEqual([]);
      await press(allowed);
      expect(changed).toEqual([next]);
    },
  );
});

describe("a thermostat's command in Activity", () => {
  const clock = homeClock();
  const words = (
    asked: Record<string, unknown>,
    more: Parameters<typeof entry>[0] = {},
    language: "en" | "de" = "en",
    unit: "celsius" | "fahrenheit" = "celsius",
  ) =>
    activityWords(
      language,
      clock,
      entry({
        subject: {
          type: "device",
          id: "stat",
          name: "Office Thermostat",
          gone: false,
        },
        detail: { capability: "thermostat", asked },
        ...more,
      }),
      "home",
      () => null,
      unit,
    ).title;

  it.each([
    [{ heatTarget: 21 }, "Office Thermostat set to 21°"],
    [{ mode: "off" }, "Office Thermostat turned off"],
    [{ mode: "heat" }, "Office Thermostat turned on"],
    [
      { mode: "heat", heatTarget: 21.5 },
      "Office Thermostat turned on, heating to 21.5°",
    ],
  ])("says what it asked (%j)", (asked, title) => {
    expect(words(asked)).toBe(title);
  });

  it("says its target in the home's unit, and in German", () => {
    expect(words({ heatTarget: 21 }, {}, "en", "fahrenheit")).toBe(
      "Office Thermostat set to 69.8°",
    );
    expect(words({ heatTarget: 21 }, {}, "de")).toBe(
      "Office Thermostat: Eingestellt auf 21°",
    );
    expect(words({ mode: "heat", heatTarget: 21 }, {}, "de")).toBe(
      "Office Thermostat: Eingeschaltet, heizt auf 21°",
    );
  });

  it("says which target it didn't set", () => {
    expect(
      words({ heatTarget: 22 }, { outcome: "failed", reason: "no_answer" }),
    ).toBe("Office Thermostat didn't set to 22°: it didn't answer");
    expect(words({ mode: "off" }, { outcome: "refused" })).toBe(
      "Office Thermostat couldn't turn off",
    );
    expect(words({ heatTarget: 22 }, { outcome: "failed" }, "de")).toBe(
      "Office Thermostat: Einstellen auf 22° fehlgeschlagen",
    );
  });

  it.each([
    [
      { outcome: "failed" },
      "didn't heat to 21.5°",
      "Heizen auf 21,5° fehlgeschlagen",
    ],
    [
      { outcome: "failed", reason: "no_answer" },
      "didn't heat to 21.5°: it didn't answer",
      "Heizen auf 21,5° fehlgeschlagen, keine Antwort",
    ],
    [
      { outcome: "refused" },
      "couldn't heat to 21.5°",
      "Heizen auf 21,5° nicht möglich",
    ],
  ] as const)("keeps the heating target when %j", (more, en, de) => {
    const asked = { mode: "heat", heatTarget: 21.5 };
    expect(words(asked, more)).toBe(`Office Thermostat ${en}`);
    expect(words(asked, more, "de")).toBe(`Office Thermostat: ${de}`);
  });

  it("keeps a failed heating target in the home's unit", () => {
    const asked = { mode: "heat", heatTarget: 21.5 };
    const failed = { outcome: "failed" } as const;
    expect(words(asked, failed, "en", "fahrenheit")).toBe(
      "Office Thermostat didn't heat to 70.7°",
    );
    expect(words(asked, failed, "de", "fahrenheit")).toBe(
      "Office Thermostat: Heizen auf 70,7° fehlgeschlagen",
    );
    expect(words({ mode: "heat" }, failed)).toBe(
      "Office Thermostat didn't turn on",
    );
    expect(words({ mode: "heat" }, failed, "de")).toBe(
      "Office Thermostat: Einschalten fehlgeschlagen",
    );
  });
});
