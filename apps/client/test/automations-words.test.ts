import { homeClock } from "@meetsanctum/app-sdk/clock";
import { mediaFeatures, type CapabilityInfo } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import {
  autoName,
  graphOf,
  isSimple,
  needsValue,
} from "../src/automations/graph";
import { deviceKindsFor, withDevice } from "../src/automations/chooser";
import { lightLevelIn } from "../src/automations/number-fields";
import {
  dayWords,
  listStatus,
  momentWords,
  runWords,
} from "../src/automations/when";
import {
  appGroup,
  cardOf,
  compareGroups,
  coreGroup,
  fieldKind,
  fieldsOf,
  formatDays,
  formatLux,
  formatOffset,
  formatValue,
  groupOf,
  matchesCapability,
  nodeParts,
  plain,
  presetOf,
  sentenceParts,
} from "../src/automations/sentences";
import {
  deviceCondition,
  deviceTrigger,
  devices,
  lightLevel,
  lights,
  manual,
  motion,
  motionSensor,
  names,
  noMotion,
  places,
  press,
  runMood,
  sun,
  time,
  workflow,
} from "./automations-fixtures";

// The device's own zone, which the expectations here are worked out in.
const clock = homeClock();

describe("Automations' words", () => {
  it("say days as a sentence and as a card do", () => {
    expect(formatDays("en", undefined, "sentence")).toBe("every day");
    expect(
      formatDays("en", ["mon", "tue", "wed", "thu", "fri"], "sentence"),
    ).toBe("on weekdays");
    expect(formatDays("en", ["sun", "sat"], "card")).toBe("Weekends");
    expect(formatDays("en", ["fri"], "card")).toBe("Fridays");
    expect(formatDays("en", ["thu", "mon"], "sentence")).toBe("on Mon, Thu");
  });

  it("say minutes before or after", () => {
    expect(formatOffset("en", 0, "sentence")).toBe("on the dot");
    expect(formatOffset("en", -15, "sentence")).toBe("15 minutes before");
    expect(formatOffset("en", -15, "card")).toBe("15 min before");
    expect(formatOffset("en", 1, "sentence")).toBe("1 minute after");
  });

  it("read a node by its preset's sentence, with its values as tokens", () => {
    const node = { config: { event: "sunset", offsetMinutes: -15 } };
    expect(presetOf(sun, node.config)?.title).toBe("At sunset");
    expect(plain(nodeParts("en", sun, node, names))).toBe(
      "At sunset, 15 minutes before",
    );
    expect(cardOf("en", sun, node, names)).toEqual({
      name: "Sunset",
      specifics: "15 min before",
    });
  });

  it("mark a value that names what is gone as missing", () => {
    const parts = nodeParts(
      "en",
      lights,
      { config: { place: { kind: "room", id: "attic" }, to: "off" } },
      names,
    );
    expect(parts).toContainEqual({
      field: "place",
      text: "Choose a room",
      missing: true,
    });
    expect(
      plain(
        nodeParts(
          "en",
          lights,
          { config: { place: { kind: "home" }, to: "on" } },
          names,
        ),
      ),
    ).toBe("Turn on the lights in the whole home");
    expect(
      plain(
        nodeParts(
          "en",
          lights,
          { config: { place: { kind: "floor", id: "ground" }, to: "off" } },
          names,
        ),
      ),
    ).toBe("Turn off the lights on Ground floor");
  });

  it("say what is on a floor where they say what is in a room", () => {
    const ground = { place: { kind: "floor", id: "ground" } };
    expect(plain(nodeParts("en", motion, { config: ground }, names))).toBe(
      "Motion on Ground floor",
    );
    expect(
      plain(
        sentenceParts(
          "en",
          "In {place}, any light is on",
          lights,
          ground,
          names,
        ),
      ),
    ).toBe("On Ground floor, any light is on");
    // A room keeps "in", and so does a word that only ends in it.
    expect(
      plain(
        nodeParts(
          "en",
          motion,
          { config: { place: { kind: "room", id: "office" } } },
          names,
        ),
      ),
    ).toBe("Motion in Office");
    expect(
      plain(sentenceParts("en", "Turn {place} again", lights, ground, names)),
    ).toBe("Turn Ground floor again");
  });

  it("use a default floor's preposition until another place is chosen", () => {
    const piece = {
      ...motion,
      config: {
        type: "object",
        properties: {
          place: { place: true, default: { kind: "floor", id: "ground" } },
        },
      },
      card: { name: "Motion in {place}", specifics: null },
    };
    expect(plain(nodeParts("en", piece, { config: {} }, names))).toBe(
      "Motion on Ground floor",
    );
    expect(cardOf("en", piece, { config: {} }, names).name).toBe(
      "Motion on Ground floor",
    );
    expect(
      plain(
        nodeParts(
          "en",
          piece,
          { config: { place: { kind: "room", id: "office" } } },
          names,
        ),
      ),
    ).toBe("Motion in Office");
  });

  it("use the German whole-home form that fits the sentence", () => {
    const config = { place: { kind: "home" } };
    expect(
      plain(
        sentenceParts(
          "de",
          "Das Licht in {place} einschalten",
          lights,
          config,
          names,
        ),
      ),
    ).toBe("Das Licht im ganzen Zuhause einschalten");
    expect(
      plain(
        sentenceParts("de", "In {place} ist Bewegung", motion, config, names),
      ),
    ).toBe("Im ganzen Zuhause ist Bewegung");
    expect(
      plain(
        sentenceParts(
          "de",
          "{place} ist dunkler als {lux}",
          lightLevel,
          { ...config, lux: 30 },
          names,
        ),
      ),
    ).toBe("Das ganze Zuhause ist dunkler als 30 lx");
  });

  it.each([
    ["room", "office", "Büro", "im Raum", "Im Raum"],
    ["floor", "ground", "Erdgeschoss", "auf der Etage", "Auf der Etage"],
    ["zone", "living", "Wohnbereich", "in der Zone", "In der Zone"],
  ] as const)(
    "use the German place phrase for a %s and keep its name in the token",
    (kind, id, name, inside, first) => {
      const config = { place: { kind, id } };
      const named = { ...names, [kind]: () => name };
      const token = { field: "place", text: name, missing: false };
      expect(
        sentenceParts(
          "de",
          "Das Licht in {place} einschalten",
          lights,
          config,
          named,
        ),
      ).toEqual([`Das Licht ${inside} `, token, " einschalten"]);
      expect(
        sentenceParts("de", "In {place} ist Bewegung", motion, config, named),
      ).toEqual([`${first} `, token, " ist Bewegung"]);
    },
  );

  it("keep the German preposition when the named place is missing", () => {
    expect(
      sentenceParts(
        "de",
        "In {place} ist Bewegung",
        motion,
        { place: { kind: "floor", id: "missing" } },
        names,
      ),
    ).toEqual([
      "In ",
      { field: "place", text: "Raum wählen", missing: true },
      " ist Bewegung",
    ]);
  });

  it("keep a saved device name at the start of a German sentence", () => {
    const named = {
      ...names,
      device: () => ({ name: "iPad", kinds: ["media"] }),
    };
    expect(
      plain(
        sentenceParts(
          "de",
          "{device} stummschalten",
          deviceTrigger,
          { device: "player" },
          named,
        ),
      ),
    ).toBe("iPad stummschalten");
  });

  it("read a step while held and chosen lights by their names", () => {
    expect(
      plain(
        nodeParts(
          "en",
          lights,
          {
            config: {
              place: {
                kind: "lights",
                lights: [{ device: "ceiling", capability: "light" }],
              },
              to: "brightenWhileHeld",
            },
          },
          names,
        ),
      ),
    ).toBe("While held, brighten the lights in Office ceiling");
  });

  it("read an optional value left out as any, and a press by its label", () => {
    expect(
      plain(nodeParts("en", press, { config: { device: "button" } }, names)),
    ).toBe("Any press on Office button");
    expect(
      cardOf(
        "en",
        press,
        { config: { device: "button", action: "single" } },
        names,
      ),
    ).toEqual({
      name: "Office button",
      specifics: "Single press",
    });
  });

  it("read an app's entity by its name", () => {
    expect(
      plain(nodeParts("en", runMood, { config: { id: "focus" } }, names)),
    ).toBe("Run Focus");
  });

  it("group triggers by their type: the core's groups, a device's category, an app", () => {
    expect(groupOf("en", time, { config: {} }, names).title).toBe("Time");
    expect(
      groupOf(
        "en",
        { ...press, group: null },
        { config: { device: "button" } },
        names,
      ).title,
    ).toBe("Buttons");
    expect(
      groupOf("en", { ...runMood, kind: "trigger" }, { config: {} }, names)
        .title,
    ).toBe("Moods");
    expect(
      [
        ...["By hand", "Lights", "Time", "Sunrise and sunset"].map((group) =>
          coreGroup("en", group),
        ),
        appGroup(runMood.app!, "Moods"),
      ]
        .sort(compareGroups("en"))
        .map(({ title }) => title),
    ).toEqual(["Time", "Sunrise and sunset", "Lights", "Moods", "By hand"]);
  });
});

