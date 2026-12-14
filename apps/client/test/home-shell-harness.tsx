import type {
  AppInfo,
  DashboardInfo,
  EntityInfo,
  LiveMessage,
  NotificationBarItem,
  Places,
} from "@meetsanctum/app-sdk";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import type { CoreStatus } from "../src/core-status";
import { Home } from "../src/Home";
import { ScreenLanguage } from "../src/language";
import type { LiveState } from "../src/live";
import type { StoredHost } from "../src/shell";
import { homeDashboard, host, moods } from "./home-shell-fixtures";

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
  currentCredential: () => null,
}));
vi.mock("../src/auth/session", () => ({
  followHost: (host: StoredHost, found: (url: string) => void) => {
    found(host.url);
    return () => {};
  },
}));
const coreStatus = vi.hoisted(() => ({
  publish: (_status: CoreStatus) => {},
}));
vi.mock("../src/core-status", () => ({
  startCoreStatusPolling: (onStatus: (status: CoreStatus) => void) => {
    coreStatus.publish = onStatus;
    onStatus({ state: "online", version: "dev" });
    return { stop() {}, checkNow() {} };
  },
}));
// What the core pushes over the live socket.
const socket = vi.hoisted(() => ({
  push: (_message: LiveMessage) => {},
  state: (_state: LiveState) => {},
}));
vi.mock("../src/live", () => ({
  connectLive: vi.fn(
    (
      onState: (state: LiveState) => void,
      onMessage: (message: LiveMessage) => void,
    ) => {
      socket.push = onMessage;
      socket.state = onState;
      return { stop() {}, retryNow() {} };
    },
  ),
}));

export function publishCoreStatus(status: CoreStatus) {
  coreStatus.publish(status);
}

export function pushLive(message: LiveMessage) {
  socket.push(message);
}

export function pushLiveState(state: LiveState) {
  socket.state(state);
}

export const mockCoreJson = vi.mocked(coreJson);

let root: Root;
export let container: HTMLDivElement;

const kitchen = { id: "kitchen", name: "Kitchen", floorId: null };

export const homeData = {
  rooms: [kitchen] as { id: string; name: string; floorId: string | null }[],
  installed: [] as AppInfo[],
  manifests: new Map<string, unknown>(),
  dashboards: [] as DashboardInfo[],
  entities: [] as EntityInfo[],
  devices: [] as unknown[],
  pins: [] as string[],
  bar: [] as NotificationBarItem[],
};

export function placesSnapshot(): Places {
  return {
    home: {
      name: "Our home",
      timeZone: "UTC",
      temperatureUnit: "celsius",
      currency: "CHF",
      hourCycle: "24h",
      language: "en",
    },
    rooms: homeData.rooms,
    floors: [],
    zones: [],
  };
}

function renderHome(children?: ReactNode) {
  root.render(
    <ScreenLanguage>
      <Home
        host={host}
        onHostMoved={() => {}}
        onSignedOut={() => {}}
        onCertificateChanged={() => {}}
      />
      {children}
    </ScreenLanguage>,
  );
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  homeData.installed = [moods];
  homeData.manifests.clear();
  homeData.dashboards = [homeDashboard];
  homeData.entities = [];
  homeData.devices = [];
  homeData.rooms = [kitchen];
  homeData.pins = [];
  homeData.bar = [];
  mockCoreJson.mockReset();
  mockCoreJson.mockImplementation(async (path, init) => {
    const manifest = /^\/api\/apps\/([^/]+)\/manifest$/.exec(path);
    if (manifest)
      return homeData.manifests.get(decodeURIComponent(manifest[1]!));
    if (path.startsWith("/api/entities?")) {
      const query = new URLSearchParams(path.slice(path.indexOf("?")));
      return homeData.entities.filter(
        (entity) =>
          entity.app === query.get("app") && entity.type === query.get("type"),
      );
    }
    switch (path) {
      case "/api/auth/me":
        return { client: { kind: "shared" }, person: null };
      case "/api/apps":
        return homeData.installed;
      case "/api/dashboards":
        return homeData.dashboards;
      case "/api/dashboards/update": {
        const { id, name } = init!.json as { id: string; name: string };
        homeData.dashboards = homeData.dashboards.map((dashboard) =>
          dashboard.id === id ? { ...dashboard, name } : dashboard,
        );
        return homeData.dashboards.find((dashboard) => dashboard.id === id);
      }
      case "/api/pins":
        return homeData.pins;
      case "/api/pins/update":
        homeData.pins = (init!.json as { apps: string[] }).apps;
        return homeData.pins;
      case "/api/devices":
        return homeData.devices;
      case "/api/entities":
        return [];
      case "/api/apps/sanctum.natural-light/settings":
        return { shape: "balanced" };
      case "/api/apps/sanctum.natural-light/actions/naturalLight.preview":
        return null;
      case "/api/places":
        return placesSnapshot();
      case "/api/notification-bar":
        return { items: homeData.bar };
      default:
        throw new Error(`Unexpected request: ${path}`);
    }
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => renderHome());
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

export async function refresh() {
  await act(async () => window.dispatchEvent(new Event("focus")));
}

export async function remountHome(children?: ReactNode) {
  await act(async () => root.unmount());
  root = createRoot(container);
  await act(async () => renderHome(children));
}

// An app's page carries its title in the top bar; a room's page and a
// dashboard in the page.
export const pageTitle = () =>
  (container.querySelector(".top-bar h1") ?? container.querySelector("main h1"))
    ?.textContent;

export const backShown = () =>
  [...container.querySelectorAll("button")].some(
    (button) => button.textContent === "Back",
  );

// Apps, from the sidebar's last tile, and the app pressed there.
export async function openFromOverview(name: string) {
  await act(async () => {
    container
      .querySelector<HTMLButtonElement>('aside button[aria-label="Apps"]')!
      .click();
  });
  const apps = [
    ...container.querySelectorAll<HTMLButtonElement>("main li button"),
  ];
  await act(async () => {
    apps.find((button) => button.textContent === name)!.click();
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  return apps.map((button) => button.textContent);
}

// One of Settings' areas, from its row on Settings' first page.
export async function openArea(name: string) {
  await act(async () => {
    [
      ...container.querySelectorAll<HTMLButtonElement>(
        'main nav[aria-label="Settings"] button',
      ),
    ]
      .find((button) => button.textContent?.startsWith(name))!
      .click();
  });
}

// One of an app's two views in the top bar's switch, by its name.
export const appView = (name: string) =>
  [
    ...container.querySelectorAll<HTMLButtonElement>(
      '.top-bar [role="radiogroup"] [role="radio"]',
    ),
  ].find((segment) => segment.textContent === name);

export async function showAppView(name: string) {
  await act(async () => appView(name)!.click());
}

// The view the switch shows, by its name.
export const appViewShown = () =>
  container.querySelector('.top-bar [role="radio"][aria-checked="true"]')
    ?.textContent;

// The way back before a page's title, by the page it returns to.
export const backTo = (name: string) =>
  container.querySelector<HTMLButtonElement>(
    `.top-bar button[aria-label="Back to ${name}"]`,
  );
