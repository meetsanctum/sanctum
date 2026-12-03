// @vitest-environment jsdom
import type {
  AppInfo,
  DeviceInfo,
  Hearing,
  LiveMessage,
} from "@meetsanctum/app-sdk";
import {
  AppScope,
  type AppClient,
  type LiveListener,
  type PageProps,
} from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AssistantModel } from "../../src/index";
import ui from "../../src/ui/index";

// The Assistant's page: how speech recognition is getting on, its smart
// speakers by room, opening each in the shell, the home's language, and
// Setup.

const speaker = (
  id: string,
  name: string,
  roomId: string | null,
  options: { muted?: boolean; offline?: boolean; listens?: boolean } = {},
): DeviceInfo =>
  ({
    id,
    name,
    roomId,
    availability: options.offline ? "offline" : "online",
    capabilities: [
      {
        id: "audio",
        kind: "audio",
        features: {
          listens: options.listens ?? true,
          announces: true,
          mutes: true,
        },
        state: { muted: options.muted ?? false },
      },
    ],
  }) as unknown as DeviceInfo;

const lamp = {
  id: "lamp",
  name: "Desk Lamp",
  roomId: "office",
  availability: "online",
  capabilities: [{ id: "light", kind: "light", features: {}, state: {} }],
} as unknown as DeviceInfo;

