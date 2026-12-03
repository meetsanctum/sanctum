// @vitest-environment jsdom
import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { AiCanUse, AppInfo } from "@meetsanctum/app-sdk";
import type {
  AgentInfo,
  AgentSetupStarted,
  AgentSetupStatus,
} from "@meetsanctum/auth-protocol";
import { createLiveFeed, HomeTimeZoneProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AgentsPage } from "../src/agents/agents-page";
import { promptText } from "../src/agents/add-agent";
import { AppCanUseSection } from "../src/agents/app-section";
import { CanUsePage } from "../src/agents/can-use-page";
import {
  agentDetail,
  missingWords,
  turnOnWords,
} from "../src/agents/sentences";
import { CoreError, coreJson } from "../src/core-fetch";
import { assistant, canUseWith, example } from "./settings-agents-fixtures";
import { problemLines } from "./problem-lines";

// The device's own zone, which the expectations here are worked out in.
const clock = homeClock();

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const now = new Date("2026-11-22T12:00:00Z");
// Dates and times as the home clock writes them, as the page has them.
const day = (at: string) => clock.dayText(new Date(at));
const time = (at: string) => clock.timeText(new Date(at));
const codex: AgentInfo = {
  id: "codex",
  name: "Codex on the office Mac",
  platform: "macos",
  addedBy: { kind: "person", id: "maya", name: "Maya" },
  createdAt: "2026-11-20T09:15:00Z",
  lastSeenAt: "2026-11-22T11:59:30Z",
};
const kitchen: AgentInfo = {
  ...codex,
  id: "kitchen",
  name: "Claude Code",
  addedBy: { kind: "client", id: "tablet", name: "Kitchen tablet" },
  lastSeenAt: "2026-11-22T11:35:00Z",
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((accept, refuse) => {
    resolve = accept;
    reject = refuse;
  });
  return { promise, resolve, reject };
}

let container: HTMLDivElement;
let root: Root;
let agents: AgentInfo[];
let canUse: AiCanUse;
let posted: [string, unknown][];
let setupStatus: AgentSetupStatus;
let refuseSetup: CoreError | undefined;
let setupStart: Promise<AgentSetupStarted> | undefined;
let agentsRead: Promise<AgentInfo[]> | undefined;
let permissionsRead: Promise<AiCanUse> | undefined;
const live = createLiveFeed();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  agents = [codex, kitchen];
  canUse = canUseWith();
  posted = [];
  setupStatus = { status: "waiting", name: "Codex", expiresAt: "" };
  refuseSetup = undefined;
  setupStart = undefined;
  agentsRead = undefined;
  permissionsRead = undefined;
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
    if (init.method === "POST") posted.push([path, init.json]);
    switch (path) {
      case "/api/auth/agents":
        return (agentsRead ?? agents) as never;
      case "/api/agents/can-use":
        return (permissionsRead ?? canUse) as never;
      case "/api/agents/can-use/area": {
        const { id, on } = init.json as { id: string; on: boolean };
        canUse = canUseWith({ [id]: on });
        return canUse as never;
      }
      case "/api/agents/can-use/offer": {
        const { id, on } = init.json as { id: string; on: boolean };
        canUse = canUseWith({ [id]: on });
        return canUse as never;
      }
      case "/api/auth/agents/setup":
        if (refuseSetup) throw refuseSetup;
        if (setupStart) return setupStart as never;
        return {
          setupId: `setup-${posted.length}`,
          code: "sanctum:abc",
          expiresAt: "2026-11-22T12:10:00Z",
        } as never;
      case "/api/auth/agents/setup/setup-1":
      case "/api/auth/agents/setup/setup-2":
        return setupStatus as never;
      case "/api/auth/clients/rename":
      case "/api/auth/clients/revoke":
        return undefined as never;
      default:
        throw new Error(`Unexpected request: ${path}`);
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

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === name,
  )!;
