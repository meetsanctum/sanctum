// What Natural Light says in English: in its manifest, its settings, its
// workflow pieces and on its own page. Colour temperatures, percentages and
// times come written as the screen writes them; {device} and {placeId} in
// the pieces' sentences are what Automations fills in.

export const en = {
  // Its manifest.
  name: "Natural Light",
  summary: "Lights that follow the colour of daylight through the day.",
  locationReason: "To know when the sun rises and sets there.",
  controlReason: "To match your lights' colour to daylight.",
  placesReason: "To list your lights by room.",
  /** What its entities are, as Settings lists them. */
  targetType: "Light following the sun",
  roomType: "Natural Light in a room",

  /** Its actions, as Automations and the activity log name them. */
  actions: {
    follow: "Follow natural light",
    followRoom: "Follow natural light in a room",
    bringRoom: "Bring a room to natural light",
    resume: "Resume natural light",
    pause: "Pause natural light",
    preview: "Today's natural light",
    check: "Bring lights to natural light",
  },
  /** Its workflow steps' words, with sample values for their previews. */
  pieces: {
    followTitle: "Let a light follow natural light",
    followSentence: "Let {device} follow natural light",
    stopTitle: "Stop a light following natural light",
    stopSentence: "Stop {device} following natural light",
    bringRoom: "Bring {placeId} to natural light",
    resume: "Resume natural light on {device}",
    pause: "Pause natural light on {device}",
    sampleLight: "Desk lamp",
    sampleRoom: "Living room",
  },

  /** Its settings, which Settings → Apps → Natural Light shows. */
  settings: {
    on: "Natural Light",
    onAbout:
      "Lights that follow it change with the day. Off, each keeps the look it has.",
    shape: "Curve",
    shapeAbout:
      "When the curve peaks: at solar noon, or a third of the way into the day.",
    balanced: "Balanced",
    earlyRiser: "Early riser",
    lowKelvin: "Colour temperature at night",
    lowKelvinAbout: "In kelvin, from sunset to sunrise. Lower is warmer.",
    highKelvin: "Colour temperature at the peak",
    highKelvinAbout: "In kelvin. Higher is cooler.",
    lowBrightness: "Brightness at night",
    lowBrightnessAbout: "In percent, from sunset to sunrise.",
    highBrightness: "Brightness at the peak",
    highBrightnessAbout: "In percent.",
    sunriseOffset: "Minutes after sunrise",
    sunriseOffsetAbout:
      "When the curve starts towards its peak; a negative number starts it before sunrise.",
    sunsetOffset: "Minutes after sunset",
    sunsetOffsetAbout:
      "When the curve is back at night; a negative number ends it before sunset.",
  },

  // The page, while natural light is switched off.
  isOff: "Natural Light is off",
  keepTheirLook:
    "Lights keep the look they have and don’t change with the day.",
  openSettings: "Open settings",

  // Today's curve.
  today: "Today",
  startsWithLocation:
    "Natural Light follows the sun once the home’s location is set in Settings.",
  sunTimes: (sunrise: string, peak: string, sunset: string) =>
    `Sunrise ${sunrise} · Peak ${peak} · Sunset ${sunset}`,
  /** The curve's line, for a screen reader: "From 2,000 K at 80% at night…". */
  curveFromTo: (
    nightKelvin: string,
    nightBrightness: string,
    peakKelvin: string,
    peakBrightness: string,
  ) =>
    `From ${nightKelvin} at ${nightBrightness} at night to ${peakKelvin} at ${peakBrightness} at its peak`,

  // The lights, and where each stands.
  lights: "Lights",
  noLights: "No lights that change colour temperature yet.",
  noRoom: "No room",
  notFollowing: "Not following",
  waitingForLocation: "Waiting for the home’s location",
  /** A light on the curve: "Following · 3,450 K". */
  following: (kelvin: string) => `Following · ${kelvin}`,
  followingAt: (kelvin: string, brightness: string) =>
    `Following · ${kelvin} at ${brightness}`,
  followingDimmed: (kelvin: string) =>
    `Following · ${kelvin} at your brightness`,
  paused: "Paused until it’s switched off",
  resume: "Resume",
  lightFollows: (light: string) => `${light} follows natural light`,
  notChanged: "Couldn’t change this light",

  // A room's lights, under its name.
  noneFollow: "Not following",
  itsLightFollows: "Its light follows",
  allFollow: (count: number) => `All ${count} lights follow`,
  someFollow: (following: number, count: number) =>
    following === 1
      ? `${following} of ${count} lights follows`
      : `${following} of ${count} lights follow`,
  roomFollows: (room: string) => `Lights in ${room} follow natural light`,
  noRoomFollows: "Lights without a room follow natural light",
  notEveryChanged: "Couldn’t change every light",
};