function fakeClient(options: {
  hearing: Hearing;
  devices?: DeviceInfo[];
  /** The home's AI model, none unless said. */
  source?: AssistantModel["source"];
}) {
  const app = {
    id: "sanctum.assistant",
    name: "Assistant",
    version: "0.2.0",
    pages: ["main", "setup"],
    permissions: [],
  } as unknown as AppInfo;
  const listeners = new Set<LiveListener>();
  const call = vi.fn(async () => ({ source: options.source ?? null }));
  const client = {
    app,
    call,
    hearing: async () => options.hearing,
    devices: vi.fn(async () => options.devices ?? []),
    places: async () => ({
      home: { name: "Home" },
      floors: [],
      rooms: [
        { id: "office", name: "Office", floorId: null },
        { id: "kitchen", name: "Kitchen", floorId: null },
      ],
      zones: [],
    }),
    subscribe: (listener: LiveListener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as AppClient;
  const push = (message: LiveMessage) =>
    act(() => {
      for (const listener of listeners) listener.message?.(message);
    });
  return { client, call, push };
}

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function pageProps() {
  return {
    params: {},
    open: vi.fn(),
    back: vi.fn(),
    openSettings: vi.fn(),
    openDevice: vi.fn(),
    openHousehold: vi.fn(),
    openAiModels: vi.fn(),
    addDevices: vi.fn(),
  } satisfies PageProps;
}

async function show(
  client: AppClient,
  page = "main",
  props: PageProps = pageProps(),
) {
  const Page = ui.pages[page]!;
  await act(async () => {
    root.render(
      <AppScope client={client}>
        <Page {...props} />
      </AppScope>,
    );
  });
  return props;
}

const text = () => container.textContent ?? "";
const button = (name: string) =>
  [...container.querySelectorAll("button")].find((each) =>
    each.textContent?.includes(name),
  )!;
const press = (name: string) => act(() => button(name).click());

const office = speaker("office-speaker", "Office Speaker", "office");
const playback = speaker("playback", "Playback only", null, { listens: false });

describe("the Assistant's page", () => {
  it("shows a failed settings load and clears the alert after retrying", async () => {
    const { client } = fakeClient({
      hearing: {
        state: "ready",
        language: "en",
        speechLanguage: "en",
        activeLanguage: "en",
      },
      devices: [office],
    });
    vi.mocked(client.devices).mockRejectedValueOnce(new Error("offline"));
    await show(client);

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "The Assistant's settings didn't load",
    );
    await press("Try again");

    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(text()).toContain("Ready in English");
  });

  it("says it's ready, with something to try in a speaker's room", async () => {
    const { client } = fakeClient({
      hearing: {
        state: "ready",
        language: "en",
        speechLanguage: "en",
        activeLanguage: "en",
      },
      devices: [office, lamp],
    });
    await show(client);

    expect(text()).toContain("Control your home with your voice");
    expect(text()).toContain("Try “Turn off the Office lights”.");
    expect(text()).toContain("Ready in English");
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(text()).toContain("“Turn on the Office lights”");
    expect(text()).toContain(
      "“Make it cosy in here”Anything else needs an AI model",
    );
  });

  it("lists only smart speakers, by room and what stops them, and opens each in the shell", async () => {
    const muted = speaker("b", "Bedroom Speaker", "kitchen", { muted: true });
    const { client } = fakeClient({
      hearing: {
        state: "ready",
        language: "en",
        speechLanguage: "en",
        activeLanguage: "en",
      },
      devices: [
        office,
        lamp,
        playback,
        speaker("k", "Kitchen Speaker", null),
        {
          ...muted,
          capabilities: [
            { ...playback.capabilities[0]!, id: "playback" },
            ...muted.capabilities,
          ],
        },
        speaker("u", "Upstairs Speaker", "office", { offline: true }),
      ],
    });
    const props = await show(client);

    expect(text()).not.toContain("Desk Lamp");
    expect(text()).not.toContain("Playback only");
    expect(text()).toContain("Office SpeakerOffice");
    expect(text()).toContain(
      "Kitchen SpeakerNo room · say the room when you ask",
    );
    expect(text()).toContain(
      "Bedroom SpeakerKitchen · Microphones off · turn them on from its page",
    );
    expect(text()).toContain(
      "Upstairs SpeakerOffice · Not responding · check its power",
    );

    await press("Office Speaker");
    expect(props.openDevice).toHaveBeenCalledWith("office-speaker");
    await press("Add a smart speaker");
    expect(props.addDevices).toHaveBeenCalledOnce();
  });

  it("applies live changes over an older speaker, hearing and room snapshot", async () => {
    const { client, push } = fakeClient({
      hearing: {
        state: "downloading",
        language: "en",
        speechLanguage: "en",
        activeLanguage: null,
      },
    });
    let finishDevices!: (devices: DeviceInfo[]) => void;
    const devices = new Promise<DeviceInfo[]>((resolve) => {
      finishDevices = resolve;
    });
    vi.mocked(client.devices).mockReturnValueOnce(devices);
    await show(client);

    push({ type: "device", id: "removed", device: null });
    push({
      type: "device",
      id: office.id,
      device: speaker(office.id, office.name, office.roomId, { muted: true }),
    });
    const places = await client.places();
    push({
      type: "places",
      places: {
        ...places,
        rooms: [{ id: "office", name: "Study", floorId: null }],
      },
    });
    push({
      type: "hearing",
      hearing: {
        state: "ready",
        language: "en",
        speechLanguage: "en",
        activeLanguage: "en",
      },
    });
    await act(async () =>
      finishDevices([office, speaker("removed", "Removed Speaker", null)]),
    );

    // Its one speaker is muted now, which the card says over ready.
    expect(text()).toContain("Microphones off");
    expect(text()).toContain("Office SpeakerStudy · Microphones off");
    expect(text()).not.toContain("Removed Speaker");
  });

  it("asks for a smart speaker when there's none, with no list of them", async () => {
    const { client } = fakeClient({
      hearing: {
        state: "no_speaker",
        language: "en",
        speechLanguage: "en",
        activeLanguage: null,
      },
      devices: [lamp],
    });
    const props = await show(client);

    expect(text()).toContain("No smart speaker yet");
    // One thing to do: nothing else until a speaker listens.
    for (const section of [
      "Smart speakers",
      "Setup",
      "Language",
      "What you can say",
    ]) {
      expect(text()).not.toContain(section);
    }
    expect(button("Add a smart speaker").dataset.variant).toBe("default");
    await press("Add a smart speaker");
    expect(props.addDevices).toHaveBeenCalledOnce();
  });

  it("says the microphones are off when every online speaker is muted", async () => {
    const { client, push } = fakeClient({
      hearing: {
        state: "ready",
        language: "en",
        speechLanguage: "en",
        activeLanguage: "en",
      },
      devices: [
        speaker(office.id, office.name, office.roomId, { muted: true }),
        speaker("kitchen-speaker", "Kitchen Speaker", "kitchen", {
          offline: true,
        }),
      ],
    });
    await show(client);

    expect(container.querySelector("h2")?.textContent).toBe("Microphones off");
    expect(text()).not.toContain("Ready in English");

    push({ type: "device", id: office.id, device: office });
    expect(text()).toContain("Ready in English");
    expect(text()).not.toContain("Microphones off");

    push({
      type: "device",
      id: office.id,
      device: { ...office, availability: "offline" },
    });
    expect(text()).not.toContain("Microphones off");
  });

  it("says moods can't be used by voice when they were left out", async () => {
    const { client } = fakeClient({
      hearing: {
        state: "ready",
        language: "en",
        speechLanguage: "en",
        activeLanguage: "en",
        leftOut: ["mood"],
      },
      devices: [office],
    });
    await show(client);

    expect(text()).toContain("Ready in English");
    expect(text()).toContain("Moods can't be used by voice: too many names.");
  });

  it("names each step while it gets ready, and follows it live", async () => {
    const { client, push } = fakeClient({
      hearing: {
        state: "downloading",
        language: "en",
        speechLanguage: "en",
        activeLanguage: null,
      },
      devices: [office],
    });
    await show(client);

    expect(text()).toContain("Getting ready to listen");
    expect(
      container
        .querySelector('[role="progressbar"]')
        ?.getAttribute("aria-label"),
    ).toBe("Downloading speech recognition for English");

    push({
      type: "hearing",
      hearing: {
        state: "learning",
        language: "en",
        speechLanguage: "en",
        activeLanguage: null,
      },
    });
    expect(
      container
        .querySelector('[role="progressbar"]')
        ?.getAttribute("aria-label"),
    ).toBe("Learning your rooms and lights");

    push({
      type: "hearing",
      hearing: {
        state: "ready",
        language: "en",
        speechLanguage: "en",
        activeLanguage: "en",
      },
    });
    expect(text()).toContain("Ready in English");
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
  });

  it("stops and centres the progress segment when Reduce motion is turned on", async ({
    onTestFinished,
  }) => {
    const { client } = fakeClient({
      hearing: {
        state: "downloading",
        language: "en",
        speechLanguage: "en",
        activeLanguage: null,
      },
      devices: [office],
    });
    const original = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "animate",
    );
    const cancel = vi.fn();
    const animate = vi.fn(() => ({ cancel }));
    Object.defineProperty(Element.prototype, "animate", {
      configurable: true,
      value: animate,
    });
    onTestFinished(() => {
      delete document.documentElement.dataset.motion;
      if (original)
        Object.defineProperty(Element.prototype, "animate", original);
      else Reflect.deleteProperty(Element.prototype, "animate");
    });

    await show(client);

    const segment = container.querySelector('[role="progressbar"] > span');
    expect(animate).toHaveBeenCalledExactlyOnceWith(
      [{ transform: "translateX(-100%)" }, { transform: "translateX(334%)" }],
      expect.objectContaining({ iterations: Infinity }),
    );
    expect(animate.mock.contexts[0]).toBe(segment);
    expect(segment?.classList.contains("ml-[35%]")).toBe(false);
    expect(cancel).not.toHaveBeenCalled();

    await act(async () => {
      document.documentElement.dataset.motion = "reduced";
    });

    expect(cancel).toHaveBeenCalledOnce();
    expect(animate).toHaveBeenCalledOnce();
    expect(segment?.classList.contains("ml-[35%]")).toBe(true);
  });

  it("says why it can't listen, and leaves its being off to the shell", async () => {
    const { client } = fakeClient({
      hearing: {
        state: "failed",
        language: "en",
        speechLanguage: "en",
        activeLanguage: null,
        failure: "assistant_off",
      },
      devices: [office],
    });
    await show(client);

    // The shell's notice says it's paused and opens its settings.
    expect(text()).not.toContain("The Assistant is off");
    expect(button("Open settings")).toBeUndefined();
    expect(text()).toContain("Language");

    const memory = fakeClient({
      hearing: {
        state: "failed",
        language: "en",
        speechLanguage: "en",
        activeLanguage: null,
        failure: "memory",
      },
      devices: [office],
    });
    await show(memory.client);
    expect(text()).toContain("Not enough memory for speech recognition");
    expect(button("Open settings")).toBeUndefined();
  });

  it("shows the language speakers use, links to Household, and follows a switch", async () => {
    const { client, push } = fakeClient({
      hearing: {
        state: "ready",
        language: "en",
        speechLanguage: "en",
        activeLanguage: "en",
      },
      devices: [office],
    });
    const props = await show(client);
    expect(container.querySelector("select")).toBeNull();
    expect(text()).toContain("English");
    await press("Change in Household");
    expect(props.openHousehold).toHaveBeenCalledOnce();

    push({
      type: "hearing",
      hearing: {
        state: "downloading",
        language: "de",
        speechLanguage: "de",
        activeLanguage: "en",
      },
    });
    expect(text()).toContain("Switching to Deutsch");
    expect(text()).toContain("English keeps working until then.");
    expect(text()).toContain("“Turn off the lights”");
    expect(text()).not.toContain("Deutsch keeps working");

    push({
      type: "hearing",
      hearing: {
        state: "ready",
        language: "de",
        speechLanguage: "de",
        activeLanguage: "de",
      },
    });
    expect(text()).toContain("Ready in Deutsch");
    expect(text()).toContain(
      "Try “Mach das Licht aus” at a speaker in Office.",
    );
  });

  it("says when smart speakers speak English in place of the home's language", async () => {
    const { client } = fakeClient({
      hearing: {
        state: "ready",
        language: "de",
        speechLanguage: "en",
        activeLanguage: "en",
      },
      devices: [office],
    });
    await show(client);
    expect(text()).toContain(
      "Deutsch isn’t available for speech, so smart speakers speak English.",
    );
    expect(text()).toContain("Ready in English");
    expect(text()).toContain("Try “Turn off the Office lights”.");
    expect(
      [...container.querySelectorAll('[lang="en"]')].map(
        (span) => span.textContent,
      ),
    ).toContain("Turn off the Office lights");
  });

  it("shows the active language when opened mid-switch", async () => {
    const { client } = fakeClient({
      hearing: {
        state: "downloading",
        language: "de",
        speechLanguage: "de",
        activeLanguage: "en",
      },
      devices: [office],
    });
    await show(client);
    expect(text()).toContain("Switching to Deutsch");
    expect(text()).toContain("English keeps working");

    await show(client, "setup", { ...pageProps(), params: { step: "try" } });
    expect(text()).toContain("“Turn off the Office lights”");
  });

  it("opens Setup", async () => {
    const { client } = fakeClient({
      hearing: {
        state: "ready",
        language: "en",
        speechLanguage: "en",
        activeLanguage: "en",
      },
      devices: [office],
    });
    const props = await show(client);

    await press("Set up");
    expect(props.open).toHaveBeenCalledWith("setup");
  });
});

