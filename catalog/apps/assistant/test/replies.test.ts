import { describe, expect, it } from "vitest";

import { replies, type Subject } from "../src/replies.js";

const room: Subject = { kind: "room", name: "Gym" };
const floor: Subject = { kind: "floor", name: "Ground Floor" };
const light: Subject = { kind: "light", name: "Desk Lamp" };
const home: Subject = { kind: "home" };

describe("the Assistant's replies, in whole sentences", () => {
  it.each([
    ["en", room, "Gym lights are on.", "Gym lights are now at 50%."],
    [
      "en",
      floor,
      "Ground Floor lights are on.",
      "Ground Floor lights are now at 50%.",
    ],
    ["en", light, "Desk Lamp is on.", "Desk Lamp is now at 50%."],
    ["en", home, "All lights are on.", "All lights are now at 50%."],
    [
      "de",
      room,
      "Das Licht im Raum Gym ist an.",
      "Das Licht im Raum Gym ist jetzt auf 50 %.",
    ],
    [
      "de",
      floor,
      "Das Licht auf der Etage Ground Floor ist an.",
      "Das Licht auf der Etage Ground Floor ist jetzt auf 50 %.",
    ],
    ["de", light, "Desk Lamp ist an.", "Desk Lamp ist jetzt auf 50 %."],
    ["de", home, "Alle Lichter sind an.", "Alle Lichter sind jetzt auf 50 %."],
  ] as const)(
    "says what changed in %s for %o",
    (language, subject, on, percent) => {
      const words = replies[language];
      expect(words.changed(subject, { is: "on" })).toBe(on);
      expect(words.changed(subject, { is: "at", percent: 50 })).toBe(percent);
    },
  );

  it.each([
    ["en", room, "Gym has no lights.", "No light in Gym can show colours."],
    [
      "en",
      floor,
      "Ground Floor has no lights.",
      "No light on Ground Floor can show colours.",
    ],
    ["en", home, "There are no lights.", "No light can show colours."],
    [
      "de",
      room,
      "Im Raum Gym gibt es kein Licht.",
      "Im Raum Gym kann kein Licht Farben zeigen.",
    ],
    [
      "de",
      floor,
      "Auf der Etage Ground Floor gibt es kein Licht.",
      "Auf der Etage Ground Floor kann kein Licht Farben zeigen.",
    ],
    ["de", home, "Es gibt kein Licht.", "Kein Licht kann Farben zeigen."],
  ] as const)(
    "says in %s where there are no lights for %o",
    (language, subject, noLights, noColour) => {
      const words = replies[language];
      expect(words.noLights(subject)).toBe(noLights);
      expect(words.noColour(subject)).toBe(noColour);
    },
  );

  it("says already, off and not answering in German", () => {
    const { de } = replies;
    expect(de.already(room, { is: "on" })).toBe(
      "Das Licht im Raum Gym ist schon an.",
    );
    expect(de.allOff(home)).toBe("Alle Lichter sind aus.");
    expect(de.notAnswering(room)).toBe(
      "Das Licht im Raum Gym antwortet nicht.",
    );
    expect(de.notAnswering(home)).toBe("Alle Lichter antworten nicht.");
  });

  it("says where room rules keep lights off", () => {
    const brighter = { is: "brighter" } as const;
    expect(replies.en.roomRules(brighter, false)).toBe(
      "The lights are now brighter wherever room rules allow.",
    );
    expect(replies.de.roomRules({ is: "on" }, false)).toBe(
      "Das Licht ist überall an, wo es die Raumregeln erlauben.",
    );
    expect(replies.de.roomRules(brighter, false)).toBe(
      "Das Licht ist jetzt überall heller, wo es die Raumregeln erlauben.",
    );
  });

  it("names a room's moods in German", () => {
    const { de } = replies;
    expect(de.noSuchMood("Kino", "Gym")).toBe(
      "Im Raum Gym gibt es keine Stimmung „Kino“.",
    );
    expect(de.duplicateMood("Kino", "Gym")).toBe(
      "Im Raum Gym heißen mehrere Stimmungen „Kino“.",
    );
  });
});
