import { number, type Words } from "@meetsanctum/app-sdk/words";

import { productName } from "../brand";
import type { en } from "./setup-words.en";

// What the activity log says in German of what the household sets up, of
// AI agents and AI models, and of Sanctum itself.

const thing = (noun: string) => ({
  add: (name?: string) => `${noun}${name ? ` ${name}` : ""} hinzugefügt`,
  update: (name?: string) => `${noun}${name ? ` ${name}` : ""} geändert`,
  remove: (name?: string) => `${noun}${name ? ` ${name}` : ""} entfernt`,
});

export const de: Words<typeof en> = {
  room: thing("Raum"),
  floor: thing("Etage"),
  zone: thing("Zone"),
  workflow: thing("Automation"),
  dashboard: thing("Dashboard"),
  person: {
    add: (name) => `${name ?? "Jemanden"} hinzugefügt`,
    update: (name) => `${name ?? "Jemanden"} geändert`,
    remove: (name) => `${name ?? "Jemanden"} entfernt`,
  },
  rearranged: (dashboard) => `${dashboard ?? "Zuhause"} neu angeordnet`,
  appSettings: "App-Einstellungen geändert",
  appSettingsFailed: "App-Einstellungen konnten nicht geändert werden",
  deletedData: (app) =>
    app ? `Daten von ${app} gelöscht` : "Daten einer App gelöscht",
  couldntDeleteData: (app) =>
    app
      ? `Daten von ${app} konnten nicht gelöscht werden`
      : "Daten einer App konnten nicht gelöscht werden",
  addedApp: (app) => `${app ?? "Eine App"} hinzugefügt`,
  couldntAddApp: (app) =>
    `${app ?? "Eine App"} konnte nicht hinzugefügt werden`,
  removedApp: (app) => `${app ?? "Eine App"} entfernt`,
  couldntRemoveApp: (app) =>
    `${app ?? "Eine App"} konnte nicht entfernt werden`,
  app: {
    turnedOff: "App ausgeschaltet",
    couldntTurnOff: "Die App konnte nicht ausgeschaltet werden",
    turnedOn: "App eingeschaltet",
    couldntTurnOn: "Die App konnte nicht eingeschaltet werden",
    restarted: "App neu gestartet",
    couldntRestart: "Die App konnte nicht neu gestartet werden",
    wentBack: "Zur vorherigen Version der App zurückgekehrt",
    couldntGoBack: "Die App konnte nicht zur vorherigen Version zurückkehren",
    allowed: "Neue Version der App erlaubt",
    couldntAllow: "Die neue Version der App konnte nicht erlaubt werden",
  },
  homeDetails: "Angaben zum Zuhause geändert",
  homeLanguage: {
    en: "Sprache des Zuhauses auf Englisch gestellt",
    de: "Sprache des Zuhauses auf Deutsch gestellt",
  },
  lookedUpHome: "Nachgeschlagen, wo das Zuhause ist",
  outside: {
    chose: "Gewählt, woher die Außentemperatur kommt",
    keptWeather: "Verlauf der Außentemperatur vom Wetter behalten",
    forgotWeather: "Verlauf der Außentemperatur vom Wetter nicht mehr behalten",
  },
  setSignIn: (name) =>
    name ? `Anmeldung für ${name} eingerichtet` : "Eine Anmeldung eingerichtet",
  removedSignIn: (name) =>
    name ? `Anmeldung von ${name} entfernt` : "Eine Anmeldung entfernt",
  changedPassword: (name) =>
    name ? `Passwort von ${name} geändert` : "Ein Passwort geändert",
  choseNewPassword: "Neues Passwort ohne das alte gewählt",
  madeRecoveryCode: "Einen Wiederherstellungscode erstellt",
  madeResetCode: (name) =>
    `Einen Code für ein neues Passwort für ${name ?? "jemanden"} erstellt`,
  invited: (name) => `${name ?? "Jemanden"} zur Anmeldung eingeladen`,
  cancelledInvite: (name) =>
    name
      ? `Einladung von ${name} zurückgezogen`
      : "Eine Einladung zurückgezogen",
  choseWithRecoveryCode:
    "Neues Passwort mit einem Wiederherstellungscode gewählt",
  choseWithCode: "Neues Passwort mit einem Code gewählt",
  joinedWithInvite: "Mit einem Einladungscode beigetreten",
  inviteNotDirect: `Ein Gerät mit einem Einladungscode war nicht direkt mit ${productName} verbunden`,
  inviteTriedTooOften: (name) =>
    name
      ? `Der Einladungscode von ${name} wurde zu oft versucht`
      : "Ein Einladungscode wurde zu oft versucht",
  inviteDidntCheck: "Ein Einladungscode konnte nicht geprüft werden",
  signedIn: "Angemeldet",
  signInDidntWork: "Eine Anmeldung hat nicht funktioniert",
  setUp: `${productName} eingerichtet`,
  pairAsked: "Ein geteiltes Gerät hat um Beitritt gebeten",
  pairApproved: "Ein geteiltes Gerät beitreten lassen",
  pairNotDirect: `Ein geteiltes Gerät war nicht direkt mit ${productName} verbunden`,
  pairCouldntCheck: "Ein geteiltes Gerät konnte nicht geprüft werden",
  paired: (name) => `${name ?? "Ein Gerät"} gekoppelt`,
  renamedAgent: (name) => `Einen KI-Agenten in ${name} umbenannt`,
  renamedDevice: (name) =>
    name ? `Ein Gerät in ${name} umbenannt` : "Ein Gerät umbenannt",
  removedAgent: (name) => `${name ?? "Einen KI-Agenten"} entfernt`,
  signedOut: (name) => `${name ?? "Ein Gerät"} abgemeldet`,
  letDevicesJoin: "Geräte beitreten lassen",
  stoppedDevicesJoining: "Geräte nicht mehr beitreten lassen",
  allowedWithoutApp: "Geräte ohne App zugelassen",
  couldntAllowWithoutApp: "Geräte ohne App konnten nicht zugelassen werden",
  stoppedAllowingWithoutApp: "Geräte ohne App nicht mehr zugelassen",
  couldntStopAllowingWithoutApp:
    "Zulassung für Geräte ohne App konnte nicht beendet werden",
  turnedOnHomeAssistant: "„Als Home Assistant verbinden“ eingeschaltet",
  couldntTurnOnHomeAssistant:
    "„Als Home Assistant verbinden“ konnte nicht eingeschaltet werden",
  turnedOffHomeAssistant: "„Als Home Assistant verbinden“ ausgeschaltet",
  couldntTurnOffHomeAssistant:
    "„Als Home Assistant verbinden“ konnte nicht ausgeschaltet werden",

  agents: {
    startedAdding: (name) =>
      name
        ? `Hinzufügen von ${name} begonnen`
        : "Hinzufügen eines KI-Agenten begonnen",
    stoppedAdding: "Hinzufügen eines KI-Agenten abgebrochen",
    added: (name) => `${name ?? "Einen KI-Agenten"} hinzugefügt`,
    triedCodes:
      "Einen Computer gebremst, der Codes zum Hinzufügen eines KI-Agenten ausprobiert hat",
    wrongCode:
      "Jemand hat einen falschen Code zum Hinzufügen eines KI-Agenten versucht",
    letUse: (title) => `KI-Agenten dürfen „${title}“ nutzen`,
    stoppedUsing: (title) => `KI-Agenten dürfen „${title}“ nicht mehr nutzen`,
    quoted: (title) => `„${title}“`,
    notAllowed: (titles) => `Nicht erlaubt: ${titles}`,
    notAllowedApps: "Nicht erlaubt, zu lesen, was Apps beitragen",
    atOnce: "Gebremst, weil zu viel auf einmal gefragt wurde",
    commands: "Gebremst, weil Geräte zu oft geändert wurden",
    tooOften: "Gebremst, weil zu oft gefragt wurde",
  },
  models: {
    aModel: "ein Modell",
    on: (model, computer) => `${model} auf ${computer}`,
    onAComputer: (model) => `${model} auf einem Computer`,
    onSanctum: (model) => `${model} auf ${productName}`,
    with: (model, provider) => `${model} mit ${provider}`,
    several: "mehrere KI-Modelle",
    added: (source) => `${source} zu den KI-Modellen hinzugefügt`,
    chose: (source) => `${source} als verwendetes KI-Modell gewählt`,
    replacedKey: (source) => `Schlüssel für ${source} ersetzt`,
    changed: (source) => `${source} geändert`,
    removed: (source) => `${source} aus den KI-Modellen entfernt`,
    noneInUse: (app) =>
      `${app} hat das KI-Modell gefragt, aber keines war in Verwendung`,
    severalDidntAnswer: (app) =>
      `Die KI-Modelle haben ${app} nicht geantwortet`,
    didntAnswer: (source, app) => `${source} hat ${app} nicht geantwortet`,
    asked: (app, source, tokens, seconds) =>
      `${app} hat ${source} gefragt: ${number("de", tokens)} Tokens in ${number("de", seconds, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`,
  },

  system: {
    aService: "Ein Dienst",
    updated: (version) => `Auf ${version} aktualisiert`,
    upToDate: "Bereits aktuell",
    updateDidntWork: (version) =>
      `Das Update auf ${version} hat nicht funktioniert`,
    wentBack: (version) =>
      `${productName} ist wie zuvor zu ${version ?? "der vorherigen Version"} zurückgekehrt. Versuch es erneut, sobald eine neuere Version da ist.`,
    nothingChanged: "Es hat sich nichts geändert.",
    noAdapter:
      "Kein Zigbee-Adapter ist eingesteckt. Steck einen ein, dann startet Zigbee von selbst.",
    adapterGone:
      "Der verwendete Zigbee-Adapter ist nicht eingesteckt. Steck ihn wieder ein, dann startet Zigbee von selbst.",
    severalAdapters:
      "Mehrere Zigbee-Adapter sind eingesteckt. Öffne Zigbee und wähle unter „Zigbee-Adapter“ einen aus.",
    chooseAdapterType: `${productName} erkennt den Typ dieses Zigbee-Adapters nicht von selbst. Öffne Zigbee und wähle unter „Zigbee-Adapter“ den Adaptertyp.`,
    memory: (wait) => `${wait}.`,
    triesAgain: "Es versucht es von selbst erneut.",
    updatedApp: (app, version) => `${app} auf ${version} aktualisiert`,
    didntStart: (app, version) => `${app} ${version} ist nicht gestartet`,
    itWentBack: (version) => `Zurück auf ${version}`,
    appWentBack: (app, version) => `${app} ist zu ${version} zurückgekehrt`,
    couldntGoBack: (app, version) =>
      `${app} konnte nicht zu ${version} zurückkehren`,
    stayedOn: (version) => `Weiterhin auf ${version}`,
    started: `${productName} gestartet`,
    wasOff: (from, duration) => `Ab ${from} für ${duration} aus`,
    stoppedUnexpectedly: "Es war unerwartet beendet worden",
    version: (version) => `Version ${version}`,
    updateStarted: "Update gestartet",
    updateCouldntStart: "Update konnte nicht starten",
    restarted: `${productName} neu gestartet`,
    couldntRestart: `${productName} konnte nicht neu gestartet werden`,
    shutDown: `${productName} heruntergefahren`,
    couldntShutDown: `${productName} konnte nicht heruntergefahren werden`,
    couldntFreeSpace: "Speicherplatz konnte nicht freigegeben werden",
    freed: (size) => `${size} freigegeben`,
    freedSpace: "Speicherplatz freigegeben",
    restored: "Ein Backup wiederhergestellt",
    restoredWhy:
      "Alle wurden abgemeldet und melden sich wieder an, wie es das Backup kannte",
    restoreNoticeAway: "Hinweis zur Wiederherstellung ausgeblendet",
    serviceStarted: (service) => `${service} gestartet`,
    serviceStartedAgain: (service) => `${service} wieder gestartet`,
    hadStopped: `Es war beendet · ${productName}`,
    serviceStopped: (service) => `${service} beendet`,
    noAppNeedsIt: "Keine App braucht es gerade",
    serviceFailed: (service) => `${service} unerwartet beendet`,
    startsAgain: "Es startet von selbst wieder",
    serviceCouldntStart: (service) => `${service} konnte nicht starten`,
    zigbeeAdapter: "Zigbee verwendet den eingesteckten Adapter",
    chosenByHand: "Von Hand gewählt",
  },
};
