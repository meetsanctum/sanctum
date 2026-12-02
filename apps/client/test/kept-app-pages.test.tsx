// @vitest-environment jsdom
import type { AppInfo } from "@meetsanctum/app-sdk";
import {
  createAppClient,
  createLiveFeed,
  frameBridge,
  LanguageProvider,
  PageBarSlot,
  type CoreBridge,
  type ToFrame,
} from "@meetsanctum/ui-sdk";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HostedApp } from "../src/apps";
import { AppFrame } from "../src/frames/app-frame";
import { KeptAppPages } from "../src/frames/kept-app-pages";
import {
  keptForMs,
  pageKey,
  type ShownAppPage,
} from "../src/frames/kept-pages";
import { forgetPageTicket } from "../src/frames/page-ticket";

// The shell keeps the frames of the apps' pages it showed lately, hidden
// where they stand: back on screen, the same frame shows again with its
// title, and meanwhile it hears nothing and takes no one anywhere.

vi.mock("../src/core-fetch", async () => ({
  CoreError: (
    await vi.importActual<typeof import("../src/core-fetch")>(
      "../src/core-fetch",
    )
  ).CoreError,
  currentCredential: () => ({ token: "client" }),
  coreJson: (path: string) =>
    path === "/api/pages/ticket"
      ? Promise.resolve({
          ticket: "page_ticket",
          expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
          kit: { version: "0.1.2", bridge: frameBridge, digest: "kit" },
        })
      : Promise.resolve({ digest: "page" }),
}));

const example = "sanctum.example";
const second = "sanctum.example-second";
const third = "sanctum.example-third";
const fourth = "sanctum.example-fourth";

const info = (id: string, over: Partial<AppInfo> = {}): AppInfo => ({
  id,
  name: id,
  version: "0.3.0",
  icon: null,
  pages: ["main", "day"],
  permissions: [],
  requests: [
    {
      id: "devices.read:light",
      reason: "Show lights",
      needed: false,
      asked: null,
      startsOn: false,
    },
  ],
  state: "running",
  settings: null,
  provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
  ...over,
});

let root: Root;
let container: HTMLDivElement;
let live: ReturnType<typeof createLiveFeed>;
let opened: string[];
let installed: AppInfo[];
let apps: HostedApp[];
const ask = vi.fn();

