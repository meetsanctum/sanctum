import { experimental_AstroContainer as AstroContainer } from "astro/container";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import DevicesByApp from "../src/components/DevicesByApp.astro";
import { apps, groups } from "../src/components/devices-by-app";
import { initializeDevicesByApp } from "../src/components/devices-by-app-client";

let page: HTMLElement;
let html: string;

const text = (element: Element | null | undefined) =>
  element?.textContent?.replace(/\s+/g, " ").trim();

beforeAll(async () => {
  const container = await AstroContainer.create();
  html = await container.renderToString(DevicesByApp);
});

beforeEach(() => {
  vi.useFakeTimers();
  page = document.createElement("div");
  page.innerHTML = html;
  document.body.replaceChildren(page);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the devices by app table", () => {
  it("keeps each category anchor on its first row", () => {
    for (const [index, id] of [
      "lights",
      "environment",
      "security",
      "switches",
      "media",
      "buttons",
      "every-device",
    ].entries()) {
      const anchors = page.querySelectorAll(`#${id}`);
      expect(anchors).toHaveLength(1);
      const firstRow = [...page.querySelectorAll("tbody tr[data-kind]")].find(
        (row) => text(row.querySelector(".category")) === groups[index]!.title,
      );
      expect(anchors[0]).toBe(firstRow);
    }
  });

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

  it.each([
    ["device", 11],
    ["feature", 26],
  ])("applies a restored %s selection with an empty search", (kind, count) => {
    page.querySelector<HTMLInputElement>(
      `.show input[value='${kind}']`,
    )!.checked = true;
    initializeDevicesByApp();

    expect(
      page.querySelectorAll(`tbody tr[data-kind='${kind}']:not([hidden])`),
    ).toHaveLength(count);
    expect(
      page.querySelectorAll("tbody tr[data-kind]:not([hidden])"),
    ).toHaveLength(count);
    expect(text(page.querySelector(".count"))).toBe(`${count} of 37 rows`);
    for (const card of page.querySelectorAll(".card")) {
      expect(
        card.querySelector<HTMLElement>(`.stat[data-kind='${kind}']`)!.hidden,
      ).toBe(false);
      expect(
        text(card.querySelector(`.stat[data-kind='${kind}'] [data-of]`)),
      ).toBe(String(count));
      expect(
        card.querySelector<HTMLElement>(`.stat:not([data-kind='${kind}'])`)!
          .hidden,
      ).toBe(true);
    }
  });

  it("filters search words and updates every app's counts and bars", () => {
    initializeDevicesByApp();
    const filter = page.querySelector<HTMLInputElement>(".filter")!;
    filter.value = "  MEDIA   volume  ";
    filter.dispatchEvent(new Event("input"));

    const shown = [
      ...page.querySelectorAll("tbody tr[data-kind]:not([hidden])"),
    ];
    expect(shown.map((row) => text(row.querySelector(".feature")))).toEqual([
      "Volume",
    ]);
    expect(shown[0]!.classList.contains("first")).toBe(true);
    vi.advanceTimersByTime(400);
    expect(text(page.querySelector(".count"))).toBe("1 of 37 rows");

    const counts = [0, 1, 0, 1];
    for (const [index, card] of [...page.querySelectorAll(".card")].entries()) {
      expect(
        card.querySelector<HTMLElement>(".stat[data-kind='device']")!.hidden,
      ).toBe(true);
      const stat = card.querySelector<HTMLElement>(
        ".stat[data-kind='feature']",
      )!;
      expect(stat.hidden).toBe(false);
      expect(text(stat.querySelector("[data-supported]"))).toBe(
        String(counts[index]),
      );
      expect(text(stat.querySelector("[data-of]"))).toBe("1");
      for (const mark of ["yes", "partly", "no"]) {
        const expected = mark === "yes" ? counts[index]! : 0;
        const item = stat.querySelector<HTMLElement>(
          `.tally [data-mark='${mark}']`,
        )!;
        expect(text(item.querySelector("[data-count]"))).toBe(String(expected));
        expect(item.classList.contains("zero")).toBe(expected === 0);
        expect(
          stat.querySelector<HTMLElement>(`.bar [data-mark='${mark}']`)!.style
            .width,
        ).toBe(`${expected * 100}%`);
      }
    }
  });

  it("waits for typing to pause before announcing the row count", () => {
    initializeDevicesByApp();
    const filter = page.querySelector<HTMLInputElement>(".filter")!;
    const count = page.querySelector(".count");
    filter.value = "pl";
    filter.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(300);
    filter.value = "plug";
    filter.dispatchEvent(new Event("input"));

    expect(
      page.querySelectorAll("tbody tr[data-kind]:not([hidden])"),
    ).toHaveLength(6);
    expect(
      text(page.querySelector(".card .stat[data-kind='device'] .figure")),
    ).toBe("Devices supported 1 of 1");
    vi.advanceTimersByTime(399);
    expect(text(count)).toBe("37 of 37 rows");
    vi.advanceTimersByTime(1);
    expect(text(count)).toBe("6 of 37 rows");
  });

  it("announces a row selection immediately and cancels a pending count", () => {
    initializeDevicesByApp();
    const filter = page.querySelector<HTMLInputElement>(".filter")!;
    filter.value = "plug";
    filter.dispatchEvent(new Event("input"));
    const features = page.querySelector<HTMLInputElement>(
      ".show input[value='feature']",
    )!;
    features.checked = true;
    features.dispatchEvent(new Event("change"));

    expect(text(page.querySelector(".count"))).toBe("5 of 37 rows");
    vi.advanceTimersByTime(400);
    expect(text(page.querySelector(".count"))).toBe("5 of 37 rows");
  });

  it("combines the row selection with search and recovers after clearing", () => {
    initializeDevicesByApp();
    const initialDeviceFigure = text(
      page.querySelector(".card .stat[data-kind='device'] .figure"),
    );
    const filter = page.querySelector<HTMLInputElement>(".filter")!;
    filter.value = "plug";
    filter.dispatchEvent(new Event("input"));
    const features = page.querySelector<HTMLInputElement>(
      ".show input[value='feature']",
    )!;
    features.checked = true;
    features.dispatchEvent(new Event("change"));

    expect(
      page.querySelectorAll("tbody tr[data-kind]:not([hidden])"),
    ).toHaveLength(5);
    expect(
      page.querySelectorAll("tbody tr[data-kind='device']:not([hidden])"),
    ).toHaveLength(0);
    expect(text(page.querySelector(".count"))).toBe("5 of 37 rows");
    const zigbee = page.querySelector(".card")!;
    expect(
      text(zigbee.querySelector(".stat[data-kind='feature'] .figure")),
    ).toBe("Features that work 5 of 5");

    filter.value = "no matching device";
    filter.dispatchEvent(new Event("input"));
    expect(
      page.querySelectorAll("tbody tr[data-kind]:not([hidden])"),
    ).toHaveLength(0);
    expect(page.querySelector<HTMLElement>("tr.empty")!.hidden).toBe(false);
    vi.advanceTimersByTime(400);
    expect(text(page.querySelector(".count"))).toBe("0 of 37 rows");
    for (const stat of page.querySelectorAll<HTMLElement>(".stat")) {
      expect(stat.hidden).toBe(true);
      expect(text(stat.querySelector("[data-supported]"))).toBe("0");
      expect(text(stat.querySelector("[data-of]"))).toBe("0");
      for (const part of stat.querySelectorAll<HTMLElement>(
        ".bar [data-mark]",
      )) {
        expect(part.style.width).toBe("0%");
      }
    }

    filter.value = "";
    filter.dispatchEvent(new Event("input"));
    expect(
      page.querySelectorAll("tbody tr[data-kind]:not([hidden])"),
    ).toHaveLength(26);
    expect(page.querySelector<HTMLElement>("tr.empty")!.hidden).toBe(true);
    expect(
      text(zigbee.querySelector(".stat[data-kind='feature'] [data-of]")),
    ).toBe("26");

    const all = page.querySelector<HTMLInputElement>(
      ".show input[value='all']",
    )!;
    all.checked = true;
    all.dispatchEvent(new Event("change"));
    expect(
      page.querySelectorAll("tbody tr[data-kind]:not([hidden])"),
    ).toHaveLength(37);
    expect(text(page.querySelector(".count"))).toBe("37 of 37 rows");
    expect(
      text(zigbee.querySelector(".stat[data-kind='device'] .figure")),
    ).toBe(initialDeviceFigure);
    for (const stat of page.querySelectorAll<HTMLElement>(".stat")) {
      expect(stat.hidden).toBe(false);
    }
  });
});
