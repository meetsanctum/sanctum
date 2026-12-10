// @vitest-environment jsdom
import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { ClientInfo, WallDisplays } from "@meetsanctum/auth-protocol";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CoreError, coreJson } from "../src/core-fetch";
import { setCoreBaseUrl } from "../src/core-url";
import { lastSeenFact, listSeenText } from "../src/linked-devices-words";
import { platformName } from "../src/platforms";
import { ClientsSection } from "../src/settings-clients";
import { WithoutAppPage } from "../src/settings-without-app";

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

// Devices without the app: their row on Linked Devices, their page under
// it, and their side of Add a shared device.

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
  bigLightsSwitch: false,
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

describe("a device without the app's line and Details", () => {
  it("names it a web browser, and says when it was last seen", () => {
    expect(platformName("en", officeDisplay.platform)).toBe("Web browser");
    expect(listSeenText(clock, officeDisplay, now)).toBe("Seen today");
    expect(lastSeenFact(clock, officeDisplay, now)).toBe("25 minutes ago");
  });

  it("says such devices aren't allowed in place of when it was seen", () => {
    expect(listSeenText(clock, officeDisplay, now, true)).toBe("Not allowed");
    expect(lastSeenFact(clock, officeDisplay, now, true)).toBe(
      "Devices without the app aren't allowed",
    );
    // Other devices go on as they are.
    expect(listSeenText(clock, macbook, now, true)).toBe("Seen today");
    expect(lastSeenFact(clock, macbook, now, true)).toBe("Now");
  });
});

let root: Root | undefined;
let container: HTMLDivElement;
let displays: WallDisplays | "missing";
let clients: ClientInfo[];
let asked: unknown[];
let refusal: CoreError | null;
let clientsUnavailable: boolean;
let opened: number;

async function show(node: ReactNode) {
  container = document.createElement("div");
  document.body.append(container);
  const shown = createRoot(container);
  root = shown;
  await act(async () => shown.render(node));
}

async function hide() {
  const shown = root;
  if (!shown) return;
  root = undefined;
  await act(async () => shown.unmount());
  container.remove();
}

