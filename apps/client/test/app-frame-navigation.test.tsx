// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { frameBridge, type FromFrame, type ToFrame } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { deferred } from "./deferred";
import { weather } from "./home-shell-fixtures";
import {
  container,
  homeData,
  mockCoreJson,
  openFromOverview,
  pageTitle,
  refresh,
} from "./home-shell-harness";
import { forgetPageTicket } from "../src/frames/page-ticket";
import { light } from "./settings-devices-fixtures";

const app = {
  ...weather,
  id: "sanctum.example",
  name: "Example",
  permissions: ["devices.read:audio", "devices.read:light"],
  pages: ["main", "setup"],
};

function speaker(id: string, name: string): DeviceInfo {
  return light(id, name, {
    type: "smart-speaker",
    driver: app.id,
    capabilities: [
      {
        id: "audio",
        kind: "audio",
        features: {
          listens: true,
          announces: true,
          mutes: true,
          muteSwitch: false,
        },
        state: { muted: false },
        observed: null,
        desired: null,
        sync: "synced",
        setBy: null,
        changedAt: null,
        readingError: false,
      },
    ],
  });
}

const lamp = light("lamp", "Bedside");
const bulb = lamp.capabilities.find((part) => part.kind === "light")!;
const devices: DeviceInfo[] = [
  {
    ...lamp,
    capabilities: [
      bulb,
      {
        ...bulb,
        id: "right",
        features: { brightness: true, colorTemperature: null, color: true },
      },
    ],
  },
  speaker("office", "Office Speaker"),
  speaker("hall", "Hall Speaker"),
];
let lookup: Promise<DeviceInfo[]> | undefined;
let ports: MessagePort[];

beforeAll(() => import("../src/settings"));

beforeEach(async () => {
  forgetPageTicket();
  ports = [];
  lookup = undefined;
  homeData.devices = devices;
  homeData.installed = [app];
  const usual = mockCoreJson.getMockImplementation()!;
  mockCoreJson.mockImplementation(async (path, init) => {
    if (path === "/api/pages/ticket") {
      return {
        ticket: "ticket",
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString(),
        kit: { version: "0.1.41", bridge: frameBridge, digest: "kit" },
      };
    }
    if (path === `/api/pages/apps/${app.id}`) return { digest: "page" };
    if (path === "/api/devices" && init?.app === app.id)
      return lookup ?? devices;
    return usual(path, init);
  });
  await refresh();
  await openFromOverview(app.name);
});

afterEach(() => {
  for (const port of ports) port.close();
  vi.restoreAllMocks();
  forgetPageTicket();
});

async function connect() {
  const frame = () => container.querySelector<HTMLIFrameElement>("iframe[src]");
  await waitFor(() => expect(frame()).not.toBeNull());
  const iframe = frame()!;
  const source = iframe.contentWindow!;
  const code = new URL(iframe.src).hash.slice("#hello=".length);
  const said: ToFrame[] = [];
  let port!: MessagePort;
  vi.spyOn(source, "postMessage").mockImplementation(((
    _,
    _origin,
    transfer: MessagePort[],
  ) => {
    port = transfer[0]!;
    ports.push(port);
    port.onmessage = (event: MessageEvent<ToFrame>) => said.push(event.data);
  }) as typeof source.postMessage);
  window.dispatchEvent(
    new MessageEvent("message", {
      data: { sanctum: "hello", code, bridge: frameBridge },
      source,
    }),
  );
  await vi.waitFor(() => expect(said[0]?.type).toBe("setup"));
  return { iframe, port, said };
}

const dialog = () =>
  container.querySelector('[role="dialog"][data-state="open"]');
const dialogTitle = () => dialog()?.querySelector("h2")?.textContent;

async function send(port: MessagePort, message: FromFrame) {
  await act(async () => {
    port.postMessage(message);
  });
}

async function waitFor(assert: () => void) {
  await vi.waitFor(async () => act(async () => assert()));
}

it("opens the selected speaker and keeps its detail open when the frame asks for another", async () => {
  const { port, said } = await connect();
  await send(port, { type: "openDevice", device: "office" });
  await waitFor(() => expect(dialogTitle()).toBe("Office Speaker"));

  await send(port, { type: "openDevice", device: "hall" });
  await send(port, { type: "request", id: 1, op: "entities" });
  await waitFor(() =>
    expect(said).toContainEqual(
      expect.objectContaining({ type: "answer", id: 1 }),
    ),
  );
  expect(dialogTitle()).toBe("Office Speaker");
});

