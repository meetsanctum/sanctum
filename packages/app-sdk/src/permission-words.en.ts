import type { CapabilityKind } from "./devices.js";

// What each permission lets an app do, in English: a title, and a line of
// detail where one helps.

const lanDetail = "Only the devices it found";

export const en = {
  sensorHistory: "Read past sensor readings",
  /** Seeing devices of each capability kind. */
  reads: {
    light: { title: "See your lights" },
    switch: { title: "See your switches" },
    button: { title: "See your remotes' presses" },
    sensor: { title: "See what your sensors read" },
    motion: { title: "Know when there's motion" },
    contact: {
      title: "Know whether your doors, windows and contact sensors are open",
    },
    media: { title: "See your media players" },
    audio: {
      title: "See your smart speakers",
      detail:
        "Whether their microphones are muted and when they last heard their wake word",
    },
    thermostat: { title: "See your thermostats" },
    power: { title: "See how much power your devices use" },
  } satisfies Record<CapabilityKind, { title: string; detail?: string }>,
  /** Controlling devices of each capability kind. */
  controls: {
    light: { title: "Control your lights" },
    switch: { title: "Control your switches" },
    button: { title: "Use your remotes" },
    sensor: { title: "Change your sensors" },
    motion: { title: "Change your motion sensors" },
    contact: { title: "Change your contact sensors" },
    media: { title: "Control your media players" },
    audio: {
      title: "Mute and turn on your smart speakers' microphones",
      detail:
        "See whether the microphones are muted and when they last heard their wake word",
    },
    thermostat: { title: "Control your thermostats" },
    power: { title: "Change your power meters" },
  } satisfies Record<CapabilityKind, { title: string; detail?: string }>,
  places: "See your rooms",
  location: "Know where your home is",
  outside: {
    title: "Read the outside temperature",
    detail: "From Weather or a sensor outside",
  },
  outsideHistory: "Read past outside temperatures",
  people: "See who lives here",
  activity: "See what happened at home",
  history: "See what your devices reported",
  announce: "Speak on your smart speakers",
  register: "Bring devices into your home",
  workflows: "Keep its own workflows",
  models: {
    title: "Use your home's AI model",
    detail:
      "Lets this app send what it's asked to your home's AI model and read the answers. Your home's limits apply",
  },
  assistant: {
    title: "Do things in your home for you",
    detail: "It can see and do what you allow AI agents in Settings",
  },
  reach: (host: string) => `Reach ${host}`,
  discover: "Find devices on your network",
  serviceLan: {
    udp: (name: string) =>
      `Let ${name} send and receive UDP on your local network`,
    ipv6: (name: string) => `Let ${name} use IPv6 on your local network`,
    multicast: (name: string) =>
      `Let ${name} discover devices using multicast DNS`,
  },
  lan: {
    title: "Talk to devices on your network",
    detail: lanDetail,
    // Ports are written as they are, never grouped like counts.
    onPort: (port: number) => `Talk to devices on your network on port ${port}`,
    onPorts: (from: number, to: number) =>
      `Talk to devices on your network on any port from ${from} to ${to}`,
    detailOnPort: (port: number) => `${lanDetail}, on port ${port}`,
    detailOnPorts: (from: number, to: number) =>
      `${lanDetail}, on any port from ${from} to ${to}`,
  },
  // The services the manager runs: those a household knows by what they
  // do, and the rest by the names their makers give them.
  services: {
    zigbee2mqtt: "Use your Zigbee stick",
    ollama: "Run AI models at home",
  },
  useService: (name: string) => `Use ${name}`,
  /** What a service keeps on Sanctum beyond the app's own data. */
  serviceStorage: { ollama: "A few GB per model" },
  // The standard types other apps read, by what they hold.
  shared: {
    sun: "Read the sun times",
    forecast: "Read the forecast",
    turnOn: "Read how rooms' lights turn on",
    mood: "Read the rooms' moods",
  },
  readShared: (type: string) => `Read what other apps share as ${type}`,
};
