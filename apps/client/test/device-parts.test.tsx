import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DeviceIcon } from "../src/device-parts";
import { light } from "./settings-devices-fixtures";

// A device's icon in Settings: what the core says the device is.

const iconOf = (device?: DeviceInfo) =>
  /lucide-[a-z-]+/.exec(
    renderToStaticMarkup(<DeviceIcon device={device} />),
  )?.[0];

describe("a device's icon", () => {
  it("sits in its 32 px place without a background or rounding", () => {
    const markup = renderToStaticMarkup(
      <DeviceIcon device={light("device", "Device")} />,
    );
    const classes = /<span[^>]*class="([^"]*)"/.exec(markup)?.[1]?.split(" ");
    expect(classes).toContain("size-8");
    expect(classes?.filter((name) => /^(bg-|rounded)/.test(name))).toEqual([]);
  });

  it("is its type's", () => {
    const icons = (
      [
        "light",
        "plug",
        "switch",
        "fan",
        "washing-machine",
        "dishwasher",
        "fridge",
        "freezer",
        "other-appliance",
        "button",
        "motion",
        "contact",
        "door",
        "window",
        "sensor",
        "unknown",
      ] as const
    ).map((type) => iconOf(light("device", "Device", { type })));
    expect(icons).toEqual([
      "lucide-lightbulb",
      "lucide-plug",
      "lucide-power",
      "lucide-fan",
      "lucide-washing-machine",
      "lucide-dishwasher",
      "lucide-refrigerator",
      "lucide-freezer",
      "lucide-plug-zap",
      "lucide-circle-dot",
      "lucide-footprints",
      "lucide-contact-closed",
      "lucide-door-closed",
      "lucide-window-closed",
      "lucide-thermometer",
      "lucide-radio",
    ]);
  });

  it.each([
    ["contact", "lucide-contact-closed"],
    ["plug", "lucide-plug"],
    ["fan", "lucide-fan"],
    // What it will be shown as once added, as its driver says.
    ["tv", "lucide-tv"],
    ["speaker", "lucide-speaker"],
    ["door", "lucide-door-closed"],
  ])("shows a found device's type %s by its icon", (type, icon) => {
    expect(renderToStaticMarkup(<DeviceIcon type={type} />)).toContain(icon);
  });

  it.each(["curtain", "constructor", "toString", "__proto__"])(
    "is the general one for the unfamiliar type %s",
    (type) => {
      expect(iconOf(light("device", "Device", { type: type as never }))).toBe(
        "lucide-radio",
      );
    },
  );

  it("is the general one for no device", () => {
    expect(iconOf()).toBe("lucide-radio");
  });
});