describe("Automations' words for motion and light", () => {
  const office = { kind: "room", id: "office" };

  it("say how long as minutes, and on a card as min", () => {
    const node = { config: { place: office, forMinutes: 10 } };
    expect(plain(nodeParts("en", noMotion, node, names))).toBe(
      "No motion in Office for 10 minutes",
    );
    expect(cardOf("en", noMotion, node, names)).toEqual({
      name: "Office",
      specifics: "No motion for 10 min",
    });
    expect(
      plain(
        nodeParts(
          "en",
          noMotion,
          { config: { place: office, forMinutes: 1 } },
          names,
        ),
      ),
    ).toBe("No motion in Office for 1 minute");
    expect(
      nodeParts("en", noMotion, { config: { place: office } }, names),
    ).toContainEqual({
      field: "forMinutes",
      text: "Choose how long",
      missing: true,
    });
  });

  it("say a light level in lux, and capitalise a sentence that starts with a value", () => {
    expect(
      plain(
        nodeParts(
          "en",
          lightLevel,
          { config: { place: { kind: "home" }, is: "darker", lux: 30 } },
          names,
        ),
      ),
    ).toBe("The whole home is darker than 30 lx");
    expect(
      plain(
        nodeParts(
          "en",
          lightLevel,
          { config: { place: office, is: "brighter", lux: 1500 } },
          names,
        ),
      ),
    ).toBe("Office is brighter than 1,500 lx");
    expect(formatLux("en", 0.5)).toBe("0.5 lx");
  });

  it("word the operators that compare a field, below and above too", () => {
    const operator = fieldsOf(deviceCondition.config).operator!;
    expect(fieldKind("en", operator)).toEqual({
      kind: "choice",
      labels: {
        equals: "is",
        not_equals: "is not",
        is_on: "is on",
        is_off: "is off",
        below: "is below",
        above: "is above",
      },
    });
    expect(formatValue("en", operator, "below", names, "sentence")).toBe(
      "is below",
    );
    expect(formatValue("en", operator, "above", names, "card")).toBe(
      "Is above",
    );
  });

  it("read the motion presets, and fit a device by the field compared", () => {
    expect(
      plain(
        nodeParts(
          "en",
          deviceTrigger,
          {
            config: {
              device: "motion",
              kind: "motion",
              field: "motion",
              operator: "is_on",
            },
          },
          names,
        ),
      ),
    ).toBe("Office motion sensor detects motion");
    expect(deviceKindsFor(deviceCondition, { field: "motion" })).toEqual([
      "motion",
    ]);
    expect(deviceKindsFor(deviceCondition, { field: "value" })).toEqual([
      "sensor",
    ]);
    // Anything that turns on and off, a media player with power too.
    expect(deviceKindsFor(deviceCondition, { field: "on" })).toEqual([
      "light",
      "switch",
      "media",
    ]);
    expect(deviceKindsFor(deviceTrigger, { kind: "motion" })).toEqual([
      "motion",
    ]);
  });

  it("uses a media part in power rules only if it has power controls", () => {
    const speaker = {
      id: "speaker",
      kind: "media",
      features: mediaFeatures.parse({}),
      state: null,
      observed: null,
      desired: null,
      sync: "synced",
      setBy: null,
      changedAt: null,
      readingError: false,
    } satisfies CapabilityInfo;
    const tv = {
      ...speaker,
      id: "tv",
      features: { ...speaker.features, power: true },
    };
    const config = { field: "on", operator: "is_on" };
    const kinds = deviceKindsFor(deviceCondition, config);
    expect(matchesCapability(speaker, kinds, config.field)).toBe(false);
    expect(matchesCapability(tv, kinds, config.field)).toBe(true);
    expect(
      withDevice(deviceCondition, config, {
        ...devices[0]!,
        capabilities: [speaker, tv],
      }),
    ).toMatchObject({ capability: "tv" });
  });

  it("offer a contact sensor's pieces to contact sensors, and list them under Security", () => {
    // Is open and Is closed ask for `open`, which only a contact sensor has.
    expect(deviceKindsFor(deviceCondition, { field: "open" })).toEqual([
      "contact",
    ]);
    // Opens and Closes name the kind.
    expect(
      deviceKindsFor(deviceTrigger, {
        kind: "contact",
        field: "open",
        operator: "is_on",
        fromKnown: true,
      }),
    ).toEqual(["contact"]);
    expect(
      groupOf("en", deviceTrigger, { config: { kind: "contact" } }, names)
        .title,
    ).toBe("Security");
  });

  it("list motion among the core's named groups, a motion sensor's device trigger too", () => {
    expect(groupOf("en", motion, { config: {} }, names).title).toBe("Motion");
    expect(
      groupOf("en", deviceTrigger, { config: { kind: "motion" } }, names).title,
    ).toBe("Motion");
    expect(
      groupOf("en", deviceTrigger, { config: { kind: "sensor" } }, names).title,
    ).toBe("Environment");
    expect(
      [
        ...["By hand", "Lights", "Motion", "Time", "Sunrise and sunset"].map(
          (group) => coreGroup("en", group),
        ),
        appGroup(runMood.app!, "Moods"),
      ]
        .sort(compareGroups("en"))
        .map(({ title }) => title),
    ).toEqual([
      "Time",
      "Sunrise and sunset",
      "Motion",
      "Lights",
      "Moods",
      "By hand",
    ]);
  });

  it("read a place's light level now from the brightest sensor that answers", () => {
    const home = { places, devices: [...devices], entities: [] };
    expect(lightLevelIn(home, office)).toBeNull();
    home.devices.push(motionSensor, {
      ...motionSensor,
      id: "bright",
      capabilities: [
        {
          ...motionSensor.capabilities[1]!,
          observed: { value: 900 },
        },
      ],
      availability: "offline",
    } as never);
    expect(lightLevelIn(home, office)).toBe(320);
    expect(lightLevelIn(home, { kind: "home" })).toBe(320);
    expect(lightLevelIn(home, { kind: "room", id: "living" })).toBeNull();
  });
});

