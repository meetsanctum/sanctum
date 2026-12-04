// @vitest-environment jsdom
import type { AppInfo, Language } from "@meetsanctum/app-sdk";
import {
  AppScope,
  LanguageProvider,
  type AppClient,
} from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OllamaStatus } from "../../src/index";
import ui from "../../src/ui/index";

// Ollama's page: what this Sanctum has, the models on it and downloading,
// and those it could download, held back on a processor that's likely too
// slow until the household says Download anyway. Removing a model asks
// first. A German screen words it all in German, with German numbers.

const gb = 1_000_000_000;

const capable = (): OllamaStatus => ({
  isAnswering: true,
  host: {
    processor: { name: "Intel(R) N150", cores: 4, isLikelySlow: false },
    memory: { totalBytes: 16 * gb, roomBytes: 8 * gb },
    storage: { freeBytes: 180 * gb },
  },
  models: [
    {
      id: "qwen3:4b",
      name: "Qwen3 4B",
      sizeBytes: 2.5 * gb,
      memoryBytes: 3.2 * gb,
    },
  ],
  downloads: [
    {
      id: "qwen3:1.7b",
      name: "Qwen3 1.7B",
      completedBytes: 0.6 * gb,
      totalBytes: 1.4 * gb,
      bytesPerSecond: 6_700_000,
    },
  ],
  offered: [
    {
      id: "qwen3:8b",
      name: "Qwen3 8B",
      sizeBytes: 5.2 * gb,
      memoryBytes: 6.5 * gb,
      memory: { neededBytes: 6.5 * gb, roomBytes: 8 * gb, state: "tight" },
      storage: { neededBytes: 5.2 * gb, roomBytes: 178 * gb, state: "fits" },
      fits: true,
    },
  ],
});

const slow = (): OllamaStatus => ({
  isAnswering: true,
  host: {
    processor: { name: "Raspberry Pi 4 Model B", cores: 4, isLikelySlow: true },
    memory: { totalBytes: 8 * gb, roomBytes: 4 * gb },
    storage: { freeBytes: 41 * gb },
  },
  models: [],
  downloads: [],
  offered: [
    {
      id: "qwen3:1.7b",
      name: "Qwen3 1.7B",
      sizeBytes: 1.4 * gb,
      memoryBytes: 2 * gb,
      memory: { neededBytes: 2 * gb, roomBytes: 4 * gb, state: "fits" },
      storage: { neededBytes: 1.4 * gb, roomBytes: 39 * gb, state: "fits" },
      fits: true,
    },
  ],
});

function fakeClient(status: OllamaStatus) {
  const app = {
    id: "sanctum.ollama",
    name: "Ollama",
    version: "0.1.0",
    icon: { glyph: "cpu", color: "iris" },
    pages: ["main"],
    permissions: ["services:ollama"],
    requests: [],
    state: "running",
    settings: null,
    provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
  } as unknown as AppInfo;
  const call = vi.fn(async (action: string) =>
    action === "ollama.status" ? status : {},
  );
  const client = {
    app,
    call,
    subscribe: () => () => {},
  } as unknown as AppClient;
  return { client, call };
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
  vi.useRealTimers();
});

async function show(client: AppClient, language: Language = "en") {
  const Main = ui.pages.main!;
  await act(async () => {
    root.render(
      <LanguageProvider language={language}>
        <AppScope client={client}>
          <Main
            params={{}}
            open={() => {}}
            back={() => {}}
            openSettings={() => {}}
            openDevice={() => {}}
            openHousehold={() => {}}
            openAiModels={() => {}}
            addDevices={() => {}}
          />
        </AppScope>
      </LanguageProvider>,
    );
  });
  return container.textContent ?? "";
}

const button = (name: string) =>
  [...container.querySelectorAll("button")].find(
    (each) => each.textContent === name,
  )!;

