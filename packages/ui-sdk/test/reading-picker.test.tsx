// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LanguageProvider } from "../src/kit";
import {
  ReadingPicker,
  type ReadingGroup,
  type ReadingPickerProps,
} from "../src/pickers";

// A field that chooses one of the home's readings: a list under the field
// where there is room, a sheet from the bottom on a wall display or a
// phone. Choosing closes it, Esc and Cancel leave it as it was, and the
// field has the focus again either way.

let container: HTMLDivElement;
let root: Root;
let media: { wide: boolean; fine: boolean };

const now = Date.parse("2026-12-13T12:00:00Z");
const minutesAgo = (minutes: number) =>
  new Date(now - minutes * 60_000).toISOString();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(now);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  media = { wide: true, fine: true };
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("pointer") ? media.fine : media.wide,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const sensors: ReadingGroup = {
  heading: "Temperature sensors",
  options: [
    {
      id: "flow",
      name: "Heizung Vorlauf",
      detail: "Utility room",
      value: "31.0 °C",
      at: minutesAgo(1),
    },
    {
      id: "back",
      name: "Heizung Nachlauf",
      detail: "Utility room",
      value: "28.6 °C",
      at: minutesAgo(2),
      usedFor: "Used for return",
    },
    {
      id: "bath",
      name: "Bad Thermostat",
      detail: "Bathroom",
      value: "22.0 °C",
      at: minutesAgo(3 * 24 * 60),
      stale: true,
    },
  ],
};

const many: ReadingGroup = {
  heading: "Temperature sensors",
  options: [
    "Garden",
    "Garage",
    "Balcony",
    "Office",
    "Living Room",
    "Kitchen",
    "Bedroom",
    "Bathroom",
    "Hall",
  ].map((room, index) => ({
    id: `s${index}`,
    name: `${room} Sensor`,
    detail: room,
    value: `${index}.0 °C`,
    at: minutesAgo(index + 1),
  })),
};

async function render(
  props: Partial<ReadingPickerProps> = {},
  language: "en" | "de" = "en",
) {
  const onChange = props.onChange ?? vi.fn();
  await act(async () => {
    root.render(
      <LanguageProvider language={language}>
        <ReadingPicker
          label="Flow sensor"
          value="flow"
          groups={[sensors]}
          none={{ label: "None", detail: "No flow sensor" }}
          {...props}
          onChange={onChange}
        />
      </LanguageProvider>,
    );
  });
  return onChange;
}

const field = () => container.querySelector("button") as HTMLButtonElement;
const options = () =>
  [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((option) =>
    option.getAttribute("aria-label"),
  );
const option = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((each) =>
    each.getAttribute("aria-label")?.startsWith(name),
  )!;

async function press(element: Element) {
  await act(async () => {
    element.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0 }),
    );
    (element as HTMLElement).click();
  });
}

// Radix gives the focus back on the next task once a layer has closed.
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function key(name: string, target = document.activeElement!) {
  await act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true }),
    );
  });
}

