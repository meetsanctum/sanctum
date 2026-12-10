// @vitest-environment jsdom
import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { ClientInfo, SetClientDrawing } from "@meetsanctum/auth-protocol";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CoreError, coreJson } from "../src/core-fetch";
import {
  lastSeenFact,
  listSeenText,
  seenText,
} from "../src/linked-devices-words";
import { ClientsSection } from "../src/settings-clients";
import { problemLines } from "./problem-lines";

const clock = homeClock({ timeZone: "UTC" });

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const now = new Date("2026-10-28T12:00:00Z");
const maya = {
  id: "maya",
  name: "Maya Chen",
  avatar: null,
  colour: "#c5cdac",
  language: null,
} as const;
const macbook: ClientInfo = {
  id: "macbook",
  name: "Maya's MacBook",
  kind: "personal",
  platform: "macos",
  transport: "pinned",
  address: null,
  personId: "maya",
  createdAt: "2026-10-26T12:00:00Z",
  lastSeenAt: "2026-10-28T11:59:30Z",
  connectedSince: null,
  current: true,
  reduceEffects: false,
  reduceMotion: false,
  bigLightsSwitch: false,
};
const phone: ClientInfo = {
  ...macbook,
  id: "phone",
  name: "Maya's iPhone",
  platform: "ios",
  current: false,
};
const tablet: ClientInfo = {
  id: "tablet",
  name: "Kitchen tablet",
  kind: "shared",
  platform: "web",
  transport: "pinned",
  address: null,
  personId: null,
  createdAt: "2026-10-28T11:50:00Z",
  lastSeenAt: null,
  connectedSince: null,
  current: false,
  reduceEffects: false,
  reduceMotion: false,
  bigLightsSwitch: false,
};

describe("a client's detail", () => {
  it.each([
    [null, "Never seen"],
    ["2026-10-28T11:59:00Z", "Seen just now"],
    ["2026-10-28T11:35:00Z", "Seen 25 minutes ago"],
    ["2026-10-28T10:30:00Z", "Seen an hour ago"],
    ["2026-10-28T03:00:00Z", "Seen 9 hours ago"],
  ])("says when it was last seen (%s)", (lastSeenAt, text) => {
    expect(seenText(clock, lastSeenAt, now)).toBe(text);
  });

  it("uses the home's date for a device last seen more than a day ago", () => {
    const zurich = homeClock({ timeZone: "Europe/Zurich" });
    expect(
      seenText(
        zurich,
        "2026-10-27T23:30:00Z",
        new Date("2026-10-29T12:00:00Z"),
      ),
    ).toBe("Seen on 28 Oct");
  });

  it.each([
    [{}, "Never seen"],
    [{ lastSeenAt: "2026-10-28T03:00:00Z" }, "Seen today"],
    [{ connectedSince: "2026-10-27T03:00:00Z" }, "Seen today"],
    [{ current: true }, "Seen today"],
    [{ lastSeenAt: "2026-10-27T23:00:00Z" }, "Seen yesterday"],
    [{ lastSeenAt: "2026-10-24T09:00:00Z" }, "Seen on 24 Oct"],
  ] as const)(
    "says in its line the day it was last seen (%o)",
    (changes, text) => {
      expect(listSeenText(clock, { ...tablet, ...changes }, now)).toBe(text);
    },
  );

  it.each([
    [{}, "Never"],
    [{ current: true }, "Now"],
    [{ connectedSince: "2026-10-28T03:00:00Z" }, "Now"],
    [{ lastSeenAt: "2026-10-28T11:59:00Z" }, "Just now"],
    [{ lastSeenAt: "2026-10-28T11:35:00Z" }, "25 minutes ago"],
    [{ lastSeenAt: "2026-10-28T10:30:00Z" }, "An hour ago"],
    [{ lastSeenAt: "2026-10-28T03:00:00Z" }, "9 hours ago"],
    [{ lastSeenAt: "2026-10-26T09:00:00Z" }, "26 Oct"],
  ] as const)("counts back from now in its Details (%o)", (changes, text) => {
    expect(lastSeenFact(clock, { ...tablet, ...changes }, now)).toBe(text);
  });
});