const switchFor = (name: string) =>
  document.querySelector<HTMLButtonElement>(
    `[role=switch][aria-label="${name}"]`,
  )!;
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("the words for AI agents", () => {
  it("says who added an agent, when, and when it was last seen", () => {
    const added = day(codex.createdAt);
    expect(agentDetail("en", clock, codex, [codex], now)).toBe(
      `Added by Maya on ${added} · Seen just now`,
    );
    expect(agentDetail("en", clock, kitchen, [kitchen], now)).toBe(
      `Added from Kitchen tablet on ${added} · Seen 25 minutes ago`,
    );
    expect(
      agentDetail(
        "en",
        clock,
        { ...codex, addedBy: { ...codex.addedBy, name: null } },
        [],
        now,
      ),
    ).toBe(`Added on ${added} · Seen just now`);
  });

  it("tells two agents of the same name apart by when each was added", () => {
    const again = { ...codex, id: "again", createdAt: "2026-11-22T11:40:00Z" };
    expect(agentDetail("en", clock, codex, [codex, again], now)).toBe(
      `Added by Maya on ${day(codex.createdAt)} at ${time(codex.createdAt)} · Seen just now`,
    );
  });

  it("shows the seconds for agents added with the same name in the same minute", () => {
    const again = { ...codex, id: "again", createdAt: "2026-11-20T09:15:20Z" };
    expect(agentDetail("en", clock, codex, [codex, again], now)).not.toEqual(
      agentDetail("en", clock, again, [codex, again], now),
    );
  });

  it("says what an item needs that's off", () => {
    const [, create] = canUseWith().offers;
    expect(missingWords("en", create!, canUseWith().offers)).toEqual({
      text: "Needs Control your switches, which is off for AI agents",
      area: true,
    });
    const off = canUseWith({ "example.scene": false }).offers;
    expect(
      missingWords(
        "en",
        { ...create!, missing: ["example.scene", "devices.control:switch"] },
        off,
      ),
    ).toEqual({
      text: "Needs Scenes in each room and Control your switches, which are off for AI agents",
      area: true,
    });
    expect(
      missingWords(
        "en",
        { ...create!, missing: ["example.scene"] },
        canUseWith().offers,
      )?.area,
    ).toBe(false);
  });

  it("says when an item needs an unavailable offer that is switched on", () => {
    const [, create] = canUseWith().offers;
    expect(
      missingWords(
        "en",
        { ...create!, missing: ["example.scene"] },
        canUseWith().offers,
      ),
    ).toEqual({
      text: "Needs Scenes in each room, which is unavailable to AI agents",
      area: false,
    });
  });

  it("asks before letting AI agents read what tells who's home", () => {
    expect(turnOnWords("en", "devices.read:motion")).toEqual({
      title: "Let AI agents know when there's motion?",
      description:
        "Motion can show when someone is home. AI agents may share what they read with the company that runs them.",
    });
  });

  it("puts the pinned connector's command in the prompt", () => {
    expect(promptText("en", "sanctum:abc")).toBe(
      "Connect to my Sanctum home. Run `npx -y @meetsanctum/mcp@0.1.1 connect sanctum:abc` and do what it says.",
    );
  });
});

