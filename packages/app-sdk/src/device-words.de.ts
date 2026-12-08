import type { DeviceWordsTable, GermanNoun } from "./device-types.js";

// What devices and their categories are called in German, in the
// glossary's terms. A device's noun is what its name calls it after its
// room's name, "Büro Bewegungssensor", with its gender and plural for the
// sentences that name it; one with none goes by its title in any room.

const noun = (
  singular: string,
  gender: GermanNoun["gender"],
  plural: string,
): GermanNoun => ({ singular, gender, plural });

export const de: DeviceWordsTable<"de"> = {
  types: {
    light: { title: "Licht", noun: noun("Licht", "neuter", "Lichter") },
    thermostat: {
      title: "Thermostat",
      noun: noun("Thermostat", "masculine", "Thermostate"),
    },
    "smart-speaker": {
      title: "Smarter Lautsprecher",
      noun: noun("Lautsprecher", "masculine", "Lautsprecher"),
    },
    "media-player": {
      title: "Mediaplayer",
      noun: noun("Mediaplayer", "masculine", "Mediaplayer"),
    },
    tv: {
      title: "Fernseher",
      noun: noun("Fernseher", "masculine", "Fernseher"),
    },
    speaker: {
      title: "Lautsprecher",
      noun: noun("Lautsprecher", "masculine", "Lautsprecher"),
    },
    plug: {
      title: "Steckdose",
      noun: noun("Steckdose", "feminine", "Steckdosen"),
    },
    switch: {
      title: "Schalter",
      noun: noun("Schalter", "masculine", "Schalter"),
    },
    "air-purifier": {
      title: "Luftreiniger",
      noun: noun("Luftreiniger", "masculine", "Luftreiniger"),
    },
    "coffee-machine": {
      title: "Kaffeemaschine",
      noun: noun("Kaffeemaschine", "feminine", "Kaffeemaschinen"),
    },
    dehumidifier: {
      title: "Luftentfeuchter",
      noun: noun("Luftentfeuchter", "masculine", "Luftentfeuchter"),
    },
    fan: {
      title: "Ventilator",
      noun: noun("Ventilator", "masculine", "Ventilatoren"),
    },
    heater: {
      title: "Heizgerät",
      noun: noun("Heizgerät", "neuter", "Heizgeräte"),
    },
    dishwasher: {
      title: "Geschirrspüler",
      noun: noun("Geschirrspüler", "masculine", "Geschirrspüler"),
    },
    dryer: {
      title: "Trockner",
      noun: noun("Trockner", "masculine", "Trockner"),
    },
    "washing-machine": {
      title: "Waschmaschine",
      noun: noun("Waschmaschine", "feminine", "Waschmaschinen"),
    },
    freezer: {
      title: "Gefrierschrank",
      noun: noun("Gefrierschrank", "masculine", "Gefrierschränke"),
    },
    fridge: {
      title: "Kühlschrank",
      noun: noun("Kühlschrank", "masculine", "Kühlschränke"),
    },
    router: { title: "Router", noun: noun("Router", "masculine", "Router") },
    "other-appliance": {
      title: "Gerät",
      noun: noun("Gerät", "neuter", "Geräte"),
    },
    "other-stays-on": {
      title: "Ständig laufendes Gerät",
      noun: noun("Gerät", "neuter", "Geräte"),
    },
    button: { title: "Taster", noun: noun("Taster", "masculine", "Taster") },
    motion: {
      title: "Bewegungssensor",
      noun: noun("Bewegungssensor", "masculine", "Bewegungssensoren"),
    },
    contact: {
      title: "Kontaktsensor",
      noun: noun("Kontaktsensor", "masculine", "Kontaktsensoren"),
    },
    door: { title: "Tür", noun: noun("Tür", "feminine", "Türen") },
    window: { title: "Fenster", noun: noun("Fenster", "neuter", "Fenster") },
    sensor: { title: "Sensor", noun: noun("Sensor", "masculine", "Sensoren") },
    unknown: { title: "Unbekanntes Gerät", noun: null },
  },
  sensors: {
    temperature: {
      title: "Temperatursensor",
      noun: noun("Temperatursensor", "masculine", "Temperatursensoren"),
    },
    humidity: {
      title: "Luftfeuchtigkeitssensor",
      noun: noun(
        "Luftfeuchtigkeitssensor",
        "masculine",
        "Luftfeuchtigkeitssensoren",
      ),
    },
    illuminance: {
      title: "Lichtsensor",
      noun: noun("Lichtsensor", "masculine", "Lichtsensoren"),
    },
  },
  environmentSensor: {
    title: "Umgebungssensor",
    noun: noun("Umgebungssensor", "masculine", "Umgebungssensoren"),
  },
  categories: {
    lights: "Licht",
    switches: "Schalter",
    environment: "Umgebung",
    security: "Sicherheit",
    media: "Medien",
    buttons: "Taster",
  },
};
