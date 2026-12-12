// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { describe, it, expect, vi } from "vitest";
import { AddDevices } from "../src/add-devices";
import { coreJson } from "../src/core-fetch";
import { ZigbeeAdapter } from "../src/zigbee-adapter";
import { core, example, live, page, plug, root } from "./add-devices-support";
import { zigbee } from "./settings-devices-fixtures";

function button(text: string) {
  return [...document.querySelectorAll("button")].find((b) =>
    b.textContent?.includes(text),
  )!;
}
describe("adding from a driver", () => {
  it("opens just the selected radio once and stops it on leaving", async () => {
    const direct = {
      kind: "join" as const,
      driver: zigbee.id,
      name: zigbee.name,
    };
    await act(async () =>
      root.render(
        <StrictMode>
          <AddDevices
            open
            direct={direct}
            onOpenChange={() => {}}
            devices={[]}
            rooms={[]}
            apps={[zigbee]}
            adding={core.adding}
            live={live}
            onChanged={() => {}}
          />
        </StrictMode>,
      ),
    );
    expect(core.requests).toEqual([
      {
        path: "/api/devices/pairing/open",
        json: { seconds: 240, drivers: [zigbee.id] },
      },
    ]);
    expect(page().textContent).not.toContain("What are you adding?");
    await act(async () => root.render(null));
    expect(core.requests.at(-1)?.path).toBe("/api/devices/pairing/close");
  });
  it("keeps unrelated discoveries out on both first read and live updates", async () => {
    const other = { ...plug, name: "Other plug", driver: zigbee.id };
    const direct = {
      kind: "found" as const,
      driver: example.id,
      name: example.name,
    };
    const adding = { ...core.adding, found: [plug, other] };
    await act(async () =>
      root.render(
        <AddDevices
          open
          direct={direct}
          onOpenChange={() => {}}
          devices={[]}
          rooms={[]}
          apps={[example]}
          adding={adding}
          live={live}
          onChanged={() => {}}
        />,
      ),
    );
    expect(page().textContent).toContain(plug.name);
    expect(page().textContent).not.toContain(other.name);
    await act(async () =>
      live.publish({ type: "pairing", pairing: { ...adding, found: [other] } }),
    );
    expect(page().textContent).not.toContain(plug.name);
    expect(page().textContent).not.toContain(other.name);
    expect(core.requests).toEqual([]);
  });
});

describe("configuring the adapter", () => {
  it("only shows radio firmware for an online bridge", async () => {
    const chosen = { label: "ZBT-2", path: "/dev/ttyUSB0", adapter: "ember" };
    const settings = {
      chosen,
      candidates: [chosen],
      active: true,
      revision: "a".repeat(64),
    };
    vi.mocked(coreJson).mockResolvedValueOnce(settings).mockResolvedValueOnce({
      broker: "connected",
      bridge: "online",
      firmware: "8.0.2",
    });
    await act(async () =>
      root.render(
        <ZigbeeAdapter live={live} state="running" statusApp={zigbee.id} />,
      ),
    );
    expect(document.body.textContent).toContain("Firmware 8.0.2");
    vi.mocked(coreJson).mockResolvedValueOnce(settings).mockResolvedValueOnce({
      broker: "disconnected",
      bridge: "online",
      firmware: "8.0.2",
    });
    await act(async () => button("Configure adapter").click());
    expect(document.body.textContent).toContain("Bridge offline");
    expect(document.body.textContent).not.toContain("Firmware 8.0.2");
  });
  it("keeps the selected adapter until a replacement is explicitly confirmed", async () => {
    const first = {
      label: "ZBT-2",
      path: "/dev/ttyUSB0",
      adapter: "ember",
      baudRate: 460800,
      rtscts: true,
    };
    const second = {
      ...first,
      path: "/dev/ttyUSB1",
    };
    const settings = {
      chosen: first,
      candidates: [second],
      active: false,
      revision: "a".repeat(64),
    };
    vi.mocked(coreJson).mockResolvedValue(settings);
    await act(async () =>
      root.render(<ZigbeeAdapter live={live} state="running" />),
    );
    await act(async () => button("Configure adapter").click());
    const select = document.querySelector("select")!;
    expect(select.value).toBe("");
    await act(async () => {
      select.value = second.path;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => button("Replace adapter").click());
    expect(document.body.textContent).toContain("pair your devices again");
    expect(document.body.textContent).toContain(first.path);
    expect(document.body.textContent).toContain(second.path);
    const writes = () =>
      vi
        .mocked(coreJson)
        .mock.calls.filter(([, options]) => options?.method === "POST");
    expect(writes()).toHaveLength(0);
    await act(async () => button("Back up and replace").click());
    expect(writes()).toEqual([
      [
        "/api/system/zigbee-adapter",
        {
          method: "POST",
          json: {
            path: second.path,
            adapter: second.adapter,
            revision: settings.revision,
            replace: true,
          },
        },
      ],
    ]);
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });
});