describe("Setup", () => {
  it("shows what to try while speech recognition downloads for the first time", async () => {
    const { client } = fakeClient({
      hearing: {
        state: "downloading",
        language: "de",
        speechLanguage: "de",
        activeLanguage: null,
      },
      devices: [office],
    });
    await show(client, "setup");

    expect(
      [...container.querySelectorAll('p[lang="de"]')].map(
        (each) => each.textContent,
      ),
    ).toEqual(["Deutsch", "“Mach das Licht aus”"]);
    expect(text()).toContain(
      "At a speaker in Office, say its wake word first.",
    );
    expect(
      container
        .querySelector('[role="progressbar"]')
        ?.getAttribute("aria-label"),
    ).toBe("Downloading speech recognition for Deutsch");
  });

  it("shows the language with a link to Household, what to try and the speakers", async () => {
    const { client, call } = fakeClient({
      hearing: {
        state: "ready",
        language: "en",
        speechLanguage: "en",
        activeLanguage: "en",
      },
      devices: [office],
    });
    const props = await show(client, "setup");

    expect(text()).toContain("Try it");
    expect(text()).toContain("English");
    expect(text()).toContain("Office Speaker");
    await press("Change in Household");
    expect(props.openHousehold).toHaveBeenCalledOnce();
    // It only reads which model answers.
    expect(call.mock.calls).toEqual([["assistant.model", {}]]);

    await press("Done");
    expect(props.back).toHaveBeenCalledOnce();
  });

  it("offers a smart speaker when there's none", async () => {
    const { client } = fakeClient({
      hearing: {
        state: "ready",
        language: "en",
        speechLanguage: "en",
        activeLanguage: "en",
      },
      devices: [],
    });
    const props = await show(client, "setup");

    expect(text()).toContain("No smart speaker yet");
    await press("Add a smart speaker");
    expect(props.addDevices).toHaveBeenCalledWith();
  });

  it("asks for a room before suggesting a first command for a speaker without one", async () => {
    const { client } = fakeClient({
      hearing: {
        state: "ready",
        language: "de",
        speechLanguage: "de",
        activeLanguage: "de",
      },
      devices: [speaker("unplaced", "Unplaced Speaker", null)],
    });
    await show(client, "setup", { ...pageProps(), params: { step: "try" } });
    expect(text()).toContain(
      "Assign a room to a smart speaker to try a command.",
    );
    expect(text()).not.toContain("“Mach das Licht aus”");
  });
});

