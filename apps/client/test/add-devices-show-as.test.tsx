// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { describe, expect, it } from "vitest";

import { AddDevices } from "../src/add-devices";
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
// jsdom lays nothing out, so what keeps it in its card is checked by the
// classes that do: a button no wider than the card, whose words end in an
// ellipsis rather than run past it, in a grid whose cards are never much
// narrower than a phone's two.

// A HomePod mini, a media player shown as a speaker as it arrives.
const homePod: DeviceInfo = {
  ...kitchenSensor(),
  name: "Office Mini 2",
  type: "speaker",
  shownAs: "speaker",
};

async function addHomePod(language: "en" | "de") {
  core.answers.kitchen = () => ({ added: homePod });
  await act(async () =>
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
          onChanged={() => undefined}
        />
      </LanguageProvider>,
    ),
  );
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
    await act(async () =>
      choices()
        .find((each) => each.textContent === "TV")!
        .click(),
    );
    expect(core.requests).toContainEqual({
      path: "/api/devices/update",
      json: { id: homePod.id, shownAs: "tv" },
    });
  });

  it("keeps to its card at any width", async () => {
    const card = await addHomePod("en");
    const button = card.querySelector<HTMLButtonElement>(
      'button[aria-label^="Office Mini 2: show as"]',
    )!;
    // No wider than the card, its words cut short rather than wrapped.
    expect(button.classList).toContain("max-w-full");
    expect(button.querySelector("span")!.classList).toContain("truncate");
    // Two cards a row, three from 640 px and four from 768 px.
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
