// @vitest-environment jsdom
import {
  takesTarget,
  type ThermostatCommand,
  type ThermostatState,
} from "@meetsanctum/app-sdk";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Thermostat } from "../src/thermostat";
import { ThermostatPage } from "../src/thermostat-detail";
import { snapTarget } from "../src/thermostat";
import { valueAtPoint } from "../src/thermostat-dial";
import { thermostatCapability } from "./device-tiles-fixtures";

// A thermostat's own page in its detail: its dial with − and +, which set
// its target in the device's steps and send it once the presses stop, and
// its power under it.

let container: HTMLDivElement;
let root: Root;
let sent: ThermostatCommand[];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  sent = [];
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const heating: ThermostatState = {
  mode: "heat",
  temperature: 17.5,
  heatTarget: 21,
  coolTarget: null,
  action: "heating",
};

async function render(
  state: ThermostatState | null,
  options: {
    disabled?: boolean;
    modes?: ThermostatState["mode"][];
    onFailure?: (callback: (() => void) | undefined) => void;
    language?: "en" | "de";
    readingError?: boolean;
  } = {},
) {
  const page: ReactNode = (
    <ThermostatPage
      name="Office Thermostat"
      capability={
        {
          ...thermostatCapability(state, options.modes),
          readingError: options.readingError ?? false,
        } as Thermostat
      }
      disabled={options.disabled ?? false}
      unit="celsius"
      onCommand={(command, onFailure) => {
        sent.push(command);
        options.onFailure?.(onFailure);
      }}
    />
  );
  await act(async () =>
    root.render(
      <LanguageProvider language={options.language ?? "en"}>
        {page}
      </LanguageProvider>,
    ),
  );
}

const button = (label: string) =>
  container.querySelector<HTMLButtonElement>(`button[aria-label^="${label}"]`);
const slider = () => container.querySelector('[role="slider"]');
const middle = () => container.querySelector('[role="status"]')!.textContent;

async function press(label: string) {
  await act(async () => button(label)!.click());
}

