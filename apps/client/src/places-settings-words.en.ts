import { plural } from "@meetsanctum/app-sdk/words";

// What Settings → Rooms and Floors says in English: the home's floors and
// rooms, their menus and the sheets that add, edit and remove them, and the
// heading over the rooms on no floor wherever rooms go under their floors.
// A name in them is a room's, a floor's, a device's or a workflow's, as the
// household typed it.

/**
 * A count of things of an entity type, from its title, such as "4 moods"
 * from Mood. A title that starts with an acronym, such as CO2 sensor, keeps
 * its capitals.
 */
export function counted(count: number, title: string): string {
  const noun = /^[A-Z][^A-Z]/.test(title)
    ? title[0]!.toLowerCase() + title.slice(1)
    : title;
  if (count === 1) return `1 ${noun}`;
  const plural = /[^aeiou]y$/.test(noun)
    ? `${noun.slice(0, -1)}ies`
    : /(s|x|z|ch|sh)$/.test(noun)
      ? `${noun}es`
      : `${noun}s`;
  return `${count} ${plural}`;
}

export const en = {
  // Shared by both lists, their menus and sheets.
  /** A row's ⋮ menu, for a screen reader: "Kitchen: more". */
  more: (name: string) => `${name}: more`,
  remove: "Remove",
  name: "Name",
  artwork: "Room artwork",
  artworkAbout: "Choose the illustration for lighting tiles in this room.",
  artworkFailed: "Couldn’t save the room artwork",
  illustrations: {
    livingRoom: "Living room",
    kitchen: "Kitchen",
    bedroom: "Bedroom",
    diningRoom: "Dining room",
    bathroom: "Bathroom",
    office: "Office",
    hallway: "Hallway",
    nursery: "Nursery",
    library: "Library",
    playroom: "Playroom",
    laundry: "Laundry room",
    garage: "Garage",
    gym: "Home gym",
    terrace: "Terrace",
    garden: "Garden",
    neutral: "Neutral",
    storage: "Storage",
    powderRoom: "Powder room / guest toilet",
    kidsRoom: "Kids room",
    pantry: "Pantry",
  },
  tryAgain: "Try again",
  cancel: "Cancel",
  add: "Add",
  save: "Save",
  removing: "Removing…",
  /** While the core works out what removing a room or floor takes with it. */
  lookingAtRemoval: "Looking at what goes with it…",
  checkFailed: (name: string) => `Couldn't check what goes with ${name}`,
  addFailed: (name: string) => `Couldn't add ${name}`,
  notRenamed: (name: string) => `${name} wasn't renamed`,
  notRemoved: (name: string) => `${name} wasn't removed`,
  removeTitle: (name: string) => `Remove ${name}?`,
  /** A workflow's name in a sentence: “Night”. */
  quoted: (name: string) => `“${name}”`,
  noRooms: "No rooms yet.",

  // The floors.
  floors: "Floors",
  addFloor: "Add floor",
  floorsAbout:
    "Floors put rooms in order, such as Ground floor and First floor, and turn each floor's lights off at once.",
  dragHint: "Drag a floor by its grip, or move it with the arrow keys.",
  /** A floor moved with the arrow keys, for a screen reader: "Attic, 2 of 3". */
  floorMoved: (name: string, position: number, count: number) =>
    `${name}, ${position} of ${count}`,
  /** Stands for a floor's name where there is none to say. */
  theFloor: "The floor",
  moveFloor: (name: string) => `Move ${name}`,
  edit: "Edit",
  /** A floor's line when no room is on it. */
  noRoomsOnFloor: "No rooms yet",
  /** Names the floor sheet suggests, those the home has left out. */
  suggestedFloorNames: ["Ground floor", "First floor", "Basement", "Outside"],
  newFloor: "New floor",
  editFloor: "Edit floor",
  floorAbout: "Choose its name and the rooms on it.",
  floorRemovalAbout: "Its rooms keep their devices.",
  suggestedNames: "Suggested names",
  rooms: "Rooms",
  /** A room on another floor, in the floor sheet: "On Ground floor". */
  onFloor: (floor: string) => `On ${floor}`,
  floorNotChanged: (room: string) => `The floor for ${room} wasn't changed`,
  removeFloor: "Remove floor",
  /**
   * What removing a floor does to its rooms, listed by name:
   * roomsStay("Hall and Kitchen", 2) is "Hall and Kitchen stay, on no floor."
   */
  roomsStay: (rooms: string, count: number) =>
    `${rooms} ${count === 1 ? "stays" : "stay"}, on no floor.`,
  /** The workflows that name a floor, quoted and listed: "The workflow “Night” uses it…". */
  floorWorkflows: (names: string, count: number) =>
    count === 1
      ? `The workflow ${names} uses it and will need changing.`
      : `The workflows ${names} use it and will need changing.`,

  // The rooms.
  addRoom: "Add room",
  /** A room's line after its floor: how many devices are in it. */
  roomDevices: (count: number) =>
    count === 0
      ? "No devices"
      : plural("en", count, { one: "# device", other: "# devices" }),
  rename: "Rename",
  floor: "Floor",
  noFloor: "No floor",
  newFloorItem: "New floor…",
  addRoomTitle: "Add a room",
  renameRoomTitle: "Rename this room",
  addRoomAbout: "Then put devices in it from their menu in Devices.",
  renameRoomAbout: "Devices named after it follow the new name.",
  roomRemovalAbout: "Apps remove any content they keep for this room.",
  // What removing a room takes with it, a sentence each.
  deviceMoves: (device: string) =>
    `${device} moves to No room and stays paired.`,
  devicesMove: (count: number) =>
    `Its ${count} devices move to No room and stay paired.`,
  /** How many things of a type an app keeps for the room: "4 moods". */
  entityCount: (count: number, title: string) => counted(count, title),
  /**
   * What apps keep for the room, counted and listed, and how many there are
   * in all: entitiesGo("4 moods and 1 awning", 5) is "4 moods and 1 awning
   * go with it."
   */
  entitiesGo: (listed: string, total: number) =>
    `${listed} ${total === 1 ? "goes" : "go"} with it.`,
  /** The workflows that name a room, quoted and listed. */
  roomWorkflows: (names: string, count: number) =>
    count === 1
      ? `The workflow ${names} uses it and will need changing.`
      : `The workflows ${names} use it and will need changing.`,

  /** The heading over the rooms on no floor, when the home has floors. */
  otherRooms: "Other rooms",
};
