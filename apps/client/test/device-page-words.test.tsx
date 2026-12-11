// @vitest-environment jsdom
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import { deviceDetail } from "../src/device-line";
import { devicePageWords, updatedText } from "../src/device-page-words";
import { problemReason } from "../src/device-parts";
import { EditDevice } from "../src/edit-device";
import { RepairDevice } from "../src/repair-device";
import { light, office, remote } from "./settings-devices-fixtures";

// A device's pages in German: every entry worded, its line, when a sensor
// last said something, and its dialogs, which mark their language.

describe("a device's pages in German", () => {
  it("word every entry", () => {
    // Its status after its room, a firmware's version and a frame's title
    // are written as English writes them.
    expect(
      untranslatedEntries(devicePageWords.en, devicePageWords.de, [
        "Thermostat",
        "Offline",
        "Name",
        "Firmware",
        "7 · 8",
        "Offline · 7",
        "Firmware 7",
        "7: 8",
      ]),
    ).toEqual([]);
  });

  it("word a device's line and why something didn't go through", () => {
    expect(deviceDetail("de", { ...remote, battery: 64 }, [office])).toBe(
      "Office · Wireless mini switch · Batterie 64 %",
    );
    expect(
      deviceDetail("de", light("a", "Desk lamp", { roomId: null }), []),
    ).toMatch(/^Kein Raum/);
    expect(problemReason("de", new Error("offline"))).toMatch(
      /hat nicht geantwortet/,
    );
  });

  it("say when a sensor last said something, with the day in German", () => {
    const clock = homeClock().inLanguage("de");
    const now = new Date(2026, 9, 30, 18, 0);
    const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
    expect(updatedText(clock, ago(30_000), now)).toBe(
      "Gerade eben aktualisiert",
    );
    expect(updatedText(clock, ago(5 * 60_000), now)).toBe(
      "Vor 5 Minuten aktualisiert",
    );
    expect(updatedText(clock, ago(3 * 86_400_000), now)).toMatch(
      /^Am \d+\. Okt\. aktualisiert$/,
    );
  });

  it("draw its dialogs in German, marked as German", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const device = light("lamp", "Desk lamp");
    await act(async () =>
      root.render(
        <LanguageProvider language="de">
          <EditDevice
            editing={{ action: "remove", device }}
            appName="Zigbee"
            onClose={() => {}}
            onChanged={() => {}}
            onRemoved={() => {}}
            onForgotten={() => {}}
          />
        </LanguageProvider>,
      ),
    );
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.getAttribute("lang")).toBe("de");
    expect(dialog.textContent).toContain("Desk lamp entfernen?");
    expect(dialog.textContent).toContain("Es verlässt das Zigbee-Netzwerk");
    await act(async () =>
      root.render(
        <LanguageProvider language="de">
          <RepairDevice
            device={{
              ...device,
              problem: {
                id: "keyMismatch",
                words: "Its key doesn't match",
                repair: { help: null, asks: [] },
              },
            }}
            appName="Zigbee"
            onClose={() => {}}
            onRepaired={() => {}}
          />
        </LanguageProvider>,
      ),
    );
    const repair = document.querySelector("[role=dialog]")!;
    expect(repair.getAttribute("lang")).toBe("de");
    expect(repair.textContent).toContain("Desk lamp reparieren");
    expect(repair.textContent).toContain("Abbrechen");
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });
});
