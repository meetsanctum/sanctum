import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./words.en.js";

// What Natural Light says in German.

export const de: Words<typeof en> = {
  name: "Natürliches Licht",
  summary: "Lichter, die im Lauf des Tages der Farbe des Tageslichts folgen.",
  locationReason: "Um zu wissen, wann dort die Sonne auf- und untergeht.",
  controlReason: "Um die Farbe deiner Lichter an das Tageslicht anzupassen.",
  placesReason: "Um deine Lichter nach Raum aufzulisten.",
  targetType: "Licht, das der Sonne folgt",
  roomType: "Natürliches Licht in einem Raum",

  actions: {
    follow: "Dem natürlichen Licht folgen",
    followRoom: "In einem Raum dem natürlichen Licht folgen",
    bringRoom: "Einen Raum auf natürliches Licht stellen",
    resume: "Natürliches Licht fortsetzen",
    pause: "Natürliches Licht pausieren",
    preview: "Natürliches Licht heute",
    check: "Lichter auf natürliches Licht stellen",
  },
  pieces: {
    followTitle: "Ein Licht dem natürlichen Licht folgen lassen",
    followSentence: "{device} dem natürlichen Licht folgen lassen",
    stopTitle: "Ein Licht nicht mehr dem natürlichen Licht folgen lassen",
    stopSentence: "{device} nicht mehr dem natürlichen Licht folgen lassen",
    bringRoom: "{placeId} auf natürliches Licht stellen",
    resume: "Natürliches Licht für {device} fortsetzen",
    pause: "Natürliches Licht für {device} pausieren",
    sampleLight: "Schreibtischlampe",
    sampleRoom: "Wohnzimmer",
  },

  settings: {
    on: "Natürliches Licht",
    onAbout:
      "Lichter, die ihm folgen, ändern sich mit dem Tag. Ist es aus, bleibt jedes Licht, wie es ist.",
    shape: "Kurve",
    shapeAbout:
      "Wann die Kurve ihren Höhepunkt erreicht: am Sonnenmittag oder nach einem Drittel des Tages.",
    balanced: "Ausgewogen",
    earlyRiser: "Frühaufsteher",
    lowKelvin: "Farbtemperatur in der Nacht",
    lowKelvinAbout:
      "In Kelvin, von Sonnenuntergang bis Sonnenaufgang. Niedriger ist wärmer.",
    highKelvin: "Farbtemperatur am Höhepunkt",
    highKelvinAbout: "In Kelvin. Höher ist kühler.",
    lowBrightness: "Helligkeit in der Nacht",
    lowBrightnessAbout: "In Prozent, von Sonnenuntergang bis Sonnenaufgang.",
    highBrightness: "Helligkeit am Höhepunkt",
    highBrightnessAbout: "In Prozent.",
    sunriseOffset: "Minuten nach Sonnenaufgang",
    sunriseOffsetAbout:
      "Wann die Kurve zu ihrem Höhepunkt aufbricht; eine negative Zahl lässt sie vor Sonnenaufgang beginnen.",
    sunsetOffset: "Minuten nach Sonnenuntergang",
    sunsetOffsetAbout:
      "Wann die Kurve wieder bei der Nacht ankommt; eine negative Zahl lässt sie vor Sonnenuntergang enden.",
  },

  isOff: "Natürliches Licht ist aus",
  keepTheirLook:
    "Lichter bleiben, wie sie sind, und ändern sich nicht mit dem Tag.",
  openSettings: "Einstellungen öffnen",

  today: "Heute",
  startsWithLocation:
    "Natürliches Licht folgt der Sonne, sobald du den Standort deines Zuhauses in den Einstellungen festgelegt hast.",
  sunTimes: (sunrise, peak, sunset) =>
    `Sonnenaufgang ${sunrise} · Höhepunkt ${peak} · Sonnenuntergang ${sunset}`,
  curveFromTo: (nightKelvin, nightBrightness, peakKelvin, peakBrightness) =>
    `Von ${nightKelvin} bei ${nightBrightness} in der Nacht bis ${peakKelvin} bei ${peakBrightness} am Höhepunkt`,

  lights: "Lichter",
  noLights: "Noch keine Lichter, deren Farbtemperatur sich ändern lässt.",
  noRoom: "Kein Raum",
  notFollowing: "Folgt nicht",
  waitingForLocation: "Wartet auf den Standort des Zuhauses",
  following: (kelvin) => `Folgt · ${kelvin}`,
  followingAt: (kelvin, brightness) => `Folgt · ${kelvin} bei ${brightness}`,
  followingDimmed: (kelvin) => `Folgt · ${kelvin} bei deiner Helligkeit`,
  paused: "Pausiert, bis es ausgeschaltet wird",
  resume: "Fortsetzen",
  lightFollows: (light) => `${light} folgt dem natürlichen Licht`,
  notChanged: "Dieses Licht ließ sich nicht ändern",

  noneFollow: "Kein Licht folgt",
  itsLightFollows: "Das Licht folgt",
  allFollow: (count) => `Alle ${count} Lichter folgen`,
  someFollow: (following, count) =>
    following === 1
      ? `${following} von ${count} Lichtern folgt`
      : `${following} von ${count} Lichtern folgen`,
  roomFollows: (room) => `Lichter in ${room} folgen dem natürlichen Licht`,
  noRoomFollows: "Lichter ohne Raum folgen dem natürlichen Licht",
  notEveryChanged: "Nicht jedes Licht ließ sich ändern",
};