async function type(text: string) {
  const search = document.querySelector<HTMLInputElement>(
    'input[aria-label="Search"]',
  )!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    setter.call(search, text);
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("the field", () => {
  it("names what it chooses with the reading and its age", async () => {
    await render();
    expect(field().getAttribute("aria-label")).toBe(
      "Flow sensor: Heizung Vorlauf, 31.0 °C, 1 min ago",
    );
    expect(field().textContent).toContain("Utility room");
  });

  it("says Choose… with nothing chosen and no None", async () => {
    await render({ value: null, none: undefined });
    expect(field().textContent).toContain("Choose…");
    expect(field().getAttribute("aria-label")).toBe("Flow sensor: Choose…");
  });

  it("shows None with its line when none is chosen", async () => {
    await render({ value: null });
    expect(field().getAttribute("aria-label")).toBe("Flow sensor: None");
    expect(field().textContent).toContain("No flow sensor");
  });

  it("says a reading that hasn't come is being checked", async () => {
    await render({
      groups: [{ options: [{ id: "flow", name: "Heizung Vorlauf" }] }],
    });
    expect(field().textContent).toContain("–");
    expect(field().textContent).toContain("Checking…");
  });

  it("keeps its age up to date once a minute", async () => {
    await render();
    expect(field().getAttribute("aria-label")).toContain("1 min ago");
    await act(async () => vi.advanceTimersByTime(60_000));
    expect(field().getAttribute("aria-label")).toContain("2 min ago");
  });

  it("speaks German", async () => {
    await render({ value: "bath" }, "de");
    expect(field().getAttribute("aria-label")).toBe(
      "Flow sensor: Bad Thermostat, 22.0 °C, vor 3 Tagen, veraltet",
    );
    expect(field().textContent).toContain("vor 3 Tagen");
    expect(field().textContent).not.toContain("Veraltet");
  });

  it.each([
    ["en", "Out of date"],
    ["de", "Veraltet"],
  ] as const)(
    "shows stale text without a timestamp in %s",
    async (language, stale) => {
      await render(
        {
          groups: [
            {
              options: [{ ...sensors.options[0]!, at: undefined, stale: true }],
            },
          ],
        },
        language,
      );
      expect(field().textContent).toContain(stale);
      expect(field().querySelector("svg.lucide-triangle-alert")).not.toBeNull();
      await press(field());
      expect(option("Heizung Vorlauf").textContent).toContain(stale);
    },
  );
});

describe("choosing", () => {
  it("lists each reading with its room, value and age, then None", async () => {
    await render();
    await press(field());
    expect(options()).toEqual([
      "Heizung Vorlauf, Utility room, 31.0 °C, 1 min ago, chosen",
      "Heizung Nachlauf, Utility room, 28.6 °C, 2 min ago, Used for return",
      "Bad Thermostat, Bathroom, 22.0 °C, 3 days ago, out of date",
      "None, No flow sensor",
    ]);
  });

  it("marks an out-of-date age with an icon, and says it to screen readers", async () => {
    await render();
    await press(field());
    const row = option("Bad Thermostat");
    expect(row.textContent).toContain("3 days ago");
    expect(row.textContent).not.toContain("Out of date");
    expect(row.querySelector("svg.lucide-triangle-alert")).not.toBeNull();
    expect(row.getAttribute("aria-label")).toContain("3 days ago, out of date");
  });

  it("chooses a reading and closes", async () => {
    const onChange = await render();
    await press(field());
    await press(option("Heizung Nachlauf"));
    expect(onChange).toHaveBeenCalledWith("back");
    expect(document.querySelector('[role="option"]')).toBeNull();
  });

  it.each([
    { wide: true, search: false },
    { wide: true, search: true },
    { wide: false, search: false },
  ])(
    "chooses with arrows and Enter, skipping unavailable readings (%j)",
    async ({ wide, search }) => {
      media.wide = wide;
      const onChange = await render({
        searchThreshold: search ? 0 : 8,
        groups: [
          {
            options: [
              sensors.options[0]!,
              {
                id: "offline",
                name: "Offline Sensor",
                unavailable: "Not connected",
              },
              sensors.options[1]!,
            ],
          },
        ],
      });
      await press(field());
      expect(option("Heizung Vorlauf").dataset.selected).toBe("true");
      expect(document.activeElement?.getAttribute("data-slot")).toBe(
        search ? "command-input" : "command",
      );
      await key("ArrowDown");
      expect(option("Heizung Nachlauf").dataset.selected).toBe("true");
      expect(option("Offline Sensor").dataset.selected).toBe("false");
      await key("Enter");
      expect(onChange).toHaveBeenCalledExactlyOnceWith("back");
      expect(document.querySelector('[role="option"]')).toBeNull();
      await settle();
      expect(document.activeElement).toBe(field());
    },
  );

  it("lets a reading another part uses be chosen, for the caller to swap", async () => {
    const onChange = await render();
    await press(field());
    expect(option("Heizung Nachlauf").textContent).toContain("Used for return");
    await press(option("Heizung Nachlauf"));
    expect(onChange).toHaveBeenCalledWith("back");
  });

  it("chooses None as null", async () => {
    const onChange = await render();
    await press(field());
    await press(option("None"));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("keeps a reading that can't be chosen, dimmed, with its reason", async () => {
    const onChange = await render({
      value: null,
      groups: [
        {
          heading: "Weather",
          options: [
            {
              id: "weather",
              name: "Weather",
              unavailable:
                "Weather needs to know where the home is. Set it above.",
            },
          ],
        },
      ],
    });
    await press(field());
    const row = option("Weather");
    expect(row.getAttribute("aria-disabled")).toBe("true");
    expect(row.textContent).toContain("Set it above.");
    expect(row.querySelector(".opacity-50")?.textContent).toBe("Weather");
    await press(row);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("lights the chosen row when it opens", async () => {
    await render({ value: "back" });
    await press(field());
    expect(option("Heizung Nachlauf").dataset.selected).toBe("true");
  });
});

describe("searching", () => {
  it.each([undefined, "Sensors"])(
    "keeps groups distinct and stable while filtering with heading %s",
    async (heading) => {
      await render({
        searchThreshold: 0,
        groups: [
          { heading, options: [sensors.options[0]!] },
          { heading, options: [sensors.options[1]!] },
        ],
      });
      await press(field());
      const group = option("Heizung Nachlauf").closest("[cmdk-group]");
      await type("Nachlauf");
      expect(options()).toEqual([
        "Heizung Nachlauf, Utility room, 28.6 °C, 2 min ago, Used for return",
      ]);
      expect(option("Heizung Nachlauf").closest("[cmdk-group]")).toBe(group);
      await type("");
      expect(options()).toHaveLength(3);
      expect(option("Heizung Nachlauf").closest("[cmdk-group]")).toBe(group);
    },
  );

  it("shows no search with 8 choices or fewer", async () => {
    await render();
    await press(field());
    expect(document.querySelector('input[aria-label="Search"]')).toBeNull();
  });

  it("searches names and rooms past 8 choices, matches in bold", async () => {
    await render({ value: null, groups: [many] });
    await press(field());
    await type("gar");
    expect(options()).toEqual([
      "Garden Sensor, Garden, 0.0 °C, 1 min ago",
      "Garage Sensor, Garage, 1.0 °C, 2 min ago",
    ]);
    expect(option("Garden Sensor").querySelector("strong")?.textContent).toBe(
      "Gar",
    );
  });

  it("says what found nothing and how to search", async () => {
    await render({
      value: null,
      groups: [many],
      noResults: (query) =>
        `No temperature sensor matches “${query}”. Search by name or room.`,
    });
    await press(field());
    await type("cellar");
    expect(document.querySelector('[role="status"]')?.textContent).toBe(
      "No temperature sensor matches “cellar”. Search by name or room.",
    );
  });

  it("finds a reading by its room when its name does not match", async () => {
    await render({
      value: null,
      groups: [
        many,
        { options: [{ id: "pipe", name: "Pipe Sensor", detail: "Cellar" }] },
      ],
    });
    await press(field());
    await type("cellar");
    expect(options()).toEqual(["Pipe Sensor, Cellar, Checking…"]);
    expect(option("Pipe Sensor").querySelector("strong")?.textContent).toBe(
      "Cellar",
    );
  });

  it("takes the focus with a mouse, but leaves it on the list on touch", async () => {
    await render({ groups: [many], value: "s2" });
    await press(field());
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Search");
    await key("Escape");
    media.fine = false;
    await render({ groups: [many], value: "s2" });
    await press(field());
    expect(document.activeElement?.tagName).not.toBe("INPUT");
    expect(option("Balcony Sensor").dataset.selected).toBe("true");
  });

  it("says when there is nothing to choose, with a way to add some", async () => {
    await render({
      value: null,
      groups: [],
      empty: "Your home has no temperature sensors yet.",
      emptyAction: <a href="#add">Add a device</a>,
    });
    await press(field());
    expect(document.body.textContent).toContain(
      "Your home has no temperature sensors yet.",
    );
    expect(document.querySelector('a[href="#add"]')).not.toBeNull();
  });

  it("leaves Enter's default action available on the empty-state link", async () => {
    const onChange = await render({
      value: null,
      groups: [],
      emptyAction: <a href="#add">Add a device</a>,
    });
    await press(field());
    const link = document.querySelector<HTMLAnchorElement>('a[href="#add"]')!;
    link.focus();
    const enter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      link.dispatchEvent(enter);
    });
    expect(enter.defaultPrevented).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
    await key("Escape");
    await settle();
    expect(document.querySelector('a[href="#add"]')).toBeNull();
    expect(document.activeElement).toBe(field());
  });
});

describe("leaving it as it was", () => {
  it("closes with Esc and gives the field the focus", async () => {
    const onChange = await render();
    field().focus();
    await press(field());
    await key("Escape");
    await settle();
    expect(document.querySelector('[role="option"]')).toBeNull();
    expect(document.activeElement).toBe(field());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("closes the sheet with Cancel and gives the field the focus", async () => {
    media.wide = false;
    const onChange = await render();
    field().focus();
    await press(field());
    const cancel = [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "Cancel",
    )!;
    await press(cancel);
    await settle();
    expect(document.querySelector('[role="option"]')).toBeNull();
    expect(document.activeElement).toBe(field());
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("its shape", () => {
  it("reopens at full height after closing above the keyboard", async () => {
    media.wide = false;
    vi.stubGlobal("innerHeight", 800);
    const viewport = Object.assign(new EventTarget(), {
      height: 360,
      offsetTop: 40,
    });
    vi.stubGlobal("visualViewport", viewport);
    await render();
    await press(field());
    expect(
      document.querySelector<HTMLElement>('[role="dialog"]')!.style.height,
    ).toBe("348px");
    await key("Escape");
    await settle();
    viewport.height = 800;
    viewport.offsetTop = 0;
    await press(field());
    expect(
      document.querySelector<HTMLElement>('[role="dialog"]')!.style.height,
    ).toBe("680px");
    expect(
      document.querySelector<HTMLElement>('[role="dialog"]')!.style.top,
    ).toBe("120px");
  });

  it("opens as a list under the field where there is room", async () => {
    await render();
    await press(field());
    expect(document.querySelector('[data-slot="popover-content"]')).not.toBe(
      null,
    );
    expect(document.querySelector('[role="dialog"] h2')).toBeNull();
  });

  it("opens as a sheet titled by its label on a small screen", async () => {
    media.wide = false;
    await render();
    await press(field());
    expect(document.querySelector('[data-slot="popover-content"]')).toBe(null);
    expect(document.querySelector('[role="dialog"] h2')?.textContent).toBe(
      "Flow sensor",
    );
  });

  it("keeps the sheet inside the viewport as the keyboard resizes and scrolls it", async () => {
    media.wide = false;
    vi.stubGlobal("innerHeight", 800);
    const viewport = Object.assign(new EventTarget(), {
      height: 800,
      offsetTop: 0,
    });
    vi.stubGlobal("visualViewport", viewport);
    const remove = vi.spyOn(viewport, "removeEventListener");
    await render();
    await press(field());
    const sheet = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(sheet.style.height).toBe("680px");
    expect(sheet.style.top).toBe("120px");
    await act(async () => {
      viewport.height = 360;
      viewport.offsetTop = 40;
      viewport.dispatchEvent(new Event("resize"));
    });
    expect(sheet.style.height).toBe("348px");
    expect(sheet.style.top).toBe("52px");
    await act(async () => {
      viewport.offsetTop = 80;
      viewport.dispatchEvent(new Event("scroll"));
    });
    expect(sheet.style.top).toBe("92px");
    expect(
      Number.parseFloat(sheet.style.top) +
        Number.parseFloat(sheet.style.height),
    ).toBe(viewport.offsetTop + viewport.height);
    await key("Escape");
    expect(remove).toHaveBeenCalledWith("resize", expect.any(Function));
    expect(remove).toHaveBeenCalledWith("scroll", expect.any(Function));
  });
});