describe("Settings → Linked Devices", () => {
  let root: Root;
  let container: HTMLDivElement;
  let drawing: unknown[];
  let renamed: unknown[];
  let shownMacbook: ClientInfo;
  let shownTablet: ClientInfo;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    drawing = [];
    renamed = [];
    shownMacbook = macbook;
    shownTablet = tablet;
    vi.mocked(coreJson).mockReset();
    vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
      switch (path) {
        case "/api/auth/clients":
          return [shownMacbook, phone, shownTablet];
        case "/api/people":
          return [maya];
        case "/api/displays":
          throw new CoreError(404, "not_found");
        case "/api/auth/clients/revoke":
          return undefined;
        case "/api/auth/clients/rename": {
          const json = init.json as { id: string; name: string };
          renamed.push(json);
          if (json.id === tablet.id) shownTablet = { ...shownTablet, ...json };
          return undefined;
        }
        case "/api/auth/clients/drawing":
          drawing.push(init.json);
          shownTablet = {
            ...shownTablet,
            ...(init.json as SetClientDrawing),
          };
          return shownTablet;
        default:
          throw new Error(`Unexpected request: ${path}`);
      }
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(<ClientsSection />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // Sets an input's value the way typing does, so React sees it.
  async function type(input: HTMLInputElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  function button(name: string) {
    return [...document.querySelectorAll("button")].find(
      (candidate) => candidate.textContent === name,
    );
  }

  const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
  const title = () => dialog()?.querySelector("h2")?.textContent;
  const field = () => dialog()?.querySelector<HTMLInputElement>("input");

  // A section's rows, by what each says to a screen reader.
  const rows = (section: string) =>
    [
      ...document.querySelectorAll<HTMLButtonElement>(
        `[aria-labelledby=${section}] li button`,
      ),
    ].map((row) => row.getAttribute("aria-label"));

  // Opens a device's Details from its row.
  async function openDetails(name: string) {
    const row = [
      ...document.querySelectorAll<HTMLButtonElement>("li button"),
    ].find((candidate) =>
      candidate.getAttribute("aria-label")?.startsWith(`${name}, `),
    )!;
    await act(async () => row.click());
  }

  async function press(name: string) {
    await act(async () => button(name)!.click());
  }

  async function escape() {
    await act(async () =>
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
  }

  // The facts in Details, each label with its accessible value.
  const facts = () =>
    [...dialog()!.querySelectorAll("dl > div")].map((fact) => {
      const value = fact.querySelector("dd")!.cloneNode(true) as HTMLElement;
      value
        .querySelectorAll('[aria-hidden="true"]')
        .forEach((each) => each.remove());
      return [fact.querySelector("dt")!.textContent, value.textContent];
    });

  async function refreshClients() {
    const visibility = vi.spyOn(document, "visibilityState", "get");
    try {
      visibility.mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      visibility.mockReturnValue("visible");
      await act(async () =>
        document.dispatchEvent(new Event("visibilitychange")),
      );
    } finally {
      visibility.mockRestore();
    }
  }

  it("puts this device in a card of its own, then the others, one line each", () => {
    expect(
      [...container.querySelectorAll("h2")].map((each) => each.textContent),
    ).toEqual(["This Device", "Other Devices"]);
    expect(rows("settings-this-device")).toEqual([
      "Maya's MacBook, macOS, Maya Chen, Seen today: details",
    ]);
    expect(rows("settings-other-devices")).toEqual([
      "Maya's iPhone, iOS, Maya Chen, Seen today: details",
      "Kitchen tablet, Web browser, Shared, Never seen: details",
    ]);
    const tabletRow = [...container.querySelectorAll("li")].at(-1)!;
    expect(tabletRow.textContent).toBe("Kitchen tabletSharedNever seenDetails");
  });

  it("tells devices apart by whose they are when their names overlap", async () => {
    const sam = { id: "sam", name: "Sam", avatar: null, colour: "#fcd2b3" };
    vi.mocked(coreJson)
      .mockResolvedValueOnce([
        { ...macbook, name: "MacBook Air" },
        {
          ...macbook,
          id: "sam-mac",
          name: "MacBook Air",
          personId: sam.id,
          current: false,
        },
        { ...tablet, name: "MacBook Air" },
      ] satisfies ClientInfo[])
      .mockResolvedValueOnce([maya, sam]);
    await refreshClients();

    expect(rows("settings-other-devices")).toEqual([
      "MacBook Air, macOS, Sam, Seen today: details",
      "MacBook Air, Web browser, Shared, Never seen: details",
    ]);
  });

  it("leaves out Other Devices while this is the only one", async () => {
    vi.mocked(coreJson)
      .mockResolvedValueOnce([macbook])
      .mockResolvedValueOnce([maya]);
    await refreshClients();
    expect(
      [...container.querySelectorAll("h2")].map((each) => each.textContent),
    ).toEqual(["This Device"]);
  });

  it("says in Details what is known of a device", async () => {
    await openDetails(tablet.name);
    expect(title()).toBe("Kitchen tablet");
    expect(facts()).toEqual([
      ["Belongs to", "Shared"],
      ["Device", "Web browser"],
      ["Last seen", "Never"],
      ["Connection", "Encrypted"],
      ["Added", "28 Oct"],
    ]);
    expect(button("Sign out")).toBeDefined();
    expect(dialog()!.textContent).not.toContain("To sign out of this device");

    await press("Done");
    expect(dialog()).toBeNull();
  });

  it("points to the account menu to sign out of this device", async () => {
    await openDetails(macbook.name);
    expect(facts()).toContainEqual(["Belongs to", "Maya Chen"]);
    const avatar = dialog()!.querySelector<HTMLElement>(
      'dd [data-slot="avatar-fallback"]',
    )!;
    expect(avatar.textContent).toBe("MC");
    expect(avatar.style.background).toBe("rgb(197, 205, 172)");
    expect(facts()).toContainEqual(["Last seen", "Now"]);
    expect(button("Sign out")).toBeUndefined();
    expect(dialog()!.textContent).toContain(
      "To sign out of this device, use your menu at the bottom of the sidebar.",
    );
  });

  it.each(["shared", "personal"] as const)(
    "uses the same ownership mark in the row and Details for a %s device without a known person",
    async (kind) => {
      shownTablet = {
        ...tablet,
        kind,
        personId: kind === "personal" ? "missing" : null,
      };
      await refreshClients();
      const row = [...container.querySelectorAll("li button")].find((each) =>
        each.getAttribute("aria-label")?.startsWith(`${tablet.name}, `),
      )!;
      const icon = kind === "shared" ? ".lucide-house" : ".lucide-user";
      const otherIcon = kind === "shared" ? ".lucide-user" : ".lucide-house";
      expect(row.querySelector(icon)).not.toBeNull();
      expect(row.querySelector(otherIcon)).toBeNull();

      await openDetails(tablet.name);
      const owner = dialog()!.querySelector("dd")!;
      expect(owner.querySelector(icon)).not.toBeNull();
      expect(owner.querySelector(otherIcon)).toBeNull();
      expect(facts()[0]).toEqual([
        "Belongs to",
        kind === "shared" ? "Shared" : "Personal",
      ]);
    },
  );

  it("signs a device out after a step that says what that means", async () => {
    await openDetails(tablet.name);
    await press("Sign out");
    expect(title()).toBe(`Sign out ${tablet.name}?`);
    expect(dialog()!.textContent).toContain(
      "Any AI agents added from this device lose access and must be set up again.",
    );
    expect(dialog()!.textContent).toContain(
      "To use the device again, choose your home on it, then Everyone at home, and approve its new code.",
    );
    // Return never signs a device out: there is no form to submit.
    expect(dialog()!.querySelector("form")).toBeNull();
    const revokeCalls = () =>
      vi
        .mocked(coreJson)
        .mock.calls.filter(([path]) => path === "/api/auth/clients/revoke");

    await press("Cancel");
    expect(title()).toBe(tablet.name);
    await escape();
    expect(dialog()).toBeNull();

    await openDetails(tablet.name);
    await press("Sign out");
    await escape();
    expect(title()).toBe(tablet.name);
    expect(revokeCalls()).toHaveLength(0);

    await press("Sign out");
    await press("Sign out");
    expect(revokeCalls()).toEqual([
      [
        "/api/auth/clients/revoke",
        expect.objectContaining({ json: { id: tablet.id } }),
      ],
    ]);
    expect(dialog()).toBeNull();
  });

  it("tells the person who needs to sign in again on a personal device", async () => {
    await openDetails(phone.name);
    await press("Sign out");
    expect(dialog()!.textContent).toContain("Maya signs in again to use it.");
  });

  it("renames a device in place, with Save beside the name", async () => {
    await openDetails(tablet.name);
    await press("Rename");
    expect(field()!.value).toBe(tablet.name);
    expect(field()!.getAttribute("aria-label")).toBe("New name");
    expect(document.activeElement).toBe(field());
    expect(button("Done")).toBeDefined();

    await type(field()!, "Hall tablet");
    await press("Save");
    expect(renamed).toEqual([{ id: tablet.id, name: "Hall tablet" }]);
    expect(field()).toBeNull();
    expect(title()).toBe("Hall tablet");
    expect(document.activeElement).toBe(button("Rename"));
    expect(rows("settings-other-devices").at(-1)).toMatch(/^Hall tablet, /);
  });

  it("keeps a typed name on Done, and drops it on Escape or leaving the field", async () => {
    await openDetails(tablet.name);
    await press("Rename");
    await type(field()!, "Hall tablet");
    await escape();
    expect(field()).toBeNull();
    expect(title()).toBe(tablet.name);
    expect(dialog()).not.toBeNull();

    await press("Rename");
    await type(field()!, "Hall tablet");
    await act(async () =>
      dialog()!.querySelector<HTMLElement>("[role=switch]")!.focus(),
    );
    expect(field()).toBeNull();
    expect(renamed).toEqual([]);

    await press("Rename");
    await type(field()!, "Hall tablet");
    await press("Done");
    expect(renamed).toEqual([{ id: tablet.id, name: "Hall tablet" }]);
    expect(dialog()).toBeNull();
  });

  it("can't save an empty name, and says why a name wasn't saved", async () => {
    await openDetails(tablet.name);
    await press("Rename");
    await type(field()!, "  ");
    expect(button("Save")!.disabled).toBe(true);

    await type(field()!, "Hall tablet");
    vi.mocked(coreJson).mockRejectedValueOnce(new CoreError(500, "unknown"));
    await press("Done");
    expect(dialog()).not.toBeNull();
    expect(field()!.value).toBe("Hall tablet");
    expect(problemLines(dialog()!.querySelector("[role=alert]"))).toEqual([
      "Kitchen tablet wasn't renamed",
      "Sanctum ran into a problem. Try again in a moment.",
    ]);
  });

  it.each(["Save", "Done"])(
    "keeps the typed name when keyboard focus moves to %s",
    async (action) => {
      await openDetails(tablet.name);
      await press("Rename");
      const input = field()!;
      await type(input, "Hall tablet");
      const target = button(action)!;
      await act(async () => target.focus());
      expect(document.activeElement).toBe(target);
      expect(field()).toBe(input);
      expect(input.value).toBe("Hall tablet");

      await act(async () => target.click());
      expect(renamed).toEqual([{ id: tablet.id, name: "Hall tablet" }]);
      if (action === "Done") expect(dialog()).toBeNull();
      else expect(title()).toBe("Hall tablet");
    },
  );

  it("drops a typed name when focus moves past Save to a switch", async () => {
    await openDetails(tablet.name);
    await press("Rename");
    await type(field()!, "Hall tablet");
    await act(async () => button("Save")!.focus());
    expect(field()!.value).toBe("Hall tablet");
    await act(async () => toggle("Reduce effects").focus());
    expect(field()).toBeNull();
    await press("Done");
    expect(renamed).toEqual([]);
  });

  it("keeps a typed name when focus moves from Save back to the field", async () => {
    await openDetails(tablet.name);
    await press("Rename");
    const input = field()!;
    await type(input, "Hall tablet");
    await act(async () => button("Save")!.focus());
    await act(async () => input.focus());
    expect(field()).toBe(input);
    expect(input.value).toBe("Hall tablet");
    await press("Save");
    expect(renamed).toEqual([{ id: tablet.id, name: "Hall tablet" }]);
  });

  it.each(["Save", "Done"])(
    "keeps focus in the name field while pressing %s with a mouse",
    async (action) => {
      await openDetails(tablet.name);
      await press("Rename");
      const input = field()!;
      await type(input, "Hall tablet");
      const target = button(action)!;
      await act(async () => {
        // The browser focuses the button unless mousedown prevents it.
        if (
          target.dispatchEvent(
            new MouseEvent("mousedown", {
              bubbles: true,
              cancelable: true,
            }),
          )
        )
          target.focus();
      });
      expect(document.activeElement).toBe(input);
      await act(async () => {
        target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        target.click();
      });
      expect(renamed).toEqual([{ id: tablet.id, name: "Hall tablet" }]);
      if (action === "Done") expect(dialog()).toBeNull();
      else expect(title()).toBe("Hall tablet");
    },
  );

  it("lets an earlier rename go when the name is dropped", async () => {
    const original = vi.mocked(coreJson).getMockImplementation()!;
    let finishRename!: (value: unknown) => void;
    vi.mocked(coreJson).mockImplementation((path, init) =>
      path === "/api/auth/clients/rename"
        ? new Promise((resolve) => {
            finishRename = resolve;
          })
        : original(path, init),
    );
    await openDetails(tablet.name);
    await press("Rename");
    await type(field()!, "Hall tablet");
    await press("Save");
    await escape();
    await escape();
    await openDetails(macbook.name);
    await press("Rename");
    await act(async () => finishRename(undefined));

    expect(field()?.value).toBe("Maya's MacBook");
    expect(title()).toBe("Maya's MacBook");
  });

  // A setting's switch, by its label.
  function toggle(setting: string) {
    const label = [...document.querySelectorAll("[role=dialog] label")].find(
      (each) => each.textContent === setting,
    )!;
    return document.getElementById(label.getAttribute("for")!)!;
  }

  const isOn = (setting: string) =>
    toggle(setting).getAttribute("aria-checked") === "true";

  it("turns a device's Reduce effects and Reduce motion on and off, each on its own", async () => {
    await openDetails(tablet.name);
    expect(dialog()!.querySelector("h3")?.textContent).toBe(
      "Effects and Motion",
    );
    expect(toggle("Reduce effects").getAttribute("role")).toBe("switch");
    expect(isOn("Reduce effects")).toBe(false);
    expect(isOn("Reduce motion")).toBe(false);
    expect(
      document.getElementById(
        toggle("Reduce effects").getAttribute("aria-describedby")!,
      )!.textContent,
    ).toContain("Without blur");

    await act(async () => toggle("Reduce effects").click());
    expect(drawing).toEqual([{ id: "tablet", reduceEffects: true }]);
    expect(isOn("Reduce effects")).toBe(true);
    expect(isOn("Reduce motion")).toBe(false);

    await act(async () => toggle("Reduce motion").click());
    expect(drawing.at(-1)).toEqual({ id: "tablet", reduceMotion: true });
    await act(async () => toggle("Reduce effects").click());
    expect(drawing.at(-1)).toEqual({ id: "tablet", reduceEffects: false });
    expect(isOn("Reduce effects")).toBe(false);
    expect(isOn("Reduce motion")).toBe(true);

    await press("Done");
    expect(dialog()).toBeNull();
  });

  it("puts a switch back where it couldn't be saved", async () => {
    await openDetails(tablet.name);
    vi.mocked(coreJson).mockRejectedValueOnce(new CoreError(500, "unknown"));
    await act(async () => toggle("Reduce effects").click());
    expect(isOn("Reduce effects")).toBe(false);
    expect(
      problemLines(document.querySelector("[role=dialog] [role=alert]")),
    ).toEqual([
      "Reduce effects wasn't turned on",
      "Sanctum ran into a problem. Try again in a moment.",
    ]);
  });

  it("keeps a saved switch value when the device list cannot refresh", async () => {
    await openDetails(tablet.name);
    const original = vi.mocked(coreJson).getMockImplementation()!;
    vi.mocked(coreJson).mockImplementation((path, init) =>
      path === "/api/auth/clients"
        ? Promise.reject(new CoreError(500, "unknown"))
        : original(path, init),
    );

    await act(async () => toggle("Reduce effects").click());

    expect(drawing).toEqual([{ id: "tablet", reduceEffects: true }]);
    expect(isOn("Reduce effects")).toBe(true);
    expect(isOn("Reduce motion")).toBe(false);
    expect(document.querySelector("[role=dialog] [role=alert]")).toBeNull();
  });

  it("lets a press go while a save is on its way, and keeps its failure out of a reopened dialog", async () => {
    await openDetails(tablet.name);
    let refuseSave!: (error: Error) => void;
    const save = new Promise<ClientInfo>((_, reject) => {
      refuseSave = reject;
    });
    vi.mocked(coreJson).mockReturnValueOnce(save);
    await act(async () => toggle("Reduce effects").click());
    await act(async () => toggle("Reduce motion").click());
    expect(drawing).toEqual([]);
    expect(isOn("Reduce motion")).toBe(false);

    await press("Done");
    await openDetails(tablet.name);
    await act(async () => refuseSave(new CoreError(500, "unknown")));
    expect(document.querySelector("[role=dialog] [role=alert]")).toBeNull();
    expect(isOn("Reduce effects")).toBe(false);
  });

  it("updates open Details when the device is changed elsewhere", async () => {
    await openDetails(tablet.name);
    shownTablet = {
      ...shownTablet,
      name: "Hall tablet",
      reduceMotion: true,
      bigLightsSwitch: false,
      lastSeenAt: new Date().toISOString(),
    };
    await refreshClients();
    expect(title()).toBe("Hall tablet");
    expect(facts()).toContainEqual(["Last seen", "Just now"]);
    expect(isOn("Reduce motion")).toBe(true);
    expect(isOn("Reduce effects")).toBe(false);
    shownTablet = { ...shownTablet, reduceMotion: false };
    await refreshClients();
    expect(isOn("Reduce motion")).toBe(false);
  });

  it("waits for a drawing save across the sign-out step before taking another press", async () => {
    await openDetails(tablet.name);
    let finishSave!: (client: ClientInfo) => void;
    vi.mocked(coreJson).mockReturnValueOnce(
      new Promise<ClientInfo>((resolve) => {
        finishSave = resolve;
      }),
    );
    await act(async () => toggle("Reduce effects").click());
    await press("Sign out");
    await press("Cancel");
    const saves = () =>
      vi
        .mocked(coreJson)
        .mock.calls.filter(([path]) => path === "/api/auth/clients/drawing");
    await act(async () => toggle("Reduce effects").click());
    await act(async () => toggle("Reduce motion").click());
    expect(saves()).toHaveLength(1);
    expect(isOn("Reduce effects")).toBe(false);
    expect(isOn("Reduce motion")).toBe(false);

    vi.mocked(coreJson).mockRejectedValueOnce(new CoreError(500, "unknown"));
    await act(async () => finishSave({ ...tablet, reduceEffects: true }));
    expect(isOn("Reduce effects")).toBe(true);
    await act(async () => toggle("Reduce effects").click());
    expect(saves()).toHaveLength(2);
    expect(drawing).toEqual([{ id: tablet.id, reduceEffects: false }]);
    expect(isOn("Reduce effects")).toBe(false);
  });

  it("closes Details when the device is signed out elsewhere", async () => {
    await openDetails(tablet.name);
    vi.mocked(coreJson)
      .mockResolvedValueOnce([shownMacbook, phone])
      .mockResolvedValueOnce([maya]);
    await refreshClients();
    expect(dialog()).toBeNull();
  });

  it.each([false, true])(
    "keeps newer switch values when an earlier save's answer arrives (refresh fails: %s)",
    async (refreshFails) => {
      await openDetails(tablet.name);
      let finishSave!: (client: ClientInfo) => void;
      vi.mocked(coreJson).mockReturnValueOnce(
        new Promise<ClientInfo>((resolve) => {
          finishSave = resolve;
        }),
      );
      await act(async () => toggle("Reduce effects").click());
      shownTablet = { ...tablet, reduceEffects: true, reduceMotion: true };
      await refreshClients();
      expect(isOn("Reduce motion")).toBe(true);

      if (refreshFails) {
        vi.mocked(coreJson).mockRejectedValueOnce(
          new CoreError(500, "unknown"),
        );
      }
      await act(async () =>
        finishSave({ ...tablet, reduceEffects: true, reduceMotion: false }),
      );
      expect(isOn("Reduce effects")).toBe(true);
      expect(isOn("Reduce motion")).toBe(true);
    },
  );

  it("shows no switches for a core from before them, and says to update", async () => {
    const old = {
      reduceEffects: "automatic",
      reduceMotion: "on",
      bigLightsSwitch: undefined,
    };
    shownTablet = { ...tablet, ...(old as unknown as Partial<ClientInfo>) };
    await refreshClients();
    await openDetails(tablet.name);
    expect(dialog()!.textContent).toContain(
      "Update Sanctum in your home to change these settings.",
    );
    expect(dialog()!.querySelector("[role=switch]")).toBeNull();
  });

  it("turns a device's big lights switch on and off under Extras, on its own", async () => {
    await openDetails(tablet.name);
    expect(
      [...dialog()!.querySelectorAll("h3")].map((each) => each.textContent),
    ).toEqual(["Effects and Motion", "Extras"]);
    expect(isOn("Big lights switch")).toBe(false);
    expect(
      document.getElementById(
        toggle("Big lights switch").getAttribute("aria-describedby")!,
      )!.textContent,
    ).toContain("one big switch for its lights");

    await act(async () => toggle("Big lights switch").click());
    expect(drawing).toEqual([{ id: "tablet", bigLightsSwitch: true }]);
    expect(isOn("Big lights switch")).toBe(true);
    expect(isOn("Reduce effects")).toBe(false);
    await act(async () => toggle("Big lights switch").click());
    expect(drawing.at(-1)).toEqual({ id: "tablet", bigLightsSwitch: false });
    expect(isOn("Big lights switch")).toBe(false);
  });

  it("says to update for the big lights switch on a core from before it, keeping the other two", async () => {
    shownTablet = {
      ...tablet,
      bigLightsSwitch: undefined as unknown as boolean,
    };
    await refreshClients();
    await openDetails(tablet.name);
    expect(toggle("Reduce effects").getAttribute("role")).toBe("switch");
    expect(
      [...dialog()!.querySelectorAll("label")].map((each) => each.textContent),
    ).not.toContain("Big lights switch");
    expect(dialog()!.textContent).toContain(
      "Update Sanctum in your home to change these settings.",
    );
  });

  it("takes the next press while devices are still being read after a save", async () => {
    await openDetails(tablet.name);
    await act(async () => toggle("Reduce effects").click());
    const reading = new Promise<never>(() => {});
    vi.mocked(coreJson).mockImplementation(async (path, init) => {
      if (
        path === "/api/auth/clients" ||
        path === "/api/people" ||
        path === "/api/displays"
      ) {
        return reading;
      }
      drawing.push(init?.json);
      shownTablet = { ...shownTablet, ...(init?.json as SetClientDrawing) };
      return shownTablet;
    });
    await act(async () => toggle("Reduce motion").click());
    expect(drawing.at(-1)).toEqual({ id: "tablet", reduceMotion: true });
    expect(isOn("Reduce effects")).toBe(true);
    expect(isOn("Reduce motion")).toBe(true);
  });
});
