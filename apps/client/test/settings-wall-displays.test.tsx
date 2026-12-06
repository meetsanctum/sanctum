// @vitest-environment jsdom
import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { ClientInfo, WallDisplays } from "@meetsanctum/auth-protocol";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CoreError, coreJson } from "../src/core-fetch";
import { setCoreBaseUrl } from "../src/core-url";
import { lastSeenFact, listSeenText } from "../src/linked-devices-words";
import { deviceKindName } from "../src/platforms";
import { ClientsSection } from "../src/settings-clients";

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const clock = homeClock({ timeZone: "UTC" });
const now = new Date("2026-10-28T12:00:00Z");

const macbook: ClientInfo = {
  id: "macbook",
  name: "Maya's MacBook",
  kind: "personal",
  platform: "macos",
  transport: "pinned",
  address: null,
  personId: null,
  createdAt: "2026-10-26T12:00:00Z",
  lastSeenAt: "2026-10-28T11:59:30Z",
  connectedSince: null,
  current: true,
  reduceEffects: false,
  reduceMotion: false,
};
const officeDisplay: ClientInfo = {
  ...macbook,
  id: "office-display",
  name: "Office Display",
  kind: "shared",
  platform: "web",
  transport: "display",
  address: "192.168.3.41",
  lastSeenAt: "2026-10-28T11:35:00Z",
  current: false,
};

describe("a wall display's line and Details", () => {
  it("says it's a wall display, and when it was last seen", () => {
    expect(deviceKindName("en", officeDisplay)).toBe("Wall display");
    expect(listSeenText(clock, officeDisplay, now)).toBe("Seen today");
    expect(lastSeenFact(clock, officeDisplay, now)).toBe("25 minutes ago");
  });

  it("says wall displays are off in place of when it was seen", () => {
    expect(listSeenText(clock, officeDisplay, now, true)).toBe("Displays off");
    expect(lastSeenFact(clock, officeDisplay, now, true)).toBe(
      "Wall displays are off",
    );
    // Other devices go on as they are.
    expect(listSeenText(clock, macbook, now, true)).toBe("Seen today");
    expect(lastSeenFact(clock, macbook, now, true)).toBe("Now");
  });
});

