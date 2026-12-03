import { list, number, plural, type Words } from "@meetsanctum/app-sdk/words";

import { productName } from "./brand";
import type { en } from "./status-words.en";

// What Settings → System says in German.

const percent = (value: number) =>
  number("de", value, { style: "unit", unit: "percent" });
const days = (count: number) =>
  plural("de", count, { one: "# Tag", other: "# Tage" });
const hours = (count: number) =>
  plural("de", count, { one: "# Stunde", other: "# Stunden" });
const minutes = (count: number) =>
  plural("de", count, { one: "# Minute", other: "# Minuten" });

const updaterAway = `Der Updater von ${productName} antwortet nicht.`;
const zigbeeStarts = "dann startet Zigbee von selbst";

export const de: Words<typeof en> = {
  title: "System",
  services: {
    zigbee2mqtt: "Zigbee",
    mosquitto: "Nachrichtenvermittlung",
    ollama: "Ollama",
    piper: "Piper",
    "speech-to-phrase": "Speech-to-Phrase",
    parakeet: "Parakeet",
  },

  underOneKilobyte: "unter 1 KB",
  percent,
  dayAndTime: (day, time) => `${day}, ${time}`,
  modelWithMemory: (model, memory) => `${model}, ${memory}`,
  osWithBits: (name, bits) => `${name}, ${bits} Bit`,
  daysAndHours: (dayCount, hourCount) =>
    `${days(dayCount)}, ${hours(hourCount)}`,
  days,
  hoursAndMinutes: (hourCount, minuteCount) =>
    `${hours(hourCount)}, ${minutes(minuteCount)}`,
  hours,
  minutes,
  signal: {
    excellent: "ausgezeichnet",
    good: "gut",
    fair: "mittel",
    weak: "schwach",
  },
  wifi: "WLAN",
  wifiWithSignal: (signal) => `WLAN · Signal ${signal}`,
  ethernet: "Ethernet",
  ethernetAt: (speed) => `Ethernet · ${speed}`,
  gigabits: (figure) => `${figure} Gbit/s`,
  megabits: (figure) => `${figure} Mbit/s`,
  cores: (count) => plural("de", count, { one: "# Kern", other: "# Kerne" }),
  coresAt: (cores, speed) => `${cores} mit ${speed}`,
  temperature: { hot: "zu heiß", warm: "warm", normal: "normal" },

  problems: {
    power: "Netzteil zu schwach",
    storage: (free) => `Speicher fast voll, ${free} frei`,
    heat: (temperature) => `Zu heiß, ${temperature}`,
    memory: "Zu wenig Arbeitsspeicher",
    serviceStopped: (service) => `${service} wurde gestoppt`,
    serviceNotRunning: (service) => `${service} läuft nicht`,
    clock: "Uhr nicht synchronisiert",
    memoryLimits: "Speicherlimits sind aus",
    appDataDamaged: "Die Daten einer App sind beschädigt",
    appDataMissing: "Die Daten einer App fehlen",
  },
  fixes: {
    power: (lastAt) =>
      `Verwende das offizielle: Zu wenig Strom kann die Daten von ${productName} beschädigen. Zuletzt: ${lastAt}`,
    storage: `Ein Update braucht 1,5 GB freien Speicher: Zieh ${productName} auf eine größere Karte oder ein größeres Laufwerk um`,
    heat: "Es hat sich gedrosselt, um abzukühlen. Gib ihm Platz zum Atmen oder ein Gehäuse mit Lüfter",
    memory: `Es nutzt seinen Speicher als Arbeitsspeicher, daher kann ${productName} langsam sein`,
    memoryLimits: `Eine App kann mehr Arbeitsspeicher nutzen, als sie soll, bis die Limits in den Boot-Einstellungen von ${productName} eingeschaltet sind`,
    appData: (app) =>
      `${app} kann erst starten, wenn ihre Daten wieder da sind`,
    clock: `Bis dahin lehnen Geräte das Zertifikat von ${productName} womöglich ab: Prüf, ob ${productName} das Internet erreicht`,
  },
  serviceFixes: {
    noZigbeeAdapter: `Es ist kein Zigbee-Adapter angeschlossen. Schließ einen an, ${zigbeeStarts}`,
    zigbeeAdapterUnplugged: `Der Zigbee-Adapter, den es nutzt, ist nicht angeschlossen. Schließ ihn wieder an, ${zigbeeStarts}`,
    severalZigbeeAdapters:
      "Mehrere Zigbee-Adapter sind angeschlossen. Zieh die ab, die es nicht nutzen soll",
    zigbeeAdapterType: `${productName} erkennt den Typ dieses Zigbee-Adapters nicht von selbst. Die Installationsanleitung erklärt unter „Zigbee does not start“, wie du ihn auswählst`,
    needsMemory:
      "Es braucht mehr Arbeitsspeicher und versucht weiter zu starten. Eine App auszuschalten, die du nicht verwendest, kann helfen",
    startsAgain: `${productName} startet es von selbst neu`,
  },
  notSetUp: (service) => `${service} ist nicht eingerichtet`,
  plugInZigbee:
    "Schließ einen Zigbee-Adapter an, um Zigbee-Geräte hinzuzufügen.",
  tiles: {
    power: "Strom",
    tooWeak: "Zu schwach",
    storage: "Speicher",
    almostFull: "Fast voll",
    tooHot: "Zu heiß",
    memory: "Arbeitsspeicher",
    low: "Knapp",
    stopped: "Gestoppt",
    notRunning: "Läuft nicht",
    clock: "Uhr",
    notSet: "Nicht gestellt",
    limitsOff: "Limits aus",
    appData: "App-Daten",
    damaged: "Beschädigt",
    missing: "Fehlen",
  },
  fine: (storage, memory, temperature, power) => {
    const checked = [
      storage && "Speicher",
      memory && "Arbeitsspeicher",
      temperature && "Temperatur",
      power && "Stromversorgung",
    ].filter((each): each is string => typeof each === "string");
    if (checked.length === 0) return "Nichts braucht dich";
    return `${list("de", checked)} ${checked.length === 1 ? "ist" : "sind"} in Ordnung`;
  },
  free: (size) => `${size} frei`,

  checking: "Wird geprüft …",
  cantCheck: "Gerade nicht prüfbar",
  everythingRunning: "Alles läuft",
  andMore: (count) => `und ${count} weitere`,
  spoken: {
    checking: "wird geprüft",
    cantCheck: "gerade nicht prüfbar",
    running: "alles läuft",
  },
  attentionRow: (summary) => `${productName}: ${summary}. Öffnet System`,
  updaterAway: `${updaterAway} Meist ist er innerhalb einer Minute zurück, und das hier füllt sich von selbst`,
  couldntRead:
    "Der Status ließ sich nicht lesen. Es wird von selbst erneut geprüft",

  model: "Modell",
  processor: "Prozessor",
  operatingSystem: "Betriebssystem",
  runningFor: "Laufzeit",
  powerSupply: "Netzteil",
  tooWeakNow: "Gerade zu schwach",
  tooWeakLately: (lastAt) => `Zu schwach · zuletzt ${lastAt}`,
  enoughPower: "Genug Strom",

  power: {
    restart: {
      title: `${productName} neu starten?`,
      text: "Es ist etwa 2 Minuten nicht erreichbar und kommt dann von selbst zurück. Lichter bleiben, wie sie sind, aber Fernbedienungen, Bewegungssensoren und Zeitpläne warten, bis es wieder da ist.",
      button: "Neu starten",
      failed: `${productName} wurde nicht neu gestartet`,
    },
    shutdown: {
      title: `${productName} ausschalten?`,
      text: "Fernbedienungen, Bewegungssensoren und Zeitpläne halten an, und kein Bildschirm erreicht dein Zuhause, bis es wieder eingeschaltet ist. Zum Starten zieh den Stromstecker und steck ihn wieder ein.",
      button: "Ausschalten",
      failed: `${productName} wurde nicht ausgeschaltet`,
    },
    waitForUpdate:
      "Neu starten und Ausschalten warten, bis das Update fertig ist",
    busy: "Ein Update oder eine andere Änderung läuft gerade. Versuch es noch einmal, wenn sie fertig ist.",
    updaterAway: `${updaterAway} Versuch es in einer Minute noch einmal.`,
    noAnswer: `${productName} hat nicht geantwortet. Prüf, ob es eingeschaltet ist, und versuch es dann noch einmal.`,
  },
  cancel: "Abbrechen",

  storage: "Speicher",
  memory: "Arbeitsspeicher",
  devBuilds: "Entwicklungs-Builds",
  homesData: "Daten des Zuhauses",
  system: "System",
  swapInUse: "Belegter Swap-Speicher",
  used: (used, total) => `${used} von ${total} belegt`,
  storageBar: (hint, parts) => `Speicher, ${hint}: ${parts}`,
  memoryBar: (hint, parts) => `Arbeitsspeicher, ${hint}: ${parts}`,
  memoryBarWithSwap: (hint, parts, swap) =>
    `Arbeitsspeicher, ${hint}: ${parts}. Swap-Speicher: ${swap} belegt`,

  freeUp: {
    button: "Speicher freigeben",
    title: (size) => `Etwa ${size} freigeben?`,
    devBuilds: (count) =>
      plural("de", count, {
        one: "ein Entwicklungs-Build",
        other: "# Entwicklungs-Builds",
      }),
    oldVersions: (count, of) =>
      plural("de", count, {
        one: `eine alte Version von ${of}`,
        other: `# alte Versionen von ${of}`,
      }),
    keeps: (running, before, newest) => {
      const kept = [
        `${running}, die gerade läuft`,
        ...(before ? [`${before} davor, um dorthin zurückzukehren`] : []),
        ...(newest
          ? [`${newest}, die neueste, um darauf zu aktualisieren`]
          : []),
      ];
      return `Behält ${
        kept.length === 1
          ? kept[0]
          : `${kept.slice(0, -1).join(", ")} und ${kept.at(-1)}`
      }.`;
    },
    removes: (goes, keeps) => `Entfernt ${goes}. ${keeps}`,
    kept: {
      rest: "Der Rest bleibt, um dorthin zurückzukehren",
      newest:
        "Nur die laufende Version, die davor und die neueste bleiben erhalten",
      before: "Nur diese Version und die davor bleiben erhalten",
    },
    nothing: {
      rest: "Nichts freizugeben: Der Rest bleibt, um dorthin zurückzukehren",
      newest:
        "Nichts freizugeben: Nur die laufende Version, die davor und die neueste bleiben erhalten",
      before:
        "Nichts freizugeben: Nur diese Version und die davor bleiben erhalten",
    },
    busy: "Ein Update oder eine andere Änderung läuft gerade. Versuch es noch einmal, wenn sie fertig ist",
    updaterAway: `${updaterAway} Versuch es in einer Minute noch einmal`,
    noAnswer: `${productName} hat nicht geantwortet. Versuch es gleich noch einmal`,
    freed: "Speicher freigegeben",
    freedSize: (size) => `${size} freigegeben`,
    counting: "Wird ermittelt, was entfernt werden kann …",
    cantCount: "Gerade nicht zählbar",
    freeing: "Speicher wird freigegeben …",
    toFree: (size, goes) => `Etwa ${size} freizugeben: ${goes}`,
    failed: "Speicher konnte nicht freigegeben werden",
    oldVersionsRow: "Alte Versionen",
  },

  lastDay: "Letzte 24 Stunden",
  memoryInUse: "Belegter Arbeitsspeicher",
  processorInUse: "Prozessorauslastung",
  temperatureName: "Temperatur",
  now: (value) => `${value} aktuell`,
  nowJudged: (value, judged) => `${value} aktuell · ${judged}`,
  notKnown: "Gerade nicht bekannt",
  showsAgain: `Wird wieder angezeigt, sobald der Updater von ${productName} antwortet`,
  nothingRead: "Noch nichts gemessen",
  tooHotFrom: (from, to) =>
    `Temperatur in den letzten 24 Stunden. Zu heiß von ${from} bis ${to}.`,

  network: "Netzwerk",
  connection: "Verbindung",
  nameOnNetwork: "Name im Netzwerk",
  ipAddress: "IP-Adresse",
  clock: "Uhr",
  synchronised: "Synchronisiert",
  notSynchronised: "Nicht synchronisiert",

  connectedNow: "Jetzt verbunden",
  connectedOf: (connected, linked) =>
    `${number("de", connected)} von ${plural("de", linked, { one: "# verknüpften Gerät", other: "# verknüpften Geräten" })}`,
  shared: "Geteilt",
  personal: "Persönlich",
  thisDevice: "dieses Gerät",
  since: (at) => `seit ${at}`,
};
