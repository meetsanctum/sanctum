import type {
  AppInfo,
  Currency,
  DeviceInfo,
  LightCommand,
  LightState,
  LiveMessage,
  LivePress,
  TemperatureUnit,
} from "@meetsanctum/app-sdk";
import type { HourCycle } from "@meetsanctum/app-sdk/clock";
import type { Language } from "@meetsanctum/app-sdk/languages";

import type { PageParams } from "../app-ui";

// What an app's page in its frame and the shell say to each other. The
// frame says hello to its parent with the one-time code the shell put in
// its address; the shell answers that window, and only that one, with one
// end of a message channel, and from then on they talk only over that
// port. The frame asks for a fixed set of operations by name, each with an
// id, and the shell answers each; it never sends a URL, method or header.

/** The version of what's said here; a client from before a page's can't show it. */
export const frameBridge = 5;

/** The first message, from the frame to its parent, before there's a port. */
export type FrameHello = { sanctum: "hello"; code: string; bridge: number };
/** The shell's answer to it, which carries the port. */
export type FramePort = { sanctum: "port"; bridge: number };

/** What the shell tells a page about where it's shown. */
export type FrameContext = {
  mode: "day" | "evening";
  effects?: "regular" | "reduced";
  motion?: "regular" | "reduced";
  temperatureUnit: TemperatureUnit | null;
  /** The home's currency; a shell that doesn't say leaves it unknown. */
  currency?: Currency | null;
  timeZone: string | null;
  /** How the home writes a time of day; a shell that doesn't say counts 24 hours. */
  hourCycle?: HourCycle | null;
  /** The language selected by the shell, defaulting to English when omitted. */
  language?: Language;
  /** Whether words modules write the pseudo-language (ui-sdk's language.tsx). */
  pseudo?: boolean;
};

/** The operations a page may ask for: each of AppClient's, by name. */
export type FrameOperation =
  | { op: "call"; actionId: string; input: unknown }
  | { op: "places" }
  | { op: "devices" }
  | { op: "command"; command: unknown }
  | { op: "entities" }
  | { op: "settings" }
  | { op: "hearing" }
  | { op: "ask"; permissions: string[] }
  // Ends a capture the page began, answered once the core has.
  | { op: "release"; capture: number };

export type FromFrame =
  | ({ type: "request"; id: number } & FrameOperation)
  | { type: "subscribe"; on: boolean }
  // Captures a remote's presses, as the shell's client for the app does:
  // each press it holds back comes as captured, and an end that wasn't
  // asked for as captureEnded.
  | { type: "capture"; capture: number; device: string }
  // The title and actions the shell's top bar shows, new with each revision.
  | {
      type: "bar";
      title: string;
      titleLang?: string;
      actions: FrameBarAction[];
      revision: number;
    }
  | { type: "open"; page: string; params: PageParams }
  | { type: "back" }
  | { type: "openSettings" }
  // Settings at Household, where the home's name, place, units and
  // language are set.
  | { type: "openHousehold" }
  // Settings at AI Models, where the home's AI model is chosen.
  | { type: "openAiModels" }
  | { type: "openDevice"; device: string }
  // Deliberately distinct from opening live controls.
  | {
      type: "editLight";
      id: number;
      device: string;
      capability: string;
      state: LightState;
    }
  | { type: "addDevices"; returnParams?: PageParams }
  | { type: "ready" }
  // Its files didn't load, or it stopped working once drawn.
  | { type: "failed"; reason: "files" | "stopped"; message: string }
  // How tall the page is drawn, for a device page's frame to fit it.
  | { type: "size"; height: number }
  // A key the page didn't use, which the shell may act on: Escape closes a
  // device's detail.
  | { type: "key"; key: "Escape" };

/** An action in the top bar as the shell draws it, without its handler. */
export type FrameBarAction = {
  id: string;
  label: string;
  primary?: boolean;
  disabled?: boolean;
};

export type ToFrame =
  | {
      type: "setup";
      app: AppInfo;
      page: string;
      params: PageParams;
      context: FrameContext;
      // For a device page: the device as the app may see it, whose page
      // `page` names among the app's device pages.
      device?: DeviceInfo;
    }
  | { type: "app"; app: AppInfo }
  // The device a device page shows, as it changes.
  | { type: "device"; device: DeviceInfo }
  | { type: "context"; context: FrameContext }
  | { type: "show"; page: string; params: PageParams }
  // Null ends the edit, including when the device could not be opened.
  | { type: "lightEdit"; id: number; command: LightCommand | null }
  | { type: "answer"; id: number; ok: true; value: unknown }
  | {
      type: "answer";
      id: number;
      ok: false;
      error: { message: string; code?: string };
    }
  | { type: "live"; message: LiveMessage }
  | { type: "refresh" }
  | { type: "captured"; capture: number; press: LivePress }
  | { type: "captureEnded"; capture: number; reason: "expired" | "failed" }
  // An action pressed in the top bar, as drawn at that revision.
  | { type: "press"; id: string; revision: number };

/** Whether a message is a frame's hello, before anything else is believed of it. */
export function isFrameHello(data: unknown): data is FrameHello {
  const hello = data as Partial<FrameHello> | null;
  return (
    typeof hello === "object" &&
    hello !== null &&
    hello.sanctum === "hello" &&
    typeof hello.code === "string" &&
    typeof hello.bridge === "number"
  );
}
