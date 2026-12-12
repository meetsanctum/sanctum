// @vitest-environment jsdom
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Tank } from "../../src/ui/tank";

it.each([
  [0, "0%"],
  [1, "<1%"],
  [300, "8%"],
  [1840, "46%"],
  [3999, ">99%"],
  [4000, "100%"],
] as const)(
  "reports %i litres without rounding a partial tank to empty or full",
  (amount, percent) => {
    const box = document.createElement("div");
    box.innerHTML = renderToStaticMarkup(
      <LanguageProvider language="en">
        <Tank amount={amount} capacity={4000} reserve={300}>
          {null}
        </Tank>
      </LanguageProvider>,
    );
    const meter = box.querySelector('[role="meter"]')!;
    expect(meter.getAttribute("aria-valuenow")).toBe(String(amount));
    expect(meter.getAttribute("aria-valuemax")).toBe("4000");
    expect(meter.getAttribute("aria-valuetext")).toContain(percent);
    expect(meter.getAttribute("aria-valuetext")).toContain("Reserve (L) 300");
    expect(box.textContent).toContain(percent);
  },
);
