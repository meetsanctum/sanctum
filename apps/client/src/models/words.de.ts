import { number, plural, type Words } from "@meetsanctum/app-sdk/words";

import { productName } from "../brand";
import { de as titles } from "../settings-title-words.de";
import type { en } from "./words.en";

// What Settings → KI-Modelle says in German.

const models = (count: number) =>
  plural("de", count, { one: "# Modell", other: "# Modelle" });
const seconds = (ms: number) =>
  number("de", ms / 1000, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
const tokens = (count: number) =>
  plural("de", count, { one: "# Token", other: "# Tokens" });
const noOtherModels = "Diese Quelle hat keine anderen Modelle zur Auswahl.";

export const de: Words<typeof en> = {
  places: {
    sanctum: `Auf ${productName}`,
    computer: "Auf einem Computer bei dir zu Hause",
    provider: "Bei einem KI-Anbieter",
  },
  sanctumDetail: "Mit der App Ollama.",
  computerDetail: "Ein Mac oder PC, auf dem Ollama läuft.",
  providerDetail: (providers) =>
    `${providers}, mit deinem eigenen API-Schlüssel.`,
  staysHome: "Was du fragst, bleibt bei dir zu Hause",
  leavesHome: "Was du fragst, verlässt dein Zuhause",
  placeLine: (detail, privacy) => `${detail} ${privacy}.`,
  ollama: "Ollama",
  ollamaAt: (address) => `Ollama unter ${address}`,
  keyEnding: (end) => `Schlüssel endet auf ${end}`,
  problems: {
    sanctum: {
      unreachable: "Ollama antwortet nicht. Prüfe, ob die App Ollama läuft.",
      timeout: `Die Antwort hat zu lange gedauert. Ein Modell, das für ${productName} groß ist, kann anfangs langsam sein: Prüfe es in einer Minute noch einmal.`,
      model: "Dieses Modell ist nicht mehr in Ollama. Wähle ein anderes.",
      remote: `Dieses Modell läuft jetzt auf ollama.com, nicht auf ${productName}. Wähle eines, das hier läuft.`,
    },
    nothingAt: (address) =>
      `Unter ${address ?? "dieser Adresse"} hat nichts geantwortet. Prüfe, ob Ollama dort läuft und in deinem Netzwerk erreichbar ist: Setze auf diesem Computer OLLAMA_HOST auf 0.0.0.0 und starte Ollama neu.`,
    providerDidntAnswer: (provider) =>
      `${provider} hat nicht geantwortet. Prüfe die Internetverbindung deines Zuhauses.`,
    computerTimeout:
      "Die Antwort hat zu lange gedauert. Ein Modell, das für diesen Computer groß ist, kann anfangs langsam sein: Prüfe es in einer Minute noch einmal.",
    providerTimeout: (provider) =>
      `${provider} hat zu lange für die Antwort gebraucht.`,
    key: (provider) =>
      provider
        ? `${provider} hat diesen Schlüssel nicht angenommen. Prüfe ihn in deinem Konto dort.`
        : "Die Quelle hat diesen Schlüssel nicht angenommen. Prüfe ihn in deinem Konto dort.",
    model: "Dieses Modell gibt es dort nicht mehr. Wähle ein anderes.",
    remote:
      "Dieses Modell läuft jetzt auf ollama.com, nicht auf diesem Computer. Wähle eines, das dort läuft.",
    notOnNetwork:
      "Das ist keine Adresse im Netzwerk deines Zuhauses, wie 192.168.1.40.",
    providerRefused: (provider) => `${provider} hat die Frage abgelehnt.`,
    answer: `${productName} konnte mit der Antwort nichts anfangen.`,
    checkRefused:
      "Ollama hat die Prüfung abgelehnt. Das Modell unterstützt Werkzeuge vielleicht nicht.",
  },
  checking: "Wird geprüft: Es bekommt eine kurze Frage",
  downSince: {
    sanctum: (time) =>
      `Antwortet seit ${time} nicht. Prüfe, ob die App Ollama läuft.`,
    computer: (time, computer) =>
      computer
        ? `Antwortet seit ${time} nicht. Prüfe, ob ${computer} eingeschaltet ist und Ollama dort läuft.`
        : `Antwortet seit ${time} nicht. Prüfe, ob der Computer eingeschaltet ist und Ollama dort läuft.`,
    provider: (time) =>
      `Antwortet seit ${time} nicht. Prüfe die Internetverbindung deines Zuhauses.`,
  },
  noTool:
    "Hat geantwortet, nutzt die KI-Werkzeuge deines Zuhauses aber vielleicht nicht gut und steuert deine Geräte womöglich nicht",
  checkCost: `Die Prüfung verbraucht bis zu etwa ${number("de", 1000)} Tokens.`,
  addSource: "Quelle hinzufügen",
  notRead:
    "Deine KI-Modelle konnten nicht gelesen werden. Es wird von selbst noch einmal versucht.",
  noneInUseChoose:
    "Keine Quelle ist in Verwendung. Wähle unten bei einer „Verwenden“.",
  otherSources: "Andere Quellen",
  neverSwitches: `${productName} wechselt nie von selbst`,
  use: "Verwenden",
  checkAgain: "Erneut prüfen",
  renameComputer: "Computer umbenennen",
  changeModel: "Modell ändern",
  replaceKey: "Schlüssel ersetzen",
  remove: "Entfernen",
  keepsLoaded:
    "Ollama hält dieses Modell geladen, damit die erste Frage nach einem Neustart nicht darauf warten muss.",
  manageOnOllama: "Modelle auf der Seite von Ollama verwalten",
  renameThis: "Diesen Computer umbenennen",
  removeSource: (source) => `${source} entfernen?`,
  didntStart: "Die Prüfung wurde nicht gestartet",
  modelsDidntLoad: "Modelle wurden nicht geladen",
  keyNotReplaced: "Der Schlüssel wurde nicht ersetzt",
  modelNotChanged: "Das Modell wurde nicht geändert",
  notRemoved: (source) => `${source} wurde nicht entfernt`,
  keyReplaced: "Schlüssel ersetzt",
  modelChanged: "Modell geändert",
  nameShows: "Der Name erscheint hier und im Aktivitätsprotokoll.",
  modelsIn: {
    sanctum:
      "Die Modelle in der App Ollama. Ein anderes lädst du auf der Seite von Ollama herunter.",
    computer:
      "Die Modelle auf diesem Computer. Für ein anderes führe dort ollama pull aus.",
    provider: "Die Modelle, die dein Schlüssel nutzen kann.",
  },
  newKey: `${productName} prüft den neuen Schlüssel, speichert ihn verschlüsselt und zeigt ihn nie wieder an.`,
  removeInUse:
    "Das ist die Quelle in Verwendung. Ihr Schlüssel und ihre Tokens werden mit entfernt. Nach dem Entfernen kannst du eine andere Quelle wählen.",
  removeOther: "Ihr Schlüssel und die gezählten Tokens werden mit entfernt.",
  computer: "Computer",
  apiKey: "API-Schlüssel",
  model: "Modell",
  noModels: "Diese Quelle hat keine Modelle zur Auswahl.",
  chooseWhere:
    "Wähle, wo das KI-Modell deines Zuhauses läuft. Wenn du mehrere hinzufügst, wählst du, welches in Verwendung ist.",
  whereItRuns: "Wo es läuft",
  continue: "Weiter",
  noLocalModels:
    "Ollama hat geantwortet, hat aber keine lokalen Modelle. Führe auf diesem Computer ollama pull aus und prüfe dann noch einmal.",
  noModelsForKey: (provider) =>
    `${provider} listet für diesen Schlüssel keine Modelle.`,
  couldntCheckAddress: "Die Adresse konnte nicht geprüft werden",
  couldntCheckKey: "Der Schlüssel konnte nicht geprüft werden",
  couldntAdd: (name) => `${name} konnte nicht hinzugefügt werden`,
  foundOllama: (address, count) =>
    `Ollama unter ${address} gefunden, mit ${models(count)}.`,
  keyWorks: (count) =>
    `Der Schlüssel funktioniert. Er kann ${models(count)} nutzen.`,
  pullAnother:
    "Für ein anderes Modell führe auf diesem Computer ollama pull aus und prüfe dann noch einmal.",
  runsACheck: "Beim Hinzufügen wird geprüft",
  asksOneQuestion: `${productName} stellt dem Modell eine kurze Frage, um zu sehen, ob es antwortet und die Werkzeuge deines Zuhauses nutzen kann.`,
  openRouterPasses:
    "OpenRouter gibt die Frage an das Unternehmen hinter dem Modell weiter.",
  anthropicKeeps:
    "Anthropic behält den Anfang eines Gesprächs einige Minuten, um schneller zu antworten.",
  addedToSources: "Zu deinen Quellen hinzugefügt",
  addComputer: "Computer bei dir zu Hause hinzufügen",
  installOllama:
    "Installiere Ollama auf diesem Computer, lass es in deinem Netzwerk erreichbar sein und gib dann seine Adresse ein.",
  address: "Adresse",
  check: "Prüfen",
  addressHelp:
    "Eine Adresse in deinem Netzwerk, wie 192.168.1.40. Port 11434, außer du hast ihn dort geändert: Gib sie dann als 192.168.1.40:11500 ein.",
  computerExample: "Büro-Mac",
  addAndCheck: "Hinzufügen und prüfen",
  addProvider: "KI-Anbieter hinzufügen",
  atProvider:
    "Das KI-Modell deines Zuhauses läuft beim Anbieter, mit deinem eigenen API-Schlüssel.",
  provider: "Anbieter",
  checkKey: "Schlüssel prüfen",
  keyHelp: (provider) =>
    `Erstelle einen in deinem Konto bei ${provider}, wo du auch ein Ausgabenlimit festlegen kannst. ${productName} speichert ihn verschlüsselt und zeigt ihn nie wieder an.`,
  lookingForOllama: "Ollama wird gesucht",
  addOllamaFirst:
    "Füge die App Ollama hinzu und lade dann auf ihrer Seite ein Modell herunter.",
  cantAddOllama: `${productName} kann Ollama gerade nicht hinzufügen. Schließe das hier und sieh noch einmal nach.`,
  addOllama: "Ollama hinzufügen",
  ollamaIsAdded: `Ollama ist zu ${productName} hinzugefügt.`,
  ollamaAdded: `Ollama ist zu ${productName} hinzugefügt`,
  goToOllama: "Öffne die App Ollama, um ein Modell herunterzuladen.",
  ollamaDidntLoad: "Die Modelle von Ollama wurden nicht geladen",
  openOllama: "Ollama öffnen",
  chooseAModel: "Wähle ein Modell.",
  downloadOn: {
    before: "Ein anderes Modell lädst du auf der ",
    link: "Seite von Ollama",
    after: " herunter.",
  },
  facts: {
    answered: (ms) => `Antwort nach ${seconds(ms)} s`,
    used: (count) => `${tokens(count)} verbraucht`,
    both: (ms, count) =>
      `Antwort nach ${seconds(ms)} s · ${tokens(count)} verbraucht`,
  },
  nowInUse: "Jetzt das KI-Modell deines Zuhauses",
  sourceRemoved: "Diese Quelle wurde entfernt",
  checkingSource: (source) => `${source} wird geprüft`,
  steps: "Schritte",
  asked: "Eine kurze Frage gestellt",
  asking: "Eine kurze Frage wird gestellt",
  seeing: "Wird geprüft, ob es das Werkzeug nutzt",
  carriesOn: {
    home: `Das kann eine Minute dauern, während das Modell lädt. Wenn du das hier schließt, läuft die Prüfung weiter. Probleme, die sie findet, zeigt ${titles.models}.`,
    provider: `Das dauert ein paar Sekunden. Wenn du das hier schließt, läuft die Prüfung weiter. Probleme, die sie findet, zeigt ${titles.models}.`,
  },
  didntAnswer: (source) => `${source} hat nicht geantwortet`,
  didntFinish: "Die Prüfung wurde nicht beendet",
  newCheck: "Du kannst eine neue Prüfung starten.",
  mayNotAct: (source) => `${source} steuert deine Geräte vielleicht nicht`,
  noToolLine:
    "Es hat geantwortet, das Werkzeug aber nicht genutzt. Ein Modell, das Werkzeuge unterstützt, funktioniert besser.",
  keepIt: "Behalten",
  chooseAnother: "Anderes Modell wählen",
  ready: (source) => `${source} ist bereit`,
  nowYours: "Es ist jetzt das KI-Modell deines Zuhauses.",
  stillUses: (source) => `Dein Zuhause verwendet weiterhin ${source}.`,
  noneInUse: "Keine Quelle ist in Verwendung.",
  didntSwitch: (source) => `Dein Zuhause hat nicht zu ${source} gewechselt`,
  switchTo: (source) => `Zu ${source} wechseln`,
  chooseToolModel:
    "Wähle eines, das Werkzeuge nutzen kann, damit es deine Geräte steuern kann.",
  noOther: {
    sanctum: `${noOtherModels} Ein anderes lädst du auf der Seite von Ollama herunter.`,
    computer: `${noOtherModels} Für ein anderes führe auf diesem Computer ollama pull aus.`,
    provider: noOtherModels,
  },
  changeAndCheck: "Ändern und prüfen",
  chooseModel: "Modell wählen",
  search: (count) => `${models(count)} durchsuchen`,
  searchModels: "Modelle durchsuchen",
  noMatch: (query) => `Keine Modelle passen zu „${query}“.`,
  checkSpellingOrMaker:
    "Prüfe die Schreibweise oder suche nach dem Hersteller.",
  checkSpelling: "Prüfe die Schreibweise.",
  showingOf: (shown, count) =>
    `${number("de", shown)} von ${models(count)} angezeigt. Grenze deine Suche ein, um mehr zu sehen.`,
  matchesOf: (matches, count) =>
    `${number("de", matches)} von ${models(count)}`,
  tokensUsed: "Verbrauchte Tokens",
  tokensChart: "Verbrauchte Tokens",
  shown: { models: "Modelle", apps: "Apps" },
  aSource: "Eine Quelle",
  earlierModel: "Früheres Modell",
  otherModelsLine: "Andere Modelle",
  checksInSettings: "Prüfungen in den Einstellungen",
  otherApps: "Andere Apps",
  tokensInMonth: (count) => `${tokens(count)} in den letzten 30 Tagen`,
  show: "Zeigen",
  todayAndMonth: (today, month) =>
    `Heute ${number("de", today)} · letzte 30 Tage ${number("de", month)}`,
  noTokens:
    "Keine in den letzten 30 Tagen. Tokens erscheinen hier, sobald eine App das KI-Modell deines Zuhauses etwas fragt oder die Einstellungen eine Quelle prüfen.",
  chartLabel: {
    models:
      "Verbrauchte Tokens an jedem der letzten 30 Tage, nach Modell. Die Pfeiltasten lesen jeden Tag vor.",
    apps: "Verbrauchte Tokens an jedem der letzten 30 Tage, nach App. Die Pfeiltasten lesen jeden Tag vor.",
  },
  providerCharges:
    "Der Anbieter legt die Preise fest. Ein Ausgabenlimit kannst du beim Anbieter einstellen.",
  appsThatUseIt: "Apps, die es nutzen",
  noAppUses:
    "Noch keine App nutzt das KI-Modell deines Zuhauses. Apps, die es brauchen, fragen beim Hinzufügen um Erlaubnis.",
  usesModel: "Nutzt das KI-Modell deines Zuhauses",
  hasntAsked: "Hat in den letzten 30 Tagen nicht gefragt",
  open: "Öffnen",
  withPermission: (permission) =>
    `Eine App nutzt das KI-Modell deines Zuhauses mit der Berechtigung „${permission}“, die du in ihren Einstellungen ausschalten kannst.`,
  noModelYet: "Noch kein KI-Modell",
  brain:
    "Es ist das Gehirn deines Zuhauses. Wähle, wo es läuft. Du kannst später weitere hinzufügen.",
};
