import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { createLiveFeed, DeviceSections, type Tile } from "@meetsanctum/ui-sdk";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";

import type { HostedApp } from "../src/apps";
import { alex, entry } from "./activity-fixtures";
import { devicePageAnswer } from "./device-detail-app-fixtures";
import { layOutOverlay } from "./overlay-layout";
import { coreJson } from "../src/core-fetch";
import { useDashboards } from "../src/dashboards";
import { DeviceDetail } from "../src/device-detail";
import { sectionsByRoom } from "../src/device-tile-sections";
import { forgetPageTicket } from "../src/frames/page-ticket";
import { useDevices } from "../src/use-devices";
import { places, lampState, lamp, kettle } from "./device-detail-fixtures";

// A device's detail: opened from its tile's body, its controls send through
// core Devices as the tiles do.

export const view = {
  apps: [] as HostedApp[],
  devices: [] as DeviceInfo[],
  kept: true,
};

// Core History's answers: the lamp came on at 40% three hours ago, and
// whether it is kept.
export function historyAnswer(path: string) {
  const query = new URL(path, "http://core").searchParams;
  const common = {
    device: query.get("device"),
    capability: query.get("capability"),
    kind: "light",
    from: query.get("from"),
    to: query.get("to"),
    kept: view.kept,
  };
  if (path.startsWith("/api/history/states")) {
    return {
      ...common,
      states: view.kept
        ? [
            {
              at: new Date(Date.now() - 3 * 60 * 60_000).toISOString(),
              availability: "online",
              state: lampState,
            },
          ]
        : [],
    };
  }
  return { ...common, period: "hour", fields: { on: [], brightness: [] } };
}

// The lamp turned on by Alex; the remote pressed once, which Moods
// answered.
function activityAnswer(path: string) {
  const device = new URL(path, "http://core").searchParams.get("device");
  const entries =
    device === "remote"
      ? [
          entry({
            id: "press",
            action: "device.press",
            subject: {
              type: "device",
              id: "remote",
              name: "Office button",
              gone: false,
            },
            detail: { capability: "button", action: "double", captured: false },
            who: {
              kind: "press",
              device: "remote",
              name: "Office button",
              action: "double",
            },
            caused: {
              runs: [],
              apps: [{ id: "sanctum.moods", name: "Moods" }],
              devices: [
                { type: "device", id: "lamp", name: "Lamp", gone: false },
              ],
              failed: 0,
            },
          }),
        ]
      : [entry({ at: new Date().toISOString(), who: alex })];
  return { entries, more: false };
}

let root: Root;
let container: HTMLDivElement;
export let live: ReturnType<typeof createLiveFeed>;
// Home's devices, as the core keeps them.
export let onHome: string[];
export let showActivity: (device: string) => void;
let layout: ReturnType<typeof layOutOverlay>;

function Harness() {
  const shown = useDevices(live);
  const { home } = useDashboards(live);
  const [detail, setDetail] = useState<{ key: string | null; open: boolean }>({
    key: null,
    open: false,
  });
  return (
    <>
      <DeviceSections
        sections={sectionsByRoom("en", shown.tiles, shown.places)}
        onToggle={(tile) => void shown.toggle(tile).catch(() => undefined)}
        onDim={(tile, brightness) =>
          void shown.dim(tile, brightness).catch(() => undefined)
        }
        onOpen={(tile: Tile) => setDetail({ key: tile.key, open: true })}
      />
      <DeviceDetail
        container={container}
        tileKey={detail.key}
        open={detail.open}
        isCovering={false}
        devices={shown}
        apps={view.apps}
        live={live}
        home={home}
        onClose={() => setDetail((current) => ({ ...current, open: false }))}
        onCovering={() => {}}
        onShowActivity={showActivity}
        onOpenAppSettings={() => {}}
        onOpenStatus={() => {}}
      />
    </>
  );
}

export const dialog = () => container.querySelector('[role="dialog"]');
export const button = (label: string, within: ParentNode = container) => {
  const found = [...within.querySelectorAll("button")].find(
    (each) =>
      each.getAttribute("aria-label") === label || each.textContent === label,
  );
  if (!found) throw new Error(`No button ${label}`);
  return found;
};
export const posted = () =>
  vi
    .mocked(coreJson)
    .mock.calls.filter(([path]) => path === "/api/devices/command")
    .map(([, init]) => init?.json);

export async function click(element: HTMLElement) {
  await act(async () => {
    element.click();
  });
}

// The glass under an overlay's header (src/overlay.tsx).
export const glass = () =>
  dialog()!.querySelector<HTMLElement>("[data-slot=overlay-glass]")!;

// A press with a mouse: down on `from`, up on `to`, then the click, which
// goes to `on`; at the window's left, well to the side of the page.
export async function press(
  on: Element,
  where: { from?: Element; to?: Element } = {},
) {
  const at = { bubbles: true, clientX: 8 };
  await act(async () => {
    (where.from ?? on).dispatchEvent(new MouseEvent("pointerdown", at));
    (where.to ?? on).dispatchEvent(new MouseEvent("pointerup", at));
    on.dispatchEvent(new MouseEvent("click", at));
  });
}

// The pages not on show draw once the first has painted (SwipePages).
export async function pagesDrawn() {
  await act(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => setTimeout(resolve)),
      ),
  );
}

export async function show() {
  await act(async () => {
    root.render(<Harness />);
  });
  await act(async () => {
    live.refresh();
  });
}

beforeEach(() => {
  forgetPageTicket();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  view.apps = [];
  view.kept = true;
  live = createLiveFeed();
  view.devices = [lamp, kettle];
  onHome = ["lamp"];
  showActivity = vi.fn();
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path, init) => {
    const page = devicePageAnswer(path, "test.presses");
    if (page) return page;
    if (path === "/api/devices") return view.devices;
    if (path === "/api/places") return places;
    if (path === "/api/devices/command") {
      const asked = init?.json as { device: string };
      return view.devices.find((each) => each.id === asked.device)!
        .capabilities[0];
    }
    if (path === "/api/dashboards") {
      return [
        {
          id: "home",
          name: "Home",
          background: "mocha",
          kind: "home",
          devices: onHome,
        },
      ];
    }
    if (path === "/api/dashboards/home/add") {
      onHome = [...onHome, (init?.json as { device: string }).device];
      return {
        id: "home",
        name: "Home",
        background: "mocha",
        kind: "home",
        devices: onHome,
      };
    }
    if (path === "/api/dashboards/home/remove") {
      const { device } = init?.json as { device: string };
      onHome = onHome.filter((each) => each !== device);
      return {
        id: "home",
        name: "Home",
        background: "mocha",
        kind: "home",
        devices: onHome,
      };
    }
    if (path.startsWith("/api/history/")) return historyAnswer(path);
    if (path.startsWith("/api/activity?")) return activityAnswer(path);
    throw new Error(`Unexpected ${path}`);
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  layout = layOutOverlay();
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  layout.mockRestore();
  vi.unstubAllGlobals();
});