describe("the AI model section", () => {
  const ready: Hearing = {
    state: "ready",
    language: "en",
    speechLanguage: "en",
    activeLanguage: "en",
  } as Hearing;
  const office = speaker("s", "Office Speaker", "office");
  const sectionText = () =>
    [...container.querySelectorAll("section")].find(
      (each) => each.querySelector("h2")?.textContent === "AI model",
    )?.textContent ?? "";

  it.each([
    [
      "a model in the home",
      { name: "Office Mac", model: "Qwen3 8B", inHome: true },
      "Qwen3 8BOffice Mac · stays in your home",
    ],
    [
      "a provider",
      { name: "OpenRouter", model: "Claude Haiku 4.5", inHome: false },
      "Claude Haiku 4.5OpenRouter · what you ask it leaves your home",
    ],
  ])(
    "names %s and where it runs, and opens AI Models",
    async (_case, source, line) => {
      const { client } = fakeClient({
        hearing: ready,
        devices: [office],
        source,
      });
      const props = await show(client);
      expect(sectionText()).toContain(line);
      expect(sectionText()).toContain(
        "It can get things wrong: “Put it back” undoes its light changes.",
      );
      expect(text()).toContain(
        "Anything else goes to the AI model, and takes a few seconds longer",
      );
      await press(source.model);
      expect(props.openAiModels).toHaveBeenCalledOnce();
    },
  );

  it("says when the model isn't answering", async () => {
    const { client } = fakeClient({
      hearing: ready,
      devices: [office],
      source: {
        name: "Office Mac",
        model: "Qwen3 8B",
        inHome: true,
        downSince: new Date(Date.now() - 60_000).toISOString(),
      },
    });
    await show(client);
    expect(sectionText()).toMatch(/Office Mac · not answering since \S+/);
    expect(sectionText()).toContain(
      "Simple commands still work. For anything else, it says the AI model isn't answering.",
    );
  });

  it("offers to choose one when there's none", async () => {
    const { client } = fakeClient({ hearing: ready, devices: [office] });
    const props = await show(client);
    expect(sectionText()).toContain(
      "Simple commands onlyWith an AI model, it can answer anything else too.",
    );
    await press("Choose a model");
    expect(props.openAiModels).toHaveBeenCalledOnce();
  });

  it("gives Setup something only the model answers", async () => {
    const source = { name: "Office Mac", model: "Qwen3 8B", inHome: true };
    const { client } = fakeClient({
      hearing: ready,
      devices: [office],
      source,
    });
    await show(client, "setup");
    expect(text()).toContain("“Make it cosy in the Office”");
    expect(text()).toContain("after five, the speaker says “One moment”.");
    expect(sectionText()).toContain("Qwen3 8BOffice Mac · stays in your home");
    // Setup leaves out what the model does; the page says it.
    expect(sectionText()).not.toContain("It can get things wrong");

    act(() => root.unmount());
    root = createRoot(container);
    const without = fakeClient({ hearing: ready, devices: [office] });
    await show(without.client, "setup");
    expect(text()).not.toContain("Make it cosy");
    expect(text()).toContain("Choose a model");
  });
});
