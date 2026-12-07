// What Home says in English: the dashboard's rooms, what it says while
// nothing is on it, Edit Home, and a system page that didn't open. A name
// in them is what the household calls Home, or a room's or a device's.

export const en = {
  /** Edit Home's button and its heading: "Edit Home". */
  edit: (home: string) => `Edit ${home}`,

  // A system page that failed to show.
  didntOpen: {
    settings: "Settings didn't open",
    automations: "Automations didn't open",
  },
  wentWrong: "Something went wrong while showing it. Reload to try again.",
  reload: "Reload",

  // The dashboard's rooms.
  /** A room's devices on Home, as a screen reader names their group. */
  devices: "Devices",
  nothingOn: (home: string) => `Nothing is on ${home} yet`,
  howToAdd: (home: string) =>
    `Lights come here as they join. To keep a sensor, a remote or a plug here too, open it and choose Add to ${home}.`,

  // Edit Home.
  editHint: (home: string) =>
    `Choose what each room shows on ${home} after its moods, and in which order: drag a tile, or move it with the arrow keys. Changes are saved as you make them.`,
  /** Stands for a device's name where there is none to say. */
  theDevice: "The device",
  /** A device moved with the arrow keys, for a screen reader: "Lamp, 2 of 3". */
  moved: (device: string, position: number, count: number) =>
    `${device}, ${position} of ${count}`,
  /** A room's devices on Home, for a screen reader: "Office on Home". */
  placeOnHome: (place: string, home: string) => `${place} on ${home}`,
  /** "Office, not on Home". */
  placeNotOnHome: (place: string, home: string) => `${place}, not on ${home}`,
  nothingInRoomOnHome: (room: string, home: string) =>
    `Nothing in ${room} is on ${home}.`,
  /** For the devices in no room. */
  nothingHereOnHome: (home: string) => `Nothing here is on ${home}.`,
  notOnHome: (home: string) => `Not on ${home}`,
  removeFrom: (device: string, home: string) => `Remove ${device} from ${home}`,
  addTo: (device: string, home: string) => `Add ${device} to ${home}`,
  move: (device: string) => `Move ${device}`,
};
