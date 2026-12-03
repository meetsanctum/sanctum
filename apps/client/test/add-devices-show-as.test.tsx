// @vitest-environment jsdom
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { AddDevices } from "../src/add-devices";
import { coreJson } from "../src/core-fetch";
import {
  core,
  example,
  joiningDevice,
  kitchenSensor,
  live,
  named,
  page,
  root,
  way,
} from "./add-devices-support";
import { office, zigbee } from "./settings-devices-fixtures";

// Show as on a card in Add devices: a menu button under its label, as the
// room's is, since three choices side by side don't fit a card's width.

// A HomePod mini, a media player shown as a speaker as it arrives.
const homePod: DeviceInfo = {
  ...kitchenSensor(),
  name: "Office Mini 2",
  type: "speaker",
  shownAs: "speaker",
};

function render(language: "en" | "de") {
  root.render(
    <LanguageProvider language={language}>
      <AddDevices
        open
        onOpenChange={() => undefined}
        devices={core.devices}
        rooms={[office]}
        apps={[zigbee, example]}
        adding={core.adding}
        live={live}
        onChanged={(device) => {
          core.devices = [device];
          render(language);
        }}
      />
    </LanguageProvider>,
  );
}

async function addHomePod(language: "en" | "de") {
  core.answers.kitchen = () => ({ added: homePod });
  await act(async () => render(language));
  await way(language === "de" ? "Gefundene Geräte" : "Devices found");
  await act(async () =>
    named(
      language === "de" ? "Kitchen sensor hinzufügen" : "Add Kitchen sensor",
    ).click(),
  );
  return grid(language).querySelector("li")!;
}

// The grid of devices found, by its name.
const grid = (language: "en" | "de") =>
  page().querySelector(
    `[aria-label="${language === "de" ? "Gefundene Geräte" : "Devices found"}"]`,
  )!;

const enter = (element: Element) =>
  act(async () => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  });

const choices = () => [
  ...document.querySelectorAll<HTMLElement>("[role=menuitemradio]"),
];

// Run with SANCTUM_CHROMIUM set to the path to Chromium's headless shell.
const chromium = process.env.SANCTUM_CHROMIUM;

