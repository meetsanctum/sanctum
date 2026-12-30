// What the SDK and apps' code ask of `Intl`, for comparing a box's with Node's.
// It runs in both, so it uses nothing but the language.

type Kinds = Pick<
  typeof Intl,
  "DateTimeFormat" | "NumberFormat" | "PluralRules" | "ListFormat" | "Collator"
>;

/** Each locale and options a date is formatted with: clock.ts has them all. */
export const dateFormats: [string, Intl.DateTimeFormatOptions][] = [
  [
    "en-US",
    {
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    },
  ],
  ["en-US", { hour: "numeric", hourCycle: "h12" }],
  ["en-US", { hour: "numeric", minute: "2-digit", hourCycle: "h12" }],
  [
    "en-US",
    {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h12",
    },
  ],
  ["en-GB", { hour: "2-digit", hourCycle: "h23" }],
  ["en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }],
  [
    "en-GB",
    {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    },
  ],
  ...["en-GB", "de-DE"].flatMap((locale) =>
    (
      [
        { weekday: "short" },
        { weekday: "long" },
        { day: "numeric", month: "long" },
        { day: "numeric", month: "short" },
        { weekday: "short", day: "numeric", month: "short" },
      ] satisfies Intl.DateTimeFormatOptions[]
    ).map((options): [string, Intl.DateTimeFormatOptions] => [locale, options]),
  ),
];

// Half and whole hours of summer time, half and quarter hours from UTC, a day
// left out, clocks changed at midnight, summer time that turns the year the
// other way, seconds from UTC long ago, and none at all.
export const zones = [
  "Europe/Zurich",
  "Europe/London",
  "Europe/Dublin",
  "America/New_York",
  "America/St_Johns",
  "America/Santiago",
  "Australia/Lord_Howe",
  "Asia/Kathmandu",
  "Asia/Kolkata",
  "Africa/Cairo",
  "Pacific/Apia",
  "Pacific/Chatham",
  "UTC",
];

const hour = 3_600_000;

/** Far off, then every day for some years and around each change of the clocks. */
function moments(offsetAt: (at: number) => string) {
  const far = [
    0,
    -1,
    -0.5,
    -1000.5,
    1000.5,
    999,
    -8.64e15,
    8.64e15,
    -62_167_219_200_001,
    -62_167_219_200_000,
    Date.UTC(1890, 0, 1, 12),
    Date.UTC(1945, 6, 1),
    Date.UTC(1999, 11, 31, 23, 59, 59, 999),
    Date.UTC(2099, 6, 1),
  ];
  // A day in each month, and every weekday.
  const some = Array.from({ length: 24 }, (_, n) =>
    Date.UTC(2026, n % 12, 1 + n, n, 7, 9),
  );
  const found = [...far, ...some];
  for (const year of [2011, 2024, 2025]) {
    let offset = offsetAt(Date.UTC(year, 0, 1));
    for (let day = 0; day < 366; day++) {
      let before = Date.UTC(year, 0, 1 + day);
      found.push(before + 13 * hour + 1_234_567);
      let after = before + 24 * hour;
      const earlier = offset;
      offset = offsetAt(after);
      if (offset === earlier) continue;
      while (after - before > 1) {
        const middle = Math.floor((before + after) / 2);
        if (offsetAt(middle) === earlier) before = middle;
        else after = middle;
      }
      for (const by of [-hour, -1, 0, 1, hour / 2, hour])
        found.push(after + by);
    }
  }
  return { all: found, some: [...far, ...some] };
}

const numbers = [
  0,
  -0,
  1,
  -1,
  1.5,
  2,
  9.95,
  0.05,
  0.005,
  1.005,
  2.675,
  0.0005,
  0.00049,
  999,
  999.9999,
  1000,
  1250.5,
  -1250.55,
  12_345,
  123_456.789,
  1e6,
  1e15,
  1e21,
  1.5e300,
  5e-7,
  5e-324,
  2 ** 53,
  0.1 + 0.2,
  1 / 3,
  NaN,
  Infinity,
  -Infinity,
];

// What isn't a number, and becomes one first.
const others = ["12", "1", "1.5", " 7 ", "", "x", true, null, undefined];

/** Names of rooms and devices, and the kinds of characters in them. */
export const orderedNames = [
  ..."aAbBcCdDeEfFgGhHiIjJkKlLmMnNoOpPqQrRsStTuUvVwWxXyYzZ0123456789",
  ..."áàâäãåçéèêëíìîïñóòôöõøúùûüýÿÁÀÂÄÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕØÚÙÛÜÝ",
  ..."āăąćčďđēėęěğģīįķĺľłńņňőŕřśşšţťūůűųźżžŁŚŠŹŻŽČĆßæœþðÆŒÞ",
  ..." _-–—,;:!?.…·'‘’\"“”„«»()[]{}§@*/\\&#%°+±×<=>|~$£¥€",
  ...["", "Light", "light", "Light 1", "Light 2", "Light 10", "Light 02"],
  ...["Light 2a", "Light2", "Light-2", "Light (2)", "Light 2.5", "light 10"],
  ...["Küche", "Kuche", "Kuchen", "Kueche", "KÜCHE", "küche", "Küchenlicht"],
  ...["Büro", "Buero", "Bur", "Straße", "Strasse", "Strassen", "STRASSE"],
  ...["Öl", "Ol", "Olz", "Über den Wolken Licht", "Uhr", "Übung", "Ubung"],
  ...["Café", "Cafe", "Café 2", "Cafe 10", "Zoë", "Zoe", "Zoé", "Łódź", "Lodz"],
  ...["Kid's Room", "Kids Room", "Kid’s Room", "Room 007", "Room 7", "Room 70"],
  ...[
    "1. OG",
    "2. OG",
    "10. OG",
    "1st Floor",
    "Floor 1",
    "Flur",
    "Flur\u00a02",
  ],
  ...[
    "Cafe\u0301",
    "00",
    "000123",
    "123",
    "12345678901234567890",
    "2 m²",
    "2 m2",
  ],
  ...[
    "x".repeat(20),
    "Living Room",
    "Living room",
    "Livingroom",
    "Лампа",
    "лампа",
  ],
];

/** Everything `kinds` answers, as lines that begin with what was asked. */
export function* answers({
  DateTimeFormat,
  NumberFormat,
  PluralRules,
  ListFormat,
  Collator,
}: Kinds) {
  for (const timeZone of zones) {
    const parts = new DateTimeFormat("en-US", {
      timeZone,
      ...dateFormats[0]![1],
    });
    const offsetAt = (at: number) => {
      const read = Object.fromEntries(
        parts.formatToParts(at).map(({ type, value }) => [type, Number(value)]),
      );
      const { year, month, day, hour, minute, second } = read;
      const wall = Date.UTC(year!, month! - 1, day, hour, minute, second);
      return String(wall - at);
    };
    const { all, some } = moments(offsetAt);
    for (const [locale, options] of dateFormats) {
      // The first format reads every part of a date. The others write the same
      // parts, so all the days in one zone do for them.
      const asks =
        options === dateFormats[0]![1] || timeZone === zones[0] ? all : some;
      const format = new DateTimeFormat(locale, { timeZone, ...options });
      const asked = `${timeZone} ${locale} ${JSON.stringify(options)}`;
      for (let from = 0; from < asks.length; from += 50) {
        const next = asks.slice(from, from + 50);
        yield `${asked} ${next[0]}: ${next.map((at) => format.format(at)).join("|")}`;
      }
    }
    const read = all.slice(0, 4).map((at) => parts.formatToParts(at));
    yield `${timeZone} parts: ${JSON.stringify(read)}`;
  }
  for (const locale of ["en", "en-GB", "en-US", "de", "de-DE"]) {
    for (const digits of [undefined, 0, 1, 2, 3]) {
      const format = new NumberFormat(locale, {
        maximumFractionDigits: digits,
      });
      yield `${locale} ${digits}: ${[...numbers, ...(others as unknown[] as number[])].map((n) => format.format(n)).join("|")}`;
    }
    const rules = new PluralRules(locale);
    yield `${locale} plurals: ${[...numbers, ...(others as unknown[] as number[])].map((n) => rules.select(n)).join("|")}`;
    for (const type of ["conjunction", "disjunction"] as const) {
      const list = new ListFormat(locale, { type });
      const lists = [0, 1, 2, 3, 4].map((n) =>
        list.format(["a", "b und c", "d, e", "ä"].slice(0, n)),
      );
      yield `${locale} ${type}: ${lists.join("|")}`;
    }
    for (const numeric of [true, false]) {
      const { compare } = new Collator(locale, { numeric });
      // All of them with each other in the two that words.ts sorts in.
      const isUsed = locale === "en-GB" || locale === "de-DE";
      const names = isUsed ? orderedNames : orderedNames.slice(-60);
      for (const a of names) {
        const signs = names.map((b) => "<=>"[Math.sign(compare(a, b)) + 1]);
        yield `${locale} ${numeric} ${JSON.stringify(a)}: ${signs.join("")}`;
      }
    }
  }
  yield `without a locale: ${numbers.map((n) => n.toLocaleString("en")).join("|")}`;
  yield `names: ${[...orderedNames].sort((a, b) => a.localeCompare(b) || (a < b ? -1 : 1)).join("|")}`;
}
