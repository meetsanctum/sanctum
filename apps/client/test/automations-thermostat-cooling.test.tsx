// @vitest-environment jsdom
import type { PieceInfo, ThermostatState } from "@meetsanctum/app-sdk";
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { activityWords } from "../src/activity/entries";
import { heatsOnlyIn } from "../src/activity/list";
import {
  deviceCommandFor,
  deviceKindsFor,
  withDevice,
} from "../src/automations/chooser";
import { namesOf } from "../src/automations/data";
import { EditorPage } from "../src/automations/editor";
import { FieldControl } from "../src/automations/fields";
import { withRangeKept } from "../src/automations/number-fields";
import { fieldsOf, matchesCapability } from "../src/automations/sentences";
import { entry } from "./activity-fixtures";
import { manual, places, workflow } from "./automations-fixtures";
import { device, thermostatCapability } from "./device-tiles-fixtures";

// Thermostats that cool in Automations and Activity: cooling's and each
// mode's trigger, condition and steps are offered only to thermostats that
// have them, a range is chosen on each side's steps at least the device's
// gap apart, and what was sent to one reads as cooling or the range it
// keeps.

const device_ = { type: "string", names: "device" };
const capability_ = { type: "string", partOf: "device" };
const temperature = {
  type: "number",
  minimum: -50,
  maximum: 100,
  temperature: true,
};

const piece = (
  kind: PieceInfo["kind"],
  id: string,
  presets: PieceInfo["presets"],
  properties: Record<string, unknown>,
): PieceInfo => ({
  kind,
  app: null,
  id,
  title: id,
  icon: null,
  sentence: null,
  card: null,
  needs: [],
  group: null,
  presets,
  config: { type: "object", properties },
});

const deviceFields = {
  device: device_,
  capability: capability_,
  kind: { type: "string" },
  field: { type: "string" },
  operator: { type: "string" },
};

const action = (value: string, operator = "equals") => ({
  kind: "thermostat",
  field: "action",
  operator,
  value,
  fromKnown: true,
});
const mode = (value: string) => ({
  kind: "thermostat",
  field: "mode",
  operator: "equals",
  value,
  fromKnown: true,
});

const trigger = piece(
  "trigger",
  "device",
  [
    { title: "Starts heating", config: action("heating") },
    { title: "Starts cooling", config: action("cooling") },
    { title: "Stops cooling", config: action("cooling", "not_equals") },
    { title: "Switches to cool", config: mode("cool") },
    { title: "Switches to auto", config: mode("auto") },
  ],
  deviceFields,
);

const condition = piece(
  "condition",
  "device",
  [
    {
      title: "Is cooling",
      config: { field: "action", operator: "equals", value: "cooling" },
    },
    {
      title: "Is idle",
      config: { field: "action", operator: "equals", value: "idle" },
    },
    {
      title: "Is set to auto",
      config: { field: "mode", operator: "equals", value: "auto" },
    },
  ],
  deviceFields,
);

const step = piece(
  "step",
  "device",
  [
    {
      title: "Turn heating on",
      deviceKind: "thermostat",
      config: { command: { mode: "heat" } },
    },
    {
      title: "Turn cooling on",
      deviceKind: "thermostat",
      config: { command: { mode: "cool" } },
    },
  ],
  { device: device_, capability: capability_, command: { type: "object" } },
);

const coolStep = piece(
  "step",
  "coolTemperature",
  [{ title: "Cool to a temperature", config: { coolTarget: 24 } }],
  {
    device: { ...device_, sends: { mode: "cool", coolTarget: 24 } },
    capability: capability_,
    coolTarget: { ...temperature, title: "Temperature" },
  },
);

const rangeStep = piece(
  "step",
  "temperatureRange",
  [
    {
      title: "Keep between two temperatures",
      config: { heatTarget: 20, coolTarget: 24 },
    },
  ],
  {
    device: {
      ...device_,
      sends: { mode: "auto", heatTarget: 20, coolTarget: 24 },
    },
    capability: capability_,
    heatTarget: { ...temperature, title: "Heat below" },
    coolTarget: { ...temperature, title: "Cool above" },
  },
);

