// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Power } from "lucide-react";

import { DeviceTile } from "../src/device-tile";
import type { Tile } from "../src/tiles";

const lamp: Tile = {
  key: "lamp/light",
  deviceId: "lamp",
  capabilityId: "light",
  kind: "light",
  roomId: null,
  name: "Lamp",
  status: "40%",
  on: true,
  look: "lit",
  colour: "#ffcfa3",
  dims: true,
  brightness: 40,
  disabled: false,
};

let root: Root;
let container: HTMLDivElement;
const onToggle = vi.fn();
const onDim = vi.fn();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  onToggle.mockReset();
  onDim.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

describe("a tile for several lights", () => {
  it("takes the icon and the name it is given for screen readers", async () => {
    await act(async () => {
      root.render(
        <DeviceTile
          tile={{ ...lamp, name: "Lights" }}
          icon={Power}
          label="Lights in Kitchen"
          onToggle={onToggle}
          onDim={onDim}
          onOpen={() => {}}
        />,
      );
    });
    const labels = [...container.querySelectorAll("[aria-label]")].map((each) =>
      each.getAttribute("aria-label"),
    );
    expect(labels).toEqual([
      "Lights in Kitchen, 40%",
      "Lights in Kitchen",
      "Lights in Kitchen brightness",
    ]);
    expect(container.querySelector("svg.lucide-power")).not.toBeNull();
    expect(container.querySelector("svg.lucide-lightbulb")).toBeNull();
    // What it shows is its own name.
    expect(container.querySelector(".truncate.text-sm")?.textContent).toBe(
      "Lights",
    );
  });
});

it.each(["light", "switch"] as const)(
  "uses the accessible label for a standalone %s toggle",
  async (kind) => {
    await act(async () => {
      root.render(
        <DeviceTile
          tile={{ ...lamp, kind }}
          label="Desk power"
          onToggle={onToggle}
          onDim={onDim}
        />,
      );
    });
    expect(container.querySelector("button")?.getAttribute("aria-label")).toBe(
      "Desk power",
    );
  },
);

describe("a thermostat's tile", () => {
  const thermostat: Tile = {
    key: "radiator/thermostat",
    deviceId: "radiator",
    capabilityId: "thermostat",
    kind: "thermostat",
    roomId: null,
    name: "Living Room Thermostat",
    status: "19.5° · Heating to 21°",
    on: false,
    look: "off",
    dims: false,
    disabled: false,
    action: "heating",
    temperature: "19.5°",
    statusSpokenOnly: true,
  };
  const render = (tile: Tile) =>
    act(async () => {
      root.render(
        <DeviceTile
          tile={tile}
          onToggle={onToggle}
          onDim={onDim}
          onOpen={() => {}}
        />,
      );
    });

  it("shows its temperature in Ember where a round would be, and its name alone", async () => {
    await render(thermostat);
    const button = container.querySelector("button")!;
    expect(button.getAttribute("aria-label")).toBe(
      "Living Room Thermostat, 19.5° · Heating to 21°",
    );
    const temperature = container.querySelector("[data-action=heating]")!;
    expect(temperature.className).toContain("min-w-10");
    expect(temperature.className).toContain(
      "data-[action=heating]:text-(--ember-text)",
    );
    expect(temperature.textContent).toBe("19.5°");
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector(".truncate")?.textContent).toBe(
      "Living Room Thermostat",
    );
    expect(button.textContent).not.toContain("Heating to 21°");
  });

  it("shows its temperature in Sky while it cools, and a snowflake without one", async () => {
    await render({ ...thermostat, action: "cooling" });
    expect(
      container.querySelector("[data-action=cooling]")!.className,
    ).toContain("data-[action=cooling]:text-(--sky-text)");
    await render({
      ...thermostat,
      action: "cooling",
      temperature: undefined,
      statusSpokenOnly: undefined,
      status: "Cooling to 24°",
    });
    expect(container.querySelector("svg.lucide-snowflake")).not.toBeNull();
  });

  it("keeps a long name to one line, cut short", async () => {
    await render({
      ...thermostat,
      name: "Living Room Floor Heating Thermostat",
    });
    const name = container.querySelector(".truncate")!;
    expect(name.textContent).toBe("Living Room Floor Heating Thermostat");
    expect(container.querySelector(".line-clamp-2")).toBeNull();
  });

  it.each([undefined, "Bathroom heating"])(
    "includes its spoken status without a detail handler, with label %s",
    async (label) => {
      await act(async () => {
        root.render(
          <DeviceTile
            tile={thermostat}
            label={label}
            onToggle={onToggle}
            onDim={onDim}
          />,
        );
      });
      const button = container.querySelector("button")!;
      expect(button.getAttribute("aria-label")).toBe(
        `${label ?? thermostat.name}, 19.5° · Heating to 21°`,
      );
      expect(button.textContent).not.toContain("Heating to 21°");
    },
  );

  it("keeps its temperature in the tile's ink while it doesn't heat", async () => {
    await render({ ...thermostat, action: undefined });
    expect(container.querySelector("[data-action]")).toBeNull();
    expect(container.querySelector("button")!.textContent).toContain("19.5°");
  });

  it("says what is wrong under its name", async () => {
    await render({
      ...thermostat,
      status: "Not responding",
      statusSpokenOnly: undefined,
    });
    expect(container.querySelector("button")!.textContent).toBe(
      "19.5°Living Room ThermostatNot responding",
    );
  });

  it("shows a flame with no round where it has no temperature", async () => {
    await render({
      ...thermostat,
      status: "Sensor error · Off",
      action: undefined,
      temperature: undefined,
      statusSpokenOnly: undefined,
    });
    const flame = container.querySelector("svg.lucide-flame")!;
    expect(flame.parentElement!.className).not.toContain("rounded-full");
    expect(container.querySelector("button")!.textContent).toContain(
      "Sensor error · Off",
    );
  });
});

