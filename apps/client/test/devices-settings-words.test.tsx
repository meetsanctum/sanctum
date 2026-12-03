// @vitest-environment jsdom
import type { DeviceInfo, FoundDevice } from "@meetsanctum/app-sdk";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import {
  deviceGroups,
  deviceGroupTitle,
  groupCounts,
} from "../src/device-groups";
import { devicesSettingsWords } from "../src/devices-settings-words";
import { FoundDevicesSection } from "../src/settings-found-devices";
import { light } from "./settings-devices-fixtures";

// Settings → Devices in German: every entry worded, its categories named
// and counted, and the devices found on the network to add.

describe("Settings → Devices' words", () => {
  it("word every entry in German", () => {
    // A count of updates German writes as English does.
    expect(
      untranslatedEntries(devicesSettingsWords.en, devicesSettingsWords.de, [
        "7 Updates",
      ]),
    ).toEqual([]);
  });

  it("name and count the categories in German", () => {
    const updatable = (id: string) =>
      ({
        ...light(id, id),
        firmware: { state: "available" },
      }) as DeviceInfo;
    expect(deviceGroupTitle("de", "presence")).toBe("Anwesenheit");
    expect(deviceGroupTitle("de", "unknown")).toBe("Unbekannte Geräte");
    expect(
      deviceGroups("de", [updatable("a")]).map((group) => group.title),
    ).toEqual(["Licht"]);
    expect(
      groupCounts("de", [updatable("a"), updatable("b")], () => false, 1),
    ).toEqual({
      attention: null,
      updates: "2 Updates",
      found: "1 gefunden",
      count: "2 Geräte",
    });
    expect(groupCounts("de", [updatable("a")], () => true).attention).toBe(
      "1 braucht Aufmerksamkeit",
    );
  });
});

describe("Devices found on the network in German", () => {
  it("are titled, added and refused in German", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const found = (key: string, changes: Partial<FoundDevice> = {}) =>
      ({
        driver: "sanctum.example",
        key,
        name: key,
        description: null,
        type: "light",
        asks: [],
        later: [],
        refusal: null,
        help: null,
        refusals: {},
        ...changes,
      }) satisfies FoundDevice;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () =>
      root.render(
        <LanguageProvider language="de">
          <FoundDevicesSection
            found={[
              found("Lampe", { description: "Hue White A60" }),
              found("Kasten", {
                refusal: "kind",
                refusals: { kind: "not supported" },
              }),
            ]}
            appName={() => "Zigbee"}
            onAdd={() => undefined}
          />
        </LanguageProvider>,
      ),
    );
    expect(container.querySelector("h2")?.textContent).toBe(
      "In deinem Netzwerk gefunden",
    );
    const buttons = [...container.querySelectorAll("button")];
    expect(buttons.map((button) => button.textContent)).toEqual([
      "Hinzufügen",
      "Nicht unterstützt",
    ]);
    expect(buttons[0]?.getAttribute("aria-label")).toBe(
      "Lampe (Hue White A60) hinzufügen",
    );
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });
});