describe("a thermostat's page", () => {
  it.each([
    { name: "heating", state: heating, readingError: false },
    {
      name: "idle with only a target",
      state: { ...heating, temperature: null, action: "idle" as const },
      readingError: false,
    },
    {
      name: "a sensor error",
      state: { ...heating, temperature: null },
      readingError: true,
    },
  ])("centres the number on the ring while showing $name", async (options) => {
    await render(options.state, options);
    const status = container.querySelector<HTMLElement>('[role="status"]')!;
    const label = status.firstElementChild!;
    const whole = status.children[1]!.firstElementChild!;

    // JSDOM has no layout. Check the rendered offset and line sizes that
    // place the number's centre at the ring's 150 px.
    expect([...status.classList]).toEqual(
      expect.arrayContaining(["absolute", "flex", "flex-col", "gap-1"]),
    );
    expect([...label.classList]).toEqual(
      expect.arrayContaining(["min-h-5", "leading-5"]),
    );
    const numberLine = /\bleading-\[(\d+)px\]/.exec(whole.className);
    expect(numberLine).not.toBeNull();
    expect(
      parseFloat(status.style.top) + 20 + 4 + Number(numberLine![1]) / 2,
    ).toBe(150);
  });

  it("says a sensor error where the temperature it goes by would be", async () => {
    await render(
      {
        mode: "off",
        temperature: null,
        heatTarget: 24,
        coolTarget: null,
        action: "idle",
      },
      { readingError: true },
    );
    expect(middle()).toBe("Off24°Sensor error");
    expect(
      container.querySelector('[role="status"]')!.getAttribute("aria-label"),
    ).toBe("Sensor error, heating off");

    await render(
      { ...heating, temperature: null },
      { readingError: true, language: "de" },
    );
    expect(middle()).toBe("Heizt21°Sensorfehler");
    expect(slider()?.getAttribute("aria-valuetext")).toBe(
      "Sensorfehler, heizt auf 21°",
    );
  });

  it("says what it is doing, the temperature it goes by and its target", async () => {
    await render(heating);
    expect(middle()).toBe("Heating17°.521°");
    expect(slider()?.getAttribute("aria-valuetext")).toBe(
      "17.5° now, heating to 21°",
    );
    expect(slider()?.getAttribute("aria-valuenow")).toBe("21");
  });

  it("sets a cooling target within the cooling range", async () => {
    vi.useFakeTimers();
    await render(
      {
        ...heating,
        mode: "cool",
        heatTarget: null,
        coolTarget: 24,
        action: "cooling",
      },
      { modes: ["off", "cool"] },
    );
    expect(middle()).toContain("Cooling");
    expect(slider()?.getAttribute("aria-valuemin")).toBe("16");
    expect(slider()?.getAttribute("aria-valuemax")).toBe("32");
    expect(slider()?.getAttribute("aria-valuetext")).toBe(
      "17.5° now, cooling to 24°",
    );
    await press("Raise the target to 24.5°");
    await act(async () => vi.advanceTimersByTime(500));
    expect(sent).toEqual([{ coolTarget: 24.5 }]);
  });

  const pump: ThermostatState["mode"][] = ["off", "heat", "cool", "auto"];
  const keeping: ThermostatState = {
    mode: "auto",
    temperature: 22,
    heatTarget: 20,
    coolTarget: 24,
    action: "idle",
  };
  const sliders = () => [
    ...container.querySelectorAll<HTMLElement>('[role="slider"]'),
  ];

  it("keeps a range in auto, a knob and a button for each target", async () => {
    await render(keeping, { modes: pump });
    expect(middle()).toBe("Idle22°");
    expect(
      container.querySelector('[role="status"]')!.getAttribute("aria-label"),
    ).toBe("22° now, keeping 20\u00a0–\u00a024°");
    expect(
      sliders().map((each) => [
        each.getAttribute("aria-label"),
        each.getAttribute("aria-valuenow"),
        each.getAttribute("aria-valuetext"),
      ]),
    ).toEqual([
      ["Heat below", "20", "22° now, heat below 20°"],
      ["Cool above", "24", "22° now, cool above 24°"],
    ]);
    expect(button("Heat below 20°")!.getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(button("Cool above 24°")!.getAttribute("aria-pressed")).toBe(
      "false",
    );
    // With neither chosen, White − and + move the range.
    expect(button("Lower the range to 19.5\u00a0–\u00a023.5°")).not.toBeNull();
    expect(button("Raise the range")!.dataset.variant).toBe("ring");
  });

  it("moves the whole range with − and +", async () => {
    vi.useFakeTimers();
    await render(keeping, { modes: pump });
    await press("Raise the range");
    await press("Raise the range");
    await act(async () => vi.advanceTimersByTime(500));
    expect(sent).toEqual([{ heatTarget: 21, coolTarget: 25 }]);
  });

  it("moves a chosen target, pushing the other along past the gap", async () => {
    vi.useFakeTimers();
    await render(keeping, { modes: pump });
    await press("Heat below 20°");
    expect(button("Heat below 20°")!.getAttribute("aria-pressed")).toBe("true");
    // The other fades, and − and + take the chosen one's colour.
    expect(button("Cool above 24°")!.hasAttribute("data-faded")).toBe(true);
    expect(button("Raise heat below to 20.5°")!.dataset.variant).toBe(
      "ring-ember",
    );
    for (let press_ = 0; press_ < 5; press_++) await press("Raise heat below");
    expect(button("Heat below 22.5°")).not.toBeNull();
    expect(button("Cool above 24.5°")).not.toBeNull();
    expect(
      container.querySelector('[role="status"]')!.getAttribute("aria-label"),
    ).toBe("22° now, keeping 22.5\u00a0–\u00a024.5°");
    await act(async () => vi.advanceTimersByTime(500));
    expect(sent).toEqual([{ heatTarget: 22.5, coolTarget: 24.5 }]);

    // Pressed again, it lets go, and − and + move the range again.
    await press("Heat below 22.5°");
    expect(button("Heat below 22.5°")!.getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(button("Cool above 24.5°")!.hasAttribute("data-faded")).toBe(false);
    expect(button("Raise the range")).not.toBeNull();
  });

  it("steps a knob with the arrow keys, which chooses its target", async () => {
    vi.useFakeTimers();
    await render(keeping, { modes: pump });
    await act(async () => {
      sliders()[1]!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      );
    });
    expect(button("Cool above 23.5°")!.getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(button("Lower cool above to 23°")!.dataset.variant).toBe("ring-sky");
    await act(async () => vi.advanceTimersByTime(500));
    expect(sent).toEqual([{ coolTarget: 23.5 }]);
  });

  it.each([
    { control: "heat knob", start: 20, to: 23, heat: 23, cool: 25 },
    { control: "cool knob", start: 24, to: 21, heat: 19, cool: 21 },
    { control: "ring near heat", start: 19, to: 23, heat: 23, cool: 25 },
    { control: "ring near cool", start: 25, to: 21, heat: 19, cool: 21 },
  ])(
    "drags the $control, previews both targets and sends once on release",
    async ({ control, start, to, heat, cool }) => {
      vi.useFakeTimers();
      await render(keeping, { modes: pump });
      const surface = sliders()[0]!.parentElement!;
      surface.getBoundingClientRect = () => new DOMRect(0, 0, 300, 284);
      const chosen = control.includes("heat") ? "Heat below" : "Cool above";
      const handle = control.startsWith("ring")
        ? surface.querySelector('[pointer-events="stroke"]')!
        : sliders()[control === "heat knob" ? 0 : 1]!;
      const pointer = (type: string, value: number) =>
        act(async () => {
          // The fixture's ring spans 5–32°, clockwise from 135° over 270°.
          const angle = ((135 + ((value - 5) / 27) * 270) * Math.PI) / 180;
          handle.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              button: 0,
              pointerId: 1,
              isPrimary: true,
              clientX: 150 + 120 * Math.cos(angle),
              clientY: 150 + 120 * Math.sin(angle),
            }),
          );
        });
      await pointer("pointerdown", start);
      await pointer("pointermove", to);
      expect(
        sliders().map((each) => each.getAttribute("aria-valuenow")),
      ).toEqual([String(heat), String(cool)]);
      expect(button(chosen)!.getAttribute("aria-pressed")).toBe("true");
      expect(button(`Heat below ${heat}°`)).not.toBeNull();
      expect(button(`Cool above ${cool}°`)).not.toBeNull();
      await act(async () => vi.advanceTimersByTime(1_000));
      expect(sent).toEqual([]);
      await pointer("pointerup", to);
      expect(sent).toEqual([{ heatTarget: heat, coolTarget: cool }]);
      await act(async () => vi.advanceTimersByTime(1_000));
      expect(sent).toHaveLength(1);
    },
  );

  it.each([false, true])(
    "handles a late failure after both targets are confirmed: %s",
    async (both) => {
      vi.useFakeTimers();
      let failure: (() => void) | undefined;
      const options = {
        modes: pump,
        onFailure: (callback: (() => void) | undefined) => {
          failure = callback;
        },
      };
      await render(keeping, options);
      await press("Raise the range");
      await act(async () => vi.advanceTimersByTime(500));
      expect(sent).toEqual([{ heatTarget: 20.5, coolTarget: 24.5 }]);
      await render(
        { ...keeping, heatTarget: 20.5, coolTarget: both ? 24.5 : 24 },
        options,
      );
      expect(failure).toBeTypeOf("function");
      await act(async () => failure!());
      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        both ? "" : "Office Thermostat didn't take 20.5\u00a0–\u00a024.5°.",
      );
      expect(
        sliders().map((each) => each.getAttribute("aria-valuenow")),
      ).toEqual(["20.5", both ? "24.5" : "24"]);
    },
  );

  it.each(["en", "de"] as const)(
    "shows a sensor error in auto in %s",
    async (language) => {
      await render(
        { ...keeping, temperature: null },
        { modes: pump, readingError: true, language },
      );
      expect(middle()).toContain(
        language === "en" ? "Sensor error" : "Sensorfehler",
      );
      expect(
        button(language === "en" ? "Heat below 20°" : "Heizen unter 20°"),
      ).not.toBeNull();
    },
  );

  it.each(["heating", "cooling"] as const)(
    "keeps the sensor error neutral while %s in auto",
    async (action) => {
      await render(
        { ...keeping, temperature: null, action },
        { modes: pump, readingError: true },
      );
      const label =
        container.querySelector('[role="status"]')!.firstElementChild!;
      expect(label.textContent).toBe("Sensor error");
      expect(label.hasAttribute("data-action")).toBe(false);

      await render({ ...keeping, action }, { modes: pump });
      expect(label.getAttribute("data-action")).toBe(action);
    },
  );

  it.each([
    { action: "heating" as const, target: "20°" },
    { action: "cooling" as const, target: "24°" },
  ])(
    "announces its $action target while offline in auto",
    async ({ action, target }) => {
      await render(
        { ...keeping, temperature: 25.5, action },
        { modes: pump, disabled: true },
      );
      expect(middle()).toBe("Offline25°.5");
      expect(
        container.querySelector('[role="status"]')!.getAttribute("aria-label"),
      ).toBe(`25.5° now, ${action} to ${target}`);
    },
  );

  it("heats and cools towards the target on its side", async () => {
    await render(
      { ...keeping, temperature: 25.5, action: "cooling" },
      { modes: pump },
    );
    expect(middle()).toBe("Cooling25°.5");
    expect(
      container.querySelector('[role="status"]')!.getAttribute("aria-label"),
    ).toBe("25.5° now, cooling to 24°");
    await render(
      {
        ...keeping,
        mode: "cool",
        temperature: 25.5,
        action: "cooling",
      },
      { modes: pump },
    );
    expect(middle()).toBe("Cooling25°.524°");
    expect(button("Raise the target to 24.5°")!.dataset.variant).toBe(
      "ring-sky",
    );
  });

  it("chooses its mode with a mode control in place of its power", async () => {
    let failure: (() => void) | undefined;
    const options = {
      modes: pump,
      onFailure: (callback: (() => void) | undefined) => {
        failure = callback;
      },
    };
    const off: ThermostatState = { ...keeping, mode: "off" };
    await render(off, options);
    expect(button("Turn on")).toBeNull();
    const radios = [
      ...container.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    ];
    expect(radios.map((radio) => radio.textContent)).toEqual([
      "Off",
      "Heat",
      "Cool",
      "Auto",
    ]);
    expect(radios[0]!.getAttribute("aria-checked")).toBe("true");
    await act(async () => radios[2]!.click());
    expect(sent).toEqual([{ mode: "cool" }]);
    // Once the report confirms it, a late failure says nothing.
    await render({ ...off, mode: "cool" }, options);
    await act(async () => failure!());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("");
  });

  it("lists only the modes a cooler has", async () => {
    await render(
      {
        ...heating,
        mode: "cool",
        heatTarget: null,
        coolTarget: 24,
        action: "idle",
      },
      { modes: ["off", "cool"] },
    );
    expect(
      [...container.querySelectorAll('[role="radio"]')].map(
        (radio) => radio.textContent,
      ),
    ).toEqual(["Off", "Cool"]);
  });

  it("sends one target, half a second after the last press", async () => {
    vi.useFakeTimers();
    await render(heating);
    await press("Raise the target to 21.5°");
    await act(async () => vi.advanceTimersByTime(250));
    await press("Raise the target to 22°");
    // The new target shows at once, the temperature under it.
    expect(middle()).toBe("Set to22°17.5°");
    await act(async () => vi.advanceTimersByTime(250));
    expect(sent).toEqual([]);
    await act(async () => vi.advanceTimersByTime(250));
    expect(sent).toEqual([{ heatTarget: 22 }]);
    // The temperature takes the middle back a moment later.
    await act(async () => vi.advanceTimersByTime(1_000));
    expect(middle()).toBe("Heating17°.522°");
  });

  it("keeps stepping from a new target when the previous one would expire", async () => {
    vi.useFakeTimers();
    await render(heating);
    await press("Raise the target to 21.5°");
    await act(async () => vi.advanceTimersByTime(90_300));
    expect(sent).toEqual([{ heatTarget: 21.5 }]);

    await press("Raise the target to 22°");
    await act(async () => vi.advanceTimersByTime(250));
    await press("Raise the target to 22.5°");
    await act(async () => vi.advanceTimersByTime(500));
    expect(sent).toEqual([{ heatTarget: 21.5 }, { heatTarget: 22.5 }]);
  });

  it("does not resend a target that already matches the report", async () => {
    vi.useFakeTimers();
    await render({ ...heating, heatTarget: 21.500000000000004 });
    await press("Raise the target to 22°");
    await press("Lower the target to 21.5°");
    await act(async () => vi.advanceTimersByTime(500));
    expect(sent).toEqual([]);
  });

  it("says it is on when its heating activity is unknown", async () => {
    await render({ ...heating, action: null });
    expect(middle()).toBe("On17°.521°");
    expect(slider()?.getAttribute("aria-valuetext")).toBe(
      "17.5° now, set to 21°",
    );
  });

  it("steps with the arrow keys on its knob", async () => {
    vi.useFakeTimers();
    await render(heating);
    const keys = (...names: string[]) =>
      act(async () => {
        for (const key of names) {
          slider()!.dispatchEvent(
            new KeyboardEvent("keydown", { key, bubbles: true }),
          );
        }
      });
    // A step at a time, and a degree with Page Down, even within one frame.
    await keys("ArrowDown", "ArrowDown", "PageDown");
    expect(slider()?.getAttribute("aria-valuenow")).toBe("19");
    await act(async () => vi.advanceTimersByTime(500));
    expect(sent).toEqual([{ heatTarget: 19 }]);
    // Once it reports it, up a degree and down again is where it is:
    // nothing more to send.
    await render({ ...heating, heatTarget: 19 });
    await keys("PageUp", "PageDown");
    await act(async () => vi.advanceTimersByTime(500));
    expect(sent).toEqual([{ heatTarget: 19 }]);
  });

  it("outlines − and + in Ember on a thermostat that only heats", async () => {
    await render(heating);
    expect(button("Raise the target")!.dataset.variant).toBe("ring-ember");
    expect(button("Lower the target")!.dataset.variant).toBe("ring-ember");
  });

  it("dims − and + at the ends of its range", async () => {
    await render({ ...heating, heatTarget: 30 });
    expect(button("Raise the target")!.disabled).toBe(true);
    expect(button("Lower the target")!.disabled).toBe(false);
    await render({ ...heating, heatTarget: 5 });
    expect(button("Lower the target")!.disabled).toBe(true);
  });

  it("turns off, and while off has no knob and dims − and +", async () => {
    await render(heating);
    await press("Turn off Office Thermostat");
    expect(sent).toEqual([{ mode: "off" }]);
    await render({ ...heating, mode: "off", action: "idle" });
    expect(slider()).toBeNull();
    expect(middle()).toBe("Off17°.521°");
    expect(button("Raise the target")!.disabled).toBe(true);
    expect(button("Lower the target")!.disabled).toBe(true);
    await press("Turn on Office Thermostat");
    expect(sent).toEqual([{ mode: "off" }, { mode: "heat" }]);
  });

  it("shows no target while off where it heats and cools", async () => {
    await render(
      { ...heating, mode: "off", coolTarget: 24, action: "idle" },
      { modes: ["off", "heat", "cool", "auto"] },
    );
    expect(middle()).toBe("Off17°.5");
    await render(
      {
        ...heating,
        mode: "off",
        temperature: null,
        coolTarget: 24,
        action: "idle",
      },
      { modes: ["off", "heat", "cool", "auto"] },
    );
    expect(middle()).toBe("Off");
  });

  it("has no power where it can't be turned off", async () => {
    await render(heating, { modes: ["heat"] });
    expect(button("Turn off")).toBeNull();
  });

  it("dims everything while offline", async () => {
    await render(heating, { disabled: true });
    expect(slider()).toBeNull();
    expect(middle()).toContain("Offline");
    expect(button("Raise the target")!.disabled).toBe(true);
    expect(button("Turn off")!.disabled).toBe(true);
  });

  it("shows its target alone where it measures nothing", async () => {
    await render({ ...heating, temperature: null });
    expect(middle()).toBe("Heating21°");
    expect(slider()?.getAttribute("aria-valuetext")).toBe("Heating to 21°");
  });

  it("names its controls in German", async () => {
    await render(heating, { language: "de" });
    expect(middle()).toBe("Heizt17°,521°");
    expect(button("Zieltemperatur auf 21,5° erhöhen")).not.toBeNull();
    expect(button("Office Thermostat ausschalten")).not.toBeNull();
    expect(slider()?.getAttribute("aria-valuetext")).toBe(
      "Jetzt 17,5°, heizt auf 21°",
    );
  });
});

