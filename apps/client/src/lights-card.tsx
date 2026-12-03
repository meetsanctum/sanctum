import { deviceCategoryTitle, type Language } from "@meetsanctum/app-sdk";
import { icons, useWords, type Tile } from "@meetsanctum/ui-sdk";
import { useEffect, useRef, useState } from "react";

import { appWordOf } from "./device-tiles";
import { placeWords } from "./place-words";
import { statusTileFrame, StatusTileWords } from "./status-tile";
import { tileWords } from "./tile-words";
import type { Devices } from "./use-devices";

// The card for all the lights of the home, one component wherever it is:
// Home's Lights status tile, which opens Lights' page, and the top of
// Lights' page. It is a segmented tile, frosted glass a cell high: on the
// left a status tile's words (status-tile.tsx), the bulb in Sun, "Lights"
// over how many are on; on the right, a cell square, its switch, White
// while any light is on as a room's button is, so the switch has a tile's
// touch target. Like the other status tiles it is as wide as its words and
// switch need and never cuts them, at least two cells or half a phone's
// line. The switch only turns lights off: turning every light in the home on at once
// is more than one press should do, so they come on room by room. While
// none is on it stays, dimmed and disabled, so nothing moves when it is
// pressed and the card always shows what it can do. Its words are its
// accessible name and tooltip, with how many ("Turn off 2 lights"), and
// what it did is said to a screen reader as the core answers, since the
// card's new words alone would not be heard.

// How long a card keeps what its switch did where a screen reader finds
// it: long enough to be read out, short enough not to be met as news later.
const saidForMs = 10_000;

/**
 * What the home's lights are doing, as the card says it and Lights' item in
 * the sidebar: "2 on", "All off", "Offline" or "1 offline", or, while the
 * apps that bring them aren't running, what those apps are doing. A light that
 * does not answer may still be on, so while none that answers is on it says
 * how many do not, not "All off".
 */
export function lightsStatus(language: Language, tiles: readonly Tile[]) {
  let on = 0;
  let offline = 0;
  for (const tile of tiles) {
    if (tile.disabled) offline++;
    else if (tile.on) on++;
  }
  const words = placeWords[language];
  const value =
    on > 0
      ? tileWords[language].onCount(on)
      : offline === tiles.length
        ? (appWordOf(tiles, language) ?? tileWords[language].offline)
        : offline > 0
          ? words.offlineCount(offline)
          : words.allOff;
  return { on, offline, value };
}

export function LightsCard(props: {
  /** The home's lights. */
  tiles: readonly Tile[];
  devices: Devices;
  /** Opens Lights' page, where the card is Home's status tile. */
  open?: () => void;
}) {
  const { tiles, devices } = props;
  const { language, words: all } = useWords(placeWords);
  // What the switch last did, for a screen reader: said once the core
  // answers, and gone a little later or when it is pressed again, so it is
  // never read as how things are now. It goes by the clock and not by the
  // lights: while a press waits for its answer they already show as off,
  // and come back on if it fails, so a light coming on cannot tell a failed
  // press from a later change.
  const [did, setDid] = useState<string>();
  const latestPress = useRef(0);
  useEffect(() => {
    if (did === undefined) return;
    const timer = window.setTimeout(() => setDid(undefined), saidForMs);
    return () => window.clearTimeout(timer);
  }, [did]);
  const { on, value } = lightsStatus(language, tiles);
  const label = on > 0 ? all.turnOffCount(on) : all.turnOffLights;
  const title = deviceCategoryTitle(language, "lights");
  const turnOff = () => {
    const press = ++latestPress.current;
    setDid(undefined);
    // Another light can come on while this press is still waiting.
    const say = (result: string) => {
      if (press === latestPress.current) setDid(result);
    };
    void devices.switchLights({ kind: "home" }, [...tiles], "off").then(
      ({ failed }) =>
        say(
          failed.length === 0 ? all.turnedOff : all.notTurnedOff(failed.length),
        ),
      () => say(all.couldNotTurnOff),
    );
  };
  // The tile's left segment: the bulb, "Lights" and how many are on.
  const segment =
    "flex flex-1 items-center gap-2.5 bg-(--tile) px-3.5 text-left text-(--tile-ink)";
  const words = (
    <StatusTileWords
      icon={icons.Lightbulb}
      colour="var(--sun-text)"
      title={title}
      value={value}
    />
  );
  return (
    <div
      role="group"
      aria-label={title}
      lang={language}
      // Its frosted glass is the whole tile's, so a mask on it, as a
      // scrolling row's fade (edge-fade.ts), keeps the blur.
      className={`${statusTileFrame} gap-0.5 overflow-hidden`}
    >
      {props.open ? (
        // On Home it opens Lights' page, as the other status tiles do.
        <button
          type="button"
          onClick={props.open}
          className={`${segment} outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset`}
        >
          {words}
        </button>
      ) : (
        <span className={segment}>{words}</span>
      )}
      {/* The switch, the tile's right segment: a cell square, White while
          any light is on, as a room's switch is. */}
      <button
        type="button"
        aria-label={label}
        title={label}
        data-on={on > 0 ? "" : undefined}
        disabled={on === 0}
        onClick={turnOff}
        className="grid w-(--cell) shrink-0 place-items-center bg-(--tile) text-(--tile-ink) outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset disabled:opacity-50 data-on:bg-(--tile-on) data-on:text-(--tile-on-ink)"
      >
        <icons.Power aria-hidden="true" className="size-[22px]" />
      </button>
      <span role="status" className="sr-only">
        {did}
      </span>
    </div>
  );
}