describe("the Wall Displays card", () => {
  let root: Root;
  let container: HTMLDivElement;
  let displays: WallDisplays | "missing";
  let clients: ClientInfo[];
  let asked: unknown[];
  let refusal: CoreError | null;

  async function show() {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(<ClientsSection />));
  }

  const card = () =>
    document.querySelector<HTMLElement>(
      "[aria-labelledby=settings-wall-displays]",
    );
  const switches = () => [
    ...card()!.querySelectorAll<HTMLButtonElement>("[role=switch]"),
  ];
  const toggle = () => switches()[0]!;
  const assistant = () => switches()[1];
  // What a switch says went wrong, under it.
  const alertOf = (control: HTMLElement) =>
    control.closest(".flex-col")!.querySelector("[role=alert]")?.textContent;
  const button = (name: string) =>
    [...document.querySelectorAll("button")].find(
      (candidate) => candidate.textContent === name,
    );

  async function press(element: HTMLElement) {
    await act(async () => element.click());
  }

  async function wait(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "setTimeout", "Date"] });
    vi.setSystemTime(now);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    setCoreBaseUrl("https://192.168.1.152:4100");
    displays = { on: false, port: null, homeAssistantPort: null };
    clients = [macbook];
    asked = [];
    refusal = null;
    vi.mocked(coreJson).mockReset();
    vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
      switch (path) {
        case "/api/auth/clients":
          return clients;
        case "/api/people":
          return [];
        case "/api/displays":
          if (init.method === "PUT") {
            asked.push(init.json);
            if (refusal) throw refusal;
            return { on: (init.json as { on: boolean }).on };
          }
          if (displays === "missing") throw new CoreError(404, "not_found");
          return displays;
        default:
          throw new Error(`Unexpected request: ${path}`);
      }
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    setCoreBaseUrl(null);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("isn't there for a core without wall displays", async () => {
    displays = "missing";
    await show();
    expect(card()).toBeNull();
  });

  it("turns them on, says Sanctum restarts, then shows the address to type", async () => {
    await show();
    expect(card()!.textContent).toContain("Let wall displays connect");
    expect(toggle().getAttribute("aria-checked")).toBe("false");

    await press(toggle());
    expect(asked).toEqual([{ on: true, homeAssistant: false }]);
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(toggle().disabled).toBe(true);
    expect(card()!.querySelector("[role=status]")!.textContent).toBe(
      "Sanctum is restarting to apply this. It takes a few seconds.",
    );

    // The core comes back with the port open.
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await wait(1_500);
    expect(toggle().disabled).toBe(false);
    expect(card()!.querySelector("[role=status]")!.textContent).toBe("");
    expect(card()!.textContent).toContain("http://192.168.1.152:4140");
  });

  it("asks before turning them off while displays are paired, naming them", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    clients = [
      macbook,
      officeDisplay,
      { ...officeDisplay, id: "hall", name: "Hallway Display" },
    ];
    await show();
    await press(toggle());
    expect(asked).toEqual([]);
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.textContent).toContain("Turn off wall displays?");
    expect(dialog.textContent).toContain(
      "Office Display and Hallway Display stop showing Sanctum until you turn this on again.",
    );
    expect(dialog.textContent).not.toContain("This display");
    await press(button("Turn off")!);
    expect(asked).toEqual([{ on: false, homeAssistant: false }]);
  });

  it("says on a wall display itself that it stops too", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    clients = [
      { ...macbook, current: false },
      { ...officeDisplay, current: true },
    ];
    await show();
    await press(toggle());
    const dialog = document.querySelector("[role=dialog]")!;
    // One display: the sentence agrees with it.
    expect(dialog.textContent).toContain(
      "Office Display stops showing Sanctum until you turn this on again.",
    );
    expect(dialog.textContent).toContain(
      "This display stops showing Sanctum too.",
    );
  });

  it("turns them off at once while none are paired", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await show();
    await press(toggle());
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(asked).toEqual([{ on: false, homeAssistant: false }]);
  });

  it("says when another app holds the port, and leaves the switch off", async () => {
    refusal = new CoreError(409, "port_taken");
    await show();
    await press(toggle());
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(card()!.querySelector("[role=alert]")!.textContent).toBe(
      "Another app already uses the port wall displays connect to. Stop it, then try again.",
    );
  });

  it("offers Home Assistant compatibility only while displays are on", async () => {
    await show();
    expect(switches()).toHaveLength(1);
    expect(card()!.textContent).not.toContain("Home Assistant");

    await act(async () => root.unmount());
    container.remove();
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await show();
    expect(switches()).toHaveLength(2);
    expect(card()!.textContent).toContain("Home Assistant compatibility");
    expect(card()!.textContent).toContain(
      "For displays that only connect to Home Assistant, such as Shelly's.",
    );
    expect(assistant()!.getAttribute("aria-checked")).toBe("false");
  });

  it("turns compatibility on, says Sanctum restarts, then shows the second address", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await show();
    await press(assistant()!);
    expect(asked).toEqual([{ on: true, homeAssistant: true }]);
    expect(assistant()!.getAttribute("aria-checked")).toBe("true");
    expect(switches().every((control) => control.disabled)).toBe(true);
    // The addresses go while it restarts.
    expect(card()!.textContent).not.toContain("http://192.168.1.152:4140");
    expect(card()!.querySelector("[role=status]")!.textContent).toBe(
      "Sanctum is restarting to apply this. It takes a few seconds.",
    );

    displays = { on: true, port: 4140, homeAssistantPort: 8123 };
    await wait(1_500);
    expect(switches().some((control) => control.disabled)).toBe(false);
    expect(card()!.textContent).toContain("http://192.168.1.152:4140");
    expect(card()!.textContent).toContain("http://192.168.1.152:8123");
    expect(card()!.textContent).toContain(
      "Enter it where the display asks for Home Assistant.",
    );
  });

  it("says under its own switch when another app holds Home Assistant's port", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    refusal = new CoreError(409, "home_assistant_port_taken");
    await show();
    await press(assistant()!);
    expect(assistant()!.getAttribute("aria-checked")).toBe("false");
    expect(alertOf(assistant()!)).toBe(
      "Another app, such as Home Assistant, already uses port 8123. Stop it, then try again.",
    );
    expect(alertOf(toggle())).toBeUndefined();
  });

  it("turns compatibility off with displays", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: 8123 };
    await show();
    await press(toggle());
    expect(asked).toEqual([{ on: false, homeAssistant: false }]);
  });

  it("stops waiting and says so when the change never comes", async () => {
    await show();
    await press(toggle());
    await wait(60_000);
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(toggle().disabled).toBe(false);
    expect(card()!.querySelector("[role=alert]")!.textContent).toBe(
      "Couldn't let wall displays connect",
    );
  });

  it("says in a display's Details that it connects without encryption, and from where", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    clients = [macbook, officeDisplay];
    await show();
    const row = document.querySelector<HTMLButtonElement>(
      "[aria-labelledby=settings-other-devices] li button",
    )!;
    expect(row.getAttribute("aria-label")).toBe(
      "Office Display, Wall display, Shared, Seen today: details",
    );
    await press(row);
    const facts = [...document.querySelectorAll("[role=dialog] dl > div")].map(
      (fact) => fact.textContent,
    );
    expect(facts).toContain("ConnectionNot encrypted");
    expect(facts).toContain("Address192.168.3.41");
    expect(facts).toContain("Last seen25 minutes ago");
  });
});
