// What each driver app brings in, type by type, and which features work
// through it, for the Devices by app page. It follows each app's own
// mapping of its devices onto Sanctum's parts:
// catalog/apps/zigbee/src/exposes.ts, catalog/apps/esphome/src/entities.ts,
// catalog/apps/shelly/src/parts.ts and catalog/apps/apple-home-devices/src.
// A change to what an app brings in changes its answers here, and the
// lastUpdated date of src/content/docs/devices/by-app.mdx.

/** The driver apps, in the order of the table's columns. */
export const apps = ["Zigbee", "ESPHome", "Shelly", "Apple Home Devices"];

/** Yes, partly, no, or that the app brings in no such device. */
export type Mark = "yes" | "partly" | "no" | "none";

/**
 * One app's answer, with a note where the mark alone says too little.
 * null is a feature of a device the app doesn't bring in, which its
 * Device supported row already says: the table shows it as doesn't apply.
 */
export type Answer = { mark: Mark; note?: string } | null;

/** Four answers, one for each app. */
type Answers = [Answer, Answer, Answer, Answer];

export type DeviceType = {
  name: string;
  /** What it is. */
  what: string;
  /** Whether each app brings it in at all; null for what isn't one type. */
  apps: Answers | null;
  /** Its features, each with every app's answer. */
  features: { name: string; answers: Answers }[];
};

/** The icons and colours each category takes in the app's sidebar. */
export type CategoryLook =
  | "lights"
  | "environment"
  | "security"
  | "switches"
  | "media"
  | "buttons"
  | null;

export type Category = {
  title: string;
  look: CategoryLook;
  types: DeviceType[];
};

const yes: Answer = { mark: "yes" };
const no: Answer = { mark: "no" };
const none: Answer = { mark: "none" };
const say = (mark: Mark, note: string): Answer => ({ mark, note });

