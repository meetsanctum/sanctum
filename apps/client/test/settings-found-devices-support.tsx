import type {
  DeviceInfo,
  DeviceQuestion,
  FoundDevice,
  PairingInfo,
} from "@meetsanctum/app-sdk";
import { act } from "react";
import { vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { light } from "./settings-devices-fixtures";
import {
  container,
  devices,
  pairing,
  requests,
  setDevices,
  setPairing,
} from "./settings-devices-harness";

// What the tests of Settings → Devices' found devices share: found devices
// and their questions, the core's answers to adding, and the add dialog's
// parts. A test file mocks ../src/core-fetch's coreJson before using them.

export const found = (
  key: string,
  extra: Partial<FoundDevice> = {},
): FoundDevice => ({
  driver: "sanctum.zigbee",
  key,
  name: key,
  description: null,
  type: "light",
  asks: [],
  later: [],
  refusal: null,
  help: null,
  refusals: {},
  ...extra,
});

export const question = (
  id: string,
  extra: Partial<DeviceQuestion> = {},
): DeviceQuestion => ({
  id,
  label: "Encryption key",
  kind: "secret",
  help: "From its configuration.",
  placeholder: null,
  refusals: { wrongKey: "That key doesn't match." },
  length: null,
  lasts: null,
  ...extra,
});

export function withFound(...list: FoundDevice[]) {
  setPairing({ ...pairing, found: list } satisfies PairingInfo);
}

export function answerRoute(
  route: string,
  answer: (json: Record<string, unknown>) => unknown,
) {
  const base = vi.mocked(coreJson).getMockImplementation()!;
  vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
    if (path !== route) return base(path, init);
    requests.push({ path, json: init.json });
    return answer(init.json as Record<string, unknown>);
  });
}

export const answerAdding = (
  answer: (json: Record<string, unknown>) => unknown,
) => answerRoute("/api/devices/add", answer);

export const addRequests = () =>
  requests.filter((each) => each.path === "/api/devices/add");

export function register(device: DeviceInfo) {
  setDevices([...devices, device]);
  return { added: device };
}

export function pendingReply<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

export const dialog = () =>
  document.querySelector<HTMLElement>("[role=dialog]");
export const field = () => dialog()!.querySelector<HTMLInputElement>("input")!;
export const stepLabel = () =>
  dialog()!.querySelector(".sr-only[id]")?.textContent;
export const escape = (target: Element) =>
  act(async () =>
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
export const segments = () => [
  ...document.querySelectorAll("[data-slot=step-segments] > span"),
];
export const reached = () =>
  document.querySelectorAll("[data-slot=step-segments] > [data-reached]")
    .length;
// Presses a found device's Add, and waits for the dialog to start adding
// one that asks nothing first, which it does once it's there.
export async function pressAdd(name: string) {
  await act(async () => addButton(name).click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

export const addButton = (name: string) =>
  container.querySelector<HTMLButtonElement>(
    `button[aria-label^="Add ${name}"]`,
  )!;

export const apple = "sanctum.apple-home-devices";
export const tv = found("Living Room", {
  driver: apple,
  type: "media-player",
  description: "Apple TV 4K",
  later: ["airplayCode", "companionCode"],
  help: "Pairing takes two codes from the TV, one after the other.",
});
export const addedTv = light("tv", tv.name, {
  driver: apple,
  type: "media-player",
  ownType: "media-player",
  capabilities: [],
});
export const code = (id: string) =>
  question(id, { label: "Code on the TV", kind: "code", length: 4 });
export const prompt = (
  attempt: unknown,
  step: number,
  ...asks: DeviceQuestion[]
) => ({
  attempt,
  step,
  asks,
  withinMs: 180_000,
  lastsMs: null,
});