describe("a tile's round", () => {
  const sensor: Tile = {
    key: "door/contact",
    deviceId: "door",
    capabilityId: "contact",
    kind: "contact",
    roomId: null,
    name: "Front Door",
    status: "Closed",
    on: false,
    look: "off",
    dims: false,
    disabled: false,
    contact: { open: false, changedAt: null },
  };
  const render = (tile: Tile, onOpen?: () => void) =>
    act(async () => {
      root.render(
        <DeviceTile
          tile={tile}
          onToggle={onToggle}
          onDim={onDim}
          onOpen={onOpen}
        />,
      );
    });
  const rounds = () =>
    [...container.querySelectorAll("svg")].filter((icon) =>
      icon.parentElement!.className.includes("rounded-full"),
    );

  it("is not behind the icon of a tile that opens its detail", async () => {
    for (const kind of ["contact", "motion", "sensor", "button"] as const) {
      await render({ ...sensor, kind }, () => {});
      expect(container.querySelector("svg")).not.toBeNull();
      expect(rounds()).toHaveLength(0);
    }
  });

  it("stays behind a light's icon, which switches it", async () => {
    await render(lamp, () => {});
    expect(rounds()).toHaveLength(1);
    expect(rounds()[0]!.closest("button")!.getAttribute("aria-pressed")).toBe(
      "true",
    );
    await render(lamp);
    expect(rounds()).toHaveLength(1);
  });
});

describe("a sensor's tile that reads the temperature", () => {
  const sensor: Tile = {
    key: "office/temperature",
    deviceId: "office",
    capabilityId: "temperature",
    kind: "sensor",
    roomId: null,
    name: "Office Environment Sensor",
    status: "21.4° · 47% · 120 lx",
    on: false,
    look: "off",
    dims: false,
    disabled: false,
    readings: { temperature: 21.4, humidity: 47, illuminance: 120 },
    measures: ["temperature", "humidity", "illuminance"],
    temperature: "21.4°",
    readingLine: {
      readings: [
        { measure: "humidity", text: "47%" },
        { measure: "illuminance", text: "120 lx" },
      ],
      spoken: "Temperature 21.4°, Humidity 47%, Light level 120 lx",
    },
  };
  const render = (tile: Tile) =>
    act(async () => {
      root.render(
        <DeviceTile
          tile={tile}
          onToggle={onToggle}
          onDim={onDim}
          onOpen={() => {}}
        />,
      );
    });

  it("shows its temperature in the tile's ink where its icon would be, and what else it reads after each measure's icon", async () => {
    await render(sensor);
    const button = container.querySelector("button")!;
    expect(button.getAttribute("aria-label")).toBe(
      "Office Environment Sensor, Temperature 21.4°, Humidity 47%, Light level 120 lx",
    );
    expect(container.querySelector("[data-action]")).toBeNull();
    expect(container.querySelector("svg.lucide-thermometer")).toBeNull();
    expect(button.textContent).toBe("21.4°Office Environment Sensor47%120 lx");
    expect(button.textContent).not.toContain("·");
    const icons = [...container.querySelectorAll("svg")].map((icon) =>
      icon.getAttribute("class"),
    );
    expect(icons).toEqual([
      expect.stringContaining("lucide-droplet"),
      expect.stringContaining("lucide-sun"),
    ]);
  });

  it("shows its name alone when the temperature is all it reads", async () => {
    await render({
      ...sensor,
      readingLine: { readings: [], spoken: "Temperature 21.4°" },
    });
    expect(container.querySelector("button")!.textContent).toBe(
      "21.4°Office Environment Sensor",
    );
  });

  it("has its thermometer back, and says what is wrong first, without a temperature", async () => {
    await render({
      ...sensor,
      temperature: undefined,
      readingLine: {
        note: "Sensor error",
        readings: [{ measure: "humidity", text: "71%" }],
        spoken: "Sensor error, Humidity 71%",
      },
    });
    expect(container.querySelector("svg.lucide-thermometer")).not.toBeNull();
    expect(container.querySelector("button")!.textContent).toBe(
      "Office Environment SensorSensor error71%",
    );
  });

  it("has humidity's droplet when that is what it measures, without a temperature", async () => {
    await render({
      ...sensor,
      status: "58%",
      readings: { humidity: 58 },
      measures: ["humidity"],
      temperature: undefined,
      readingLine: undefined,
    });
    expect(container.querySelector("svg.lucide-droplet")).not.toBeNull();
  });
});
