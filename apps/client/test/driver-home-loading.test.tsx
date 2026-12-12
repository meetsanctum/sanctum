// @vitest-environment jsdom
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { DriverHome } from "../src/driver-home";
import { zigbee } from "./settings-devices-fixtures";

const moduleLoad = vi.hoisted(() => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { pending, finish: () => finish(), requested: vi.fn() };
});

vi.mock("../src/add-devices", async (importOriginal) => {
  moduleLoad.requested();
  await moduleLoad.pending;
  return importOriginal();
});
vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

it("keeps the driver page visible while Add devices loads and opens the radio only on request", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const adding = {
    drivers: [zigbee.id],
    finders: [],
    found: [],
    offers: [],
    joined: [],
    until: null,
  };
  vi.mocked(coreJson).mockImplementation(async (path) =>
    path === "/api/devices/pairing/open"
      ? { ...adding, until: new Date(Date.now() + 240_000).toISOString() }
      : adding,
  );
  const writes = () =>
    vi
      .mocked(coreJson)
      .mock.calls.filter(([, options]) => options?.method === "POST");
  try {
    await act(async () =>
      root.render(
        <Suspense fallback={<p>Loading page</p>}>
          <DriverHome
            app={zigbee}
            icon={zigbee.icon!}
            join
            find={false}
            summary="Connects devices."
            live={createLiveFeed()}
            home={{
              devices: [],
              loaded: true,
              places: undefined,
              apply: vi.fn(),
            }}
            openDevices={vi.fn()}
            openSettings={vi.fn()}
            openStatus={vi.fn()}
          />
        </Suspense>,
      ),
    );
    expect(moduleLoad.requested).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
    const add = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Add devices",
    )!;
    expect(add.disabled).toBe(false);
    await act(async () => add.click());
    expect(moduleLoad.requested).toHaveBeenCalledOnce();
    expect(container.textContent).not.toContain("Loading page");
    const heading = container.querySelector("h1")!;
    expect(heading.textContent).toBe(zigbee.name);
    expect(heading.closest('[style*="display: none"]')).toBeNull();
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(writes()).toEqual([]);
    await act(async () => {
      moduleLoad.finish();
      await import("../src/add-devices");
    });
    expect(document.querySelector("[role=dialog]")).not.toBeNull();
    expect(writes()).toEqual([
      [
        "/api/devices/pairing/open",
        { method: "POST", json: { seconds: 240, drivers: [zigbee.id] } },
      ],
    ]);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});
