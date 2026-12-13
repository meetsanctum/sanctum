// @vitest-environment jsdom
import type { PageProps } from "@meetsanctum/ui-sdk";
import { beforeEach, expect, it, vi } from "vitest";

import { deferred } from "./deferred";
import { framePort, framed, info, json, shellEvents } from "./frames-support";
import { light } from "./settings-devices-fixtures";

const app = { ...info, permissions: ["devices.read:light"] };
const lamp = light("lamp", "Lamp");
const state = { on: true, brightness: 35 };
const request = {
  type: "editLight",
  device: "lamp",
  capability: "light",
  state,
};

beforeEach(() => {
  json.mockImplementation(async (path) =>
    path === "/api/devices" ? [lamp] : [],
  );
});

it("sends commands to the opening page until Done, and ends the next edit when hidden", async () => {
  const change = vi.fn();
  let open: PageProps["openDevice"] | undefined;
  function Page(props: PageProps) {
    open = props.openDevice;
    return null;
  }
  const { events, bridge } = framed(
    async () => ({
      default: { id: app.id, version: app.version, pages: { main: Page } },
    }),
    app,
  );
  await vi.waitFor(() => expect(open).toBeDefined());
  const start = () =>
    open!("lamp", { capability: "light", state, onCommand: change });
  const edits = () => events.filter((event) => event.type === "openDevice");
  start();
  await vi.waitFor(() => expect(edits()).toHaveLength(1));
  const first = edits()[0]!.edit!;
  expect(first.state).toEqual(state);
  first.onCommand({ brightness: 62 });
  first.finish();
  first.onCommand({ brightness: 80 });
  await vi.waitFor(() =>
    expect(change).toHaveBeenCalledWith({ brightness: 62 }),
  );
  start();
  await vi.waitFor(() => expect(edits()).toHaveLength(2));
  const second = edits()[1]!.edit!;
  bridge.setShown(false);
  expect(second.signal.aborted).toBe(true);
  second.onCommand({ on: false });
  expect(change).toHaveBeenCalledTimes(1);
  expect(json.mock.calls.map(([path]) => path)).toEqual([
    "/api/devices",
    "/api/devices",
  ]);
});

it("rejects malformed drafts and lights the page cannot read without opening live controls", async () => {
  const { port, answers, renew } = await framePort(app);
  const refused = async (id: number, values: object) => {
    port.postMessage({ ...request, id, ...values });
    await vi.waitFor(() =>
      expect(answers).toContainEqual({ type: "lightEdit", id, command: null }),
    );
  };
  await refused(1, { state: { on: true, brightness: 101 } });
  await refused(2, { capability: "missing" });
  await refused(3, { device: "missing" });
  renew(info);
  await refused(4, {});
  expect(shellEvents).toEqual([]);
});

it("ends a pending edit when access changes before the lookup returns", async () => {
  const { port, answers, renew } = await framePort(app);
  const pending = deferred<(typeof lamp)[]>();
  json.mockReturnValueOnce(pending.promise);
  port.postMessage({ ...request, id: 1 });
  await vi.waitFor(() => expect(json).toHaveBeenCalledTimes(1));
  renew(info);
  await vi.waitFor(() =>
    expect(answers).toContainEqual({ type: "lightEdit", id: 1, command: null }),
  );
  pending.resolve([lamp]);
  port.postMessage({ type: "ready" });
  await vi.waitFor(() => expect(shellEvents).toEqual([{ type: "ready" }]));
});
