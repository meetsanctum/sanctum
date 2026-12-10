import type { CapabilityKind } from "@meetsanctum/app-sdk";
import { ColorMode, EntityCategory } from "esphome-client";

import type { FakeEntity, FakeDeviceOptions } from "./fake-device.js";

// What the app's tests share: fake devices of each kind, their MAC
// addresses and keys, and the entities each kind has.

let macs = 0;

/** A MAC address no other fake device has. */
export function nextMac() {
  macs += 1;
  return `AA:BB:CC:00:00:${macs.toString(16).padStart(2, "0").toUpperCase()}`;
}

/** The key a device's MAC address is in Sanctum. */
export const keyOf = (mac: string) => mac.toLowerCase();

const light: FakeEntity = {
  type: "light",
  key: 101,
  objectId: "bulb",
  name: "Bulb",
  fields: {
    supportedColorModes: [ColorMode.COLOR_TEMPERATURE, ColorMode.RGB],
    minMireds: 153,
    maxMireds: 500,
  },
};

/**
 * One entity of each kind, with a state, as a device of that kind has. A
 * smart speaker's microphones are its Mute switch, on a device with a voice
 * assistant and a media player.
 */
export function entitiesOf(kind: CapabilityKind): {
  entities: FakeEntity[];
  states: FakeDeviceOptions["states"];
  voiceAssistant?: boolean;
} {
  // Its own copy, which a test may change.
  return structuredClone(fixtureOf(kind));
}

function fixtureOf(kind: CapabilityKind): {
  entities: FakeEntity[];
  states: FakeDeviceOptions["states"];
  voiceAssistant?: boolean;
} {
  switch (kind) {
    case "light":
      return {
        entities: [light],
        states: {
          101: {
            state: false,
            brightness: 1,
            colorMode: ColorMode.COLOR_TEMPERATURE,
            colorTemperature: 370,
          },
        },
      };
    case "switch":
      return {
        entities: [
          { type: "switch", key: 102, objectId: "relay", name: "Relay" },
        ],
        states: { 102: { state: false } },
      };
    case "sensor":
      return {
        entities: [
          {
            type: "sensor",
            key: 103,
            objectId: "temperature",
            name: "Temperature",
            fields: { deviceClass: "temperature", unitOfMeasurement: "°C" },
          },
        ],
        states: { 103: { state: 21.5 } },
      };
    case "motion":
      return {
        entities: [
          {
            type: "binary_sensor",
            key: 104,
            objectId: "presence",
            name: "Presence",
            fields: { deviceClass: "occupancy" },
          },
        ],
        states: { 104: { state: false } },
      };
    case "contact":
      return {
        entities: [
          {
            type: "binary_sensor",
            key: 105,
            objectId: "door",
            name: "Door",
            fields: { deviceClass: "door" },
          },
        ],
        states: { 105: { state: true } },
      };
    case "button":
      return {
        entities: [
          {
            type: "event",
            key: 106,
            objectId: "button",
            name: "Button",
            fields: { eventTypes: ["single", "double", "long"] },
          },
        ],
        states: {},
      };
    case "media":
      return {
        entities: [
          {
            type: "media_player",
            key: 107,
            objectId: "media_player",
            name: "Media Player",
            fields: { supportsPause: true },
          },
        ],
        states: { 107: { state: 1, volume: 0.5, muted: false } },
      };
    case "audio":
      return {
        voiceAssistant: true,
        entities: [
          {
            type: "media_player",
            key: 107,
            objectId: "media_player",
            name: "Media Player",
            fields: { supportsPause: true },
          },
          {
            type: "switch",
            key: 108,
            objectId: "mute",
            name: "Mute",
            fields: { entityCategory: EntityCategory.CONFIG },
          },
        ],
        states: {
          107: { state: 1, volume: 0.5, muted: false },
          108: { state: false },
        },
      };
    case "thermostat":
      throw new Error("The ESPHome app brings no thermostats");
    case "power":
      throw new Error("The ESPHome app brings no power meters");
  }
}

/** Its Wi-Fi signal, a diagnostic sensor, as ESPHome's wifi_signal is. */
export const signalEntity: FakeEntity = {
  type: "sensor",
  key: 199,
  objectId: "wifi_signal",
  name: "Wi-Fi signal",
  fields: {
    deviceClass: "signal_strength",
    unitOfMeasurement: "dBm",
    entityCategory: EntityCategory.DIAGNOSTIC,
  },
};