const switches = () => [
  ...container.querySelectorAll<HTMLButtonElement>("[role=switch]"),
];
const allow = () => switches()[0]!;
const assistant = () => switches()[1];
// What a switch says, under it.
const lineOf = (control: HTMLElement, role: "alert" | "status") =>
  control.closest(".flex-col")!.querySelector(`[role=${role}]`)?.textContent;
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === name,
  );
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const side = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("[role=radio]")].find(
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
  clientsUnavailable = false;
  opened = 0;
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
    switch (path) {
      case "/api/auth/clients":
        if (clientsUnavailable) throw new Error("Clients unavailable");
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
  await hide();
  setCoreBaseUrl(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const linkedDevices = () => (
  <ClientsSection onOpenWithoutApp={() => void opened++} />
);
const row = () =>
  [...container.querySelectorAll("button")].find((candidate) =>
    candidate.textContent?.startsWith("Devices without the app"),
  );

describe("their row on Linked Devices", () => {
  it("isn't there for a core without them", async () => {
    displays = "missing";
    await show(linkedDevices());
    expect(row()).toBeUndefined();
  });

  it("says whether they're allowed, and opens their page", async () => {
    await show(linkedDevices());
    expect(row()!.textContent).toBe("Devices without the appNot allowed");
    expect(container.textContent).toContain(
      "Use Sanctum in a web browser, on devices that can't run the app.",
    );
    await press(row()!);
    expect(opened).toBe(1);

    await hide();
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await show(linkedDevices());
    expect(row()!.textContent).toBe("Devices without the appAllowed");
  });

  it("names a device without the app a web browser in its row", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    clients = [macbook, officeDisplay];
    await show(linkedDevices());
    const device = container.querySelector<HTMLButtonElement>(
      "[aria-labelledby=settings-other-devices] li button",
    )!;
    expect(device.getAttribute("aria-label")).toBe(
      "Office Display, Web browser, Shared, Seen today: details",
    );
    await press(device);
    const facts = [...document.querySelectorAll("[role=dialog] dl > div")].map(
      (fact) => fact.textContent,
    );
    expect(facts).toContain("ConnectionNot encrypted");
    expect(facts).toContain("Address192.168.3.41");
  });
});

describe("their page", () => {
  it("allows them, says Sanctum restarts, then shows how to add one", async () => {
    await show(<WithoutAppPage />);
    expect(container.textContent).toContain("Allow devices without the app");
    expect(container.textContent).toContain(
      "Their connection isn't encrypted. Other devices on your home's network could see what they show.",
    );
    expect(container.textContent).not.toContain("Add a Device");
    expect(allow().getAttribute("aria-checked")).toBe("false");

    await press(allow());
    expect(asked).toEqual([{ on: true, homeAssistant: false }]);
    expect(allow().getAttribute("aria-checked")).toBe("true");
    expect(allow().disabled).toBe(true);
    expect(lineOf(allow(), "status")).toBe(
      "Sanctum is restarting to apply this. It takes a few seconds.",
    );

    // The core comes back with the port open.
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await wait(1_500);
    expect(allow().disabled).toBe(false);
    expect(lineOf(allow(), "status")).toBe("");
    const steps = [...container.querySelectorAll("ol > li")].map(
      (step) => step.textContent,
    );
    expect(steps).toEqual([
      "1On the device, open one of these addresses.In a web browserhttp://192.168.1.152:4140",
      "2The device shows a code.",
      "3Enter the code to add it.Enter a code",
    ]);
    expect(container.textContent).toContain(
      "Give Sanctum a fixed address in your router, so devices keep finding it.",
    );
  });

  it("opens Add a shared device on its Without the app side", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await show(<WithoutAppPage />);
    await press(button("Enter a code")!);
    expect(side("Without the app")!.getAttribute("aria-checked")).toBe("true");
    expect(dialog()!.textContent).toContain(
      "On the device, open one of these addresses. Enter the code it shows.",
    );
    expect(dialog()!.textContent).toContain("http://192.168.1.152:4140");
  });

  it("asks before stopping them while some are added, naming them", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    clients = [
      macbook,
      officeDisplay,
      { ...officeDisplay, id: "hall", name: "Hallway Display" },
    ];
    await show(<WithoutAppPage />);
    await press(allow());
    expect(asked).toEqual([]);
    expect(dialog()!.textContent).toContain(
      "Stop allowing devices without the app?",
    );
    expect(dialog()!.textContent).toContain(
      "Office Display and Hallway Display stop showing Sanctum until you allow these devices again.",
    );
    expect(dialog()!.textContent).not.toContain("This device");
    await press(button("Stop allowing")!);
    expect(asked).toEqual([{ on: false, homeAssistant: false }]);
  });

  it("says on such a device itself that it stops too", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    clients = [
      { ...macbook, current: false },
      { ...officeDisplay, current: true },
    ];
    await show(<WithoutAppPage />);
    await press(allow());
    // One device: the sentence agrees with it.
    expect(dialog()!.textContent).toContain(
      "Office Display stops showing Sanctum until you allow these devices again.",
    );
    expect(dialog()!.textContent).toContain(
      "This device stops showing Sanctum too.",
    );
  });

  it("stops them at once while none are added", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await show(<WithoutAppPage />);
    await press(allow());
    expect(dialog()).toBeNull();
    expect(asked).toEqual([{ on: false, homeAssistant: false }]);
  });

  it("waits for the client list before allowing devices to stop", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    clients = [macbook, officeDisplay];
    clientsUnavailable = true;
    await show(<WithoutAppPage />);
    expect(allow().disabled).toBe(true);
    await press(allow());
    expect(asked).toEqual([]);

    clientsUnavailable = false;
    await wait(5_000);
    expect(allow().disabled).toBe(false);
    await press(allow());
    expect(asked).toEqual([]);
    expect(dialog()!.textContent).toContain(
      "Office Display stops showing Sanctum until you allow these devices again.",
    );
  });

  it("shows completed reads even while a newer poll is pending", async () => {
    const read = vi.mocked(coreJson).getMockImplementation()!;
    vi.mocked(coreJson).mockImplementation(async (path, init) => {
      const result = await read(path, init);
      await new Promise((resolve) => setTimeout(resolve, 6_000));
      return result;
    });
    await show(<WithoutAppPage />);
    expect(switches()).toHaveLength(0);
    await wait(6_000);
    expect(allow().getAttribute("aria-checked")).toBe("false");
    expect(allow().disabled).toBe(false);
  });

  it("keeps a newer result when an older read finishes later", async () => {
    const read = vi.mocked(coreJson).getMockImplementation()!;
    vi.mocked(coreJson).mockImplementation(async (path, init) => {
      const result = await read(path, init);
      const delay = Date.now() === now.getTime() ? 12_000 : 1_000;
      await new Promise((resolve) => setTimeout(resolve, delay));
      return result;
    });
    await show(<WithoutAppPage />);
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await wait(6_000);
    expect(allow().getAttribute("aria-checked")).toBe("true");
    await wait(6_000);
    expect(allow().getAttribute("aria-checked")).toBe("true");
  });

  it("recognizes a restart when reads take longer than its polling interval", async () => {
    await show(<WithoutAppPage />);
    const read = vi.mocked(coreJson).getMockImplementation()!;
    vi.mocked(coreJson).mockImplementation(async (path, init) => {
      const result = await read(path, init);
      if (init?.method !== "PUT") {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
      return result;
    });
    await press(allow());
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await wait(3_500);
    expect(allow().disabled).toBe(false);
    expect(lineOf(allow(), "status")).toBe("");
    expect(container.textContent).toContain("Add a Device");
  });

  it("says when another app holds the port, and leaves the switch off", async () => {
    refusal = new CoreError(409, "port_taken");
    await show(<WithoutAppPage />);
    await press(allow());
    expect(allow().getAttribute("aria-checked")).toBe("false");
    expect(lineOf(allow(), "alert")).toBe(
      "Another app already uses the port these devices connect to. Stop it, then try again.",
    );
  });

  it("offers Connect as Home Assistant only while they're allowed", async () => {
    await show(<WithoutAppPage />);
    expect(switches()).toHaveLength(1);
    expect(container.textContent).not.toContain("Home Assistant");

    await hide();
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await show(<WithoutAppPage />);
    expect(switches()).toHaveLength(2);
    expect(container.textContent).toContain("Connect as Home Assistant");
    expect(container.textContent).toContain(
      "For displays that only connect to Home Assistant, such as Shelly's.",
    );
    expect(assistant()!.getAttribute("aria-checked")).toBe("false");
  });

  it("connects as Home Assistant, says so under its switch, then adds its address", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await show(<WithoutAppPage />);
    await press(assistant()!);
    expect(asked).toEqual([{ on: true, homeAssistant: true }]);
    expect(assistant()!.getAttribute("aria-checked")).toBe("true");
    expect(switches().every((control) => control.disabled)).toBe(true);
    expect(lineOf(assistant()!, "status")).toBe(
      "Sanctum is restarting to apply this. It takes a few seconds.",
    );
    expect(lineOf(allow(), "status")).toBe("");

    displays = { on: true, port: 4140, homeAssistantPort: 8123 };
    await wait(1_500);
    expect(switches().some((control) => control.disabled)).toBe(false);
    expect(container.querySelector("dl")!.textContent).toBe(
      "In a web browserhttp://192.168.1.152:4140Where it asks for Home Assistanthttp://192.168.1.152:8123",
    );
  });

  it("says under its own switch when another app holds Home Assistant's port", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    refusal = new CoreError(409, "home_assistant_port_taken");
    await show(<WithoutAppPage />);
    await press(assistant()!);
    expect(assistant()!.getAttribute("aria-checked")).toBe("false");
    expect(lineOf(assistant()!, "alert")).toBe(
      "Another app, such as Home Assistant, already uses port 8123. Stop it, then try again.",
    );
    expect(lineOf(allow(), "alert")).toBeUndefined();
  });

  it("stops Home Assistant with them", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: 8123 };
    await show(<WithoutAppPage />);
    await press(allow());
    expect(asked).toEqual([{ on: false, homeAssistant: false }]);
  });

  it("stops waiting and says so when the change never comes", async () => {
    await show(<WithoutAppPage />);
    await press(allow());
    await wait(60_000);
    expect(allow().getAttribute("aria-checked")).toBe("false");
    expect(allow().disabled).toBe(false);
    expect(lineOf(allow(), "alert")).toBe(
      "Couldn't allow devices without the app",
    );
  });
});