describe("Ollama's page", () => {
  it("shows this Sanctum, its models, a download under way and what it could download", async () => {
    const text = await show(fakeClient(capable()).client);

    expect(text).toContain("Processor: Intel(R) N150, 4 cores");
    expect(text).toContain("Memory: 16 GB, with 8 GB free for models");
    expect(text).toContain("Storage: 180 GB free");
    expect(text).toContain("Qwen3 4B2.5 GB · uses about 3.2 GB of memory");
    expect(text).toContain(
      "Downloading · 0.6 of 1.4 GB · about 2 minutes left",
    );
    expect(
      container
        .querySelector('[role="progressbar"]')
        ?.getAttribute("aria-valuenow"),
    ).toBe("43");
    expect(text).toContain("Download a model8 GB of memory free for models");
    expect(text).toContain(
      "Qwen3 8B5.2 GB downloadTight · uses 6.5 of 8 GB memory",
    );
    expect(button("Download").disabled).toBe(false);
  });

  it.each([
    ["en", "Example CPU", "Processor: Example CPU, 1 core."],
    ["en", null, "Processor: 1 core."],
    ["de", "Example CPU", "Prozessor: Example CPU, 1 Kern."],
    ["de", null, "Prozessor: 1 Kern."],
  ] as const)(
    "words one core in %s with processor name %s",
    async (language, name, expected) => {
      const status = slow();
      status.host.processor = { name, cores: 1, isLikelySlow: true };

      expect(await show(fakeClient(status).client, language)).toContain(
        expected,
      );
    },
  );

  it("holds downloads back on a processor that's likely too slow until Download anyway", async () => {
    const { client, call } = fakeClient(slow());
    const text = await show(client);

    expect(text).toContain(
      "Processor: Raspberry Pi 4 Model B, 4 cores. Likely too slow",
    );
    expect(text).toContain("Qwen3 1.7B1.4 GB downloadUses 2 of 4 GB memory");
    expect(button("Download").disabled).toBe(true);

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[role="switch"]')!.click();
    });
    await act(async () => button("Download").click());

    expect(call).toHaveBeenCalledWith("ollama.download", {
      model: "qwen3:1.7b",
      anyway: true,
    });
  });

  it("shows the result of a progress poll that takes longer than the polling interval", async () => {
    vi.useFakeTimers();
    const { client, call } = fakeClient(capable());
    await show(client);
    let respond!: (status: OllamaStatus) => void;
    const response = new Promise<OllamaStatus>(
      (resolve) => (respond = resolve),
    );
    call.mockImplementationOnce(() => response);
    call.mockClear();

    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(call).toHaveBeenCalledTimes(1);

    const updated = capable();
    updated.downloads[0]!.completedBytes = 1 * gb;
    await act(async () => respond(updated));

    expect(container.textContent).toContain("Downloading · 1.0 of 1.4 GB");
  });

  it("clears an initial load error when the next poll succeeds", async () => {
    vi.useFakeTimers();
    const { client, call } = fakeClient(capable());
    call.mockRejectedValueOnce(new Error("offline"));
    await show(client);

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Ollama’s page didn’t load",
    );
    await act(async () => vi.advanceTimersByTimeAsync(15_000));

    expect(call).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector("#ollama-models")?.textContent).toBe(
      "Models on Sanctum",
    );
  });

  it.each([
    { control: "Download", section: "ollama-offered", model: "Qwen3 8B" },
    { control: "Try again", section: "ollama-models", model: "Qwen3 1.7B" },
  ])(
    "shows a refused $control action only in its own section",
    async ({ control, section, model }) => {
      const status = capable();
      status.downloads[0]!.problem = "Ollama lost its connection.";
      const { client, call } = fakeClient(status);
      await show(client);
      call.mockRejectedValueOnce(new Error("refused"));
      await act(async () => button(control).click());

      const alerts = container.querySelectorAll('[role="alert"]');
      expect(alerts).toHaveLength(1);
      expect(
        alerts[0]?.closest("section")?.getAttribute("aria-labelledby"),
      ).toBe(section);
      expect(alerts[0]?.textContent).toContain(`${model} didn’t download`);
    },
  );

  it("names Cancel if clearing a failed download is refused", async () => {
    const status = capable();
    status.downloads[0]!.problem = "Ollama lost its connection.";
    const { client, call } = fakeClient(status);
    await show(client);
    call.mockRejectedValueOnce(new Error("refused"));
    await act(async () => button("Cancel").click());

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Press Cancel again in a moment.",
    );
  });

  it("translates an existing refusal when the screen language changes", async () => {
    const { client, call } = fakeClient(capable());
    await show(client);
    call.mockRejectedValueOnce(new Error("refused"));
    await act(async () => button("Download").click());
    const alert = () => container.querySelector('[role="alert"]')?.textContent;
    expect(alert()).toContain("Qwen3 8B didn’t download");

    await show(client, "de");
    expect(alert()).toContain("Qwen3 8B wurde nicht heruntergeladen");
    expect(alert()).toContain("Versuche es gleich noch einmal.");
  });

  it("still lets someone stop a download when the model list is unavailable", async () => {
    const { client, call } = fakeClient({ ...capable(), isAnswering: false });
    await show(client);

    await act(async () => button("Stop download").click());
    expect(call).toHaveBeenCalledWith("ollama.stop", { model: "qwen3:1.7b" });
  });

  it("shows what each model takes, and keeps one too large listed with Download off", async () => {
    const little = slow();
    little.host.processor.isLikelySlow = false;
    const room = { memory: 4 * gb, storage: 2.4 * gb };
    const offer = (
      name: string,
      sizeBytes: number,
      memoryBytes: number,
      memory: "fits" | "tight" | "tooLarge",
      storage: "fits" | "tight" | "tooLarge",
    ) => ({
      id: name.toLowerCase().replace(/ /g, "-"),
      name,
      sizeBytes,
      memoryBytes,
      memory: {
        neededBytes: memoryBytes,
        roomBytes: room.memory,
        state: memory,
      },
      storage: {
        neededBytes: sizeBytes,
        roomBytes: room.storage,
        state: storage,
      },
      fits: memory !== "tooLarge" && storage !== "tooLarge",
    });
    little.offered = [
      offer("Llama 3.2 3B", 2 * gb, 2.8 * gb, "fits", "tight"),
      offer("Qwen3 4B", 2.5 * gb, 3.2 * gb, "tight", "tooLarge"),
    ];
    const text = await show(fakeClient(little).client);

    expect(text).toContain(
      "Download a model4 GB of memory and 2.4 GB of storage free for models",
    );
    expect(text).toContain(
      "Llama 3.2 3BTight · needs 2 of 2.4 GB storageUses 2.8 of 4 GB memory",
    );
    expect(text).toContain(
      "Qwen3 4BToo large · needs 2.5 of 2.4 GB storageTight · uses 3.2 of 4 GB memory",
    );
    const downloads = [...container.querySelectorAll("button")].filter(
      (each) => each.textContent === "Download",
    );
    expect(downloads.map((each) => each.disabled)).toEqual([false, true]);
    expect(
      [...container.querySelectorAll('svg[role="img"]')].map((each) =>
        each.getAttribute("aria-label"),
      ),
    ).toEqual([
      "Llama 3.2 3B takes 70% of the memory free for models",
      "Qwen3 4B takes 80% of the memory free for models",
    ]);
  });

  it("asks before removing a model", async () => {
    const { client, call } = fakeClient(capable());
    await show(client);

    await act(async () => button("Remove").click());
    expect(container.textContent).toContain(
      "Remove Qwen3 4B? Downloading it again takes a while.",
    );
    expect(call).not.toHaveBeenCalledWith("ollama.remove", expect.anything());
    expect(document.activeElement).toBe(button("Keep it"));
    await act(async () => button("Keep it").click());
    expect(document.activeElement).toBe(button("Remove"));

    await act(async () => button("Remove").click());
    await act(async () => button("Remove").click());
    expect(call).toHaveBeenCalledWith("ollama.remove", { model: "qwen3:4b" });
  });

  it("points to the updated list when a model is already gone at removal", async () => {
    const status = capable();
    const { client, call } = fakeClient(status);
    await show(client);

    await act(async () => button("Remove").click());
    call
      .mockRejectedValueOnce(new Error("not found"))
      .mockResolvedValueOnce({ ...status, models: [] });
    await act(async () => button("Remove").click());

    expect(button("Remove")).toBeUndefined();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Couldn’t confirm that Qwen3 4B was removedCheck the model list before trying again.",
    );
  });
});

