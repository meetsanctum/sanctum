import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeAll, describe, expect, it } from "vitest";
import DevicesByApp from "../src/components/DevicesByApp.astro";
import { apps, groups } from "../src/components/devices-by-app";

let page: HTMLElement;

const text = (element: Element | null | undefined) =>
  element?.textContent?.replace(/\s+/g, " ").trim();

beforeAll(async () => {
  const container = await AstroContainer.create();
  page = document.createElement("div");
  page.innerHTML = await container.renderToString(DevicesByApp);
});

describe("the devices by app table", () => {
  it("has a row for each device type and each of its features", () => {
    const expected = groups.flatMap((category) =>
      category.types.flatMap((type) => [
        ...(type.apps ? [`${type.name}: Device supported`] : []),
        ...type.features.map((feature) => `${type.name}: ${feature.name}`),
      ]),
    );
    const rows = [...page.querySelectorAll("tbody tr[data-kind]")].map(
      (row) =>
        `${row.querySelector("th")?.firstChild?.textContent?.trim()}: ${text(row.querySelector(".feature"))}`,
    );
    expect(rows).toEqual(expected);
  });

  it("repeats the category and device on every row", () => {
    const plugRows = [...page.querySelectorAll("tbody tr[data-type='Plug']")];
    expect(plugRows.length).toBeGreaterThan(1);
    for (const row of plugRows) {
      expect(text(row.querySelector(".category"))).toBe("Switches");
      expect(row.querySelector("th")?.firstChild?.textContent?.trim()).toBe(
        "Plug",
      );
    }
  });

  it("says doesn't apply where an app doesn't bring the device in", () => {
    const heats = [...page.querySelectorAll("tbody tr")].find(
      (row) => text(row.querySelector(".feature")) === "Heats",
    )!;
    const zigbee = heats.querySelectorAll("td[data-mark]")[0];
    expect(zigbee?.getAttribute("data-mark")).toBe("none");
    expect(text(zigbee)).toBe("Doesn't apply");
  });

  it("counts each app's supported devices and working features on its card", () => {
    const cards = [...page.querySelectorAll(".card")];
    expect(cards.map((card) => text(card.querySelector("h2")))).toEqual(apps);

    const zigbee = cards[0]!;
    const devices = groups
      .flatMap((category) => category.types)
      .filter((type) => type.apps);
    const supported = devices.filter((type) =>
      ["yes", "partly"].includes(type.apps![0]?.mark ?? ""),
    );
    expect(text(zigbee.querySelector("[data-kind='device'] .figure"))).toBe(
      `Devices supported ${supported.length} of ${devices.length}`,
    );
  });
});