describe("Add a shared device's two sides", () => {
  async function add() {
    await show(linkedDevices());
    await press(button("Add a shared device")!);
  }

  it("opens on With the app, which says nothing of devices without it", async () => {
    await add();
    expect(side("With the app")!.getAttribute("aria-checked")).toBe("true");
    expect(dialog()!.textContent).toContain(
      "On the device, open the app, choose your home, then “Everyone at home”. Enter the code it shows.",
    );
  });

  it("has one side alone for a core without devices without the app", async () => {
    displays = "missing";
    await add();
    expect(side("Without the app")).toBeUndefined();
    expect(dialog()!.querySelector("[role=group], input")).not.toBeNull();
  });

  it("asks to allow them first, then gives the addresses and takes the code", async () => {
    await add();
    await press(side("Without the app")!);
    expect(dialog()!.textContent).toContain(
      "To add a device without the app, first allow these devices. They use Sanctum in a web browser.",
    );
    expect(dialog()!.textContent).toContain(
      "Their connection isn't encrypted.",
    );
    expect(dialog()!.querySelector("input")).toBeNull();

    await press(button("Allow")!);
    expect(asked).toEqual([{ on: true, homeAssistant: false }]);
    expect(button("Allow")!.disabled).toBe(true);
    expect(dialog()!.querySelector("[role=status]")!.textContent).toBe(
      "Sanctum is restarting to apply this. It takes a few seconds.",
    );

    displays = { on: true, port: 4140, homeAssistantPort: null };
    await wait(1_500);
    expect(dialog()!.textContent).toContain(
      "On the device, open one of these addresses. Enter the code it shows.",
    );
    expect(dialog()!.querySelector("dl")!.textContent).toBe(
      "In a web browserhttp://192.168.1.152:4140",
    );
    expect(dialog()!.querySelector("input")).not.toBeNull();
    expect(button("Find the device")).toBeDefined();
  });

  it("leads to their page for Home Assistant while Sanctum doesn't connect as it", async () => {
    displays = { on: true, port: 4140, homeAssistantPort: null };
    await add();
    await press(side("Without the app")!);
    expect(dialog()!.textContent).toContain(
      "A display that asks for Home Assistant needs Connect as Home Assistant.",
    );
    await press(button("Turn it on")!);
    expect(opened).toBe(1);
    expect(dialog()).toBeNull();
  });
});