describe("Ollama's page in German", () => {
  it("translates the reason an interrupted download failed", async () => {
    const status = capable();
    Object.assign(status.downloads[0]!, {
      problem: "The download broke off",
      problemCode: "interrupted",
    });
    const text = await show(fakeClient(status).client, "de");

    expect(text).toContain(
      "Download fehlgeschlagen: Der Download wurde unterbrochen",
    );
    expect(text).not.toContain("The download broke off");
  });

  it("words this Sanctum, its models and downloads, with German numbers", async () => {
    const text = await show(fakeClient(capable()).client, "de");

    expect(text).toContain("Prozessor: Intel(R) N150, 4 Kerne");
    expect(text).toContain(
      "Arbeitsspeicher: 16 GB, davon 8 GB frei für Modelle",
    );
    expect(text).toContain(
      "Qwen3 4B2,5 GB · nutzt etwa 3,2 GB Arbeitsspeicher",
    );
    expect(text).toContain(
      "Wird heruntergeladen · 0,6 von 1,4 GB · noch etwa 2 Minuten",
    );
    expect(text).toContain(
      "Qwen3 8B5,2 GB zum HerunterladenKnapp · nutzt 6,5 von 8 GB Arbeitsspeicher",
    );
    expect(
      container.querySelector('svg[role="img"]')?.getAttribute("aria-label"),
    ).toBe(
      "Qwen3 8B braucht 81\u00a0% des Arbeitsspeichers, der für Modelle frei ist",
    );
    expect(button("Herunterladen").disabled).toBe(false);
    expect(button("Download stoppen")).toBeDefined();
    expect(container.querySelector("h1")?.textContent).toBe("Ollama");
  });

  it("asks in German before holding downloads back on a slow processor", async () => {
    const text = await show(fakeClient(slow()).client, "de");

    expect(text).toContain("Wahrscheinlich zu langsam");
    expect(text).toContain("Trotzdem herunterladen");
    expect(text).toContain("Noch keine.");
    expect(button("Herunterladen").disabled).toBe(true);
  });
});
