import { number, type Words } from "@meetsanctum/app-sdk/words";

import { de as auth } from "../auth/words.de";
import { en as englishAuth } from "../auth/words.en";
import { productName } from "../brand";
import { de as titles } from "../settings-title-words.de";
import type { en } from "./people-words.en";

// What Settings → People says in German.

const addPerson = "Person hinzufügen";

export const de: Words<typeof en> = {
  addPerson,
  notLoaded: "Personen wurden nicht geladen",
  addThePeople: "Füge die Personen hinzu, die hier wohnen.",
  everyoneHere: `Alle, die hier wohnen. Wer sich anmeldet, kann ${productName} auf dem eigenen Telefon oder Computer verwenden.`,
  you: "Du",
  row: (person, line) => `${person}: ${line}`,
  rowYou: (person, line) => `${person}, du: ${line}`,
  andMore: (first, more) => `${first} und ${number("de", more)} weitere`,
  signsIn: "Meldet sich an",
  inviteWorksUntil: (until) => `Einladung gilt bis ${until}`,
  inviteEnded: "Einladung beendet",
  doesntSignIn: "Meldet sich nicht an",
  until: {
    today: (time) => `heute um ${time}`,
    tomorrow: (time) => `morgen um ${time}`,
    on: (day, time) => `${day} um ${time}`,
  },
  made: {
    today: "Heute erstellt",
    yesterday: "Gestern erstellt",
    on: (day) => `Am ${day} erstellt`,
  },
  addAbout:
    "Jemand, der hier wohnt. Name und Farbe zeigen, wer zu Hause was getan hat.",
  colour: "Farbe",
  add: "Hinzufügen",
  adding: "Wird hinzugefügt …",
  notAdded: (person) => `${person} konnte nicht hinzugefügt werden`,
  nameAndColour: "Name und Farbe",
  changesNotSaved: (person) =>
    `Die Änderungen an ${person} wurden nicht gesichert`,
  notRenamed: (person) => `${person} wurde nicht umbenannt`,
  colourNotChanged: (person) => `Die Farbe von ${person} wurde nicht geändert`,
  mayBeOutOfDate: (person) =>
    `Die Angaben zu ${person} sind vielleicht nicht aktuell`,
  personNotLoaded: "Die Angaben zu dieser Person wurden nicht geladen",
  language: {
    title: "Sprache",
    sameAsHome: "Wie das Zuhause",
    sameAsHomeIn: (language) => `Wie das Zuhause (${language})`,
    where: (person) =>
      `Gilt auf den eigenen Geräten von ${person}. Gemeinsame Bildschirme und smarte Lautsprecher behalten die Sprache des Zuhauses.`,
    notChanged: (person) => `Die Sprache von ${person} wurde nicht geändert`,
  },
  signIn: "Anmeldung",
  changedJustNow: "Gerade geändert",
  changePassword: "Passwort ändern",
  resetPassword: "Passwort zurücksetzen",
  recoveryCode: "Wiederherstellungscode",
  recoveryLetsBackIn:
    "Damit kommst du wieder hinein, wenn du dein Passwort vergisst",
  makeNewCode: "Neuen Code erstellen",
  makeCode: "Code erstellen",
  passwordCode: "Passwortcode",
  worksUntil: (until) => `Gilt bis ${until}`,
  cancelCode: "Code widerrufen",
  invite: "Einladung",
  newInviteCode: "Neuer Einladungscode",
  cancelInvite: "Einladung widerrufen",
  codeCancelled: "Der Code wurde widerrufen.",
  codeRanOut: "Der Code ist abgelaufen.",
  inviteToSignIn: "Zum Anmelden einladen",
  cancelPasswordCodeTitle: "Passwortcode widerrufen?",
  cancelInviteTitle: "Einladung widerrufen?",
  passwordCodeStops: "Der Passwortcode wird ungültig.",
  inviteCodeStops: "Der Einladungscode wird ungültig.",
  passwordCodeNotCancelled: (person) =>
    `Der Passwortcode von ${person} wurde nicht widerrufen`,
  inviteNotCancelled: (person) =>
    `Die Einladung von ${person} wurde nicht widerrufen`,
  codeNoLongerActive:
    "Dieser Code ist nicht mehr aktiv. Schließe dies, um die aktuellen Angaben zu sehen.",
  remove: "Entfernen",
  removeSignIn: "Anmeldung entfernen",
  removePerson: (person) => `${person} entfernen`,
  removePersonTitle: (person) => `${person} entfernen?`,
  removeSignInTitle: (person) => `Anmeldung von ${person} entfernen?`,
  signInEnds: (person) => `Die Anmeldung von ${person} endet.`,
  staysInPeople: (person) => `${person} bleibt unter „Personen“.`,
  addAgain: (person) =>
    `Um ${person} wieder hinzuzufügen, verwende „${addPerson}“.`,
  personNotRemoved: (person) => `${person} wurde nicht entfernt`,
  signInNotRemoved: (person) =>
    `Die Anmeldung von ${person} wurde nicht entfernt`,
  onlySignIn: (person) =>
    `${person} ist die einzige Person, die sich anmeldet, deshalb bleibt diese Anmeldung.`,
  staysButCantSignIn: (person) =>
    `${person} bleibt unter „Personen“, kann sich aber nicht mehr anmelden.`,
  youStayButCantSignIn:
    "Du bleibst unter „Personen“, kannst dich aber nicht mehr anmelden.",
  devicesSignOut: (person) =>
    `Die Geräte von ${person} werden sofort abgemeldet.`,
  yourDevicesSignOut: "Deine Geräte werden sofort abgemeldet.",
  leaves: (person) => `${person} wird aus „Personen“ entfernt.`,
  youLeave: "Du wirst aus „Personen“ entfernt.",
  leavesAndSignOut: (person) =>
    `${person} wird aus „Personen“ entfernt, und die Geräte von ${person} werden sofort abgemeldet.`,
  youLeaveAndSignOut:
    "Du wirst aus „Personen“ entfernt, und deine Geräte werden sofort abgemeldet.",
  signOutNow: (devices, count) =>
    count === 1
      ? `${devices} wird jetzt abgemeldet.`
      : `${devices} werden jetzt abgemeldet.`,
  thisDeviceSignsOut: "Dieses Gerät wird jetzt abgemeldet.",
  agentRemoved: (person, agent) =>
    `${agent}, der KI-Agent von ${person}, wird entfernt.`,
  agentsRemoved: (person, agents) =>
    `${agents}, die KI-Agenten von ${person}, werden entfernt.`,
  noDevice: (person) => `Kein Gerät ist als ${person} angemeldet.`,
  deviceLine: (platform, used) => `${platform} · ${used}`,
  signOutDevice: (device) => `${device} abmelden`,
  changing: {
    title: "Dein Passwort ändern",
    about: `Dein Passwort verlässt dieses Gerät nie. Deine anderen Geräte bleiben angemeldet. Um eines abzumelden, verwende „Abmelden“ unter „${titles.linkedDevices}“.`,
    forgotTitle: "Neues Passwort wählen",
    forgotAbout:
      "Dieses Gerät ist als du angemeldet, daher brauchst du dein altes Passwort nicht. Dein neues verlässt dieses Gerät nie. Deine anderen Geräte bleiben angemeldet.",
    current: "Aktuelles Passwort",
    working: "Wird geändert …",
    wrongPassword:
      "Dieses Passwort stimmt nicht. Prüfe es und versuche es erneut.",
    unconfirmed:
      "Die Passwortänderung konnte nicht bestätigt werden. Prüfe, ob dein neues Passwort funktioniert, bevor du es erneut versuchst.",
  },
  inviting: {
    activeCodeChanged:
      "Der aktive Code hat sich geändert. Schließe dies, um die aktuellen Angaben zu sehen.",
    signInChanged: (person) =>
      `Die Anmeldung von ${person} hat sich geändert. Schließe dies, um die aktuellen Angaben zu sehen.`,
    noLongerInPeople: (person) => `${person} ist nicht mehr unter „Personen“.`,
    willSignIn: (person) => `Meldet sich ${person} an?`,
    signingInLets: (person) =>
      `Mit einer Anmeldung kann ${person} ${productName} auf dem eigenen Mac verwenden, mit einem Passwort, das nur ${person} kennt. Die gemeinsamen Geräte des Zuhauses kann jede Person ohne Anmeldung verwenden.`,
    notNow: "Nicht jetzt",
    replaceRecovery: "Wiederherstellungscode ersetzen?",
    replaceInvite: (person) => `Einladungscode von ${person} ersetzen?`,
    previousStops:
      "Der bisherige Code wird ungültig, sobald der neue erstellt ist.",
    makeNewCode: "Neuen Code erstellen",
    newRecoveryCode: "Dein neuer Wiederherstellungscode",
    yourRecoveryCode: "Dein Wiederherstellungscode",
    resetTitle: (person) => `Passwort von ${person} zurücksetzen`,
    inviteTitle: (person) => `${person} zum Anmelden einladen`,
    earlierCodeEnded: "Dein früherer Code funktioniert nicht mehr.",
    recoveryLets:
      "Wenn du dein Passwort vergisst, kannst du mit diesem Code ein neues wählen.",
    worksOnceWithout:
      "Er funktioniert einmal, auch wenn kein Gerät als du angemeldet ist.",
    cantSeeAgain:
      "Nachdem du dies geschlossen hast, kannst du ihn nicht mehr sehen.",
    recoveryAbout:
      "Mit einem Wiederherstellungscode kannst du ein neues Passwort wählen, wenn du deins vergisst.",
    giveReset: (person) =>
      `Gib ${person} diesen Code, um ein neues Passwort zu wählen. Das aktuelle Passwort von ${person} funktioniert bis dahin.`,
    give: (person) => `Gib ${person} diesen Code.`,
    worksOnceUntil: (until) => `Er funktioniert einmal, bis ${until}.`,
    resetLets: (person) =>
      `Mit einem Code kann ${person} ein neues Passwort wählen.`,
    joinLets: (person) =>
      `Mit einem Code kann ${person} über die ${productName}-App für Mac beitreten.`,
    passwordCodeFailed: "Passwortcode konnte nicht erstellt werden",
    inviteCodeFailed: "Einladungscode konnte nicht erstellt werden",
  },
  steps: {
    open: (person) =>
      `Öffne ${productName} auf dem Mac von ${person} und wähle dein Zuhause.`,
    openYours: `Öffne ${productName} auf deinem Mac und wähle dein Zuhause.`,
    forgot: `Wähle „${auth.justMe}“ („${englishAuth.justMe}“), dann „${auth.forgotPassword}“ („${englishAuth.forgotPassword}“).`,
    invited: `Wähle „${auth.justMe}“ („${englishAuth.justMe}“), dann „${auth.haveInvite}“ („${englishAuth.haveInvite}“).`,
    newPassword: "Gib diesen Code ein und wähle dann ein neues Passwort.",
    join: "Gib diesen Code ein und wähle dann einen Benutzernamen und ein Passwort.",
  },
  printed: {
    title: `${productName}-Wiederherstellungscode`,
    person: "Person",
    made: "Erstellt",
    ifYouForget: "Wenn du dein Passwort vergisst",
    worksOnce: `Der Code funktioniert einmal. Wenn du auf deiner Seite unter „${titles.settings} → ${titles.people}“ einen neuen Code erstellst, wird dieser ungültig. Auch das Wiederherstellen eines Backups macht diesen Code ungültig.`,
    keep: "Bewahre diese Seite bei deinen wichtigen Unterlagen auf. Wer sie hat, kann ein neues Passwort für dich wählen.",
  },
};
