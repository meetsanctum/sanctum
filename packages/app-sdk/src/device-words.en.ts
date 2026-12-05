import type { DeviceWordsTable } from "./device-types.js";

// What devices and their categories are called in English. A device's
// noun is what its name calls it after its room's name, "Office motion
// sensor"; one with none goes by its title in any room.

export const en: DeviceWordsTable<"en"> = {
  types: {
    light: { title: "Light", noun: "light" },
    thermostat: { title: "Thermostat", noun: "thermostat" },
    "smart-speaker": { title: "Smart speaker", noun: "speaker" },
    "media-player": { title: "Media player", noun: "media player" },
    tv: { title: "TV", noun: "TV" },
    speaker: { title: "Speaker", noun: "speaker" },
    plug: { title: "Plug", noun: "plug" },
    switch: { title: "Switch", noun: "switch" },
    button: { title: "Button", noun: "button" },
    motion: { title: "Motion sensor", noun: "motion sensor" },
    contact: { title: "Contact sensor", noun: "contact sensor" },
    door: { title: "Door", noun: "door" },
    window: { title: "Window", noun: "window" },
    sensor: { title: "Sensor", noun: "sensor" },
    unknown: { title: "Unknown device", noun: null },
  },
  sensors: {
    temperature: { title: "Temperature sensor", noun: "temperature sensor" },
    humidity: { title: "Humidity sensor", noun: "humidity sensor" },
    illuminance: { title: "Light sensor", noun: "light sensor" },
  },
  environmentSensor: {
    title: "Environment sensor",
    noun: "environment sensor",
  },
  categories: {
    lights: "Lights",
    switches: "Switches",
    environment: "Environment",
    presence: "Presence",
    security: "Security",
    media: "Media",
    buttons: "Buttons",
  },
};