async function checkLayout(found: string, joined: string) {
  const dir = await mkdtemp(join(tmpdir(), "sanctum-show-as-"));
  try {
    const { build } = await import("vite");
    await build({
      base: "./",
      build: { outDir: dir, assetsInlineLimit: () => true },
      logLevel: "error",
    });
    const markup = new DOMParser().parseFromString(
      await readFile(join(dir, "index.html"), "utf8"),
      "text/html",
    );
    const stylesheet = markup.querySelector('link[rel="stylesheet"]')!;
    const styles = stylesheet.getAttribute("href")!;
    for (const [list, dialog] of Object.entries({ found, joined })) {
      const fixture = join(dir, `${list}.html`);
      await writeFile(
        fixture,
        `<!doctype html>
<html lang="de" class="dark" data-motion="reduced">
<head><link rel="stylesheet" href="${styles}"></head><body>${dialog}<output></output><script>
document.fonts.ready.then(() => {
  const button = document.querySelector('button[aria-label$=Lautsprecher]');
  const card = button.closest('li').getBoundingClientRect();
  const bounds = button.getBoundingClientRect();
  const label = button.querySelector('span');
  document.querySelector('output').textContent = JSON.stringify({
    width: innerWidth,
    font: [...document.fonts].some((face) =>
      face.family === 'Inter' && face.weight === '500' && face.status === 'loaded'),
    fitsCard: card.left <= bounds.left && bounds.right <= card.right,
    fitsLabel: label.clientWidth > 0 && label.scrollWidth <= label.clientWidth,
    dimensions: {
      card: card.width, button: bounds.width,
      label: label.clientWidth, text: label.scrollWidth,
    },
  });
});
</script></body></html>`,
      );
      for (const width of [360, 640]) {
        const { stdout } = await promisify(execFile)(
          chromium!,
          [
            "--no-sandbox",
            "--single-process",
            "--disable-gpu",
            "--dump-dom",
            "--virtual-time-budget=3000",
            `--user-data-dir=${join(dir, `${list}-${width}`)}`,
            `--window-size=${width},900`,
            pathToFileURL(fixture).href,
          ],
          { timeout: 10_000 },
        );
        const dumped = new DOMParser().parseFromString(stdout, "text/html");
        const measurement = JSON.parse(
          dumped.querySelector("output")!.textContent,
        );
        expect(
          measurement,
          `${list} at ${width} px ${JSON.stringify(measurement.dimensions)}`,
        ).toMatchObject({
          width,
          font: true,
          fitsCard: true,
          fitsLabel: true,
        });
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("Show as on a card in Add devices", () => {
  it("is a button with the choice in effect, which opens the choices", async () => {
    const card = await addHomePod("en");
    expect(card.querySelector("[role=group], [role=radiogroup]")).toBeNull();
    const button = card.querySelector<HTMLButtonElement>(
      'button[aria-label="Office Mini 2: show as, Speaker"]',
    )!;
    expect(button.textContent).toBe("Speaker");
    expect(button.getAttribute("aria-haspopup")).toBe("menu");

    await enter(button);
    expect(choices().map((each) => each.textContent)).toEqual([
      "Media player",
      "TV",
      "Speaker",
    ]);
    expect(choices().map((each) => each.getAttribute("aria-checked"))).toEqual([
      "false",
      "false",
      "true",
    ]);
  });

  it("does not save when the checked choice is picked again", async () => {
    await addHomePod("en");
    const button = named("Office Mini 2: show as, Speaker");
    await enter(button);
    const checked = choices().find((item) => item.textContent === "Speaker")!;
    expect(checked.getAttribute("aria-checked")).toBe("true");
    await act(async () => checked.click());
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(
      core.requests.filter(({ path }) => path === "/api/devices/update"),
    ).toHaveLength(0);
  });

  it("shows the saved choice on the card and in the reopened menu", async () => {
    await addHomePod("en");
    const tv: DeviceInfo = { ...homePod, type: "tv", shownAs: "tv" };
    vi.mocked(coreJson).mockResolvedValueOnce(tv);
    await enter(named("Office Mini 2: show as, Speaker"));
    await act(async () =>
      choices()
        .find((item) => item.textContent === "TV")!
        .click(),
    );
    expect(coreJson).toHaveBeenCalledWith("/api/devices/update", {
      method: "POST",
      json: { id: homePod.id, shownAs: "tv" },
    });

    const button = named("Office Mini 2: show as, TV");
    expect(button.textContent).toBe("TV");
    await enter(button);
    expect(
      choices()
        .filter((item) => item.getAttribute("aria-checked") === "true")
        .map((item) => item.textContent),
    ).toEqual(["TV"]);
  });

  it.skipIf(!chromium)(
    "fits the full German label within found and joined cards at 360 and 640 px",
    async () => {
      core.adding.joined = [
        { ...joiningDevice, stage: "ready", deviceId: homePod.id },
      ];
      await addHomePod("de");
      const dialog = () => page().closest('[role="dialog"]')!.outerHTML;
      const found = dialog();
      await act(async () => named("Zurück zu „Geräte hinzufügen“").click());
      await way("Zigbee");
      expect(
        page().querySelector('ul[aria-label="Beigetretene Geräte"]'),
      ).not.toBeNull();
      await act(async () => checkLayout(found, dialog()));
    },
    60_000,
  );

  it("names the choices in German", async () => {
    const card = await addHomePod("de");
    const button = card.querySelector<HTMLButtonElement>(
      'button[aria-label="Office Mini 2: anzeigen als, Lautsprecher"]',
    )!;
    expect(button.textContent).toBe("Lautsprecher");
    expect(card.textContent).toContain("Anzeigen als");

    await enter(button);
    expect(choices().map((each) => each.textContent)).toEqual([
      "Mediaplayer",
      "Fernseher",
      "Lautsprecher",
    ]);
  });
});