const state: ThermostatState = {
  mode: "auto",
  temperature: 22,
  heatTarget: 19.5,
  coolTarget: 25,
  action: "idle",
};
const heater = thermostatCapability(state, ["off", "heat"]);
const cooler = thermostatCapability(state, ["off", "cool"]);
const heatPump = thermostatCapability(state, ["off", "heat", "cool", "auto"]);
const bedroom = device("bedroom-pump", "Bedroom Heat Pump", "bedroom", [
  heatPump,
]);
const heaterDevice = device("office-heater", "Office Heater", "office", [
  heater,
]);

function offers(from: PieceInfo, title: string, kinds: (typeof heater)[]) {
  const config = from.presets.find((each) => each.title === title)!.config;
  return kinds.map((capability) =>
    matchesCapability(
      capability,
      deviceKindsFor(from, config),
      config.field,
      deviceCommandFor(from, config),
      config.value,
      config.operator,
    ),
  );
}

describe("a thermostat's cooling and mode pieces", () => {
  const all = [heater, cooler, heatPump];

  it("watch heating and cooling only on thermostats that do them", () => {
    expect(offers(trigger, "Starts heating", all)).toEqual([true, false, true]);
    expect(offers(trigger, "Starts cooling", all)).toEqual([false, true, true]);
    expect(offers(trigger, "Stops cooling", all)).toEqual([false, true, true]);
    expect(offers(condition, "Is cooling", all)).toEqual([false, true, true]);
    expect(offers(condition, "Is idle", all)).toEqual([true, true, true]);
  });

  it("name only the modes a thermostat has", () => {
    expect(offers(trigger, "Switches to cool", all)).toEqual([
      false,
      true,
      true,
    ]);
    expect(offers(trigger, "Switches to auto", all)).toEqual([
      false,
      false,
      true,
    ]);
    expect(offers(condition, "Is set to auto", all)).toEqual([
      false,
      false,
      true,
    ]);
    expect(offers(step, "Turn heating on", all)).toEqual([true, false, true]);
    expect(offers(step, "Turn cooling on", all)).toEqual([false, true, true]);
  });

  it("cool to a temperature and keep a range only where it can", () => {
    expect(deviceCommandFor(coolStep, { coolTarget: 23 })).toEqual({
      mode: "cool",
    });
    expect(
      deviceCommandFor(rangeStep, { heatTarget: 20, coolTarget: 24 }),
    ).toEqual({ mode: "auto" });
    expect(offers(coolStep, "Cool to a temperature", all)).toEqual([
      false,
      true,
      true,
    ]);
    expect(offers(rangeStep, "Keep between two temperatures", all)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("puts each target on its own side's steps, a range at least the gap apart", () => {
    // Cooling here goes from 16° to 32°, heating from 5° to 30°, 2° apart.
    expect(withDevice(coolStep, { coolTarget: 12 }, bedroom)).toEqual({
      device: bedroom.id,
      capability: "thermostat",
      coolTarget: 16,
    });
    expect(
      withDevice(rangeStep, { heatTarget: 21.3, coolTarget: 22 }, bedroom),
    ).toEqual({
      device: bedroom.id,
      capability: "thermostat",
      heatTarget: 21.5,
      coolTarget: 23.5,
    });
    expect(withDevice(rangeStep, {}, bedroom)).toMatchObject({
      heatTarget: 20,
      coolTarget: 24,
    });
  });
});

describe("a cooling or range temperature's control", () => {
  const roots: Root[] = [];
  afterEach(() => {
    act(() => roots.splice(0).forEach((root) => root.unmount()));
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  async function render(
    from: PieceInfo,
    name: "heatTarget" | "coolTarget",
    config: Record<string, number>,
    now = state,
  ) {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    const changed: unknown[] = [];
    await act(async () =>
      root.render(
        <FieldControl
          name={name}
          field={fieldsOf(from.config)[name]!}
          value={config[name]}
          context={{
            home: {
              places,
              devices: [
                {
                  ...bedroom,
                  capabilities: [
                    thermostatCapability(now, ["off", "heat", "cool", "auto"]),
                  ],
                },
              ],
              entities: [],
            },
            config: {
              device: bedroom.id,
              capability: "thermostat",
              ...config,
            },
          }}
          onChange={(next) => changed.push(next)}
        />,
      ),
    );
    const chips = [...container.querySelectorAll("[role=radio]")].map(
      (each) => each.textContent,
    );
    const disabled = (label: string) =>
      container.querySelector<HTMLButtonElement>(
        `button[aria-label="${label}"]`,
      )?.disabled;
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
    return { container, chips, disabled, changed, press };
  }

  it("offers the usual cooling temperatures and says the cooling target now", async () => {
    const { container, chips, changed, press } = await render(
      coolStep,
      "coolTarget",
      {
        coolTarget: 24,
      },
    );
    expect(chips).toEqual(["22°", "23°", "24°", "25°", "26°"]);
    expect(container.textContent).toContain(
      "Bedroom Heat Pump is set to 25° now",
    );
    await press("26°");
    expect(changed).toEqual([26]);
  });

  it.each([
    ["heatTarget", "cool", 25, "snowflake", "flame"],
    ["coolTarget", "heat", 19.5, "flame", "snowflake"],
  ] as const)(
    "shows the active target and icon when editing %s in %s mode",
    async (name, mode, target, icon, otherIcon) => {
      const { container } = await render(
        rangeStep,
        name,
        { heatTarget: 20, coolTarget: 24 },
        { ...state, mode },
      );
      const hint = container.querySelector("p")!;
      expect(hint.textContent).toBe(
        `Bedroom Heat Pump is set to ${target}° now`,
      );
      expect(hint.querySelector(`.lucide-${icon}`)).not.toBeNull();
      expect(hint.querySelector(`.lucide-${otherIcon}`)).toBeNull();
    },
  );

  it("hides the hint when the active side has no known target", async () => {
    const { container } = await render(
      rangeStep,
      "heatTarget",
      { heatTarget: 20, coolTarget: 24 },
      { ...state, mode: "cool", coolTarget: null },
    );
    expect(container.textContent).not.toContain("is set to");
    expect(container.querySelector("p")).toBeNull();
  });

  it.each(["sentence", "all options"])(
    "saves both targets after pushing the gap through %s",
    async (route) => {
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      const container = document.createElement("div");
      document.body.append(container);
      const root = createRoot(container);
      roots.push(root);
      const rangePiece = {
        ...rangeStep,
        sentence: "Keep {device} between {heatTarget} and {coolTarget}",
      };
      const saved = workflow({
        id: "range",
        name: "Keep a range",
        graph: {
          version: 1,
          nodes: [
            {
              id: "start",
              kind: "trigger",
              piece: "manual",
              config: {},
            },
            {
              id: "range",
              kind: "step",
              piece: rangePiece.id,
              config: {
                device: bedroom.id,
                capability: "thermostat",
                heatTarget: 20,
                coolTarget: 22,
              },
            },
          ],
          edges: [{ from: "start", to: "range" }],
        },
      });
      const update = vi.fn();
      await act(async () =>
        root.render(
          <EditorPage
            id={saved.id}
            automations={{
              workflows: [saved],
              pieces: [manual, rangePiece],
              entities: [],
              people: [],
              problem: undefined,
              load: vi.fn(),
              add: vi.fn(),
              update,
              remove: vi.fn(),
              run: vi.fn(),
              runs: vi.fn(),
            }}
            apps={[]}
            home={{ places, devices: [bedroom], entities: [] }}
            names={namesOf(
              places,
              [bedroom],
              [],
              [],
              (wall) => wall,
              (value) => `${value}°`,
            )}
            back={vi.fn()}
            ask={vi.fn()}
          />,
        ),
      );
      const press = async (label: string) => {
        const button = [
          ...document.querySelectorAll<HTMLElement>("button, [role=menuitem]"),
        ].find(
          (each) =>
            each.textContent?.trim() === label ||
            each.getAttribute("aria-label") === label,
        );
        expect(button).toBeDefined();
        await act(async () => button!.click());
      };
      if (route === "sentence") {
        await press("20°");
      } else {
        const more = container.querySelector<HTMLButtonElement>(
          '[aria-label="Keep Bedroom Heat Pump between 20° and 22°: more"]',
        )!;
        await act(async () =>
          more.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
          ),
        );
        await press("All options");
      }
      await press("Raise to 20.5°");
      await press("Done");
      await press("Save");
      expect(update).toHaveBeenCalledOnce();
      expect(
        update.mock.calls[0]![0].graph.nodes.find(
          (node: { id: string }) => node.id === "range",
        ).config,
      ).toEqual({
        device: bedroom.id,
        capability: "thermostat",
        heatTarget: 20.5,
        coolTarget: 22.5,
      });
    },
  );

  it("uses the cooling limits when editing the cooling field", async () => {
    const lower = await render(coolStep, "coolTarget", { coolTarget: 16 });
    expect(lower.disabled("Lower to 16°")).toBe(true);
    expect(lower.disabled("Raise to 16.5°")).toBe(false);
    await lower.press("Raise to 16.5°");
    expect(lower.changed).toEqual([16.5]);

    const upper = await render(coolStep, "coolTarget", { coolTarget: 32 });
    expect(upper.disabled("Raise to 32°")).toBe(true);
    expect(upper.disabled("Lower to 31.5°")).toBe(false);
    await upper.press("Lower to 31.5°");
    expect(upper.changed).toEqual([31.5]);
  });

  it("moves a range's target into the gap, pushing the other along", async () => {
    const heat = await render(rangeStep, "heatTarget", {
      heatTarget: 20,
      coolTarget: 22,
    });
    expect(heat.chips).toEqual(["18°", "19°", "20°", "21°", "22°"]);
    expect(heat.disabled("Raise to 20.5°")).toBe(false);
    await heat.press("Raise to 20.5°");
    expect(heat.changed).toEqual([20.5]);

    const cool = await render(rangeStep, "coolTarget", {
      heatTarget: 22,
      coolTarget: 24,
    });
    expect(cool.chips).toEqual(["22°", "23°", "24°", "25°", "26°"]);
    expect(cool.disabled("Lower to 23.5°")).toBe(false);

    const home = { places, devices: [bedroom], entities: [] };
    const config = { device: bedroom.id, capability: "thermostat" };
    expect(
      withRangeKept(
        home,
        { ...config, heatTarget: 20.5, coolTarget: 22 },
        "heatTarget",
      ),
    ).toEqual({ ...config, heatTarget: 20.5, coolTarget: 22.5 });
    expect(
      withRangeKept(
        home,
        { ...config, heatTarget: 22, coolTarget: 23.5 },
        "coolTarget",
      ),
    ).toEqual({ ...config, heatTarget: 21.5, coolTarget: 23.5 });
    // Apart already, or a step that sets one target, it leaves alone.
    const apart = { ...config, heatTarget: 20, coolTarget: 24 };
    expect(withRangeKept(home, apart, "heatTarget")).toBe(apart);
    const one = { ...config, heatTarget: 21 };
    expect(withRangeKept(home, one, "heatTarget")).toBe(one);
  });
});

describe("a thermostat's cooling and range in Activity", () => {
  const clock = homeClock();
  const words = (
    asked: Record<string, unknown>,
    more: Parameters<typeof entry>[0] = {},
    language: "en" | "de" = "en",
    heatsOnly = true,
  ) =>
    activityWords(
      language,
      clock,
      entry({
        subject: {
          type: "device",
          id: "pump",
          name: "Bedroom Heat Pump",
          gone: false,
        },
        detail: { capability: "thermostat", asked },
        ...more,
      }),
      "home",
      () => null,
      "celsius",
      () => heatsOnly,
    ).title;

  it("sets one that does more than heat to heat, which turns a heater on", () => {
    const heatPump = (asked: Record<string, unknown>, failed = false) =>
      words(asked, failed ? { outcome: "failed" } : {}, "en", false);
    expect(heatPump({ mode: "heat" })).toBe("Bedroom Heat Pump set to heat");
    expect(heatPump({ mode: "heat", heatTarget: 21 })).toBe(
      "Bedroom Heat Pump set to heat at 21°",
    );
    expect(heatPump({ mode: "heat" }, true)).toBe(
      "Bedroom Heat Pump didn't switch to heat",
    );
    expect(words({ mode: "heat" }, {}, "de", false)).toBe(
      "Bedroom Heat Pump: Auf Heizen gestellt",
    );
    expect(words({ mode: "heat", heatTarget: 21 }, {}, "de", false)).toBe(
      "Bedroom Heat Pump: Auf Heizen gestellt, heizt auf 21°",
    );
    expect(heatsOnlyIn([bedroom, heaterDevice])(bedroom.id)).toBe(false);
    expect(heatsOnlyIn([bedroom, heaterDevice])(heaterDevice.id)).toBe(true);
    expect(heatsOnlyIn([])("gone")).toBe(true);
  });

  it.each([
    [{ mode: "heat", coolTarget: 25 }, "turned on"],
    [
      { mode: "heat", heatTarget: 20, coolTarget: 25 },
      "turned on, heating to 20°",
    ],
    [{ mode: "cool", heatTarget: 20 }, "set to cool"],
    [{ mode: "cool", heatTarget: 20, coolTarget: 25 }, "set to cool at 25°"],
    [{ mode: "cool", coolTarget: 24 }, "set to cool at 24°"],
    [{ mode: "cool" }, "set to cool"],
    [
      { mode: "auto", heatTarget: 20, coolTarget: 24 },
      "set to keep 20\u00a0–\u00a024°",
    ],
    [{ heatTarget: 20, coolTarget: 24 }, "set to keep 20\u00a0–\u00a024°"],
    [{ mode: "auto" }, "set to auto"],
    [{ mode: "auto", heatTarget: 19 }, "set to auto at 19°"],
    [{ coolTarget: 23.5 }, "set to 23.5°"],
    [{ mode: "off" }, "turned off"],
  ])("says what it asked (%j)", (asked, title) => {
    expect(words(asked)).toBe(`Bedroom Heat Pump ${title}`);
  });

  it("says it in German", () => {
    expect(words({ mode: "cool", coolTarget: 24 }, {}, "de")).toBe(
      "Bedroom Heat Pump: Auf Kühlen gestellt, kühlt auf 24°",
    );
    expect(words({ heatTarget: 20, coolTarget: 24 }, {}, "de")).toBe(
      "Bedroom Heat Pump: Eingestellt, hält 20\u00a0–\u00a024°",
    );
    expect(words({ mode: "auto" }, {}, "de")).toBe(
      "Bedroom Heat Pump: Auf Auto gestellt",
    );
    expect(words({ mode: "auto", heatTarget: 19 }, {}, "de")).toBe(
      "Bedroom Heat Pump: Auf Auto bei 19° gestellt",
    );
  });

  it.each([
    [{ mode: "heat", coolTarget: 25 }, "didn't turn on"],
    [{ mode: "heat", heatTarget: 20, coolTarget: 25 }, "didn't heat to 20°"],
    [{ mode: "cool", heatTarget: 20 }, "didn't switch to cool"],
    [{ mode: "cool", heatTarget: 20, coolTarget: 25 }, "didn't cool to 25°"],
    [{ mode: "cool", coolTarget: 24 }, "didn't cool to 24°"],
    [
      { mode: "auto", heatTarget: 20, coolTarget: 24 },
      "didn't keep 20\u00a0–\u00a024°",
    ],
    [{ mode: "cool" }, "didn't switch to cool"],
    [{ mode: "auto" }, "didn't switch to auto"],
    [{ mode: "auto", coolTarget: 24 }, "didn't switch to auto at 24°"],
  ])("says what it didn't do (%j)", (asked, title) => {
    expect(words(asked, { outcome: "failed" })).toBe(
      `Bedroom Heat Pump ${title}`,
    );
  });

  it("says what it couldn't do in German", () => {
    expect(
      words({ mode: "cool", coolTarget: 24 }, { outcome: "refused" }, "de"),
    ).toBe("Bedroom Heat Pump: Kühlen auf 24° nicht möglich");
    expect(
      words(
        { heatTarget: 20, coolTarget: 24 },
        { outcome: "failed", reason: "no_answer" },
        "de",
      ),
    ).toBe(
      "Bedroom Heat Pump: Halten von 20\u00a0–\u00a024° fehlgeschlagen, keine Antwort",
    );
    expect(words({ mode: "auto" }, { outcome: "failed" }, "de")).toBe(
      "Bedroom Heat Pump: Umstellen auf Auto fehlgeschlagen",
    );
    expect(
      words({ mode: "auto", coolTarget: 24 }, { outcome: "failed" }, "de"),
    ).toBe("Bedroom Heat Pump: Umstellen auf Auto bei 24° fehlgeschlagen");
  });
});
