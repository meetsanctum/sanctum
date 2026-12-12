import type { AppInfo, DeviceInfo, PairingInfo } from "@meetsanctum/app-sdk";
import type { Me } from "@meetsanctum/auth-protocol";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { DeviceSettings } from "../src/device-settings";
import { SettingsPage } from "../src/settings";
import type { OnHome } from "../src/dashboards";
import { unknownHome } from "./home-fixtures";
import {
  light,
  macbook,
  maya,
  places,
  zigbee,
} from "./settings-devices-fixtures";

let root: Root;
export let container: HTMLDivElement;
export let devices: DeviceInfo[];
// What is on Home, and what Settings asked of it.
export let home: OnHome;
export let homeChanges: string[];
// Whether the devices keep their history.
let kept: boolean;
export let pairing: PairingInfo;
export let requests: { path: string; json?: unknown }[];
let removal: (json: { force: boolean }) => void;
export const live = createLiveFeed();

beforeEach(() => {
  homeChanges = [];
  home = {
    ...unknownHome,
    devices: ["desk"],
    add: async (device) => void homeChanges.push(`add ${device}`),
    remove: async (device) => void homeChanges.push(`remove ${device}`),
  };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(new Date("2026-10-29T12:00:00Z"));
  devices = [light("desk", "Light")];
  kept = true;
  pairing = {
    until: null,
    joined: [],
    drivers: ["sanctum.zigbee"],
    finders: [],
    offers: [],
    found: [],
  };
  requests = [];
  removal = () => undefined;
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
    requests.push({ path, json: init.json });
    // Settings shows the activity log's newest entries too.
    if (path.startsWith("/api/activity?")) return { entries: [], more: false };
    switch (path) {
      case "/api/devices":
        return devices;
      case "/api/places":
        return places;
      case "/api/devices/update": {
        const { id, ...changes } = init.json as { id: string };
        const device = { ...devices.find((each) => each.id === id)! };
        return Object.assign(device, changes);
      }
      case "/api/devices/remove":
        removal(init.json as { force: boolean });
        return { id: (init.json as { id: string }).id };
      case "/api/devices/pairing/open":
        pairing = { ...pairing, until: "2026-10-29T12:04:00.000Z" };
        return { ...pairing, since: "2026-10-29T12:00:00.000Z" };
      case "/api/devices/pairing/close":
        pairing = { ...pairing, until: null };
        return pairing;
      case "/api/devices/pairing":
        return pairing;
      case "/api/history/devices":
        return devices.map((each) => ({ device: each.id, kept }));
      case "/api/history/keep":
        kept = (init.json as { kept: boolean }).kept;
        return init.json;
      // What the rest of Settings asks for.
      case "/api/places/home":
        return { name: "Home", timeZone: null, coordinates: null };
      case "/api/auth/clients":
      case "/api/people":
      case "/api/entities":
        return [];
      default:
        return {};
    }
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// A category's page of Settings → Devices, or the list without one.
export async function show(
  me: Me,
  group: string | null = "lights",
  open: (page: string, params?: Record<string, string>) => void = () =>
    undefined,
  apps: AppInfo[] = [zigbee],
  options?: Pick<Parameters<typeof SettingsPage>[0], "appsStatus">,
) {
  await act(async () =>
    root.render(
      <SettingsPage
        page={group ? "device-group" : "devices"}
        params={group ? { id: group } : {}}
        open={open}
        back={() => undefined}
        apps={apps}
        me={me}
        core={{ state: "online", version: "1.2.3" } as never}
        live={live}
        devices={{ devices: [], places: undefined }}
        onUpdating={() => undefined}
        {...options}
      />,
    ),
  );
}

export const admin: Me = { client: macbook, person: maya };

// Sets an input's value the way typing does, so React sees it.
export async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

// A button in the open dialog, if there is one: other sections of
// Settings have buttons of the same name, such as Household's Save.
export function button(name: string) {
  const scope = document.querySelector("[role=dialog]") ?? document;
  return [...scope.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === name,
  )!;
}

export async function choose(menu: string, item: string) {
  const trigger = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${menu}"]`,
  )!;
  await act(async () =>
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    ),
  );
  const found = [
    ...document.querySelectorAll<HTMLElement>(
      "[role=menuitem], [role=menuitemradio], [role=menuitemcheckbox]",
    ),
  ].find((candidate) => candidate.textContent === item)!;
  await act(async () => found.click());
}

export function setDevices(next: DeviceInfo[]) {
  devices = next;
}

export function setPairing(next: PairingInfo) {
  pairing = next;
}

export function onRemove(remove: (json: { force: boolean }) => void) {
  removal = remove;
}

// A device's Settings, the last page of its detail, as its row in Settings →
// Devices opens it: with the devices the detail has, which take a change's
// answer and the live feed's messages as the shell's do.
export async function showSettings(id = "desk") {
  await act(async () => root.render(<SettingsOf id={id} />));
}

function SettingsOf(props: { id: string }) {
  const [shown, setShown] = useState(devices);
  useEffect(
    () =>
      live.subscribe({
        message(message) {
          if (message.type !== "device") return;
          const { id, device } = message;
          setShown((current) =>
            device
              ? current.some((each) => each.id === id)
                ? current.map((each) => (each.id === id ? device : each))
                : [...current, device]
              : current.filter((each) => each.id !== id),
          );
        },
      }),
    [],
  );
  const device = shown.find((each) => each.id === props.id);
  if (!device) return <p>Gone</p>;
  return (
    <DeviceSettings
      device={device}
      devices={shown}
      rooms={places.rooms}
      appName={zigbee.name}
      onChanged={(changed) =>
        setShown((current) =>
          current.map((each) => (each.id === changed.id ? changed : each)),
        )
      }
      onRemoved={(gone) =>
        setShown((current) => current.filter((each) => each.id !== gone))
      }
    />
  );
}

// A row of a device's Settings, by the name it starts with.
export function settingRow(name: string) {
  return [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent?.startsWith(name),
  );
}

// Presses a row of a device's Settings, as a click does.
export async function press(name: string) {
  const found = settingRow(name);
  if (!found) throw new Error(`No row ${name}`);
  await act(async () => found.click());
}

// Picks a value from a row's menu, as its room.
export async function pick(name: string, item: string) {
  const trigger = settingRow(name)!;
  await act(async () =>
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    ),
  );
  const found = [
    ...document.querySelectorAll<HTMLElement>("[role=menuitemradio]"),
  ].find((candidate) => candidate.textContent === item)!;
  await act(async () => found.click());
}

// A setting's switch, by its label.
export function settingSwitch(name: string) {
  const label = [...document.querySelectorAll("label")].find(
    (each) => each.textContent === name,
  );
  return label ? document.getElementById(label.htmlFor) : null;
}

// Turns a setting's switch over, as a click does.
export async function flip(name: string) {
  const found = settingSwitch(name);
  if (!found) throw new Error(`No switch ${name}`);
  await act(async () => found.click());
}
