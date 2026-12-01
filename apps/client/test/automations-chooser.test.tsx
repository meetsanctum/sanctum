// @vitest-environment jsdom
import type { PieceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Chooser } from "../src/automations/chooser";
import { manual, names, places } from "./automations-fixtures";

let container: HTMLDivElement;
let root: Root;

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

describe("the chooser", () => {
  it("keeps presets with the same translated title separate", async () => {
    const piece: PieceInfo = {
      ...manual,
      id: "lamp.glow",
      app: "sanctum.example",
      title: "Lampe",
      group: null,
      presets: [
        { title: "Leuchten", config: { level: 1 } },
        { title: "Leuchten", config: { level: 2 } },
      ],
    };
    const other = { ...piece, id: "lamp.dim", title: "Dimmen", presets: [] };
    const pick = vi.fn();
    const render = async (pieces: PieceInfo[]) => {
      await act(async () =>
        root.render(
          <Chooser
            kind="trigger"
            pieces={pieces}
            home={{ places, devices: [], entities: [] }}
            apps={[]}
            names={names}
            onPick={pick}
            onClose={() => {}}
          />,
        ),
      );
    };
    const sameTitle = () =>
      [...document.querySelectorAll<HTMLButtonElement>("button")].filter(
        (row) => row.textContent?.startsWith("Leuchten"),
      );

    await render([piece, other]);
    expect(sameTitle()).toHaveLength(2);
    for (const row of sameTitle()) await act(async () => row.click());
    expect(pick.mock.calls.map(([node]) => node.config)).toEqual([
      { level: 1 },
      { level: 2 },
    ]);

    await render([other]);
    expect(sameTitle()).toHaveLength(0);
  });
});
