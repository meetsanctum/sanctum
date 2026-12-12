// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ComparisonChart } from "../src/charts";

it("shares one cursor across independently scaled panels and leaves holes in each line", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const box = document.createElement("div");
  const root = createRoot(box);
  const format = {
    gutter: 40,
    shown: (v: number) => v,
    grid: String,
    text: String,
  };
  try {
    await act(async () =>
      root.render(
        <ComparisonChart
          label="Temperatures"
          times={[1, 2, 3]}
          width={350}
          tick={String}
          about={String}
          unknown="–"
          panels={[
            {
              height: 150,
              format,
              series: [
                {
                  name: "Flow",
                  shape: "circle",
                  colour: "green",
                  values: [31, 32, 33],
                },
                {
                  name: "Return",
                  shape: "square",
                  colour: "purple",
                  values: [27, null, 29],
                },
              ],
            },
            {
              height: 90,
              format,
              series: [
                {
                  name: "Outside",
                  shape: "diamond",
                  colour: "cyan",
                  values: [-3, -2, 0],
                },
              ],
            },
          ]}
        />,
      ),
    );
    const plot = box.querySelector('[role="group"]')!;
    expect(plot.querySelectorAll("path")).toHaveLength(3);
    expect(plot.querySelectorAll("path")[1]?.getAttribute("d")).toMatch(
      /^M[^L]+M/,
    );
    const press = (key: string) =>
      act(async () => {
        plot.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, key }),
        );
      });
    await press("ArrowLeft");
    expect(box.querySelector('[role="status"]')?.textContent).toBe(
      "2, Flow 32, Return –, Outside -2",
    );
    await press("Home");
    expect(box.querySelector('[role="status"]')?.textContent).toBe(
      "1, Flow 31, Return 27, Outside -3",
    );
    await press("Escape");
    expect(plot.hasAttribute("data-pinned")).toBe(false);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
