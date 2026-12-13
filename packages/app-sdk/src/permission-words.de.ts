import type { en } from "./permission-words.en.js";
import type { Words } from "./words.js";

// What each permission lets an app do, in German: a title, and a line of
// detail where one helps.

const lanDetail = "Nur mit den Geräten, die sie gefunden hat";

export const de: Words<typeof en> = {
  sensorHistory: "Bisherige Sensorwerte lesen",
  reads: {
    light: { title: "Deine Lichter sehen" },
    switch: { title: "Deine Schalter sehen" },
    button: { title: "Sehen, wann deine Taster gedrückt werden" },
    sensor: { title: "Sehen, was deine Sensoren messen" },
    motion: { title: "Wissen, wann sich etwas bewegt" },
    contact: {
      title: "Wissen, ob deine Türen, Fenster und Kontaktsensoren offen sind",
    },
    media: { title: "Deine Mediaplayer sehen" },
    audio: {
      title: "Deine smarten Lautsprecher sehen",
      detail:
        "Ob ihre Mikrofone stummgeschaltet sind und wann sie zuletzt ihr Aktivierungswort gehört haben",
    },
    thermostat: { title: "Deine Thermostate sehen" },
    power: { title: "Sehen, wie viel Strom deine Geräte verbrauchen" },
  },
  controls: {
    light: { title: "Deine Lichter steuern" },
    switch: { title: "Deine Schalter steuern" },
    button: { title: "Deine Taster nutzen" },
    sensor: { title: "Deine Sensoren ändern" },
    motion: { title: "Deine Bewegungssensoren ändern" },
    contact: { title: "Deine Kontaktsensoren ändern" },
    media: { title: "Deine Mediaplayer steuern" },
    audio: {
      title: "Die Mikrofone deiner smarten Lautsprecher aus- und einschalten",
      detail:
        "Sehen, ob die Mikrofone stummgeschaltet sind und wann sie zuletzt ihr Aktivierungswort gehört haben",
    },
    thermostat: { title: "Deine Thermostate steuern" },
    power: { title: "Deine Strommesser ändern" },
  },
  places: "Deine Räume sehen",
  location: "Wissen, wo dein Zuhause ist",
  outside: {
    title: "Außentemperatur lesen",
    detail: "Vom Wetter oder einem Sensor draußen",
  },
  outsideHistory: "Bisherige Außentemperaturen lesen",
  people: "Sehen, wer hier wohnt",
  activity: "Sehen, was zu Hause passiert ist",
  history: "Sehen, was deine Geräte gemeldet haben",
  announce: "Auf deinen smarten Lautsprechern sprechen",
  register: "Geräte zu deinem Zuhause hinzufügen",
  workflows: "Eigene Automationen verwalten",
  models: {
    title: "Das KI-Modell deines Zuhauses nutzen",
    detail:
      "Diese App darf Anfragen an das KI-Modell deines Zuhauses schicken und die Antworten lesen. Die Grenzen deines Zuhauses gelten",
  },
  assistant: {
    title: "Für dich Dinge in deinem Zuhause erledigen",
    detail:
      "Sie kann sehen und tun, was du KI-Agenten in den Einstellungen erlaubst",
  },
  reach: (host) => `${host} erreichen`,
  discover: "Geräte in deinem Netzwerk finden",
  serviceLan: {
    udp: (name: string) => `${name} darf im Heimnetz UDP senden und empfangen`,
    ipv6: (name: string) => `${name} darf IPv6 im Heimnetz verwenden`,
    multicast: (name: string) =>
      `${name} darf Geräte über Multicast-DNS finden`,
  },
  lan: {
    title: "Mit Geräten in deinem Netzwerk kommunizieren",
    detail: lanDetail,
    onPort: (port) =>
      `Über Port ${port} mit Geräten in deinem Netzwerk kommunizieren`,
    onPorts: (from, to) =>
      `Über die Ports ${from} bis ${to} mit Geräten in deinem Netzwerk kommunizieren`,
    detailOnPort: (port) => `${lanDetail}, über Port ${port}`,
    detailOnPorts: (from, to) =>
      `${lanDetail}, über die Ports ${from} bis ${to}`,
  },
  services: {
    zigbee2mqtt: "Deinen Zigbee-Stick nutzen",
    ollama: "KI-Modelle zu Hause ausführen",
  },
  useService: (name) => `${name} nutzen`,
  serviceStorage: { ollama: "Ein paar GB pro Modell" },
  shared: {
    sun: "Die Sonnenzeiten lesen",
    forecast: "Die Wettervorhersage lesen",
    turnOn: "Lesen, wie das Licht in den Räumen angeht",
    mood: "Die Stimmungen der Räume lesen",
  },
  readShared: (type) => `Lesen, was andere Apps als ${type} teilen`,
};