describe("Automations' graphs", () => {
  const nodes = [
    { id: "s1", kind: "step" as const, piece: "lights", config: {} },
    { id: "t1", kind: "trigger" as const, piece: "time", config: {} },
    { id: "c1", kind: "condition" as const, piece: "lights", config: {} },
    { id: "s2", kind: "step" as const, piece: "lights", config: {} },
  ];

  it("lead every trigger through the conditions to every step, in that order", () => {
    const graph = graphOf(nodes);
    expect(graph.nodes.map((node) => node.id)).toEqual([
      "t1",
      "c1",
      "s1",
      "s2",
    ]);
    expect(graph.edges).toEqual([
      { from: "t1", to: "c1" },
      { from: "c1", to: "s1" },
      { from: "c1", to: "s2" },
    ]);
    expect(isSimple(graph)).toBe(true);
    expect(isSimple({ ...graph, edges: [{ from: "t1", to: "s1" }] })).toBe(
      false,
    );
  });

  it("need a value a required field lacks, and are named after their trigger", () => {
    const trigger = {
      id: "t1",
      kind: "trigger" as const,
      piece: "sun",
      config: { event: "sunset" },
    };
    expect(needsValue("en", sun, trigger, names)).toBe(false);
    expect(
      needsValue("en", time, { ...trigger, piece: "time", config: {} }, names),
    ).toBe(true);
    expect(autoName("en", [trigger], [sun], names)).toBe("At sunset");
  });
});

