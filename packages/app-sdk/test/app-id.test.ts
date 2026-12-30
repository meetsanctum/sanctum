import { describe, expect, it } from "vitest";

import { appManifestSchema } from "../src/app-manifest.js";

const id = appManifestSchema.shape.id;

// The same cases as in `crates/manager/src/apps.rs`: the manager refuses such
// an id too, but only once the app is in a home.
describe("an app's id that begins with a name Windows keeps for a device", () => {
  const numbered = (name: string) =>
    Array.from({ length: 10 }, (_, number) => `${name}${number}`);
  const names = [
    ...["con", "prn", "aux", "nul"],
    ...numbered("com"),
    ...numbered("lpt"),
  ];

  it.each(names)("is refused: %s", (name) => {
    for (const refused of [`${name}.example`, `${name}.example.more`]) {
      const result = id.safeParse(refused);
      expect(result.error?.issues.map(({ message }) => message)).toEqual([
        expect.stringMatching(/^begin with another word/),
      ]);
    }
  });

  it.each([
    "console.example",
    "com.example",
    "com10.example",
    "com-1.example",
    "lpt.example",
    "con-1.example",
    "sanctum.con",
    "sanctum.nul.com1",
  ])("is taken for no such name: %s", (taken) => {
    expect(id.parse(taken)).toBe(taken);
  });
});

describe("an app's id", () => {
  it("has at most 128 characters, as the manager takes no longer one", () => {
    const longest = `a.${"b".repeat(126)}`;

    expect(id.parse(longest)).toBe(longest);
    const result = id.safeParse(`${longest}b`);
    expect(result.error?.issues.map(({ message }) => message)).toEqual([
      "use an id of at most 128 characters",
    ]);
  });
});
