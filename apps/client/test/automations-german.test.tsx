// @vitest-environment jsdom
import type { Language } from "@meetsanctum/app-sdk";
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { untranslatedEntries } from "@meetsanctum/app-sdk/words";
import { createLiveFeed, LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { stepsLine } from "../src/automations/list";
import { AutomationsPage } from "../src/automations/page";
import { problemText } from "../src/automations/problems";
import {
  appGroup,
  compareGroups,
  coreGroup,
  formatDays,
  formatOffset,
} from "../src/automations/sentences";
import { listStatus, momentWords } from "../src/automations/when";
import { de } from "../src/automations/words.de";
import { en } from "../src/automations/words.en";
import { CoreError, coreJson } from "../src/core-fetch";
import type { useDevices } from "../src/use-devices";
import { germanProblems } from "./german-smoke";
import {
  devices,
  names,
  pieces,
  places,
  runMood,
  workflow,
  workflowRun,
} from "./automations-fixtures";

// Automations in German: every entry worded, what its helpers say, and an
// automation's page with its history marked as German.

vi.mock("../src/core-fetch", async (original) => ({
  ...(await original<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

it("words every entry in German", () => {
  // Why it can't run, a problem's line and what to do, as two sentences.
  expect(untranslatedEntries(en, de, ["Automation", "7. 8"])).toEqual([]);
});

const movie = workflow({
  id: "movie",
  name: "Movie night",
  graph: {
    version: 1,
    nodes: [{ id: "t", kind: "trigger", piece: "manual", config: {} }],
    edges: [],
  },
});

it("says days, offsets, groups and problems in German", () => {
  expect(formatDays("de", ["fri"], "card")).toBe("Freitags");
  expect(formatOffset("de", -15, "card")).toBe("15 Min. vorher");
  expect(
    [
      coreGroup("de", "By hand"),
      appGroup("sanctum.example", "Zeit"),
      coreGroup("de", "Lights"),
      coreGroup("de", "Time"),
    ]
      .sort(compareGroups("de"))
      .map(({ id }) => id),
  ).toEqual([
    "core:Time",
    "core:Lights",
    "app:sanctum.example",
    "core:By hand",
  ]);
  const permission = "devices.read:button";
  expect(
    problemText(
      "de",
      {
        node: "n",
        field: null,
        code: "not_held",
        app: "sanctum.example",
        permission,
      },
      {
        ...names,
        app: (id) => (id === "sanctum.example" ? "Beispiel" : undefined),
      },
    ),
  ).toBe("Beispiel hat „Sehen, wann deine Taster gedrückt werden“ nicht");
});

it("joins steps in German with only a leading article made small", () => {
  expect(
    de.andThen(
      "Das Licht im Raum Office einschalten",
      "Das Licht im Raum Office dimmen",
    ),
  ).toBe(
    "Das Licht im Raum Office einschalten, dann das Licht im Raum Office dimmen",
  );
  expect(de.andThen("Fokus starten", "Ruhiger Hafen starten")).toBe(
    "Fokus starten, dann Ruhiger Hafen starten",
  );
  expect(de.andThen("Fokus starten", "Alle Lichter ausschalten")).toBe(
    "Fokus starten, dann alle Lichter ausschalten",
  );
});

it("keeps a saved name at the start of a later German step", () => {
  const automation = workflow({
    id: "lights-and-mood",
    name: "Lights and mood",
    graph: {
      version: 1,
      nodes: [
        { id: "one", kind: "step", piece: "lights", config: {} },
        { id: "two", kind: "step", piece: "lights", config: {} },
        {
          id: "three",
          kind: "step",
          piece: runMood.id,
          app: runMood.app ?? undefined,
          config: { id: "focus" },
        },
      ],
      edges: [],
    },
  });
  const lights = {
    ...pieces.find((piece) => piece.id === "lights")!,
    sentence: "Das Licht einschalten",
  };
  expect(
    stepsLine(
      "de",
      automation,
      [lights, { ...runMood, sentence: "{id} starten" }],
      {
        ...names,
        entity: () => "Die Ruhe",
      },
    ),
  ).toBe(
    "Das Licht einschalten, dann das Licht einschalten, dann Die Ruhe starten",
  );
});

it("says in German when runs were", () => {
  const clock = homeClock({ language: "de" });
  const now = new Date("2026-10-30T14:32:00");
  const at = new Date("2026-10-29T07:30:00");
  expect(momentWords(clock, at, now)).toBe("Gestern um 07:30");
  const lastRun = { id: "r", status: "failed", at: at.toISOString() } as const;
  expect(listStatus(clock, { ...movie, lastRun }, { now })?.text).toBe(
    "Gestern fehlgeschlagen",
  );
});

function mountAutomation() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const live = createLiveFeed();
  const show = (language: Language) =>
    act(async () =>
      root.render(
        <LanguageProvider language={language}>
          <AutomationsPage
            page="automation"
            params={{ id: "movie" }}
            open={() => {}}
            back={() => {}}
            apps={[]}
            devices={
              { places, devices } as unknown as ReturnType<typeof useDevices>
            }
            live={live}
            openAppSettings={() => {}}
            openStatus={() => {}}
            ask={async () => true}
          />
        </LanguageProvider>,
      ),
    );
  const close = () => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  };
  return { container, show, close };
}

it("shows an automation's page and its history in German", async () => {
  vi.mocked(coreJson).mockImplementation(async (path) => {
    if (path === "/api/workflows") return [movie];
    if (path === "/api/workflows/pieces") return pieces;
    return path.startsWith("/api/workflows/runs") ? [workflowRun()] : [];
  });
  const { container, show, close } = mountAutomation();
  try {
    await show("de");
    await vi.waitFor(() =>
      expect(container.textContent).toContain("Auf Kitchen tablet ausgeführt"),
    );
    const history = container.querySelector("#automation-history")!;
    expect(history.textContent).toBe("Verlauf");
    expect(history.closest("[lang]")?.getAttribute("lang")).toBe("de");
    expect(germanProblems(container)).toEqual([]);
  } finally {
    close();
  }
});

it("rewords a visible history error when the language changes without fetching history again", async () => {
  const runs = "/api/workflows/runs?workflow=movie";
  vi.mocked(coreJson)
    .mockClear()
    .mockImplementation(async (path) => {
      if (path === "/api/workflows") return [movie];
      if (path === "/api/workflows/pieces") return pieces;
      if (path === runs) throw new CoreError(404, "not_found");
      return [];
    });
  const { container, show, close } = mountAutomation();
  const historyRequests = () =>
    vi.mocked(coreJson).mock.calls.filter(([path]) => path === runs).length;
  try {
    await show("en");
    expect(container.textContent).toContain(en.gone);
    const initialRequests = historyRequests();
    await show("de");
    expect(container.textContent).toContain(de.gone);
    expect(historyRequests()).toBe(initialRequests);
  } finally {
    close();
  }
});