/** The device types by category, in the app's order of categories. */
export const groups: Category[] = [
  {
    title: "Lights",
    look: "lights",
    types: [
      {
        name: "Light",
        what: "A bulb, a strip, a lamp",
        apps: [yes, yes, say("no", "Not its dimmers or RGBW"), none],
        features: [
          {
            name: "Dims, white, colour",
            answers: [
              say("yes", "As far as the light can"),
              say("yes", "As far as the light can"),
              null,
              null,
            ],
          },
          { name: "Fades over seconds", answers: [yes, yes, null, null] },
        ],
      },
    ],
  },
  {
    title: "Environment",
    look: "environment",
    types: [
      {
        name: "Thermostat",
        what: "A wall thermostat or a radiator valve",
        apps: [
          say("no", "Not its radiator valves"),
          say("no", "Not its climate devices"),
          say("partly", "Wall Display"),
          none,
        ],
        features: [
          { name: "Heats", answers: [null, null, yes, null] },
          {
            name: "Cools, or keeps between two",
            answers: [
              null,
              null,
              say("no", "A cooling one isn't brought in"),
              null,
            ],
          },
        ],
      },
      {
        name: "Sensor",
        what: "Measures temperature, humidity or light",
        apps: [yes, yes, say("partly", "Wall Display only"), none],
        features: [
          { name: "Temperature and humidity", answers: [yes, yes, yes, null] },
          { name: "Light level", answers: [yes, yes, yes, null] },
        ],
      },
    ],
  },
  {
    title: "Security",
    look: "security",
    types: [
      {
        name: "Motion sensor",
        what: "Sees movement",
        apps: [yes, yes, no, none],
        features: [
          {
            name: "Sensitivity, wait, blinking",
            answers: [
              say("partly", "Where the model has them"),
              no,
              null,
              null,
            ],
          },
        ],
      },
      {
        name: "Contact sensor",
        what: "Says whether a door or window is open",
        apps: [yes, yes, no, none],
        features: [],
      },
    ],
  },
  {
    title: "Switches",
    look: "switches",
    types: [
      {
        name: "Plug",
        what: "Switches what is plugged into it",
        apps: [
          say("yes", "Its name or model says plug"),
          say("yes", "Outlet class, or its name"),
          say("yes", "Its model says Plug"),
          none,
        ],
        features: [
          { name: "On and off", answers: [yes, yes, yes, null] },
          {
            name: "What it draws, in W",
            answers: [say("yes", "One that measures"), no, no, null],
          },
          {
            name: "Energy it used, in kWh",
            answers: [say("yes", "One that counts"), no, no, null],
          },
        ],
      },
      {
        name: "Switch",
        what: "A relay or wall switch",
        apps: [yes, yes, say("yes", "Each relay"), none],
        features: [
          { name: "On and off", answers: [yes, yes, yes, null] },
          {
            name: "What it draws, in W",
            answers: [
              say("yes", "A single relay that measures"),
              no,
              say("no", "PM models measure"),
              null,
            ],
          },
        ],
      },
      {
        name: "Appliance",
        what: "A fan, a fridge, a washing machine and 10 more",
        apps: [
          say("partly", "Only through Show as"),
          say("partly", "Only through Show as"),
          say("partly", "Only through Show as"),
          none,
        ],
        features: [
          {
            name: "Running and finished",
            answers: [
              say(
                "yes",
                "A washing machine, dryer or dishwasher on a plug that measures",
              ),
              no,
              no,
              null,
            ],
          },
          {
            name: "Starts on after a power cut",
            answers: [
              say(
                "yes",
                "A fridge, freezer, router or always-on device, where the plug can",
              ),
              no,
              no,
              null,
            ],
          },
        ],
      },
    ],
  },
  {
    title: "Media",
    look: "media",
    types: [
      {
        name: "Media player",
        what: "A TV box or speaker, shown as a TV or a speaker",
        apps: [none, yes, none, say("yes", "Apple TV and HomePod")],
        features: [
          { name: "Play and pause", answers: [null, yes, null, yes] },
          { name: "Next, previous, seek", answers: [null, no, null, yes] },
          {
            name: "Volume",
            answers: [
              null,
              say("yes", "To a level"),
              null,
              say("yes", "Level, or up and down"),
            ],
          },
          { name: "Mute", answers: [null, yes, null, no] },
          {
            name: "Turns on and off",
            answers: [
              null,
              say("partly", "Where its firmware can"),
              null,
              say("partly", "Apple TV"),
            ],
          },
          { name: "Picture of what plays", answers: [null, no, null, yes] },
        ],
      },
      {
        name: "Smart speaker",
        what: "Listens for its wake word",
        apps: [
          none,
          say("yes", "Such as the Voice PE"),
          none,
          say("none", "A HomePod is a media player"),
        ],
        features: [
          { name: "Mutes its microphones", answers: [null, yes, null, null] },
          { name: "Announces", answers: [null, yes, null, null] },
          { name: "Asks the Assistant", answers: [null, yes, null, null] },
        ],
      },
    ],
  },
  {
    title: "Buttons",
    look: "buttons",
    types: [
      {
        name: "Button",
        what: "A remote or wall button",
        apps: [
          yes,
          say("yes", "Its events"),
          say("no", "Not its inputs"),
          none,
        ],
        features: [
          { name: "Held until let go", answers: [yes, no, null, null] },
        ],
      },
    ],
  },
  {
    title: "Every device",
    look: null,
    types: [
      {
        name: "Any device",
        what: "What every device can have",
        apps: null,
        features: [
          { name: "Battery level", answers: [yes, no, none, none] },
          {
            name: "Firmware updates",
            answers: [say("yes", "Where the device takes them"), no, no, none],
          },
        ],
      },
    ],
  },
];

/** How many of a column's answers say yes, partly and no. */
export type Tally = Record<"yes" | "partly" | "no", number>;

export function tally(marks: (Mark | undefined)[]): Tally {
  const counts: Tally = { yes: 0, partly: 0, no: 0 };
  for (const mark of marks)
    if (mark && mark in counts) counts[mark as keyof Tally]++;
  return counts;
}