it("edits just the chosen light in the regular detail and returns changes to the page", async () => {
  // The regular detail mounts the light's history charts when it reopens.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const { iframe, port, said } = await connect();
  await send(port, { type: "ready" });
  await send(port, { type: "bar", title: app.name, actions: [], revision: 1 });
  await waitFor(() =>
    expect(iframe.classList.contains("opacity-0")).toBe(false),
  );
  await send(port, {
    type: "editLight",
    id: 7,
    device: "lamp",
    capability: "right",
    state: { on: true, brightness: 41 },
  });
  await waitFor(() => expect(dialogTitle()).toBe("Bedside right"));
  const tabs = () =>
    [...(dialog()?.querySelectorAll('[role="tab"]') ?? [])].map((tab) =>
      tab.getAttribute("aria-label"),
    );
  expect(tabs()).toEqual(["Colour", "Brightness"]);
  expect(dialog()!.querySelector("header")?.textContent).toContain("41%");
  expect(dialog()!.textContent).not.toContain("Add to Home");
  await act(async () =>
    dialog()!.querySelector<HTMLButtonElement>('[aria-label="Blue"]')!.click(),
  );
  await waitFor(() =>
    expect(said).toContainEqual({
      type: "lightEdit",
      id: 7,
      command: { on: true, hue: 220, saturation: 100 },
    }),
  );
  await act(async () =>
    dialog()!
      .querySelector<HTMLButtonElement>('[aria-label="Brightness"]')!
      .click(),
  );
  const slider = dialog()!.querySelector<HTMLInputElement>(
    'input[aria-label="Bedside right brightness"]',
  )!;
  expect(slider.value).toBe("41");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(slider, "100");
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await waitFor(() =>
    expect(said).toContainEqual({
      type: "lightEdit",
      id: 7,
      command: { brightness: 100 },
    }),
  );
  expect(dialog()!.querySelector("header")?.textContent).toContain("100%");
  await act(async () => {
    [...dialog()!.querySelectorAll("button")]
      .find((button) => button.textContent === "Done")!
      .click();
  });
  await waitFor(() =>
    expect(said).toContainEqual({ type: "lightEdit", id: 7, command: null }),
  );
  await waitFor(() => expect(dialog()).toBeNull());
  expect(
    mockCoreJson.mock.calls.filter(([path]) => path.includes("/command")),
  ).toEqual([]);
  await send(port, { type: "openDevice", device: "lamp" });
  await waitFor(() => {
    expect(dialogTitle()).toBe("Bedside light");
    expect(tabs()).toContain("Settings");
  });
});

it("opens Add devices and restores Setup's Try it parameters on return", async () => {
  const { port, said } = await connect();
  await send(port, { type: "open", page: "setup", params: {} });
  await waitFor(() =>
    expect(said).toContainEqual({ type: "show", page: "setup", params: {} }),
  );
  // The page says its title, which Back then names.
  await send(port, { type: "bar", title: "Setup", actions: [], revision: 1 });

  await send(port, { type: "addDevices", returnParams: { step: "try" } });
  await waitFor(() => {
    expect(pageTitle()).toBe("Devices");
    expect(dialogTitle()).toBe("Add devices");
  });
  await act(async () => {
    [...dialog()!.querySelectorAll("button")]
      .find((button) => button.textContent === "Done")!
      .click();
  });
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Media: 2 devices"]',
      )!
      .click(),
  );
  expect(pageTitle()).toBe("Media");
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('button[aria-label="Back to Devices"]')!
      .click(),
  );
  expect(pageTitle()).toBe("Devices");
  expect(dialog()).toBeNull();
  await act(async () => {
    container
      .querySelector<HTMLButtonElement>('button[aria-label="Back to Setup"]')!
      .click();
  });
  const returned = await connect();
  expect(returned.said[0]).toMatchObject({
    type: "setup",
    page: "setup",
    params: { step: "try" },
  });
});

