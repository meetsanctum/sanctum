// @vitest-environment jsdom
import type { AppInfo, Language } from "@meetsanctum/app-sdk";
import {
  createAppClient,
  createLiveFeed,
  frameBridge,
  LanguageProvider,
  type CoreBridge,
  type FromFrame,
  type ToFrame,
} from "@meetsanctum/ui-sdk";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HostedApp } from "../src/apps";
import { CoreError } from "../src/core-fetch";
import { AppFrame } from "../src/frames/app-frame";
import { forgetPageTicket } from "../src/frames/page-ticket";
import { followLanguage } from "../src/language";

// An app's page in its frame, as the shell shows it before and instead of
// the page: its name in the top bar, the loader after 0.4 s, and a notice
// when it doesn't open. The page never answers here.

const address = vi.hoisted(() => ({
  answer: (): Promise<unknown> => Promise.resolve(),
  pages: (): Promise<unknown> => Promise.resolve({ digest: "page" }),
  calls: 0,
  tickets: 0,
}));
vi.mock("../src/core-fetch", async () => ({
  CoreError: (
    await vi.importActual<typeof import("../src/core-fetch")>(
      "../src/core-fetch",
    )
  ).CoreError,
  currentCredential: () => ({ token: "client" }),
  coreJson: (path: string) => {
    if (path === "/api/pages/ticket") {
      address.tickets++;
      return address.answer();
    }
    address.calls++;
    return address.pages();
  },
}));

const info = (over: Partial<AppInfo> = {}): AppInfo => ({
  id: "sanctum.example",
  name: "Example",
  version: "0.3.0",
  icon: null,
  pages: ["main"],
  permissions: [],
  requests: [],
  state: "running",
  settings: null,
  provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
  ...over,
});

const hosted = (app: AppInfo): HostedApp => ({
  info: app,
  client: createAppClient(app, {
    json: vi.fn() as unknown as CoreBridge["json"],
    live: createLiveFeed(),
    ask: vi.fn(),
  }),
});

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  forgetPageTicket();
  address.calls = 0;
  address.tickets = 0;
  address.pages = () => Promise.resolve({ digest: "page" });
  address.answer = () =>
    Promise.resolve({
      ticket: `page_ticket${address.tickets}`,
      expiresAt: new Date(Date.now() + 8 * 24 * 60 * 60_000).toISOString(),
      kit: { version: "0.1.2", bridge: frameBridge, digest: "kit" },
    });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.effects;
  delete document.documentElement.dataset.motion;
});

async function show(
  options: {
    app?: AppInfo;
    isAway?: boolean;
    shown?: string;
    household?: ComponentProps<typeof AppFrame>["household"];
    language?: Language;
  } = {},
) {
  await act(async () => {
    root.render(
      <LanguageProvider language={options.language ?? "en"}>
        <AppFrame
          app={hosted(options.app ?? info())}
          page="main"
          params={{}}
          shown={options.shown ?? "1"}
          open={() => {}}
          back={() => {}}
          openSettings={() => {}}
          openDevice={() => {}}
          openHousehold={() => {}}
          addDevices={() => {}}
          mode="day"
          household={options.household}
          isAway={options.isAway ?? false}
        />
      </LanguageProvider>,
    );
  });
}

const after = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const text = () => container.textContent;
const frame = () => container.querySelector("iframe")!;

// The frame says hello as the kit would, and its end of the port.
function hello() {
  const target = frame().contentWindow!;
  const code = new URL(frame().src).hash.replace("#hello=", "");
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
  return port!;
}

async function sendFromFrame(port: MessagePort, message: FromFrame) {
  await act(async () => {
    const answered = new Promise<void>((resolve) => {
      const answer = (event: MessageEvent<ToFrame>) => {
        if (event.data.type !== "answer" || event.data.id !== 0) return;
        port.removeEventListener("message", answer);
        resolve();
      };
      port.addEventListener("message", answer);
    });
    port.postMessage(message);
    // The shell answers this after handling the preceding message.
    port.postMessage({ type: "request", id: 0, op: "unknown" });
    await answered;
  });
}

