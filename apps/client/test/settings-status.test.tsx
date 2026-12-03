// @vitest-environment jsdom
import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { AppInfo } from "@meetsanctum/app-sdk";
import { TemperatureUnitProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { attentionTile } from "../src/attention";
import { coreJson } from "../src/core-fetch";
import { SanctumAttentionRow, SystemPage } from "../src/settings-status";
import {
  fineText,
  formatBytes,
  formatMemory,
  problemFix,
  problemTile,
  problemTitle,
  runningFor,
  signalWord,
  type HostProblem,
  type SystemStatus,
  type MemoryPart,
} from "../src/system-status";
import { piStatus, statusApps } from "./system-status-fixtures";

// The device's own zone, which the expectations here are worked out in.
const clock = homeClock();

// Settings → System: the verdict first, then Sanctum with its processor and
// power supply, its storage and memory with what fills them, what each reading
// of the last 24 hours reads now and the network, from GET /api/system/status
// every 5 seconds.

vi.mock("../src/core-fetch", async (original) => ({
  ...(await original<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

// The core away, so the page's Updates asks nothing of it here
// (settings-updates.test.tsx covers them).
const offline = { state: "offline" } as const;

let root: Root;
let container: HTMLDivElement;
let answer: () => Promise<SystemStatus>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  answer = async () => piStatus();
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path) => {
    if (path === "/api/system/status") return answer();
    throw new Error(`Unexpected request: ${path}`);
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

async function render(
  unit: "celsius" | "fahrenheit" = "celsius",
  apps: AppInfo[] = statusApps,
) {
  await act(async () => {
    root.render(
      <TemperatureUnitProvider unit={unit}>
        <SystemPage
          apps={apps}
          core={offline}
          onUpdating={() => {}}
          onDone={() => {}}
        />
      </TemperatureUnitProvider>,
    );
  });
}

const section = (id: string) =>
  container.querySelector(`section[aria-labelledby="${id}"]`);

const parts = (id: string) =>
  [...(section(id)?.querySelectorAll("ul > li") ?? [])].map(
    (row) => row.textContent ?? "",
  );

// Each reading's name and what it reads now, as its heading says.
const readings = (id: string) =>
  [...(section(id)?.querySelectorAll("h3") ?? [])].map((name) => [
    name.textContent,
    name.nextElementSibling?.textContent ?? null,
  ]);

const facts = (id: string) =>
  [...(section(id)?.querySelectorAll("dl > div") ?? [])].map((fact) => [
    fact.querySelector("dt")?.textContent,
    fact.querySelector("dd")?.textContent,
  ]);

describe("the System page", () => {
  it("leads with a green check while everything's running, then what Sanctum is", async () => {
    await render();

    const sanctum = section("status-sanctum")!;
    const verdict = sanctum.querySelector('[role="status"]')!;
    expect(verdict.textContent).toBe(
      "Everything's runningStorage, memory, temperature and power are fine",
    );
    expect(verdict.querySelector("span.text-green")?.textContent).toBe(
      "Everything's running",
    );
    expect(facts("status-sanctum")).toEqual([
      ["Model", "Raspberry Pi 4 Model B, 8 GB"],
      ["Processor", "4 cores at 1.8 GHz"],
      ["Power supply", "Enough power"],
      ["Operating system", "Debian 13 (trixie), 64-bit"],
      ["Running for", "4 days, 21 hours"],
    ]);
  });

  it("says what takes the space: Sanctum's parts by size, each app with its icon, the system last", async () => {
    await render();

    expect(section("status-storage")?.textContent).toContain(
      "Storage7.65 GB of 15.1 GB used",
    );
    expect(parts("status-storage")).toEqual([
      "Dev builds1.35 GB",
      "Sanctum1.21 GB",
      "Home's data28.7 MB",
      "Zigbee330 KB",
      "Moods180 KB",
      "System5.07 GB",
    ]);
    const bar = section("status-storage")!.querySelector('[role="img"]')!;
    expect(bar.getAttribute("aria-label")).toBe(
      "Storage, 7.65 GB of 15.1 GB used: Dev builds 1.35 GB, Sanctum 1.21 GB, Home's data 28.7 MB, Zigbee 330 KB, Moods 180 KB, System 5.07 GB",
    );
    // In the brand's colours, apps in their own; the free space is the track.
    expect(
      [...bar.querySelectorAll("span")].map((span) =>
        span.className.split(" ").find((name) => name.startsWith("bg-")),
      ),
    ).toEqual([
      "bg-pink",
      "bg-purple",
      "bg-green",
      "bg-gray",
      "bg-orange",
      "bg-foreground/24",
      "bg-foreground/8",
    ]);
  });

  it("estimates the occupied space when an older core only reports available space", async () => {
    const status = piStatus();
    delete status.host!.storage!.used;
    answer = async () => status;
    await render();

    expect(section("status-storage")?.textContent).toContain(
      "Storage8.15 GB of 15.1 GB used",
    );
  });

  it("says what holds the memory, the system last", async () => {
    await render();

    expect(section("status-memory")?.textContent).toContain(
      "Memory627 MB of 7.64 GB used",
    );
    expect(parts("status-memory")).toEqual([
      "Sanctum268 MB",
      "Zigbee132 MB",
      "Dev builds43.7 MB",
      "Messaging7.82 MB",
      "System175 MB",
    ]);
  });

  it("leads with the swap name and size when swap is in use", async () => {
    const status = piStatus();
    status.host!.memory!.swapUsed = 64 * 1024 ** 2;
    answer = async () => status;
    await render();

    expect(parts("status-memory")[0]).toBe("Swap in use64 MB");
  });

  describe("with apps that have their own part", () => {
    const apart = (app: AppInfo): AppInfo => ({
      ...app,
      run: { since: "2026-11-06T10:00:00.000Z" },
    });
    const weather: AppInfo = {
      ...statusApps[0]!,
      id: "sanctum.weather",
      name: "Weather",
      icon: { glyph: "cloud-sun", color: "sky" },
    };
    const [moods, zigbee] = statusApps as [AppInfo, AppInfo];
    const mebibyte = 1024 * 1024;

    const showMemory = (memory: MemoryPart[], apps: AppInfo[]) => {
      const status = piStatus();
      answer = async () => ({
        ...status,
        host: {
          ...status.host!,
          memory: { ...status.host!.memory!, parts: memory },
        },
      });
      return render("celsius", apps);
    };

    const everything: MemoryPart[] = [
      { kind: "core", bytes: 148 * mebibyte },
      { kind: "manager", bytes: 71 * mebibyte },
      { kind: "devBuilds", bytes: 18 * mebibyte },
      {
        kind: "app",
        app: "sanctum.weather",
        bytes: 34 * mebibyte,
        services: [],
      },
      {
        kind: "app",
        app: "sanctum.zigbee",
        bytes: 236 * mebibyte,
        services: ["mosquitto", "zigbee2mqtt"],
      },
      { kind: "system", bytes: 312 * mebibyte },
    ];

    it("orders Sanctum by its combined memory, then lists apps by size and the system last", async () => {
      await showMemory(
        [
          ...everything,
          { kind: "service", service: "piper", bytes: 180 * mebibyte },
        ],
        [moods, zigbee, apart(weather)],
      );

      expect(parts("status-memory")).toEqual([
        "Sanctum219 MB",
        "Piper180 MB",
        "Dev builds18 MB",
        "Zigbee236 MB",
        "Weather34 MB",
        "System312 MB",
      ]);
    });

    it.each([
      ["core", "71 MB"],
      ["manager", "148 MB"],
    ])(
      "shows the available Sanctum memory without a %s reading",
      async (missing, size) => {
        await showMemory(
          everything.filter((part) => part.kind !== missing),
          [moods, zigbee, apart(weather)],
        );

        expect(
          parts("status-memory").filter((row) => row.startsWith("Sanctum")),
        ).toEqual([`Sanctum${size}`]);
      },
    );

    it("draws each app in its own colour, and Sanctum with its updater as one", async () => {
      await showMemory(everything, [moods, zigbee, apart(weather)]);

      const bar = section("status-memory")!.querySelector('[role="img"]')!;
      expect(bar.getAttribute("aria-label")).toBe(
        "Memory, 627 MB of 7.64 GB used: Sanctum 219 MB, Dev builds 18 MB, Zigbee 236 MB, Weather 34 MB, System 312 MB",
      );
      const segments = [...bar.querySelectorAll("span")];
      expect(
        segments.map((span) =>
          span.className.split(" ").find((name) => name.startsWith("bg-")),
        ),
      ).toEqual([
        "bg-purple",
        "bg-pink",
        "bg-gray",
        "bg-cyan",
        "bg-foreground/24",
        "bg-foreground/8",
      ]);
      const total = piStatus().host!.memory!.total;
      const width = segments[0]!.style.width;
      expect(width).toMatch(/%$/);
      expect(Number.parseFloat(width)).toBeCloseTo(
        ((219 * mebibyte) / total) * 100,
        5,
      );
    });

    it("names Piper, which Sanctum runs for its speech, in a row of its own", async () => {
      await showMemory(
        [
          ...everything,
          { kind: "service", service: "piper", bytes: 302 * mebibyte },
        ],
        [moods, zigbee, apart(weather)],
      );

      expect(parts("status-memory")[0]).toBe("Piper302 MB");
      const bar = section("status-memory")!.querySelector('[role="img"]')!;
      // A yellow of its own, apart from Natural Light's.
      const colour = bar.querySelector("span")!.className;
      expect(colour).toContain("var(--color-yellow)");
      expect(colour.split(" ")).not.toContain("bg-yellow");
    });

    it("shows each app's icon, as Storage does", async () => {
      await showMemory(everything, [moods, zigbee, apart(weather)]);

      const rows = [...section("status-memory")!.querySelectorAll("ul > li")];
      const weatherRow = rows.find((row) =>
        row.textContent?.startsWith("Weather"),
      )!;
      expect(weatherRow.querySelector("img, svg")).not.toBeNull();
    });
  });

  it("says how busy and warm it is now, and how it reaches the network", async () => {
    await render("fahrenheit");

    // Over the last 24 hours, which this page can't read.
    expect(readings("status-day")).toEqual([
      ["Processor", "3% now"],
      ["Temperature", "136°F now · normal"],
      ["Memory in use", "627 MB now"],
    ]);
    expect(facts("status-network")).toEqual([
      ["Connection", "Wi-Fi · signal excellent"],
      ["Name on the network", "sanctum-dev.local"],
      ["IP address", "192.168.7.222"],
      ["Clock", "Synchronised"],
    ]);
  });

  it("does not report a disconnection when the network reading is unavailable", async () => {
    const status = piStatus();
    status.host!.network = null;
    answer = async () => status;
    await render();

    expect(facts("status-network")).toEqual([
      ["Name on the network", "sanctum-dev.local"],
      ["Clock", "Synchronised"],
    ]);
  });

  it("lists each problem in red with what to do, the most pressing first", async () => {
    const status = piStatus();
    status.host!.storage!.free = 800_000_000;
    status.host!.processor.celsius = 83;
    status.problems = [
      { kind: "storage", free: 800_000_000 },
      { kind: "heat", celsius: 83 },
    ];
    answer = async () => status;
    await render();

    const verdict =
      section("status-sanctum")!.querySelector('[role="status"]')!;
    expect(
      [...verdict.querySelectorAll("li")].map((row) => row.textContent),
    ).toEqual([
      "Storage almost full, 800 MB freeAn update needs 1.5 GB free: move Sanctum to a larger card or drive",
      "Too hot, 83°CIt has slowed down to cool off. Give it room to breathe, or a case with a fan",
    ]);
    expect(verdict.querySelectorAll("span.text-destructive").length).toBe(2);
    const hint = section("status-storage")!.querySelector("h2 + span")!;
    expect(hint.className).toContain("text-destructive");
    expect(readings("status-day")[1]).toEqual([
      "Temperature",
      "83°C now · too hot",
    ]);
    expect(
      section("status-day")!.querySelectorAll("h3")[1]!.nextElementSibling!
        .className,
    ).toContain("text-destructive");
  });

  it("says in red when the power supply is too weak", async () => {
    const status = piStatus();
    status.host!.power = { low: true, lastLowAt: status.checkedAt };
    status.problems = [{ kind: "power", lastLowAt: status.checkedAt }];
    answer = async () => status;
    await render();

    const power = [
      ...section("status-sanctum")!.querySelectorAll("dl > div > dd"),
    ][2]!;
    expect(power.textContent).toBe("Too weak right now");
    expect(power.className).toContain("text-destructive");
  });

  it("says what Sanctum itself knows while its updates and services don't answer", async () => {
    answer = async () => piStatus({ channel: null, host: null, problems: [] });
    await render();

    expect(section("status-sanctum")?.textContent).toBe(
      "SanctumCan't check right nowSanctum's updater isn't answering. It's usually back within a minute, and this fills in by itself",
    );
    expect(section("status-storage")).toBeNull();
  });

  it("shows the rows' shapes at once, then asks again every 5 seconds", async () => {
    let release: (status: SystemStatus) => void = () => {};
    answer = () => new Promise((resolve) => (release = resolve));
    await render();
    vi.useFakeTimers();

    expect(container.querySelectorAll('[aria-busy="true"]').length).toBe(2);

    await act(async () => release(piStatus()));
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    const asked = () =>
      vi
        .mocked(coreJson)
        .mock.calls.filter(([path]) => path === "/api/system/status").length;
    expect(asked()).toBe(1);

    answer = async () => piStatus();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(asked()).toBe(2);
  });

  it.each([1_000, 5_000])(
    "refreshes as soon as Status returns after %i ms hidden",
    async (hiddenFor) => {
      vi.useFakeTimers();
      const visibility = vi.spyOn(document, "visibilityState", "get");
      try {
        await render();
        const asked = () =>
          vi
            .mocked(coreJson)
            .mock.calls.filter(([path]) => path === "/api/system/status")
            .length;

        visibility.mockReturnValue("hidden");
        document.dispatchEvent(new Event("visibilitychange"));
        await act(async () => vi.advanceTimersByTimeAsync(hiddenFor));
        expect(asked()).toBe(1);

        visibility.mockReturnValue("visible");
        await act(async () => {
          document.dispatchEvent(new Event("visibilitychange"));
        });
        expect(asked()).toBe(2);
      } finally {
        visibility.mockRestore();
      }
    },
  );

  it("reports an initial request failure and recovers on the next poll", async () => {
    vi.useFakeTimers();
    answer = async () => {
      throw new Error("unavailable");
    };
    await render();

    expect(container.textContent).toContain("Can't check right now");
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();

    answer = async () => piStatus();
    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    expect(container.textContent).toContain("Everything's running");
    expect(section("status-storage")).not.toBeNull();
  });

  it("does not present a previous healthy reading as current after a failed poll", async () => {
    vi.useFakeTimers();
    await render();
    answer = async () => {
      throw new Error("unavailable");
    };
    await act(async () => vi.advanceTimersByTimeAsync(5_000));

    expect(container.textContent).toContain("Can't check right now");
    expect(container.textContent).not.toContain("Everything's running");
    expect(section("status-storage")).toBeNull();
  });

  it("names Sanctum's first problem in Needs attention, opening System", async () => {
    await act(async () =>
      root.render(
        <SanctumAttentionRow
          status={piStatus({ problems: [{ kind: "clock" }] })}
          onOpen={() => {}}
        />,
      ),
    );

    const row = container.querySelector("button")!;
    expect(row.textContent).toBe("SanctumClock not synchronised");
    expect(row.getAttribute("aria-label")).toBe(
      "Sanctum: Clock not synchronised. Opens System",
    );
  });
});

describe("the words", () => {
  it("sizes storage in decimal units and memory in binary ones, to three places", () => {
    expect(formatBytes("en", 1_349_000_000)).toBe("1.35 GB");
    expect(formatBytes("en", 15_072_243_712)).toBe("15.1 GB");
    expect(formatBytes("en", 52_000)).toBe("52 KB");
    expect(formatBytes("en", 300)).toBe("under 1 KB");
    expect(formatMemory("en", 171_470_848)).toBe("164 MB");
    expect(formatMemory("en", 8_199_577_600)).toBe("7.64 GB");
  });

  it("says how long it has run, and how good its signal is", () => {
    expect(runningFor("en", 421_763)).toBe("4 days, 21 hours");
    expect(runningFor("en", 7_920)).toBe("2 hours, 12 minutes");
    expect(runningFor("en", 86_400)).toBe("1 day");
    expect(runningFor("en", 20)).toBe("1 minute");
    expect([-37, -55, -65, -80].map((dbm) => signalWord("en", dbm))).toEqual([
      "excellent",
      "good",
      "fair",
      "weak",
    ]);
  });

  it("names only what it could check as fine", () => {
    const { host } = piStatus();
    expect(fineText("en", { ...host!, power: null })).toBe(
      "Storage, memory and temperature are fine",
    );
  });

  it("says when an app's data is missing or damaged", () => {
    const appName = (id: string) => (id === "sanctum.moods" ? "Moods" : id);
    const missing: HostProblem = {
      kind: "appData",
      app: "sanctum.moods",
      state: "missing",
    };

    expect(problemTitle("en", missing, "celsius")).toBe(
      "An app's data is missing",
    );
    expect(problemFix("en", clock, missing, appName)).toBe(
      "Moods can't start until its data is back",
    );
    expect(
      problemTitle("en", { ...missing, state: "damaged" }, "celsius"),
    ).toBe("An app's data is damaged");
  });

  it("says when memory limits are off and what that means", () => {
    const problem: HostProblem = { kind: "memoryLimits" };

    expect(problemTitle("en", problem, "celsius")).toBe(
      "Memory limits are off",
    );
    expect(problemFix("en", clock, problem, (id) => id)).toBe(
      "An app can use more memory than it should until they're on in Sanctum's boot settings",
    );
  });

  it("says a service the home never set up plainly, under the verdict, and not as a problem", async () => {
    answer = async () => ({
      ...piStatus(),
      notSetUp: [
        {
          service: "zigbee2mqtt",
          problem: "No Zigbee coordinator is plugged in",
          apps: ["sanctum.zigbee"],
        },
      ],
    });
    await render();

    const rows = [...container.querySelectorAll("ul[role=status] > li")].map(
      (row) => row.textContent,
    );
    expect(rows).toEqual([
      "Everything's runningStorage, memory, temperature and power are fine",
      "Zigbee isn't set upNo Zigbee adapter is plugged in. Plug it in, and Zigbee starts by itself",
    ]);
    expect(
      container.querySelector("ul[role=status] .text-destructive"),
    ).toBeNull();
  });

  it("says each problem and what to do, in the home's words", () => {
    const appName = (id: string) => (id === "sanctum.zigbee" ? "Zigbee" : id);
    const now = new Date("2026-11-02T19:41:00Z");
    const words = (problem: HostProblem) => [
      problemTitle("en", problem, "celsius"),
      problemFix("en", clock, problem, appName, now),
    ];
    const zigbee = (problem: string, state: "failed" | "waiting" = "waiting") =>
      words({
        kind: "service",
        service: "zigbee2mqtt",
        state,
        problem,
        apps: ["sanctum.zigbee"],
      });

    expect(words({ kind: "power", lastLowAt: "2026-11-02T18:40:00Z" })).toEqual(
      [
        "Power supply too weak",
        `Use the official one: too little power can damage Sanctum's data. Last at ${new Date("2026-11-02T18:40:00Z").toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`,
      ],
    );
    expect(
      words({ kind: "memory", available: 90_000_000, total: 1_900_000_000 }),
    ).toEqual([
      "Short of memory",
      "It's using its storage as memory, so Sanctum may be slow",
    ]);
    expect(zigbee("No Zigbee coordinator is plugged in")).toEqual([
      "Zigbee isn't running",
      "No Zigbee adapter is plugged in. Plug it in, and Zigbee starts by itself",
    ]);
    expect(
      zigbee(
        "The Zigbee coordinator /dev/serial/by-id/usb-x is not plugged in",
      )[1],
    ).toBe(
      "The Zigbee adapter it uses isn't plugged in. Plug it in again, and Zigbee starts by itself",
    );
    expect(
      zigbee("Choose the adapter type of the Zigbee coordinator /dev/x")[1],
    ).toBe(
      "Sanctum doesn't recognise this Zigbee adapter's type by itself. The install guide says how to choose it, under “Zigbee does not start”",
    );
    expect(zigbee("It is exited", "failed")).toEqual([
      "Zigbee stopped",
      "Sanctum starts it again by itself",
    ]);
    expect(
      words({
        kind: "service",
        service: "parakeet",
        state: "waiting",
        problem: "Not enough memory beside the apps",
        apps: [],
      }),
    ).toEqual([
      "Parakeet isn't running",
      "It needs more memory and will keep trying to start. Turning off an app you don't use may help",
    ]);
  });
});

describe("the dashboard's Attention tile", () => {
  const power: HostProblem = {
    kind: "power",
    lastLowAt: "2026-11-02T18:40:00Z",
  };

  it("names what is wrong above and how below, and opens System, while only Sanctum needs someone", () => {
    expect(attentionTile("en", [], [power])).toEqual({
      title: "Power",
      value: "Too weak",
      label: "Sanctum: Power supply too weak",
      problem: true,
      opens: "status",
    });
  });

  it("says each of Sanctum's problems as the thing and its state", () => {
    const said = (problem: HostProblem) => {
      const { title, value } = problemTile("en", problem);
      return `${title} / ${value}`;
    };
    const service = (state: "failed" | "waiting"): HostProblem => ({
      kind: "service",
      service: "zigbee2mqtt",
      state,
      problem: null,
      apps: ["sanctum.zigbee"],
    });

    expect(said(power)).toBe("Power / Too weak");
    expect(said({ kind: "storage", free: 800_000_000 })).toBe(
      "Storage / Almost full",
    );
    expect(said({ kind: "heat", celsius: 83 })).toBe("Sanctum / Too hot");
    expect(
      said({ kind: "memory", available: 90_000_000, total: 1_900_000_000 }),
    ).toBe("Memory / Low");
    // One that ran and stopped, and one that could not start.
    expect(said(service("failed"))).toBe("Zigbee / Stopped");
    expect(said(service("waiting"))).toBe("Zigbee / Not running");
    expect(said({ kind: "clock" })).toBe("Clock / Not set");
    expect(said({ kind: "memoryLimits" })).toBe("Memory / Limits off");
    expect(
      said({ kind: "appData", app: "sanctum.moods", state: "damaged" }),
    ).toBe("App data / Damaged");
    expect(
      said({ kind: "appData", app: "sanctum.moods", state: "missing" }),
    ).toBe("App data / Missing");
  });

  it("counts Sanctum's problems where there are several, so the first does not stand for the rest", () => {
    expect(attentionTile("en", [], [power, { kind: "clock" }])).toEqual({
      title: "Sanctum",
      value: "2 problems",
      label: "Sanctum: Power supply too weak, Clock not synchronised",
      problem: true,
      opens: "status",
    });
  });

  it("counts Sanctum with the devices, and opens Settings", () => {
    const device = {
      id: "lamp",
      name: "Office lamp",
      availability: "offline",
      roomId: "office",
      leftAt: null,
    } as unknown as Parameters<typeof attentionTile>[1][number]["device"];

    expect(
      attentionTile("en", [{ device, reasons: ["offline"] }], [power]),
    ).toMatchObject({
      title: "Attention",
      value: "Sanctum, 1 device",
      label:
        "Attention, Sanctum, 1 device: Sanctum: Power supply too weak, Office lamp is offline",
      opens: "settings",
    });
  });

  const moods = {
    id: "sanctum.moods",
    name: "Moods",
    permissions: [],
    requests: [
      {
        id: "devices.control:light",
        reason: "To set them.",
        needed: true,
        asked: null,
        startsOn: false,
      },
    ],
    state: "paused",
  } as unknown as AppInfo;

  it("names an app that isn't running, red only once it stopped", () => {
    expect(attentionTile("en", [], [], "celsius", [moods])).toEqual({
      title: "Moods",
      value: "Paused",
      label: "Moods is paused",
      problem: false,
      opens: "settings",
    });
    expect(
      attentionTile("en", [], [], "celsius", [{ ...moods, state: "stopped" }]),
    ).toMatchObject({ value: "Not running", problem: true });
  });

  it("counts apps with Sanctum and the devices", () => {
    const weather = { ...moods, id: "sanctum.weather", name: "Weather" };
    expect(attentionTile("en", [], [power], "celsius", [moods])).toMatchObject({
      title: "Attention",
      value: "Sanctum, Moods",
    });
    expect(
      attentionTile("en", [], [], "celsius", [moods, weather]),
    ).toMatchObject({
      title: "Attention",
      value: "2 apps",
      label: "Attention, 2 apps: Moods is paused, Weather is paused",
    });
  });
});