it("opens Household from Setup and returns to Setup", async () => {
  const { iframe, port, said } = await connect();
  await send(port, { type: "open", page: "setup", params: {} });
  await waitFor(() =>
    expect(said).toContainEqual({ type: "show", page: "setup", params: {} }),
  );
  await send(port, { type: "ready" });
  await send(port, { type: "bar", title: "Setup", actions: [], revision: 1 });
  await waitFor(() => {
    expect(pageTitle()).toBe("Setup");
    expect(iframe.classList.contains("opacity-0")).toBe(false);
  });
  await send(port, { type: "openHousehold" });

  const back = () =>
    container.querySelector<HTMLButtonElement>(
      'button[aria-label="Back to Setup"]',
    );
  await waitFor(() => {
    expect(pageTitle()).toBe("Household");
    expect(back()).not.toBeNull();
  });
  await act(async () => back()!.click());
  await waitFor(() => expect(said).toContainEqual({ type: "refresh" }));
  expect(pageTitle()).toBe("Setup");
  expect(container.querySelector("iframe[src]")).toBe(iframe);
  expect(said.filter(({ type }) => type === "setup")).toHaveLength(1);
  expect(said.filter(({ type }) => type === "show")).toHaveLength(1);
});

it("opens AI Models from Setup and returns to Setup", async () => {
  const { iframe, port, said } = await connect();
  await send(port, { type: "open", page: "setup", params: {} });
  await waitFor(() =>
    expect(said).toContainEqual({ type: "show", page: "setup", params: {} }),
  );
  await send(port, { type: "ready" });
  await send(port, { type: "bar", title: "Setup", actions: [], revision: 1 });
  await waitFor(() => {
    expect(pageTitle()).toBe("Setup");
    expect(iframe.classList.contains("opacity-0")).toBe(false);
  });
  await send(port, { type: "openAiModels" });

  const back = () =>
    container.querySelector<HTMLButtonElement>(
      'button[aria-label="Back to Setup"]',
    );
  await waitFor(() => {
    expect(pageTitle()).toBe("AI Models");
    expect(back()).not.toBeNull();
  });
  await act(async () => back()!.click());
  await waitFor(() => expect(said).toContainEqual({ type: "refresh" }));
  expect(pageTitle()).toBe("Setup");
  expect(container.querySelector("iframe[src]")).toBe(iframe);
  expect(said.filter(({ type }) => type === "show")).toHaveLength(1);
});

it("discards a speaker lookup from a page that has been left", async () => {
  const pending = deferred<DeviceInfo[]>();
  lookup = pending.promise;
  const { port, said } = await connect();
  await send(port, { type: "openDevice", device: "office" });
  await send(port, { type: "open", page: "setup", params: {} });
  await waitFor(() =>
    expect(said).toContainEqual({ type: "show", page: "setup", params: {} }),
  );
  expect(mockCoreJson).toHaveBeenCalledWith("/api/devices", { app: app.id });

  await act(async () => pending.resolve(devices));
  expect(dialog()).toBeNull();
});

it("ignores device navigation from a previous visit to the same page", async () => {
  const pending = deferred<DeviceInfo[]>();
  lookup = pending.promise;
  const { iframe, port, said } = await connect();
  await send(port, { type: "ready" });
  await send(port, { type: "bar", title: app.name, actions: [], revision: 1 });
  await waitFor(() =>
    expect(iframe.classList.contains("opacity-0")).toBe(false),
  );
  await send(port, { type: "openDevice", device: "office" });
  await waitFor(() =>
    expect(mockCoreJson).toHaveBeenCalledWith("/api/devices", { app: app.id }),
  );
  await send(port, { type: "openHousehold" });
  await waitFor(() => expect(pageTitle()).toBe("Household"));

  await send(port, { type: "openDevice", device: "hall" });
  await send(port, { type: "request", id: 1, op: "entities" });
  await waitFor(() =>
    expect(said).toContainEqual(
      expect.objectContaining({ type: "answer", id: 1 }),
    ),
  );
  expect(
    mockCoreJson.mock.calls.filter(
      ([path, init]) => path === "/api/devices" && init?.app === app.id,
    ),
  ).toHaveLength(1);

  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('button[aria-label="Back to Example"]')!
      .click(),
  );
  await waitFor(() => expect(said).toContainEqual({ type: "refresh" }));
  expect(container.querySelector("iframe[src]")).toBe(iframe);
  await act(async () => pending.resolve(devices));
  expect(dialog()).toBeNull();
});