describe("an app's page in its frame", () => {
  it("sends the selected language on setup and when only the language changes", async () => {
    const app = info();
    await show({ app, language: "de" });
    const opened = frame();
    const port = hello();
    const said: ToFrame[] = [];
    port.onmessage = (event: MessageEvent<ToFrame>) => said.push(event.data);
    try {
      await vi.waitFor(() =>
        expect(said[0]).toMatchObject({
          type: "setup",
          context: { language: "de" },
        }),
      );
      await show({ app, language: "en" });
      expect(frame()).toBe(opened);
      await vi.waitFor(() =>
        expect(said).toContainEqual(
          expect.objectContaining({
            type: "context",
            context: expect.objectContaining({ language: "en" }),
          }),
        ),
      );
    } finally {
      port.close();
    }
  });

  it("sends the pseudo-language on setup when requested", async () => {
    const url = window.location.href;
    window.history.replaceState(null, "", "?language=pseudo");
    const stop = followLanguage(window, true);
    try {
      await show();
      const port = hello();
      const said: ToFrame[] = [];
      port.onmessage = (event: MessageEvent<ToFrame>) => said.push(event.data);
      try {
        await vi.waitFor(() =>
          expect(said[0]).toMatchObject({
            type: "setup",
            context: { language: "en", pseudo: true },
          }),
        );
      } finally {
        port.close();
      }
    } finally {
      stop();
      window.history.replaceState(null, "", url);
    }
  });

  it("sends the home's zone and hours, so the page writes times as the home does", async () => {
    await show({
      household: {
        temperatureUnit: "celsius",
        timeZone: "Europe/Zurich",
        hourCycle: "12h",
      },
    });
    const port = hello();
    const said: ToFrame[] = [];
    port.onmessage = (event: MessageEvent<ToFrame>) => said.push(event.data);
    try {
      await vi.waitFor(() =>
        expect(said[0]).toMatchObject({
          type: "setup",
          context: { timeZone: "Europe/Zurich", hourCycle: "12h" },
        }),
      );
    } finally {
      port.close();
    }
  });

  it("sends the shell's effects and motion settings on setup and on separate changes", async () => {
    document.documentElement.dataset.effects = "reduced";
    document.documentElement.dataset.motion = "reduced";
    await show();
    const port = hello();
    const said: ToFrame[] = [];
    port.onmessage = (event: MessageEvent<ToFrame>) => said.push(event.data);
    try {
      await vi.waitFor(() =>
        expect(said[0]).toMatchObject({
          type: "setup",
          context: { effects: "reduced", motion: "reduced" },
        }),
      );
      await act(async () => {
        delete document.documentElement.dataset.effects;
      });
      await vi.waitFor(() =>
        expect(said).toContainEqual({
          type: "context",
          context: {
            mode: "day",
            effects: "regular",
            motion: "reduced",
            temperatureUnit: null,
            timeZone: null,
            hourCycle: null,
            language: "en",
            pseudo: false,
          },
        }),
      );
      await act(async () => {
        delete document.documentElement.dataset.motion;
      });
      await vi.waitFor(() =>
        expect(said).toContainEqual({
          type: "context",
          context: {
            mode: "day",
            effects: "regular",
            motion: "regular",
            temperatureUnit: null,
            timeZone: null,
            hourCycle: null,
            language: "en",
            pseudo: false,
          },
        }),
      );
    } finally {
      port.close();
    }
  });

  it("shows the app's name, and the page's sections only after 0.4 s", async () => {
    await show();
    expect(container.querySelector("h1")?.textContent).toBe("Example");
    expect(frame().classList.contains("invisible")).toBe(true);
    expect(frame().getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame().getAttribute("allow")).toBe("");
    await after(399);
    expect(text()).not.toContain("Opening Example");
    expect(container.querySelector("[data-slot=skeleton]")).toBeNull();
    await after(1);
    expect(text()).toContain("Opening Example…");
    expect(container.querySelectorAll("[data-slot=skeleton]")).toHaveLength(4);
  });

  it("says it's taking longer than usual after 5 s, and goes once it's ready", async () => {
    await show();
    await after(4_999);
    const status = container.querySelector("[role=status]");
    expect(status?.textContent).toBe("Opening Example…");
    await after(1);
    expect(container.querySelector("[role=status]")).toBe(status);
    expect(status?.textContent).toBe(
      "Opening Example is taking longer than usual.",
    );
    const port = hello();
    try {
      port.postMessage({ type: "ready" });
      await vi.waitFor(() => expect(status?.isConnected).toBe(false));
      expect(container.querySelector("[data-slot=skeleton]")).toBeNull();
      expect(frame().classList.contains("invisible")).toBe(false);
      expect(frame().classList.contains("hidden")).toBe(false);
    } finally {
      port.close();
    }
  });

  it("keeps the loader past the deadline if the page has mounted and is painting", async () => {
    const openedAt = Date.now();
    await show();
    const port = hello();
    const messages: ToFrame[] = [];
    port.onmessage = (event: MessageEvent<ToFrame>) =>
      messages.push(event.data);
    try {
      await vi.waitFor(() => expect(messages[0]?.type).toBe("setup"));
      const setup = messages[0];
      if (setup?.type !== "setup" || setup.pageRevision === undefined) {
        throw new Error("Expected setup with a page revision");
      }
      await after(9_900 - (Date.now() - openedAt));
      expect(container.querySelector("[role=alert]")).toBeNull();
      await sendFromFrame(port, {
        type: "mounted",
        pageRevision: setup.pageRevision,
      });
      await after(100);
      expect(container.querySelector("[role=alert]")).toBeNull();
      expect(container.querySelector("[role=status]")?.textContent).toBe(
        "Opening Example is taking longer than usual.",
      );
      expect(frame().classList.contains("invisible")).toBe(true);
      await sendFromFrame(port, {
        type: "ready",
        pageRevision: setup.pageRevision,
      });
      expect(frame().classList.contains("invisible")).toBe(false);
      expect(container.querySelector("[role=status]")).toBeNull();
    } finally {
      port.close();
    }
  });

  it("waits for the new page if an earlier page reports ready while opening", async () => {
    await show();
    const port = hello();
    const messages: ToFrame[] = [];
    port.onmessage = (event: MessageEvent<ToFrame>) =>
      messages.push(event.data);
    try {
      await vi.waitFor(() => expect(messages[0]?.type).toBe("setup"));
      const setup = messages[0];
      if (setup?.type !== "setup") throw new Error("Expected setup");
      await show({ shown: "2" });
      await vi.waitFor(() =>
        expect(messages).toContainEqual(
          expect.objectContaining({ type: "show" }),
        ),
      );
      const next = messages.find((message) => message.type === "show")!;
      expect(next.pageRevision).not.toBe(setup.pageRevision);
      await sendFromFrame(port, {
        type: "ready",
        pageRevision: setup.pageRevision,
      });
      expect(frame().classList.contains("invisible")).toBe(true);
      await sendFromFrame(port, {
        type: "ready",
        pageRevision: next.pageRevision,
      });
      expect(frame().classList.contains("invisible")).toBe(false);
    } finally {
      port.close();
    }
  });

  it("says it didn't open when it doesn't answer in 10 s, and tries again", async () => {
    await show();
    await after(9_999);
    expect(text()).not.toContain("didn't open");
    await after(1);
    expect(container.querySelector("[role=alert]")?.textContent).toBe(
      "Example's page didn't openWhat Example adds to the home keeps working.Try again",
    );
    expect(address.calls).toBe(1);
    expect(frame().src).toContain("/pages/page_ticket1/");
    const tryAgain = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Try again",
    )!;
    await act(async () => tryAgain.click());
    expect(frame().src).toContain("/pages/page_ticket2/");
    expect(address.calls).toBe(2);
    expect(text()).not.toContain("didn't open");
    await after(4_999);
    expect(container.querySelector("[role=status]")?.textContent).toBe(
      "Opening Example…",
    );
    await after(1);
    expect(container.querySelector("[role=status]")?.textContent).toBe(
      "Opening Example is taking longer than usual.",
    );
  });

  it("opens a new frame with a full timeout when the app's version changes", async () => {
    await show();
    const previous = frame();
    await after(9_500);
    await show({ app: info({ version: "0.3.1" }) });
    expect(frame()).not.toBe(previous);
    expect(address.calls).toBe(2);
    await after(9_999);
    expect(text()).not.toContain("didn't open");
    await after(1);
    expect(text()).toContain("Example's page didn't open");
  });

  it("shows the page's title, and the app's name again when another page shows", async () => {
    await show();
    const port = hello();
    port.postMessage({
      type: "bar",
      title: "Forecast",
      actions: [],
      revision: 1,
    });
    await vi.waitFor(() =>
      expect(container.querySelector("h1")?.textContent).toBe("Forecast"),
    );
    await show({ shown: "2" });
    expect(container.querySelector("h1")?.textContent).toBe("Example");
    port.close();
  });

  it("gives a page that loads again a frame afresh, with a new code", async () => {
    await show();
    const first = frame();
    const code = new URL(first.src).hash;
    await act(async () => first.dispatchEvent(new Event("load")));
    expect(frame()).toBe(first);
    // Reloaded, or sent elsewhere, by its own code.
    await act(async () => first.dispatchEvent(new Event("load")));
    expect(address.calls).toBe(2);
    expect(frame()).not.toBe(first);
    expect(new URL(frame().src).hash).not.toBe(code);
  });

  it("names its address to the desktop app before it loads, and ends it after", async () => {
    const named: string[] = [];
    const ended: string[] = [];
    vi.stubGlobal("sanctumShell", {
      frames: {
        allow: async (url: string) => {
          named.push(url);
          // Not loaded yet: the frame waits for the app's answer.
          expect(
            container.querySelector("iframe")?.getAttribute("src"),
          ).toBeNull();
          return true;
        },
        end: async (url: string) => {
          ended.push(url);
        },
      },
    });
    await show();
    expect(named).toEqual([frame().src]);
    act(() => root.unmount());
    expect(ended).toEqual(named);
    root = createRoot(container);
  });

  it("doesn't load an address the desktop app refuses", async () => {
    vi.stubGlobal("sanctumShell", {
      frames: { allow: async () => false, end: async () => {} },
    });
    await show();
    expect(frame().getAttribute("src")).toBeNull();
    expect(text()).toContain("Example's page didn't open");
  });

  it("draws the page's actions in the top bar, and says which was pressed, at which revision", async () => {
    await show();
    const port = hello();
    const said: unknown[] = [];
    port.onmessage = (event) => said.push(event.data);
    port.postMessage({
      type: "bar",
      title: "Edit mood",
      actions: [
        { id: "cancel", label: "Cancel" },
        { id: "save", label: "Save", primary: true, disabled: true },
      ],
      revision: 3,
    });
    await vi.waitFor(() =>
      expect(container.querySelector("h1")?.textContent).toBe("Edit mood"),
    );
    const buttons = [...container.querySelectorAll("button")];
    const save = buttons.find((each) => each.textContent === "Save")!;
    expect(save.disabled).toBe(true);
    await act(async () =>
      buttons.find((each) => each.textContent === "Cancel")!.click(),
    );
    await vi.waitFor(() =>
      expect(said).toContainEqual({ type: "press", id: "cancel", revision: 3 }),
    );
    port.close();
  });

  it("removes the actions when their page stops working", async () => {
    await show();
    const port = hello();
    port.postMessage({
      type: "bar",
      title: "Edit mood",
      actions: [{ id: "save", label: "Save", primary: true }],
      revision: 1,
    });
    await vi.waitFor(() =>
      expect(container.querySelector("button")?.textContent).toBe("Save"),
    );
    port.postMessage({ type: "failed", reason: "stopped", message: "Broken" });
    await vi.waitFor(() => expect(text()).toContain("page stopped working"));
    expect(
      [...container.querySelectorAll("button")].map((each) => each.textContent),
    ).toEqual(["Try again"]);
    port.close();
  });

  it.each([1, frameBridge + 1])(
    "doesn't load a kit of bridge %i",
    async (bridge) => {
      address.answer = async () => ({
        ticket: "page_ticket1",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        kit: { version: "0.1.2", bridge, digest: "kit" },
      });
      await show();
      expect(container.querySelector("iframe[src]")).toBeNull();
      expect(text()).toContain(
        bridge < frameBridge
          ? "This page needs a newer Sanctum"
          : "To open this page, update this app",
      );
      expect(text()).not.toContain("Try again");
    },
  );

  it.each([
    [
      "sanctum",
      "This page needs a newer Sanctum",
      "Update Sanctum to open it.",
    ],
    [
      "pages",
      "This page needs an update of Example",
      "It was made for an older Sanctum.",
    ],
  ])(
    "says what pages that don't fit the home's kit need: %s",
    async (needs, title, line) => {
      address.pages = () =>
        Promise.reject(
          new CoreError(404, "not_found", { error: "not_found", needs }),
        );
      await show();
      expect(container.querySelector("iframe[src]")).toBeNull();
      expect(text()).toContain(title);
      expect(text()).toContain(line);
      expect(text()).toContain("What Example adds to the home keeps working.");
    },
  );

  it.each(["sanctum", "pages", "bridge"])(
    "reads the home's kit afresh when reopening after a %s mismatch, keeping its ticket",
    async (needs) => {
      const current = { version: "0.1.2", bridge: frameBridge, digest: "kit" };
      const old = { version: "0.1.0", bridge: frameBridge - 1, digest: "old" };
      address.pages =
        needs === "bridge"
          ? () => Promise.resolve({ digest: "page", kit: old })
          : () =>
              Promise.reject(
                new CoreError(404, "not_found", { error: "not_found", needs }),
              );
      await show();
      expect(container.querySelector("iframe[src]")).toBeNull();
      expect(text()).toContain("This page needs");

      // The home and app have updated while another page was open: the
      // ticket other frames hold stays, and the kit is the one served now.
      address.pages = () =>
        Promise.resolve({ digest: "updated", kit: current });
      await show({ shown: "2" });
      expect(frame().src).toContain("/pages/page_ticket1/");
      expect(frame().src).toContain("/updated/");
      expect(address.tickets).toBe(1);
      expect(text()).not.toContain("This page needs");
    },
  );

  it("opens afresh on a new build of the same version, as a saved change makes", async () => {
    await show({ app: info({ build: "0.3.0+aaaa" }) });
    const first = frame();
    await show({ app: info({ build: "0.3.0+bbbb" }) });
    expect(address.calls).toBe(2);
    expect(frame()).not.toBe(first);
  });

  it("says it didn't open when the core has no files for it", async () => {
    address.pages = () =>
      Promise.reject(new CoreError(404, "not_found", { error: "not_found" }));
    await show();
    expect(frame().getAttribute("src")).toBeNull();
    expect(container.querySelector("[role=alert]")?.textContent).toContain(
      "Example's page didn't open",
    );
  });

  it("uses the plain icon if the app's icon colour is unknown", async () => {
    const icon = {
      glyph: "cloud-sun",
      color: "unknown",
    } as unknown as AppInfo["icon"];
    await show({ app: info({ icon }) });
    await after(10_000);
    const iconTile = container.querySelector<HTMLSpanElement>(
      "[role=alert] [data-slot=empty-icon] > span",
    );
    expect(iconTile?.style.background).toBe("var(--graphite)");
  });

  it("waits while the home is away", async () => {
    await show({ isAway: true });
    await after(60_000);
    expect(text()).not.toContain("didn't open");
    await show({ isAway: false });
    await after(10_000);
    expect(text()).toContain("Example's page didn't open");
  });

  it("waits another 5 s before showing the slow message when the home returns", async () => {
    await show();
    await after(5_000);
    expect(container.querySelector("[role=status]")?.textContent).toBe(
      "Opening Example is taking longer than usual.",
    );

    await show({ isAway: true });
    await after(10_000);
    await show();
    expect(container.querySelector("[role=status]")?.textContent).toBe(
      "Opening Example…",
    );
    await after(4_999);
    expect(container.querySelector("[role=status]")?.textContent).toBe(
      "Opening Example…",
    );
    await after(1);
    expect(container.querySelector("[role=status]")?.textContent).toBe(
      "Opening Example is taking longer than usual.",
    );
  });

  it("leaves a paused app's notice to the shell", async () => {
    await show({ app: info({ state: "paused" }) });
    await after(60_000);
    expect(text()).not.toContain("didn't open");
  });
});
