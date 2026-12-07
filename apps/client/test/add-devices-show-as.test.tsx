// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { AddDevices } from "../src/add-devices";
import { coreJson } from "../src/core-fetch";
import {
  core,
  example,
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
  ownType: "media-player",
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

  it("saves the shown choice picked again while another choice's save waits", async () => {
    await addHomePod("en");
    // The save for TV waits, so the card still shows Speaker.
    vi.mocked(coreJson).mockImplementationOnce(() => new Promise(() => {}));
    const pick = async (title: string) => {
      await enter(named("Office Mini 2: show as, Speaker"));
      await act(async () =>
        choices()
          .find((item) => item.textContent === title)!
          .click(),
      );
    };
    await pick("TV");
    await pick("Speaker");
    expect(coreJson).toHaveBeenLastCalledWith("/api/devices/update", {
      method: "POST",
      json: { id: homePod.id, shownAs: "speaker" },
    });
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

  it("keeps to its card at any width", async () => {
    const card = await addHomePod("en");
    const button = named("Office Mini 2: show as, Speaker");
    // jsdom lays nothing out, so what keeps the button in its card is
    // checked by the classes that do: no wider than the card, its words cut
    // short rather than wrapped, in a grid whose cards are never much
    // narrower than a phone's two.
    expect(card.contains(button)).toBe(true);
    expect(button.classList).toContain("max-w-full");
    expect(button.querySelector("span")!.classList).toContain("truncate");
    expect([...grid("en").classList]).toEqual(
      expect.arrayContaining([
        "grid-cols-2",
        "sm:grid-cols-3",
        "md:grid-cols-4",
      ]),
    );
    expect(grid("en").classList).not.toContain("sm:grid-cols-4");
  });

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
