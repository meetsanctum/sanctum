import { describe, expect, it } from "vitest";

import { nowPlayingDataOf } from "../src/now-playing-data.js";
import { episodeTitle, tvAppEpisode } from "./packed-info.js";

// Season 3 and episode 12 as numbers, in a dictionary inside a list, with
// no title, as Foundation archives them.
const numbersInAList = Buffer.from(
  "YnBsaXN0MDDUAQIDBAUGBwpYJHZlcnNpb25ZJGFyY2hpdmVyVCR0b3BYJG9iamVjdHMSAAGGoF8QD05TS2V5ZWRBcmNoaXZlctEICVRyb290gAGrCwwVFhoiIyQlJixVJG51bGzTDQ4PEBIUV05TLmtleXNaTlMub2JqZWN0c1YkY2xhc3OhEYACoROAA4AJXxAVVFZSQWRkaXRpb25hbE1ldGFkYXRh0g4PFxmhGIAEgArTDQ4PGx4UohwdgAWABqIfIIAHgAiACV8QImF2a3QvY29tLmFwcGxlLmF2a2l0LmVwaXNvZGVOdW1iZXJfECFhdmt0L2NvbS5hcHBsZS5hdmtpdC5zZWFzb25OdW1iZXIQDBAD0icoKSpaJGNsYXNzbmFtZVgkY2xhc3Nlc1xOU0RpY3Rpb25hcnmiKStYTlNPYmplY3TSJygtLldOU0FycmF5oi0rAAgAEQAaACQAKQAyADcASQBMAFEAUwBfAGUAbAB0AH8AhgCIAIoAjACOAJAAqACtAK8AsQCzALoAvQC/AMEAxADGAMgAygDvARMBFQEXARwBJwEwAT0BQAFJAU4BVgAAAAAAAAIBAAAAAAAAAC8AAAAAAAAAAAAAAAAAAAFZ",
  "base64",
);

// A keyed archive whose dictionary holds itself under the season's key.
const archiveHoldingItself = Buffer.from(
  "YnBsaXN0MDDUAQIDBAUGGBtZJGFyY2hpdmVyWCRvYmplY3RzVCR0b3BYJHZlcnNpb25fEA9OU0tleWVkQXJjaGl2ZXKkBwgRElUkbnVsbNMJCgsMDQ9WJGNsYXNzV05TLmtleXNaTlMub2JqZWN0c4ADoQ6AAqEQgAFfECFhdmt0L2NvbS5hcHBsZS5hdmtpdC5zZWFzb25OdW1iZXLSExQVFlgkY2xhc3Nlc1okY2xhc3NuYW1lohYXXE5TRGljdGlvbmFyeVhOU09iamVjdNEZGlRyb290gAESAAGGoAgRGyQpMkRJT1ZdZXBydHZ4ep6jrLe6x9DT2NoAAAAAAAABAQAAAAAAAAAcAAAAAAAAAAAAAAAAAAAA3w==",
  "base64",
);

/** A property list of one array that lists itself. */
function arrayHoldingItself() {
  const bytes = new Uint8Array(8 + 2 + 1 + 32);
  bytes.set(Buffer.from("bplist00", "latin1"));
  bytes.set([0xa1, 0x00], 8); // An array of one: object 0.
  bytes[10] = 8; // The offset table: object 0 at byte 8.
  const trailer = 11;
  bytes[trailer + 6] = 1; // Offsets in one byte,
  bytes[trailer + 7] = 1; // references in one byte,
  bytes[trailer + 15] = 1; // one object,
  bytes[trailer + 23] = 0; // the top one 0,
  bytes[trailer + 31] = 10; // the table at byte 10.
  return bytes;
}

describe("an item's packed now-playing info", () => {
  it("gives the season, the episode and its title, as the TV app packs them", () => {
    expect(tvAppEpisode).toHaveLength(933);
    expect(nowPlayingDataOf(tvAppEpisode)).toEqual({
      season: 1,
      episode: 1,
      episodeTitle,
    });
  });

  it("reads numbers as numbers, wherever the dictionary is", () => {
    expect(nowPlayingDataOf(numbersInAList)).toEqual({
      season: 3,
      episode: 12,
    });
  });

  it("reads a copy inside a larger buffer", () => {
    const larger = new Uint8Array(tvAppEpisode.length + 20);
    larger.set(tvAppEpisode, 10);
    expect(
      nowPlayingDataOf(larger.subarray(10, 10 + tvAppEpisode.length)),
    ).toMatchObject({ season: 1, episode: 1 });
  });

  it("says nothing of what isn't a keyed archive", () => {
    expect(nowPlayingDataOf(new Uint8Array())).toEqual({});
    expect(nowPlayingDataOf(Buffer.from("not a property list"))).toEqual({});
    expect(nowPlayingDataOf(arrayHoldingItself())).toEqual({});
    expect(nowPlayingDataOf(archiveHoldingItself)).toEqual({});
  });

  it("never throws on a cut or damaged archive", () => {
    for (let end = 0; end < tvAppEpisode.length; end += 1) {
      expect(() =>
        nowPlayingDataOf(tvAppEpisode.subarray(0, end)),
      ).not.toThrow();
    }
    for (let at = 0; at < tvAppEpisode.length; at += 1) {
      for (const byte of [0x00, 0x7f, 0xff]) {
        const damaged = Uint8Array.from(tvAppEpisode);
        damaged[at] = byte;
        expect(() => nowPlayingDataOf(damaged)).not.toThrow();
      }
    }
  });
});
