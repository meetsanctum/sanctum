// @vitest-environment jsdom
import type { ClientInfo, Me } from "@meetsanctum/auth-protocol";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// How this client draws as set for it: from the copy it keeps before it
// knows Me, then as Me says.

const stored = new Map<string, string>();
const readStored = vi.fn(async (key: string) => stored.get(key) ?? null);
vi.mock("../src/shell", () => ({
  getShell: () => ({
    preferences: {
      get: readStored,
      set: async (key: string, value: string) => void stored.set(key, value),
    },
  }),
}));

const client: ClientInfo = {
  id: "display",
  name: "Office Display",
  kind: "shared",
  platform: "android",
  transport: "pinned",
  address: null,
  personId: null,
  createdAt: "2026-11-25T08:00:00Z",
  lastSeenAt: null,
  connectedSince: null,
  current: true,
  reduceEffects: false,
  reduceMotion: false,
  bigLightsSwitch: false,
};

const me = (changes: Partial<ClientInfo>): Me => ({
  client: { ...client, ...changes },
  person: null,
});

let drawing: typeof import("../src/drawing");

function Probe(props: { me?: Me }) {
  drawing.useDrawing(props.me);
  return null;
}

let stop: () => void;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  stored.clear();
  readStored.mockReset();
  vi.resetModules();
  drawing = await import("../src/drawing");
  const { followEffects } = await import("../src/effects");
  stop = followEffects({
    location: { search: "" },
    document,
  } as unknown as Window);
});
afterEach(() => {
  stop();
  delete document.documentElement.dataset.effects;
  delete document.documentElement.dataset.motion;
  vi.unstubAllGlobals();
});

const html = () => ({ ...document.documentElement.dataset });

it("draws as its kept copy says before it knows Me", async () => {
  stored.set(
    "drawing",
    JSON.stringify({ reduceEffects: true, reduceMotion: false }),
  );
  await drawing.followStoredDrawing();
  expect(html()).toMatchObject({ effects: "reduced" });
  expect(html().motion).toBeUndefined();
});

it("leaves a copy it can't read to Me", async () => {
  stored.set("drawing", '{"effects":"on","motion":"on"}');
  await drawing.followStoredDrawing();
  stored.set("drawing", '{"reduceEffects":"yes","reduceMotion":true}');
  await drawing.followStoredDrawing();
  stored.set("drawing", "not json");
  await drawing.followStoredDrawing();
  expect(html().effects).toBeUndefined();
  expect(html().motion).toBeUndefined();
});

it("draws as Me says and keeps a copy", async () => {
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe />));
  expect(stored.has("drawing")).toBe(false);

  await act(async () =>
    root.render(<Probe me={me({ reduceEffects: true, reduceMotion: true })} />),
  );
  expect(html()).toMatchObject({ effects: "reduced", motion: "reduced" });
  expect(JSON.parse(stored.get("drawing")!)).toEqual({
    reduceEffects: true,
    reduceMotion: true,
    bigLightsSwitch: false,
  });

  await act(async () =>
    root.render(
      <Probe me={me({ reduceEffects: true, reduceMotion: false })} />,
    ),
  );
  expect(html()).toMatchObject({ effects: "reduced" });
  expect(html().motion).toBeUndefined();
  expect(JSON.parse(stored.get("drawing")!)).toEqual({
    reduceEffects: true,
    reduceMotion: false,
    bigLightsSwitch: false,
  });
  await act(async () => root.unmount());
});

it("keeps drawing as Me says when reading the stored copy finishes later", async () => {
  let finishRead!: (copy: string) => void;
  readStored.mockReturnValueOnce(
    new Promise<string>((resolve) => {
      finishRead = resolve;
    }),
  );
  const reading = drawing.followStoredDrawing();
  const root = createRoot(document.createElement("div"));
  try {
    await act(async () =>
      root.render(<Probe me={me({ reduceMotion: true })} />),
    );

    finishRead(JSON.stringify({ reduceEffects: true, reduceMotion: false }));
    await reading;

    expect(html().effects).toBeUndefined();
    expect(html().motion).toBe("reduced");
  } finally {
    await act(async () => root.unmount());
  }
});

it("leaves the look as it is where Me says something other than on or off", async () => {
  const root = createRoot(document.createElement("div"));
  const old = { reduceEffects: "automatic", reduceMotion: "automatic" };
  await act(async () =>
    root.render(<Probe me={me(old as unknown as Partial<ClientInfo>)} />),
  );
  expect(html().effects).toBeUndefined();
  expect(stored.has("drawing")).toBe(false);
  await act(async () => root.unmount());
});

function BigSwitchProbe(props: { me?: Me; seen: boolean[] }) {
  drawing.useDrawing(props.me);
  props.seen.push(drawing.useBigLightsSwitch());
  return null;
}

it("leads rooms' pages with the big lights switch as Me says, and keeps it in the copy", async () => {
  const seen: boolean[] = [];
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<BigSwitchProbe seen={seen} />));
  expect(seen.at(-1)).toBe(false);

  await act(async () =>
    root.render(
      <BigSwitchProbe me={me({ bigLightsSwitch: true })} seen={seen} />,
    ),
  );
  expect(seen.at(-1)).toBe(true);
  expect(JSON.parse(stored.get("drawing")!)).toMatchObject({
    bigLightsSwitch: true,
  });

  await act(async () =>
    root.render(
      <BigSwitchProbe me={me({ bigLightsSwitch: false })} seen={seen} />,
    ),
  );
  expect(seen.at(-1)).toBe(false);
  await act(async () => root.unmount());
});

it("takes the big lights switch from its kept copy, and leaves it off in a copy from before it", async () => {
  stored.set(
    "drawing",
    JSON.stringify({
      reduceEffects: false,
      reduceMotion: false,
      bigLightsSwitch: true,
    }),
  );
  await drawing.followStoredDrawing();
  const seen: boolean[] = [];
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<BigSwitchProbe seen={seen} />));
  expect(seen.at(-1)).toBe(true);

  stored.set(
    "drawing",
    JSON.stringify({ reduceEffects: false, reduceMotion: false }),
  );
  await act(async () => drawing.followStoredDrawing());
  expect(seen.at(-1)).toBe(false);
  await act(async () => root.unmount());
});
