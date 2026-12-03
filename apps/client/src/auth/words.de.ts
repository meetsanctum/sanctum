import type { Words } from "@meetsanctum/app-sdk/words";

import { de as addDevices } from "../add-devices-words.de";
import { productName } from "../brand";
import { de as devicePage } from "../device-page-words.de";
import { de as repair } from "../repair-words.de";
import { de as titles } from "../settings-title-words.de";
import type { en } from "./words.en";

// What the screens before the dashboard say in German.

const peoplePage = `${titles.settings} → ${titles.people}`;
const everyone = "Alle zu Hause";

export const de: Words<typeof en> = {
  step: addDevices.step,
  showPassword: "Passwort anzeigen",
  username: "Benutzername",
  password: "Passwort",
  newPassword: "Neues Passwort",
  usernameHint: "3 bis 30 Buchstaben, Ziffern, Punkte oder Unterstriche.",
  passwordHint: "Mindestens 8 Zeichen.",
  continue: repair.continue,
  signIn: "Anmelden",
  signingIn: "Wird angemeldet …",
  forgotPassword: "Passwort vergessen?",
  homes: "Zuhause",
  savedUnencrypted:
    "Dieses Gerät kann deine Anmeldung nicht sicher speichern, deshalb wird sie unverschlüsselt gesichert.",
  chooseHome: "Wähle dein Zuhause",
  homesHere: "In diesem Netzwerk gefunden.",
  newHome: "Neues Zuhause",
  readyToSetUp: "Bereit zum Einrichten",
  readyToSetUpAt: (address) => `Bereit zum Einrichten · ${address}`,
  notSeen:
    "Dein Zuhause ist nicht dabei? Prüfe, ob dieses Gerät in deinem WLAN zu Hause ist und nicht in einem Gastnetzwerk.",
  lookingForHomes: "Suche nach deinem Zuhause …",
  noHomeYet: "Noch kein Zuhause gefunden",
  showsUpSoon:
    "Es erscheint hier, sobald dieses Gerät es findet. Prüfe in der Zwischenzeit Folgendes.",
  checks: {
    wifi: "Dieses Gerät ist in deinem WLAN zu Hause, nicht in einem Gastnetzwerk.",
    switchedOn: `${productName} ist eingeschaltet und mit demselben Netzwerk verbunden.`,
    router:
      "Dein Router lässt Geräte einander sehen. Manche Router nennen es „Client-Isolation“, wenn sie das blockieren.",
  },
  stillLooking: "Es wird weiter gesucht …",
  whoUses: "Wer verwendet dieses Gerät?",
  joins: (home) => `Dieses Gerät wird mit ${home} verbunden.`,
  justMe: "Nur ich",
  justMeAbout: "Melde dich an oder tritt mit einem Einladungscode bei.",
  everyone,
  everyoneAbout:
    "Ein gemeinsames Gerät, etwa ein Wanddisplay oder ein Küchentablet. Jemand bestätigt es auf einem anderen Gerät.",
  signInTo: (home) => `Bei ${home} anmelden`,
  haveInvite: "Ich habe einen Einladungscode",
  setUpHome: "Richte dein Zuhause ein",
  firstPerson:
    "Du bist die erste Person in diesem Zuhause. Dein Passwort verlässt dieses Gerät nie.",
  nameAndColour: "Dein Name und deine Farbe",
  knownBy: "Alle zu Hause erkennen dich an deinem Namen und deiner Farbe.",
  yourName: "Dein Name",
  yourColour: "Deine Farbe",
  setUp: "Einrichten",
  settingUp: "Wird eingerichtet …",
  saveRecovery: "Sichere einen Wiederherstellungscode",
  recoveryAbout:
    "Wenn du dein Passwort vergisst, kannst du mit diesem Code ein neues wählen. Er funktioniert einmal.",
  makingCode: "Code wird erstellt …",
  codeNotMade: `Der Code konnte nicht erstellt werden. Du kannst auf deiner Seite unter ${peoplePage} einen erstellen.`,
  codeIs: "Der Code lautet ",
  saveIt:
    "Sichere ihn in einem Passwort-Manager oder drucke ihn aus und bewahre ihn bei deinen wichtigen Unterlagen auf.",
  copyCode: "Code kopieren",
  copied: "Kopiert",
  notCopied:
    "Der Code konnte nicht kopiert werden. Kopiere ihn von Hand aus dem Text oben.",
  print: "Drucken",
  makeAnother: `Du kannst jederzeit auf deiner Seite unter ${peoplePage} einen neuen Code erstellen.`,
  joinHome: (home) => `${home} beitreten`,
  enterRecovery:
    "Gib deinen Wiederherstellungscode ein oder einen Passwortcode, den jemand zu Hause für dich erstellt hat.",
  enterInvite:
    "Gib den Einladungscode ein, den du von jemandem zu Hause bekommen hast.",
  recoveryOrPasswordCode: "Wiederherstellungscode oder Passwortcode",
  inviteCode: "Einladungscode",
  codeHint: "Der Code hat 8 Buchstaben und Ziffern, etwa K7QX-M4PD.",
  checkingCode: "Code wird geprüft …",
  noCode: `Kein Code? Jemand zu Hause kann dir auf deiner Seite unter ${peoplePage} einen erstellen.`,
  howToMakeCode: "So erstellst du einen Passwortcode",
  welcomeBack: (person) => `Willkommen zurück, ${person}`,
  welcome: (person) => `Willkommen, ${person}`,
  chooseNewPassword: "Wähle ein neues Passwort. Es verlässt dieses Gerät nie.",
  chooseSignIn: (home) =>
    `Wähle, wie du dich bei ${home} anmeldest. Dein Passwort verlässt dieses Gerät nie.`,
  join: "Beitreten",
  joining: "Beitritt läuft …",
  dashboardNext: (home) => `Als Nächstes siehst du das Dashboard von ${home}.`,
  codeProblems: {
    tookTooLong: "Das hat zu lange gedauert. Gib den Code noch einmal ein.",
    outdated: "Aktualisiere diese App, um diesem Zuhause beizutreten.",
    doesntWork:
      "Dieser Code funktioniert nicht. Prüfe jedes Zeichen oder versuch es in ein paar Minuten noch einmal.",
    ended:
      "Dieser Code ist abgelaufen. Bitte jemanden zu Hause um einen neuen.",
    tooMany:
      "Es wurden zu viele Codes ausprobiert. Versuch es in 15 Minuten noch einmal.",
    usernameTaken: "Dieser Benutzername ist vergeben. Versuch einen anderen.",
  },
  addThisDevice: (home) => `Dieses Gerät zu ${home} hinzufügen`,
  steps: {
    linkedDevices: `${titles.settings} → ${titles.linkedDevices}`,
    open: (page) => `Öffne auf einem anderen Gerät in deinem Zuhause ${page}.`,
    choose: (button) => `Wähle ${button}.`,
    typeCode: "Gib diesen Code ein und bestätige dann dieses Gerät.",
  },
  showNewCode: "Neuen Code anzeigen",
  stoppedShowing: "Dieses Gerät zeigt keinen Code mehr an",
  wrongTooOften:
    "Es wurde zu oft ein falscher Code eingegeben. Zeig einen neuen Code an, um das Gerät hinzuzufügen.",
  noAnswerYet: "Noch keine Antwort zur Bestätigung",
  noCodeYet: "Dieses Gerät hat noch keinen Code",
  waiting: "Warten auf Bestätigung …",
  gettingCode: "Code wird abgerufen …",
  pairing: {
    notSaved: "Die Anmeldung dieses Geräts ist noch nicht gesichert",
    couldntStore:
      "Dieses Gerät konnte sie nicht speichern. Es versucht es weiter.",
    noName:
      "Es konnte seinen eigenen Namen nicht lesen. Es versucht es weiter.",
    anotherHome: "Ein anderes Zuhause hat geantwortet",
    chooseAgain: "Wähle dein Zuhause noch einmal.",
    unproven: "Dieses Zuhause konnte nicht beweisen, dass es deins ist",
    showsNewCode: "Dieses Gerät zeigt einen neuen Code an.",
    outdated: `Diese App kann nicht mit ${productName} gekoppelt werden`,
    busy: `${productName} ist beschäftigt. Dieses Gerät versucht es weiter.`,
    coreProblem: `${productName} hatte ein Problem. Dieses Gerät versucht es weiter.`,
    noAnswer: `${productName} hat nicht geantwortet. Prüfe, ob dieses Gerät in deinem WLAN zu Hause ist. Es versucht es weiter.`,
  },
  checkThisIs: (home) => `Prüfe, ob das ${home} ist`,
  certificateChanged:
    "Das Sicherheitszertifikat dieses Zuhauses hat sich geändert, deshalb hat dieses Gerät angehalten, bevor es etwas gesendet hat.",
  expectedAfterMove: `Das ist zu erwarten, wenn ${productName} auf neue Hardware umzieht. Es kann aber auch bedeuten, dass sich ein anderes Gerät als dein Zuhause ausgibt.`,
  signInChecks:
    "Wenn du dich erneut anmeldest, wird geprüft, ob es dein Zuhause ist. Dein Passwort verlässt dieses Gerät nie.",
  approveChecks:
    "Wenn du einen neuen Code auf einem anderen Gerät bestätigst, wird geprüft, ob es dein Zuhause ist.",
  signInAgain: "Erneut anmelden",
  checkAgain: "Erneut prüfen",
  problems: {
    wrongPassword:
      "Benutzername und Passwort passen nicht zusammen. Prüfe beide und versuch es noch einmal.",
    unconfirmed:
      "Dieses Zuhause konnte nicht beweisen, dass es deins ist. Es wurde nichts gesichert.",
    anotherHost:
      "Wo dieses Zuhause gefunden wurde, antwortet ein anderes. Wähle dein Zuhause noch einmal.",
    unchecked:
      "Diese App kann das Sicherheitszertifikat dieses Zuhauses nicht prüfen.",
    tookTooLong: "Das hat zu lange gedauert. Versuch es noch einmal.",
    listening: `In diesem Netzwerk hört möglicherweise jemand mit, deshalb hat ${productName} abgelehnt. Prüfe, ob du in deinem WLAN zu Hause bist.`,
    tooMany:
      "Zu viele Versuche von diesem Gerät. Versuch es in 15 Minuten noch einmal.",
    busy: `${productName} ist beschäftigt. Versuch es gleich noch einmal.`,
    claimed:
      "Dieses Zuhause wurde gerade eingerichtet. Melde dich stattdessen an.",
    pairingOutdated:
      "Aktualisiere diese App, um sie mit diesem Zuhause zu koppeln.",
    checkDetails: "Prüfe die Angaben und versuch es noch einmal.",
    coreProblem: devicePage.problems.coreProblemNow,
    cantReach: `${productName} ist nicht erreichbar. Prüfe, ob dieses Gerät in deinem WLAN zu Hause ist.`,
    username:
      "Verwende 3 bis 30 Buchstaben, Ziffern, Punkte oder Unterstriche.",
    passwordTooShort: "Verwende mindestens 8 Zeichen.",
    passwordTooLong: "Dieses Passwort ist zu lang.",
  },
  approve: {
    about: `Wähle auf dem Wanddisplay oder Tablet dein Zuhause, dann „${everyone}“. Gib den Code ein, den es anzeigt.`,
    codeShown: "Code auf dem Gerät",
    lookAlike:
      "Codes verwenden kein 0, 1, I, L, O oder U. Prüfe den Code auf dem Gerät.",
    notACode:
      "Das ist kein Code. Codes haben 8 Buchstaben und Ziffern, etwa K7QX-M4PD.",
    find: "Gerät suchen",
    finding: "Gerät wird gesucht …",
    title: "Dieses Gerät bestätigen?",
    seesEverything:
      "Alle, die es verwenden, können alles im Zuhause sehen und steuern, ohne sich anzumelden.",
    code: (code) => `Code ${code}`,
    platformAndCode: (platform, code) => `${platform} · Code ${code}`,
    namePlaceholder: "Wohnzimmer-Display",
    approve: "Bestätigen",
    approving: "Wird bestätigt …",
    approved: (device) => `${device} ist bestätigt`,
    showsSoon: "Es zeigt in wenigen Sekunden das Dashboard des Zuhauses an.",
    notFound: "Das Gerät wurde nicht gefunden",
    notApproved: (device) => `${device} wurde nicht bestätigt`,
    cantCheckNow: `${productName} kann dieses Gerät gerade nicht prüfen. Versuch es gleich noch einmal.`,
    wrongCode:
      "Dieser Code stimmt nicht mit dem auf dem Gerät überein. Prüfe ihn und versuch es noch einmal.",
    noAnswer:
      "Das Gerät hat nicht geantwortet. Prüfe, ob es diesen Code noch anzeigt, und versuch es dann noch einmal.",
    unchecked: `${productName} konnte dieses Gerät nicht prüfen, deshalb kann es nicht beitreten. Gib den neuen Code ein, den es anzeigt.`,
    notDirect: `Dieses Gerät ist nicht direkt mit ${productName} verbunden, deshalb kann es nicht beitreten. Möglicherweise ist etwas in deinem Netzwerk dazwischen.`,
    noDeviceShowing: (code) =>
      `Kein Gerät zeigt ${code ?? "diesen Code"} an. Sein Code ändert sich alle 10 Minuten, prüfe also den, den es jetzt anzeigt.`,
    tooMany:
      "Für dieses Gerät wurden zu viele Codes ausprobiert. Gib den neuen Code ein, den es anzeigt.",
    checkName: "Prüfe den Namen.",
  },
};