describe("a thermostat's dial", () => {
  const range = { min: 5, max: 30, step: 0.5 };

  it("takes only the device's steps, within its range", () => {
    expect(snapTarget(range, 21.3)).toBe(21.5);
    expect(snapTarget(range, 31)).toBe(30);
    expect(snapTarget(range, 2)).toBe(5);
    expect(snapTarget({ min: 4.5, max: 30, step: 1 }, 30)).toBe(29.5);
  });

  it("keeps the precision of steps converted from Fahrenheit", () => {
    const range = { min: 5, max: 30, step: 5 / 18 };
    const target = snapTarget(range, 20.56);
    expect(target).toBeCloseTo(20.555555555555557, 14);
    expect(takesTarget(range, target)).toBe(true);
    expect(snapTarget({ min: 0, max: 0.3, step: 0.1 }, 0.3)).toBe(0.3);
  });

  it("keeps valid targets finer than a millionth of a degree", () => {
    const range = { min: 0, max: 1, step: 1e-7 };
    const target = snapTarget(range, 4.2e-7);
    expect(target).toBe(4e-7);
    expect(takesTarget(range, target)).toBe(true);
  });

  it("reads a point on its ring as a target, the opening's halves as its ends", () => {
    // Straight up is halfway round the ring.
    expect(valueAtPoint(range, 150, 30)).toBe(17.5);
    // Just right and left of the bottom.
    expect(valueAtPoint(range, 160, 270)).toBe(30);
    expect(valueAtPoint(range, 140, 270)).toBe(5);
  });
});
