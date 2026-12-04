// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Media } from "../src/media";
import { MediaPlaying, MediaRemote } from "../src/media-detail";
import { germanProblems } from "./german-smoke";
import { mediaPlayer } from "./place-pages-fixtures";

// A media player's pages in German: what plays with its buttons and its
// volume, and a TV's Remote, each marked as German.

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function render(element: ReactNode) {
  await act(async () =>
    root.render(<LanguageProvider language="de">{element}</LanguageProvider>),
  );
}

const labels = () =>
  [...container.querySelectorAll("[aria-label]")].map((element) =>
    element.getAttribute("aria-label"),
  );

const props = (device: DeviceInfo) => ({
  name: device.name,
  device,
  capability: device.capabilities[0] as Media,
  disabled: false,
  onCommand: () => {},
});

describe("a media player's pages in German", () => {
  it("say what plays and name its buttons in German", async () => {
    const device = mediaPlayer("tv", "Wohnzimmer TV", "office", {
      on: true,
      activity: "playing",
      media: {
        title: "Slow Horses",
        series: "Slow Horses",
        season: 2,
        episode: 4,
        duration: 2700,
        position: 1032,
      },
      app: { id: "tv+", name: "Apple TV" },
    });
    await render(
      <MediaPlaying
        {...props(device)}
        artwork={null}
        isArtworkMissing={false}
        onArtworkError={() => {}}
      />,
    );
    expect(container.textContent).toContain("Staffel 2, Folge 4");
    expect(labels()).toEqual(
      expect.arrayContaining([
        "Wiedergabeposition von Wohnzimmer TV",
        "Zurück",
        "Wohnzimmer TV pausieren",
        "Weiter",
        "Lautstärke von Wohnzimmer TV",
        "Leiser",
        "Lauter",
      ]),
    );
    expect(container.textContent).toContain("Lautstärke");
    expect(container.querySelector("[lang]")?.getAttribute("lang")).toBe("de");
    expect(germanProblems(container)).toEqual([]);
  });

  it("name a speaker's volume in German", async () => {
    const device = mediaPlayer(
      "speaker",
      "Küche",
      "office",
      { on: true, activity: "idle", volume: 40 },
      { power: false, volume: "level" },
      "speaker",
    );
    await render(
      <MediaPlaying
        {...props(device)}
        artwork={null}
        isArtworkMissing={false}
        onArtworkError={() => {}}
      />,
    );
    expect(labels()).toEqual(expect.arrayContaining(["Lautstärke von Küche"]));
    expect(container.querySelector("[lang]")?.getAttribute("lang")).toBe("de");
    expect(germanProblems(container)).toEqual([]);
  });

  it("name a TV's power on Remote in German", async () => {
    const device = mediaPlayer("tv", "Wohnzimmer TV", "office", {
      on: true,
      activity: "idle",
    });
    await render(<MediaRemote {...props(device)} />);
    expect(labels()).toEqual(["Wohnzimmer TV ausschalten"]);
    expect(container.querySelector("[lang]")?.getAttribute("lang")).toBe("de");
    expect(germanProblems(container)).toEqual([]);
  });
});
