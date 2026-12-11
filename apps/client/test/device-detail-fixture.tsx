import type { CapabilityInfo, DeviceInfo } from "@meetsanctum/app-sdk";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";

import type { HostedApp } from "../src/apps";
import { useArtwork } from "../src/artwork";
import { coreJson } from "../src/core-fetch";
import { DeviceDetail } from "../src/device-detail";
import type { OnHome } from "../src/dashboards";
import { forgetPageTicket } from "../src/frames/page-ticket";
import { useDevices } from "../src/use-devices";
import { devicePageAnswer } from "./device-detail-app-fixtures";
import { unknownHome } from "./home-fixtures";
import { places } from "./place-pages-fixtures";

export const button: CapabilityInfo = {
  id: "button",
  kind: "button",
  features: { actions: ["single"], holds: [] },
  state: null,
  observed: null,
  desired: null,
  sync: "synced",
  setBy: null,
  changedAt: null,
  readingError: false,
};

type DetailOptions = {
  open?: boolean;
  openFirstPage?: boolean;
  openPage?: "settings";
  apps?: readonly HostedApp[];
  home?: OnHome;
};

export function deviceDetailFixture(
  defaults: {
    devices?: DeviceInfo[];
    apps?: readonly HostedApp[];
    pageApps?: readonly HostedApp[];
  } = {},
) {
  let root: Root;
  let container: HTMLDivElement;
  let live: ReturnType<typeof createLiveFeed>;

  function Detail(props: DetailOptions & { tileKey: string }) {
    const shown = useDevices(live);
    return (
      <DeviceDetail
        container={container}
        tileKey={props.tileKey}
        openFirstPage={props.openFirstPage}
        openPage={props.openPage}
        open={props.open ?? true}
        isCovering={false}
        devices={shown}
        apps={props.apps ?? defaults.apps ?? []}
        live={live}
        home={props.home ?? unknownHome}
        onClose={() => {}}
        onCovering={() => {}}
        onShowActivity={() => {}}
        onOpenAppSettings={() => {}}
        onOpenStatus={() => {}}
      />
    );
  }

  const render = (tileKey: string, options: DetailOptions = {}) =>
    act(async () => root.render(<Detail tileKey={tileKey} {...options} />));

  async function open(tileKey: string, options?: DetailOptions) {
    await render(tileKey, options);
    await act(async () => live.refresh());
  }

  const dialog = () => container.querySelector<HTMLElement>('[role="dialog"]')!;
  const tabs = () =>
    [...dialog().querySelectorAll('[role="tab"]')].map((each) => [
      each.getAttribute("aria-label"),
      each.getAttribute("aria-selected"),
    ]);
  const posted = () =>
    vi
      .mocked(coreJson)
      .mock.calls.filter(([path]) => path === "/api/devices/command")
      .map(([, init]) => init?.json);

  beforeEach(() => {
    forgetPageTicket();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    live = createLiveFeed();
    view.devices = [...(defaults.devices ?? [])];
    vi.mocked(useArtwork).mockReturnValue(null);
    vi.mocked(coreJson).mockReset();
    vi.mocked(coreJson).mockImplementation(async (path, init) => {
      const page = defaults.pageApps
        ?.map((app) => devicePageAnswer(path, app.info.id))
        .find(Boolean);
      if (page) return page;
      if (path === "/api/devices") return view.devices;
      if (path === "/api/places") return places;
      if (path === "/api/devices/command") return { ok: true, init };
      if (path.startsWith("/api/activity?"))
        return { entries: [], more: false };
      if (path.startsWith("/api/history/")) {
        const query = new URL(path, "http://core").searchParams;
        return {
          device: query.get("device"),
          capability: query.get("capability"),
          kind: "sensor",
          from: query.get("from"),
          to: query.get("to"),
          kept: false,
          states: [],
          period: query.get("period"),
          fields: {},
        };
      }
      throw new Error(`Unexpected ${path}`);
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const view = {
    devices: [] as DeviceInfo[],
    get live() {
      return live;
    },
    dialog,
    open,
    posted,
    render,
    tabs,
  };
  return view;
}
