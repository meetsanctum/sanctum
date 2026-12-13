// @vitest-environment jsdom
import { LanguageProvider } from "@meetsanctum/ui-sdk";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DailyUse } from "../../src/ui/charts";
import { oil } from "../../src/oil";
import type { Entry, Setup } from "../../src/model";

it("adds later same-day readings to daily use without spreading longer intervals", () => {
  const settings = { capacity: 4000, reserve: 300, lead: 14 } as Setup;
  const entries: Entry[] = [
    ["2026-12-08", 1100],
    ["2026-12-10", 1000],
    ["2026-12-11", 950],
    ["2026-12-11", 900],
    ["2026-12-12", 900],
  ].map(([date, value]) => ({
    kind: "reading",
    date: String(date),
    level: { unit: "litres", value: Number(value) },
    resolution: 1,
    unitCost: null,
    correction: false,
  }));
  const el = document.createElement("div");
  el.innerHTML = renderToStaticMarkup(
    <LanguageProvider language="en">
      <DailyUse
        today="2026-12-12"
        usage={oil(settings, entries, "2026-12-12").usage}
      />
    </LanguageProvider>,
  );
  const days = [...el.querySelectorAll("li")].map((li) => li.textContent);
  expect(days).toHaveLength(7);
  expect(days[4]).toContain("Not known");
  expect(days[5]).toContain("100 L");
  expect(days[6]).toContain("0 L");
});