const hosted = (app: AppInfo): HostedApp => ({
  info: app,
  client: createAppClient(app, {
    json: vi.fn(async () => []) as unknown as CoreBridge["json"],
    live,
    ask,
  }),
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  forgetPageTicket();
  live = createLiveFeed();
  opened = [];
  ask.mockClear();
  installed = [example, second, third, fourth].map((id) => info(id));
  apps = installed.map(hosted);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Shell(props: { shown: ShownAppPage | undefined; hostUrl: string }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <LanguageProvider language="en">
      <header ref={setSlot} />
      <PageBarSlot.Provider value={slot}>
        <main>
          <KeptAppPages
            shown={props.shown}
            apps={apps}
            installed={installed}
            hostUrl={props.hostUrl}
          >
            {({ app, kept, isShown, onReady }) => (
              <AppFrame
                app={app}
                page={kept.page}
                params={kept.params}
                shown={pageKey(kept)}
                isShown={isShown}
                onReady={onReady}
                open={(page) => opened.push(`${app.info.id} ${page}`)}
                back={() => opened.push("back")}
                openSettings={() => {}}
                openDevice={() => {}}
                openHousehold={() => {}}
                addDevices={() => {}}
                mode="day"
                household={undefined}
                isAway={false}
              />
            )}
          </KeptAppPages>
        </main>
      </PageBarSlot.Provider>
    </LanguageProvider>
  );
}

const main = (app: string): ShownAppPage => ({
  app,
  page: "main",
  params: {},
  routeDepth: 1,
});

async function show(shown: ShownAppPage | undefined, hostUrl = "https://a") {
  await act(async () => {
    root.render(<Shell shown={shown} hostUrl={hostUrl} />);
  });
}

const frames = () => [...container.querySelectorAll("iframe")];
const frameOf = (app: string) =>
  frames().find((each) => each.src.includes(`/${app}/`))!;
const isHidden = (frame: HTMLIFrameElement) => !!frame.closest(".hidden");
const title = () => container.querySelector("header h1")?.textContent;

// The frame says hello as the kit would, gets its port, and keeps what the
// shell tells it.
function hello(frame: HTMLIFrameElement) {
  const target = frame.contentWindow!;
  const code = new URL(frame.src).hash.replace("#hello=", "");
  let port: MessagePort | undefined;
  vi.spyOn(target, "postMessage").mockImplementation(((
    _data: unknown,
    _to: string,
    ports: MessagePort[],
  ) => {
    port = ports[0];
  }) as typeof target.postMessage);
  window.dispatchEvent(
    Object.assign(new Event("message"), {
      data: { sanctum: "hello", code, bridge: frameBridge },
      source: target,
    }),
  );
  const said: ToFrame[] = [];
  port!.onmessage = (event: MessageEvent<ToFrame>) => said.push(event.data);
  return { port: port!, said };
}

/** Opens an app's main page, which says its title and that it's ready. */
async function open(app: string, title: string) {
  await show(main(app));
  const frame = frameOf(app);
  const end = hello(frame);
  end.port.postMessage({ type: "bar", title, actions: [], revision: 1 });
  end.port.postMessage({ type: "ready", generation: 0 });
  await vi.waitFor(() => expect(isHidden(frame)).toBe(false));
  await vi.waitFor(() =>
    expect(frame.classList.contains("opacity-0")).toBe(false),
  );
  return { frame, ...end };
}

const settle = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(10);
  });