describe("Settings → AI agents", () => {
  let openedCanUse: number;
  let openedApps: string[];

  async function show(apps: AppInfo[] = [example], adding = false) {
    openedCanUse = 0;
    openedApps = [];
    await act(async () =>
      root.render(
        <HomeTimeZoneProvider
          timeZone={adding ? "Europe/Zurich" : undefined}
          hourCycle={adding ? "12h" : undefined}
        >
          <AgentsPage
            apps={apps}
            live={live}
            onOpenCanUse={() => openedCanUse++}
            onOpenApp={(id) => openedApps.push(id)}
            page={null}
          />
        </HomeTimeZoneProvider>,
      ),
    );
  }

  async function menu(name: string, action: string) {
    const trigger = document.querySelector<HTMLButtonElement>(
      `button[aria-label="${name}: more"]`,
    )!;
    await act(async () =>
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      ),
    );
    const item = [
      ...document.querySelectorAll<HTMLElement>("[role=menuitem]"),
    ].find((candidate) => candidate.textContent === action)!;
    await act(async () => item.click());
  }

  it("says what an agent is before there is one", async () => {
    agents = [];
    await show();
    expect(container.textContent).toContain(
      "Let an AI program on a computer at home",
    );
  });

  it("lists each agent with who added it, and how much AI agents can use", async () => {
    await show();
    expect(container.textContent).toContain("Codex on the office Mac");
    expect(container.textContent).toContain(
      `Added by Maya on ${day(codex.createdAt)}`,
    );
    expect(container.textContent).toContain("Added from Kitchen tablet");
    expect(button("What AI Agents Can Use2 of 4 on")).toBeTruthy();

    await act(async () => button("What AI Agents Can Use2 of 4 on").click());
    expect(openedCanUse).toBe(1);
  });

  it("lists an app acting as the AI assistant, opening its page", async () => {
    await show([example, assistant]);

    const row = button("AssistantSanctum app")!;
    expect(row).toBeTruthy();
    expect(row.closest("li")).not.toBeNull();
    expect(
      row.closest("li")!.querySelector('[aria-haspopup="menu"]'),
    ).toBeNull();
    expect(container.textContent).not.toContain("ExampleSanctum app");
    await act(async () => row.click());
    expect(openedApps).toEqual([assistant.id]);
  });

  it("keeps a paused assistant app in its place, saying so", async () => {
    agents = [];
    await show([
      { ...assistant, permissions: [], state: "paused" },
      {
        ...assistant,
        id: "sanctum.example-other",
        name: "Other",
        state: "paused",
        permissions: [],
        requests: [
          { ...assistant.requests[0]!, needed: false },
          {
            id: "places.read",
            reason: "To find your rooms.",
            needed: true,
            asked: null,
            startsOn: false,
          },
        ],
      },
    ]);

    expect(button("Assistant (paused)Sanctum app")).toBeTruthy();
    expect(container.textContent).not.toContain("Other");
  });

  it.each([
    ["off", "off"],
    ["failed", "not running"],
    ["stopped", "not running"],
  ] as const)(
    "keeps a granted assistant in the list when %s",
    async (state, label) => {
      agents = [];
      await show([{ ...assistant, state }]);

      const row = button(`Assistant (${label})Sanctum app`);
      expect(row).toBeTruthy();
      expect(row.querySelector(".grayscale")).not.toBeNull();
    },
  );

  it("removes an agent and ignores a late poll from before the removal", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await show();
    const poll = deferred<AgentInfo[]>();
    agentsRead = poll.promise;
    await wait(5_000);
    await menu("Codex on the office Mac", "Remove");
    expect(dialog()!.textContent).toContain(
      "a command it already sent may still finish",
    );

    agents = [kitchen];
    agentsRead = undefined;
    await act(async () => button("Remove").click());
    await act(async () => poll.resolve([codex, kitchen]));
    expect(posted).toEqual([["/api/auth/clients/revoke", { id: "codex" }]]);
    expect(container.textContent).not.toContain(codex.name);
  });

  it("says which agent wasn't renamed", async () => {
    await show();
    await menu("Claude Code", "Rename");
    await type(dialog()!.querySelector("input")!, "Claude Code in the kitchen");
    vi.mocked(coreJson).mockRejectedValueOnce(new Error("Connection lost"));
    await act(async () => button("Save").click());
    expect(problemLines(dialog()!.querySelector("[role=alert]"))).toEqual([
      "Claude Code wasn't renamed",
      "Sanctum didn't answer. Check that it's on, then try again.",
    ]);
  });

  it("renames an agent", async () => {
    await show();
    await menu("Claude Code", "Rename");
    await type(dialog()!.querySelector("input")!, "Claude Code in the kitchen");
    await act(async () => button("Save").click());
    expect(posted).toEqual([
      [
        "/api/auth/clients/rename",
        { id: "kitchen", name: "Claude Code in the kitchen" },
      ],
    ]);
  });

  describe("adding an agent", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    });

    async function add(name: string) {
      await show(undefined, true);
      await act(async () => button("Add an agent").click());
      await type(dialog()!.querySelector("input")!, name);
    }

    it("names what AI agents can use, on and off, before anything is made", async () => {
      await add("Codex");
      const text = dialog()!.textContent!;
      expect(text).toContain("What AI agents can useOn");
      expect(text).toContain(
        "Change any of these in Settings, under What AI Agents Can Use.",
      );
      expect(
        dialog()!.querySelector('[role="region"]')?.getAttribute("aria-label"),
      ).toBe("What AI agents can use");
      expect(text).toContain(
        "OnSee your roomsControl your lightsSee your switches",
      );
      expect(text).toContain("ExampleRun a sceneScenes in each room");
      expect(text).toContain(
        "Off until you switch them onKnow when there's motionSee who lives here",
      );
      expect(text).toContain("ExampleCreate a scene");
      expect(posted).toEqual([]);
    });

    it("requires the permission list to load when the sheet opens", async () => {
      await show();
      const read = deferred<AiCanUse>();
      permissionsRead = read.promise;
      await act(async () => button("Add an agent").click());
      await type(dialog()!.querySelector("input")!, "Codex");
      expect(button("Continue").disabled).toBe(true);
      await act(async () => read.reject(new Error("Connection lost")));
      expect(problemLines(dialog()!.querySelector("[role=alert]"))).toEqual([
        "What AI agents can use didn't load",
        "Close this and open it again.",
      ]);
      expect(button("Continue").disabled).toBe(true);
      expect(posted).toEqual([]);

      await act(async () => button("Cancel").click());
      permissionsRead = undefined;
      canUse = canUseWith({ "devices.control:light": false });
      await act(async () => button("Add an agent").click());
      await type(dialog()!.querySelector("input")!, "Codex");
      expect(dialog()!.textContent).toContain(
        "Off until you switch them onControl your lights",
      );
      expect(button("Continue").disabled).toBe(false);
    });

    it("shows an unmet prerequisite for an offer that is switched on", async () => {
      canUse = canUseWith({ "example.create": true });
      await add("Codex");
      expect(dialog()!.textContent).toContain(
        "Create a sceneNeeds Control your switches, which is off for AI agents.",
      );
    });

    it("keeps a late setup response from replacing a reopened sheet", async () => {
      await add("First");
      const oldStart = deferred<AgentSetupStarted>();
      setupStart = oldStart.promise;
      await act(async () => button("Continue").click());
      await act(async () => button("Cancel").click());
      await act(async () => button("Add an agent").click());
      await type(dialog()!.querySelector("input")!, "Second");

      await act(async () =>
        oldStart.resolve({
          setupId: "setup-1",
          code: "sanctum:old",
          expiresAt: "",
        }),
      );
      expect(dialog()!.querySelector("input")!.value).toBe("Second");
      expect(dialog()!.textContent).not.toContain("sanctum:old");
      setupStart = undefined;
      await act(async () => button("Continue").click());
      expect(dialog()!.textContent).toContain("Connect Second");
    });

    it("shows the prompt, waits, then names the agent once it has connected", async () => {
      await add("Codex");
      await act(async () => button("Continue").click());

      expect(posted).toEqual([["/api/auth/agents/setup", { name: "Codex" }]]);
      expect(dialog()!.textContent).toContain(promptText("en", "sanctum:abc"));
      expect(dialog()!.textContent).toContain("Waiting for Codex to connect");
      expect(button("Copy prompt")).toBeTruthy();

      await wait(1_500);
      expect(dialog()!.textContent).toContain("Waiting for Codex to connect");

      setupStatus = {
        status: "connected",
        agent: { id: "new", name: "Codex" },
        address: "192.168.7.24",
        connectedAt: "2026-11-22T12:01:00Z",
      };
      await wait(1_500);
      expect(dialog()!.textContent).toContain("Codex is connected");
      expect(dialog()!.textContent).toContain(
        "It connected from 192.168.7.24 at 1:01 PM.",
      );
      expect(button("Done")).toBeTruthy();
    });

    it("shows the command to run by hand", async () => {
      await add("Codex");
      await act(async () => button("Continue").click());
      await act(async () => button("Set it up by hand").click());

      expect(dialog()!.textContent).toContain(
        "npx -y @meetsanctum/mcp@0.1.1 connect sanctum:abc",
      );
      expect(dialog()!.textContent).not.toContain("Connect to my");
      await act(async () => button("Back").click());
      expect(dialog()!.textContent).toContain("Connect to my Sanctum home");
    });

    it("keeps a late clipboard result from changing the other view", async () => {
      await add("Codex");
      await act(async () => button("Continue").click());
      const copy = deferred<void>();
      const writeText = vi.fn(() => copy.promise);
      vi.stubGlobal("navigator", {
        userAgent: navigator.userAgent,
        clipboard: { writeText },
      });
      await act(async () => button("Copy prompt").click());
      expect(writeText).toHaveBeenCalledWith(promptText("en", "sanctum:abc"));
      await act(async () => button("Set it up by hand").click());
      await act(async () => copy.resolve());
      expect(button("Copy command")).toBeTruthy();
    });

    it("makes a new prompt once one has run out", async () => {
      await add("Codex");
      await act(async () => button("Continue").click());
      setupStatus = { status: "expired", name: "Codex" };
      await wait(1_500);

      expect(dialog()!.textContent).toContain("The prompt has run out");
      expect(dialog()!.textContent).toContain(
        "Codex didn't connect within 10 minutes",
      );
      setupStatus = { status: "waiting", name: "Codex", expiresAt: "" };
      await act(async () => button("Make a new prompt").click());

      expect(posted).toEqual([
        ["/api/auth/agents/setup", { name: "Codex" }],
        ["/api/auth/agents/setup", { name: "Codex" }],
      ]);
      expect(dialog()!.textContent).toContain("Waiting for Codex to connect");
    });

    it("reports a busy setup for the submitted name", async () => {
      refuseSetup = new CoreError(409, "busy");
      await add("Codex");
      await act(async () => button("Continue").click());
      await type(dialog()!.querySelector("input")!, "Office agent");
      expect(problemLines(dialog()!.querySelector("[role=alert]"))).toEqual([
        "Couldn't add Codex",
        "Several agents are being added already. Wait a few minutes, then try again.",
      ]);
    });
  });
});

