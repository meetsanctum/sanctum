// @vitest-environment jsdom
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RecordOil } from "../../src/ui/record";
import type { Snapshot } from "../../src/model";

it("submits delivered litres and converts a decimal invoice to integer cents", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const data = {
    today: "2026-12-12",
    entries: [],
    settings: { tankName: "Cellar", capacity: 4000, currency: "CHF" },
  } as unknown as Snapshot;
  const save = vi.fn();
  const el = document.createElement("div");
  const root = createRoot(el);
  try {
    await act(async () =>
      root.render(
        <LanguageProvider language="en">
          <RecordOil data={data} amount={1840} delivery save={save} />
        </LanguageProvider>,
      ),
    );
    const enter = async (label: string, value: string) => {
      const row = [...el.querySelectorAll("label")].find((row) =>
        row.textContent?.startsWith(label),
      )!;
      const input = row.querySelector("input")!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await enter("Litres delivered", "1000");
    await enter("Invoice total", "1230.45");
    await enter("Date", "2026-12-11");
    await act(async () => el.querySelector("form")!.requestSubmit());
    expect(save).toHaveBeenCalledExactlyOnceWith({
      kind: "delivery",
      date: "2026-12-11",
      litres: 1000,
      invoiceCents: 123045,
    });
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