describe("kept app pages", () => {
  it("shows the same frame again, with its title, after a trip elsewhere", async () => {
    const weather = await open(example, "Forecast");
    await vi.waitFor(() => expect(title()).toBe("Forecast"));
    await show(undefined);
    expect(isHidden(weather.frame)).toBe(true);
    expect(title()).toBeUndefined();
    await show(main(example));
    expect(frameOf(example)).toBe(weather.frame);
    expect(isHidden(weather.frame)).toBe(false);
    expect(weather.frame.classList.contains("opacity-0")).toBe(false);
    expect(title()).toBe("Forecast");
    // The same page: nothing to show afresh.
    await settle();
    expect(weather.said.filter((each) => each.type === "show")).toEqual([]);
  });

  it("shows another of its pages in the kept frame", async () => {
    const weather = await open(example, "Forecast");
    await show(undefined);
    await show({
      app: example,
      page: "day",
      params: { date: "today" },
      routeDepth: 2,
    });
    expect(frameOf(example)).toBe(weather.frame);
    await vi.waitFor(() =>
      expect(weather.said).toContainEqual({
        type: "show",
        page: "day",
        params: { date: "today" },
      }),
    );
  });

  it("is quiet while hidden, and reads afresh when back", async () => {
    const weather = await open(example, "Forecast");
    weather.port.postMessage({ type: "subscribe", on: true });
    await settle();
    live.refresh();
    await vi.waitFor(() =>
      expect(
        weather.said.filter((each) => each.type === "refresh"),
      ).toHaveLength(1),
    );
    await show(undefined);
    await vi.waitFor(() =>
      expect(weather.said).toContainEqual({
        type: "visibility",
        isShown: false,
      }),
    );
    live.refresh();
    await settle();
    expect(weather.said.filter((each) => each.type === "refresh")).toHaveLength(
      1,
    );
    // Asking the household is for the page on screen.
    weather.port.postMessage({
      type: "request",
      id: 7,
      op: "ask",
      permissions: ["devices.read:light"],
    });
    await vi.waitFor(() =>
      expect(weather.said).toContainEqual(
        expect.objectContaining({
          type: "answer",
          id: 7,
          ok: false,
          error: expect.objectContaining({ code: "busy" }),
        }),
      ),
    );
    expect(ask).not.toHaveBeenCalled();
    // Back: told to read afresh, and live again.
    await show(main(example));
    await vi.waitFor(() =>
      expect(weather.said).toContainEqual({
        type: "visibility",
        isShown: true,
      }),
    );
    await vi.waitFor(() =>
      expect(
        weather.said.filter((each) => each.type === "refresh"),
      ).toHaveLength(2),
    );
    live.refresh();
    await vi.waitFor(() =>
      expect(
        weather.said.filter((each) => each.type === "refresh"),
      ).toHaveLength(3),
    );
  });

  it("takes no one anywhere from a hidden page", async () => {
    const weather = await open(example, "Forecast");
    await show(undefined);
    weather.port.postMessage({ type: "open", page: "day", params: {} });
    weather.port.postMessage({ type: "back" });
    weather.port.postMessage({ type: "request", id: 1, op: "entities" });
    await vi.waitFor(() =>
      expect(weather.said).toContainEqual(
        expect.objectContaining({ type: "answer", id: 1 }),
      ),
    );
    expect(opened).toEqual([]);
    await show(main(example));
    weather.port.postMessage({ type: "open", page: "day", params: {} });
    await vi.waitFor(() => expect(opened).toEqual([`${example} day`]));
  });

  it("keeps three apps' frames, the one on screen included", async () => {
    const weather = await open(example, "Forecast");
    const moods = await open(second, "Moods");
    const light = await open(third, "Natural Light");
    expect(frames()).toEqual([weather.frame, moods.frame, light.frame]);
    await open(fourth, "Zigbee");
    expect(frames()).toHaveLength(3);
    expect(frames()).not.toContain(weather.frame);
    expect(frames().slice(0, 2)).toEqual([moods.frame, light.frame]);
  });

  it("drops a frame 5 minutes after it was left", async () => {
    await open(example, "Forecast");
    await show(undefined);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(keptForMs - 1_000);
    });
    expect(frames()).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(frames()).toEqual([]);
  });

  it("replaces an expired frame when the cleanup timer has yet to run", async () => {
    const { frame } = await open(example, "Forecast");
    await show(undefined);
    vi.setSystemTime(Date.now() + keptForMs);
    expect(frames()).toEqual([frame]);

    await show(main(example));
    expect(frames()).toHaveLength(1);
    expect(frameOf(example)).not.toBe(frame);
  });

  it("drops a frame left before it finished opening", async () => {
    await show(main(example));
    expect(frames()).toHaveLength(1);
    await show(undefined);
    expect(frames()).toEqual([]);
  });

  it("drops a frame when only its previous page finished opening", async () => {
    const { frame, port, said } = await open(example, "Forecast");
    await show({ ...main(example), page: "day", routeDepth: 2 });
    await vi.waitFor(() =>
      expect(said).toContainEqual({ type: "show", page: "day", params: {} }),
    );
    expect(frameOf(example)).toBe(frame);
    port.postMessage({ type: "ready", generation: 0 });
    port.postMessage({ type: "request", id: 1, op: "entities" });
    await vi.waitFor(() =>
      expect(said).toContainEqual(
        expect.objectContaining({ type: "answer", id: 1 }),
      ),
    );

    await show(undefined);
    expect(frames()).toEqual([]);
  });

  it("drops a kept frame when its app updates, and all of them for another address", async () => {
    await open(example, "Forecast");
    const moods = await open(second, "Moods");
    installed = installed.map((each) =>
      each.id === example ? { ...each, version: "0.4.0" } : each,
    );
    apps = installed.map(hosted);
    await show(main(second));
    expect(frames().map((each) => each.title)).toEqual(["Moods"]);
    await show(main(second), "https://b");
    expect(frames()).toHaveLength(1);
    expect(frames()[0]).not.toBe(moods.frame);
  });
});
