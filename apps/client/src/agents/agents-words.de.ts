import type { Words } from "@meetsanctum/app-sdk/words";

import { productName } from "../brand";
import { de as titles } from "../settings-title-words.de";
import type { en } from "./agents-words.en";

// What Settings says of AI agents in German.

export const de: Words<typeof en> = {
  addAgent: "KI-Agent hinzufügen",
  intro:
    "Lass ein KI-Programm auf einem Computer bei dir zu Hause, etwa Claude Code oder Codex, dein Zuhause nutzen: Lichter einschalten, Stimmungen starten und Fragen beantworten. Du bestimmst, was es nutzen darf.",
  addedBy: (person, when) => `Von ${person} am ${when} hinzugefügt`,
  addedFrom: (device, when) => `Am ${when} von ${device} aus hinzugefügt`,
  added: (when) => `Am ${when} hinzugefügt`,
  dayAt: (day, time) => `${day} um ${time}`,
  assistantApp: `${productName}-App`,
  appStates: { paused: "pausiert", off: "aus", notRunning: "läuft nicht" },
  onCount: (on, total) => `${on} von ${total} an`,
  remove: "Entfernen",
  renameTitle: "Diesen KI-Agenten umbenennen",
  removeTitle: (agent) => `${agent} entfernen?`,
  removeAbout:
    "Er funktioniert sofort nicht mehr, auch wenn ein Befehl, den er schon gesendet hat, noch ausgeführt werden kann. Um ihn wieder zu nutzen, füge ihn erneut hinzu.",
  notRemoved: (agent) => `${agent} wurde nicht entfernt`,

  about:
    "Ein KI-Agent ist ein KI-Programm auf einem Computer bei dir zu Hause, etwa Claude Code oder Codex.",
  namePlaceholder: "Codex auf dem Mac im Büro",
  canUseList: "Was KI-Agenten nutzen dürfen",
  canUseDidntLoad: "Was KI-Agenten nutzen dürfen, wurde nicht geladen",
  closeAndOpen: "Schließ dies und öffne es noch einmal.",
  loadingCanUse: "Was KI-Agenten nutzen dürfen, wird geladen …",
  changeUnder: `Du kannst alles davon in den ${titles.settings} unter „${titles.canUse}“ ändern.`,
  on: "An",
  offUntil: "Aus, bis du sie einschaltest",
  continue: "Weiter",
  prompt: (command) =>
    `Verbinde dich mit meinem ${productName}-Zuhause. Führe \`${command}\` aus und folge den Anweisungen.`,
  connect: (agent) => `${agent} verbinden`,
  promptAbout: `Kopiere diesen Prompt und füge ihn in den Agenten auf diesem Computer ein. ${productName} zeigt hier an, sobald er verbunden ist.`,
  promptExpires: (minutes) =>
    `Der Prompt funktioniert einmal und läuft ${minutes} Minuten nach dem Erstellen ab.`,
  byHand: "Von Hand einrichten",
  byHandAbout:
    "Für einen Agenten, der keine Befehle ausführen kann. Führe dies selbst in einem Terminal auf diesem Computer aus:",
  byHandExpires: (minutes) =>
    `Er funktioniert einmal und läuft ${minutes} Minuten nach dem Erstellen ab. Er richtet den Connector ein und zeigt die Befehle, die ihn zu deinem Agenten hinzufügen, ohne etwas Geheimes darin.`,
  copyPrompt: "Prompt kopieren",
  copyCommand: "Befehl kopieren",
  copied: "Kopiert",
  promptNotCopied: "Der Prompt wurde nicht kopiert",
  commandNotCopied: "Der Befehl wurde nicht kopiert",
  selected: "Er ist ausgewählt: Kopiere ihn mit deiner Tastatur.",
  waiting: (agent) => `Warten, bis sich ${agent} verbindet`,
  connected: (agent) => `${agent} ist verbunden`,
  connectedFrom: (address, time) =>
    `Er hat sich um ${time} von ${address} aus verbunden. Er kann nutzen, was unter „${titles.canUse}“ eingeschaltet ist.`,
  expired: "Der Prompt ist abgelaufen",
  expiredAbout: (agent, minutes) =>
    `${agent} hat sich nicht innerhalb von ${minutes} Minuten verbunden. Erstelle einen neuen Prompt und füge ihn erneut ein.`,
  failed: "Der Prompt funktioniert nicht mehr",
  failedAbout: `Damit wurden zu oft falsche Codes versucht, daher hat ${productName} ihn gestoppt. Erstelle einen neuen Prompt und füge ihn erneut ein.`,
  cancelled: "Der Prompt wurde abgebrochen",
  cancelledAbout: (agent) =>
    `Erstelle einen neuen Prompt, um ${agent} hinzuzufügen.`,
  makeNewPrompt: "Neuen Prompt erstellen",
  couldntMakePrompt: "Der neue Prompt konnte nicht erstellt werden",
  busy: "Gerade werden schon mehrere Agenten hinzugefügt. Warte ein paar Minuten und versuch es dann noch einmal.",

  yourHome: "Dein Zuhause",
  forEveryAgent: "Für jeden KI-Agenten",
  whosHome: "Was verrät, wer zu Hause ist",
  asksFirst: "Fragt vor dem Einschalten nach",
  inYourApps: "In deinen Apps",
  alwaysOn: "Immer an",
  actions: "Aktionen",
  information: "Informationen",
  changeInSettings: `In den ${titles.settings} ändern`,
  toldWhatsOff:
    "KI-Agenten erfahren, was hier ausgeschaltet ist, damit sie es sagen können.",
  couldntConfirm: (item, on) =>
    `Es ließ sich nicht bestätigen, dass „${item}“ ${on ? "eingeschaltet" : "ausgeschaltet"} wurde`,
  needsOff: (titles) => `Braucht ${titles}, was für KI-Agenten aus ist`,
  needsUnavailable: (titles) =>
    `Braucht ${titles}, was für KI-Agenten nicht verfügbar ist`,
  areas: {
    places: "KI-Agenten brauchen sie, um etwas nach Raum zu tun",
    lights: "Sie auch sehen",
    seeSwitches: "Auch Steckdosen",
    switches: "Auch Steckdosen und was daran angeschlossen ist",
    media: "Abspielen, Pause, Lautstärke und Stummschalten, sie auch sehen",
    thermostats: "Heizen, Kühlen und ihre Temperaturen, sie auch sehen",
    sensors: "Etwa Temperatur und Luftfeuchtigkeit",
    outside:
      "Vom Wetter oder einem Sensor, wie in den Haushalt-Einstellungen gewählt",
    tellsWhosHome: "Verrät, wer gerade zu Hause ist",
    activity: (peopleTitle) =>
      `Das Aktivitätsprotokoll, mit Namen nur, wenn „${peopleTitle}“ an ist`,
    history: "Bis zu 10 Tage zurück",
    announce: `Mit der Stimme von ${productName}, nie auf einem stummgeschalteten Lautsprecher`,
    people: "Namen, auch im Aktivitätsprotokoll",
  },
  turnOn: {
    motion: {
      title: "Sollen KI-Agenten wissen, wann sich etwas bewegt?",
      why: "Bewegung kann zeigen, wann jemand zu Hause ist.",
    },
    contact: {
      title:
        "Sollen KI-Agenten wissen, ob deine Türen, Fenster und Kontaktsensoren offen sind?",
      why: "Eine Tür, die aufgeht, kann zeigen, wann jemand zu Hause ist.",
    },
    button: {
      title: "Sollen KI-Agenten sehen, wann deine Taster gedrückt werden?",
      why: "Ein Druck auf einen Taster kann zeigen, wann jemand zu Hause ist.",
    },
    power: {
      title:
        "Sollen KI-Agenten sehen, wie viel Strom deine Geräte verbrauchen?",
      why: "Ein Fernseher oder Wasserkocher, der Strom verbraucht, kann zeigen, wann jemand zu Hause ist.",
    },
    activity: {
      title: "Sollen KI-Agenten sehen, was zu Hause passiert ist?",
      why: "Was zu Hause passiert ist, kann zeigen, wann jemand da war.",
    },
    history: {
      title: "Sollen KI-Agenten sehen, was deine Geräte gemeldet haben?",
      why: "Was deine Geräte gemeldet haben, kann zeigen, wann jemand zu Hause war.",
    },
    people: {
      title: "Sollen KI-Agenten sehen, wer hier wohnt?",
      why: "Damit bekommen KI-Agenten die Namen der Personen, die hier wohnen.",
    },
  },
  mayShare:
    "KI-Agenten können, was sie lesen, an das Unternehmen weitergeben, das sie betreibt.",
};
