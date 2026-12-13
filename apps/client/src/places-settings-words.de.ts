import { plural, type Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./places-settings-words.en";

// What Settings → Rooms and Floors says in German. A room is "der Raum" and
// a floor "die Etage", so what goes with each says "ihm" and "ihr".

export const de: Words<typeof en> = {
  more: (name) => `Mehr zu ${name}`,
  remove: "Entfernen",
  name: "Name",
  artwork: "Raumbild",
  artworkAbout: "Wähle das Bild für die Lichtkacheln in diesem Raum.",
  artworkFailed: "Das Raumbild konnte nicht gesichert werden",
  illustrations: {
    livingRoom: "Wohnzimmer",
    kitchen: "Küche",
    bedroom: "Schlafzimmer",
    diningRoom: "Esszimmer",
    bathroom: "Badezimmer",
    office: "Büro",
    hallway: "Flur",
    nursery: "Babyzimmer",
    library: "Bibliothek",
    playroom: "Spielzimmer",
    laundry: "Waschküche",
    garage: "Garage",
    gym: "Fitnessraum",
    terrace: "Terrasse",
    garden: "Garten",
    neutral: "Neutral",
    storage: "Abstellraum",
    powderRoom: "Gäste-WC",
    kidsRoom: "Kinderzimmer",
    pantry: "Speisekammer",
  },
  tryAgain: "Erneut versuchen",
  cancel: "Abbrechen",
  add: "Hinzufügen",
  save: "Sichern",
  removing: "Wird entfernt …",
  lookingAtRemoval: "Es wird geprüft, was mit entfernt wird …",
  checkFailed: (name) =>
    `Was mit ${name} entfernt wird, konnte nicht geprüft werden`,
  addFailed: (name) => `${name} konnte nicht hinzugefügt werden`,
  notRenamed: (name) => `${name} wurde nicht umbenannt`,
  notRemoved: (name) => `${name} wurde nicht entfernt`,
  removeTitle: (name) => `${name} entfernen?`,
  quoted: (name) => `„${name}“`,
  noRooms: "Noch keine Räume.",

  floors: "Etagen",
  addFloor: "Etage hinzufügen",
  floorsAbout:
    "Etagen bringen Räume in eine Ordnung, etwa Erdgeschoss und Obergeschoss, und schalten das Licht einer ganzen Etage auf einmal aus.",
  dragHint:
    "Ziehe eine Etage an ihrem Griff oder verschiebe sie mit den Pfeiltasten.",
  floorMoved: (name, position, count) => `${name}, ${position} von ${count}`,
  theFloor: "Die Etage",
  moveFloor: (name) => `${name} verschieben`,
  edit: "Bearbeiten",
  noRoomsOnFloor: "Noch keine Räume",
  suggestedFloorNames: ["Erdgeschoss", "Obergeschoss", "Keller", "Draußen"],
  newFloor: "Neue Etage",
  editFloor: "Etage bearbeiten",
  floorAbout: "Wähle ihren Namen und die Räume, die zu ihr gehören.",
  floorRemovalAbout: "Ihre Räume behalten ihre Geräte.",
  suggestedNames: "Vorgeschlagene Namen",
  rooms: "Räume",
  onFloor: (floor) => `Etage: ${floor}`,
  floorNotChanged: (room) => `Die Etage von ${room} wurde nicht geändert`,
  removeFloor: "Etage entfernen",
  roomsStay: (rooms, count) =>
    `${rooms} ${count === 1 ? "bleibt" : "bleiben"} erhalten, ohne Etage.`,
  floorWorkflows: (names, count) =>
    count === 1
      ? `Der Workflow ${names} verwendet sie und muss angepasst werden.`
      : `Die Workflows ${names} verwenden sie und müssen angepasst werden.`,

  addRoom: "Raum hinzufügen",
  roomDevices: (count) =>
    count === 0
      ? "Keine Geräte"
      : plural("de", count, { one: "# Gerät", other: "# Geräte" }),
  rename: "Umbenennen",
  floor: "Etage",
  noFloor: "Keine Etage",
  newFloorItem: "Neue Etage …",
  addRoomTitle: "Raum hinzufügen",
  renameRoomTitle: "Diesen Raum umbenennen",
  addRoomAbout: "Geräte ordnest du ihm danach über ihr Menü in „Geräte“ zu.",
  renameRoomAbout:
    "Geräte, die nach ihm benannt sind, übernehmen den neuen Namen.",
  roomRemovalAbout:
    "Apps entfernen alle Inhalte, die sie für diesen Raum speichern.",
  deviceMoves: (device) =>
    `${device} kommt zu „Kein Raum“ und bleibt gekoppelt.`,
  devicesMove: (count) =>
    `Seine ${count} Geräte kommen zu „Kein Raum“ und bleiben gekoppelt.`,
  entityCount: (count, title) => `${count} × ${title}`,
  entitiesGo: (listed, total) =>
    `${listed} ${total === 1 ? "wird" : "werden"} mit entfernt.`,
  roomWorkflows: (names, count) =>
    count === 1
      ? `Der Workflow ${names} verwendet ihn und muss angepasst werden.`
      : `Die Workflows ${names} verwenden ihn und müssen angepasst werden.`,

  otherRooms: "Weitere Räume",
};