describe("Automations' statuses", () => {
  const now = new Date("2026-10-30T14:32:00");
  const base = workflow({
    id: "w",
    name: "Morning",
    graph: { version: 1, nodes: [], edges: [] },
  });

  it("say when a day is, as people do", () => {
    expect(dayWords(clock, new Date("2026-10-30T07:30:00"), now)).toBe("today");
    expect(dayWords(clock, new Date("2026-10-31T07:30:00"), now)).toBe(
      "tomorrow",
    );
    expect(dayWords(clock, new Date("2026-11-02T07:30:00"), now)).toBe(
      "Monday",
    );
    expect(dayWords(clock, new Date("2026-11-06T07:30:00"), now)).toBe(
      "next Friday",
    );
    expect(dayWords(clock, new Date("2026-10-28T07:30:00"), now)).toBe(
      "last Wednesday",
    );
  });

  it("calls a run before the home's midnight yesterday", () => {
    const newYork = homeClock({
      timeZone: "America/New_York",
      hourCycle: "12h",
    });
    expect(
      momentWords(
        newYork,
        new Date("2026-10-30T03:50:00Z"),
        new Date("2026-10-30T04:10:00Z"),
      ),
    ).toBe("Yesterday at 11:50 PM");
  });

  it("put the home's next run in the ink, and otherwise how today went", () => {
    const next = {
      ...base,
      nextRun: new Date("2026-10-30T16:51:00").toISOString(),
    };
    expect(listStatus(clock, next, { now, nextId: "w" })).toEqual({
      kind: "next",
      text: "Next at 16:51",
      ink: true,
    });
    expect(
      listStatus(clock, { ...next, enabled: false }, { now, nextId: "w" })
        ?.text,
    ).toBe("Off");
    expect(
      listStatus(
        clock,
        {
          ...base,
          lastRun: {
            id: "r",
            status: "skipped",
            at: new Date("2026-10-30T07:30:00").toISOString(),
          },
        },
        { now },
      )?.text,
    ).toBe("Skipped today");
    expect(
      listStatus(
        clock,
        { ...base, problems: [{ node: "n", field: null, code: "no_step" }] },
        { now },
      ),
    ).toBeNull();
  });

  it("say who ran a run, a person or a shared device", () => {
    const run = {
      status: "succeeded" as const,
      reason: null,
      steps: [],
      startedOn: null,
    };
    expect(runWords("en", { ...run, startedBy: "maya" }, () => "Maya")).toEqual(
      {
        kind: "ran",
        text: "Run by",
        by: "Maya",
      },
    );
    expect(
      runWords(
        "en",
        { ...run, startedBy: null, startedOn: "Kitchen tablet" },
        () => undefined,
      ).text,
    ).toBe("Run on Kitchen tablet");
    expect(
      runWords(
        "en",
        { ...run, status: "skipped", reason: "conditions", startedBy: null },
        () => undefined,
      ).text,
    ).toBe("Skipped: a condition wasn't met");
    expect(manual.group).toBe("By hand");
  });

  it.each([
    ["failed", "Failed yesterday"],
    ["partial", "Failed yesterday"],
    ["skipped", "Skipped yesterday"],
    ["cancelled", "Stopped yesterday"],
    ["running", "Running"],
    ["queued", "Waiting to run"],
  ] as const)("does not call a %s run successful", (status, text) => {
    expect(
      listStatus(
        clock,
        {
          ...base,
          lastRun: {
            id: "r",
            status,
            at: new Date("2026-10-29T07:30:00").toISOString(),
          },
        },
        { now },
      )?.text,
    ).toBe(text);
  });
});