describe("What AI agents can use", () => {
  let openedApp: string[];

  async function show() {
    openedApp = [];
    await act(async () =>
      root.render(
        <CanUsePage
          apps={[example]}
          live={live}
          onOpenApp={(id) => openedApp.push(id)}
          onDone={() => undefined}
        />,
      ),
    );
  }

  it("lists the core's areas, with seeing the rooms always on", async () => {
    await show();
    const home = document.querySelector(
      '[aria-labelledby="settings-ai-home"]',
    )!;
    expect(home.textContent).toContain("See your roomsAI agents need them");
    expect(home.textContent).toContain("Always on");
    expect(switchFor("See your rooms")).toBeNull();
    expect(switchFor("Control your lights").getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(
      document.querySelector('[aria-labelledby="settings-ai-whos-home"]')!
        .textContent,
    ).toContain("Know when there's motion");
  });

  it("switches an area at once", async () => {
    await show();
    await act(async () => switchFor("Control your lights").click());
    expect(posted).toEqual([
      ["/api/agents/can-use/area", { id: "devices.control:light", on: false }],
    ]);
    expect(switchFor("Control your lights").getAttribute("aria-checked")).toBe(
      "false",
    );
  });

  it("loads the permissions when Try again is pressed", async () => {
    vi.mocked(coreJson).mockRejectedValueOnce(new Error("Disconnected"));
    await show();
    expect(problemLines(container.querySelector("[role=alert]"))[0]).toBe(
      "What AI agents can use didn't load",
    );
    expect(switchFor("Control your lights")).toBeNull();
    await act(async () => button("Try again").click());
    expect(switchFor("Control your lights")).not.toBeNull();
    expect(container.querySelector("[role=alert]")).toBeNull();
  });

  it("says in its card when a switch didn't change", async () => {
    await show();
    vi.mocked(coreJson).mockRejectedValueOnce(new CoreError(403, "forbidden"));
    await act(async () => switchFor("Control your lights").click());

    const home = document.querySelector(
      '[aria-labelledby="settings-ai-home"]',
    )!;
    expect(problemLines(home.querySelector("[role=alert]"))).toEqual([
      "“Control your lights” wasn't turned off",
      "Sanctum ran into a problem. Try again in a moment.",
    ]);
  });

  it("clears an unconfirmed change when the saved area is read", async () => {
    await show();
    const read = deferred<AiCanUse>();
    permissionsRead = read.promise;
    vi.mocked(coreJson).mockRejectedValueOnce(new Error("Disconnected"));
    const lights = switchFor("Control your lights");
    await act(async () => lights.click());
    expect(problemLines(container.querySelector("[role=alert]"))[0]).toBe(
      "Couldn't confirm that “Control your lights” was turned off",
    );
    expect(lights.getAttribute("aria-checked")).toBe("true");
    await act(async () =>
      read.resolve(canUseWith({ "devices.control:light": false })),
    );
    expect(lights.getAttribute("aria-checked")).toBe("false");
    expect(container.querySelector("[role=alert]")).toBeNull();
  });

  it("says what AI agents can see about smart speakers", async () => {
    canUse.areas.push({ id: "devices.read:audio", on: false, always: false });
    await show();
    const detailId = switchFor("See your smart speakers").getAttribute(
      "aria-describedby",
    );
    expect(document.getElementById(detailId!)?.textContent).toBe(
      "Whether their microphones are muted and when they last heard their wake word",
    );
  });

  it("refreshes shared permissions and rejects a read older than a local change", async () => {
    await show();
    canUse = canUseWith({ "people.read": true });
    await act(async () => live.refresh());
    expect(switchFor("See who lives here").getAttribute("aria-checked")).toBe(
      "true",
    );

    const read = deferred<AiCanUse>();
    permissionsRead = read.promise;
    await act(async () => live.refresh());
    await act(async () => switchFor("Control your lights").click());
    await act(async () => read.resolve(canUseWith()));
    expect(switchFor("Control your lights").getAttribute("aria-checked")).toBe(
      "false",
    );
  });

  it("asks before an area that tells who's home turns on", async () => {
    await show();
    const motion = switchFor("Know when there's motion");
    await act(async () => motion.click());
    expect(posted).toEqual([]);
    expect(dialog()!.textContent).toContain(
      "Let AI agents know when there's motion?",
    );

    await act(async () => button("Turn on").click());
    expect(posted).toEqual([
      ["/api/agents/can-use/area", { id: "devices.read:motion", on: true }],
    ]);
    expect(document.activeElement).toBe(motion);
  });

  it("returns focus to the switch when the privacy confirmation is cancelled", async () => {
    await show();
    const motion = switchFor("Know when there's motion");
    await act(async () => motion.click());
    await act(async () => button("Cancel").click());
    expect(document.activeElement).toBe(motion);
    expect(posted).toEqual([]);
  });

  it("leads to each app that offers something, with how much is on", async () => {
    await show();
    await act(async () => button("Example2 of 3 on").click());
    expect(openedApp).toEqual([example.id]);
  });
});

describe("an app's part of what AI agents can use", () => {
  let openedCanUse: number;

  async function show() {
    openedCanUse = 0;
    await act(async () =>
      root.render(
        <AppCanUseSection
          app={example}
          apps={[example]}
          live={live}
          onOpenCanUse={() => openedCanUse++}
        />,
      ),
    );
  }

  it("shows only once the home has an AI agent", async () => {
    agents = [];
    await show();
    expect(container.textContent).toBe("");
    agents = [codex];
    await act(async () => live.refresh());
    expect(container.textContent).toContain("What AI Agents Can Use");
  });

  it("has what AI agents can do, then what they can know", async () => {
    await show();
    const text = container.textContent!;
    expect(text).toMatch(/^What AI Agents Can Use.*Actions.*Run a scene/);
    expect(text).toMatch(/Information.*Scenes in each room/);
    expect(text).not.toContain("Written for an AI agent");
    expect(text).toContain(
      "AI agents are told what's switched off here, so they can say so.",
    );
  });

  it("says what an item needs, and where to change it", async () => {
    await show();
    expect(container.textContent).toContain(
      "Needs Control your switches, which is off for AI agents.",
    );
    await act(async () => button("Change it in Settings").click());
    expect(openedCanUse).toBe(1);
  });

  it("switches an item at once", async () => {
    await show();
    await act(async () => switchFor("Run a scene").click());
    expect(posted).toEqual([
      [
        "/api/agents/can-use/offer",
        { app: example.id, id: "example.run", on: false },
      ],
    ]);
    expect(switchFor("Run a scene").getAttribute("aria-checked")).toBe("false");
  });

  it("clears an unconfirmed change when the saved app permission is read", async () => {
    await show();
    canUse = canUseWith({ "example.run": false });
    vi.mocked(coreJson).mockRejectedValueOnce(new Error("Disconnected"));
    const scene = switchFor("Run a scene");
    await act(async () => scene.click());
    expect(scene.getAttribute("aria-checked")).toBe("false");
    expect(container.querySelector("[role=alert]")).toBeNull();
  });
});
