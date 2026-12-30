import { box } from "./box-host.js";

// `Intl` for a box, whose engine has none: what the SDK and apps' code call, in
// English and German, written as Node writes it. Another locale or option
// throws and says which. The zones' rules come from the box program.

const localesOf = { en: ["en", "en-GB", "en-US"], de: ["de", "de-DE"] };

function languageOf(what: string, locale: unknown = "en") {
  for (const [language, locales] of Object.entries(localesOf)) {
    if (locales.includes(locale as string)) return language as "en" | "de";
  }
  throw new RangeError(`A box has no ${what} for the locale ${locale}`);
}

/** The options that are set, in one order, once each is known to be offered. */
function chosen<T extends object>(
  what: string,
  options: T | undefined,
  offered: { [K in keyof T]?: (value: unknown) => boolean },
) {
  const set = Object.entries(options ?? {}).filter(
    ([, value]) => value !== undefined,
  );
  for (const [name, value] of set) {
    if (!offered[name as keyof T]?.(value)) {
      throw new RangeError(`A box has no ${what} with ${name}: ${value}`);
    }
  }
  return set;
}

const oneOf =
  (...values: unknown[]) =>
  (value: unknown) =>
    values.includes(value);

// Dates and times

type Fields = Record<
  "year" | "month" | "day" | "hour" | "minute" | "second" | "weekday",
  number
>;
type Part = { type: string; value: string };
type Pattern = (at: Fields) => Part[];

const names = {
  en: {
    weekdays: "Sunday,Monday,Tuesday,Wednesday,Thursday,Friday,Saturday".split(
      ",",
    ),
    months:
      "January,February,March,April,May,June,July,August,September,October,November,December".split(
        ",",
      ),
    shortMonths: "Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sept,Oct,Nov,Dec".split(","),
    weekdayLength: 3,
    afterWeekday: " ",
    afterDay: " ",
  },
  de: {
    weekdays:
      "Sonntag,Montag,Dienstag,Mittwoch,Donnerstag,Freitag,Samstag".split(","),
    months:
      "Januar,Februar,März,April,Mai,Juni,Juli,August,September,Oktober,November,Dezember".split(
        ",",
      ),
    shortMonths:
      "Jan.,Feb.,März,Apr.,Mai,Juni,Juli,Aug.,Sept.,Okt.,Nov.,Dez.".split(","),
    weekdayLength: 2,
    afterWeekday: "., ",
    afterDay: ". ",
  },
};

const two = (value: number) => String(value).padStart(2, "0");
const literal = (value: string): Part => ({ type: "literal", value });
const part = (type: string, value: string | number): Part => ({
  type,
  value: String(value),
});

const clock24 =
  (...units: ("hour" | "minute" | "second")[]): Pattern =>
  (at) =>
    units.flatMap((unit, index) => [
      ...(index ? [literal(":")] : []),
      part(unit, two(at[unit])),
    ]);

const clock12 =
  (...units: ("minute" | "second")[]): Pattern =>
  (at) => [
    part("hour", at.hour % 12 || 12),
    ...units.flatMap((unit) => [literal(":"), part(unit, two(at[unit]))]),
    literal(" "),
    part("dayPeriod", at.hour < 12 ? "AM" : "PM"),
  ];

const dayPatterns = (language: "en" | "de"): Record<string, Pattern> => {
  const words = names[language];
  const short = (at: Fields) =>
    part("weekday", words.weekdays[at.weekday]!.slice(0, words.weekdayLength));
  const date = (at: Fields, months: string[]) => [
    part("day", at.day),
    literal(words.afterDay),
    part("month", months[at.month - 1]!),
  ];
  return {
    "weekday:short": (at) => [short(at)],
    "weekday:long": (at) => [part("weekday", words.weekdays[at.weekday]!)],
    "day:numeric month:long": (at) => date(at, words.months),
    "day:numeric month:short": (at) => date(at, words.shortMonths),
    "day:numeric month:short weekday:short": (at) => [
      short(at),
      literal(words.afterWeekday),
      ...date(at, words.shortMonths),
    ],
  };
};

const time = "hour:2-digit hourCycle:h23";
const time12 = "hour:numeric hourCycle:h12";
const patterns: Record<string, Record<string, Pattern>> = {
  "en-US": {
    [time12]: clock12(),
    [`${time12} minute:2-digit`]: clock12("minute"),
    [`${time12} minute:2-digit second:2-digit`]: clock12("minute", "second"),
    [`day:2-digit ${time} minute:2-digit month:2-digit second:2-digit year:numeric`]:
      (at) => [
        part("month", two(at.month)),
        literal("/"),
        part("day", two(at.day)),
        literal("/"),
        // The years before the first count backwards from 1.
        part("year", at.year > 0 ? at.year : 1 - at.year),
        literal(", "),
        ...clock24("hour", "minute", "second")(at),
      ],
  },
  "en-GB": {
    ...dayPatterns("en"),
    [time]: clock24("hour"),
    [`${time} minute:2-digit`]: clock24("hour", "minute"),
    [`${time} minute:2-digit second:2-digit`]: clock24(
      "hour",
      "minute",
      "second",
    ),
  },
  "de-DE": dayPatterns("de"),
};

class DateTimeFormat {
  readonly #timeZone: string;
  readonly #pattern: Pattern | undefined;

  constructor(locale?: string, options: Intl.DateTimeFormatOptions = {}) {
    const { timeZone = "UTC", ...rest } = options;
    this.#timeZone = timeZone;
    if (box.zoneOffset(timeZone, 0) === null) {
      throw new RangeError(`Invalid time zone specified: ${timeZone}`);
    }
    const asked = Object.entries(rest)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => `${name}:${value}`)
      .sort()
      .join(" ");
    // Without either it only tells the box's own zone.
    if (locale === undefined && !asked) return;
    this.#pattern = patterns[locale!]?.[asked];
    if (!this.#pattern) {
      throw new RangeError(
        `A box has no date format for the locale ${locale} with ${asked || "no options"}`,
      );
    }
  }

  formatToParts(at: Date | number = Date.now()): Part[] {
    if (!this.#pattern) {
      throw new RangeError("A box has no date format without a locale");
    }
    const ms = new Date(Number(at)).getTime();
    const offset = Number.isNaN(ms) ? null : box.zoneOffset(this.#timeZone, ms);
    if (offset === null) throw new RangeError("Invalid time value");
    // Counted from the day's start: the wall clock may read a time past the
    // last a Date can hold.
    const seconds = Math.floor(ms / 1000) + offset;
    const days = Math.floor(seconds / 86_400);
    const ofDay = seconds - days * 86_400;
    // The calendar repeats every 400 years, 146,097 days.
    const eras = Math.floor(days / 146_097);
    const date = new Date((days - eras * 146_097) * 86_400_000);
    return this.#pattern({
      year: date.getUTCFullYear() + eras * 400,
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      weekday: date.getUTCDay(),
      hour: Math.floor(ofDay / 3600),
      minute: Math.floor(ofDay / 60) % 60,
      second: ofDay % 60,
    });
  }

  format(at?: Date | number) {
    return this.formatToParts(at)
      .map(({ value }) => value)
      .join("");
  }

  resolvedOptions() {
    return { timeZone: this.#timeZone };
  }
}

// Numbers, counts and lists

/** `digits` after the point at most, a half going away from zero. */
function rounded(value: number, digits: number) {
  // The shortest digits that name the number, as ICU rounds them: 1.005 to
  // two is 1.01.
  const [mantissa, power = "0"] = String(value).split("e");
  const [whole, fraction = ""] = mantissa!.split(".");
  const point = whole!.length + Number(power);
  const all = (whole! + fraction).padEnd(point, "0");
  const shift = Math.max(0, -point);
  const padded = "0".repeat(shift) + all;
  const at = point + shift;
  const kept = BigInt(padded.slice(0, at + digits) || "0");
  const up = (padded[at + digits] ?? "0") >= "5" ? 1n : 0n;
  const missing = Math.max(0, at + digits - padded.length);
  const text = (kept + up).toString().padStart(digits - missing + 1, "0");
  const split = text.length - (digits - missing);
  return [text.slice(0, split), text.slice(split).replace(/0+$/, "")] as const;
}

class NumberFormat {
  readonly #marks: readonly [group: string, point: string];
  readonly #digits: number;

  constructor(locale?: string, options?: Intl.NumberFormatOptions) {
    const language = languageOf("number format", locale);
    chosen("number format", options, {
      maximumFractionDigits: oneOf(0, 1, 2, 3),
    });
    this.#marks = language === "de" ? [".", ","] : [",", "."];
    this.#digits = options?.maximumFractionDigits ?? 3;
    this.format = this.format.bind(this);
  }

  format(value: number) {
    if (Number.isNaN(value)) return "NaN";
    const sign = value < 0 || Object.is(value, -0) ? "-" : "";
    if (!Number.isFinite(value)) return `${sign}∞`;
    const [group, point] = this.#marks;
    const [whole, fraction] = rounded(Math.abs(value), this.#digits);
    const grouped = whole.replace(/\B(?=(\d{3})+$)/g, group);
    return sign + grouped + (fraction && point + fraction);
  }
}

class PluralRules {
  constructor(locale?: string) {
    languageOf("plural rules", locale);
  }

  /** English and German: 1 has a form of its own. */
  select(count: number) {
    if (!Number.isFinite(count)) return "other";
    const [whole, fraction] = rounded(Math.abs(count), 3);
    return whole === "1" && !fraction ? "one" : "other";
  }
}

class ListFormat {
  readonly #last: string;
  readonly #lastOfMany: string;

  constructor(
    locale?: string,
    options?: { type?: "conjunction" | "disjunction" },
  ) {
    const language = languageOf("list format", locale);
    chosen("list format", options, {
      type: oneOf("conjunction", "disjunction"),
    });
    const word = {
      en: { conjunction: "and", disjunction: "or" },
      de: { conjunction: "und", disjunction: "oder" },
    }[language][options?.type ?? "conjunction"];
    this.#last = ` ${word} `;
    // British English and German have no comma before the last.
    const comma = language === "en" && locale !== "en-GB" ? "," : "";
    this.#lastOfMany = comma + this.#last;
  }

  format(items: Iterable<string>) {
    const all = [...items];
    const last = all.pop();
    if (last === undefined || !all.length) return last ?? "";
    return (
      all.join(", ") + (all.length > 1 ? this.#lastOfMany : this.#last) + last
    );
  }
}

// The order of names

// Letters with their marks taken off, signs and digits, in ICU's order. Signs
// it doesn't name come before the currencies, by their number, and letters of
// other alphabets after z.
const before = " _-–—,;:!¡?¿.…·'‹›\"«»()[]{}§¶@*/\\&#%•`´^¯¨¸°©®+±÷×<=>¬|¦~−";
const currencies = "¤¢$£¥€";
const latin = "abcdefghiıjklmnŋopqĸrstŧuvwxyzþ";
// The marks a letter can have, in the order they count. The last ones, from the
// characters nobody writes, are our own: they tell apart what else is the same.
const marks =
  "\u0301\u0300\u0306\u0302\u030c\u030a\u0308\u030b\u0303\u0307\u0338\u0327\u0328\u0304\u0326\ue001\ue002\ue003";
// What sorts as other characters: a stroke as a mark, a pair as its letters.
const written: Record<string, string> = {
  "‘": "'\ue001",
  "’": "'\ue002",
  "‚": "'\ue003",
  "“": '"\ue001',
  "”": '"\ue002',
  "„": '"\ue003',
  ø: "o\u0338",
  đ: "d\u0338",
  ð: "d\ue001",
  ł: "l\u0338",
  ħ: "h\u0338",
  ß: "s\ue001s",
  æ: "a\ue001e",
  œ: "o\ue001e",
  ĳ: "ij",
  ŀ: "l·",
  ſ: "s\ue001",
  ﬅ: "s\ue001t",
  ª: "a",
  º: "o",
  "¹": "1",
  "²": "2",
  "³": "3",
  "™": "tm",
};
// Written smaller or closer than what they sort as.
const compact = "ªº¹²³™ĳ";
const circled = "⓪①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";
const ligatures = "ﬀﬁﬂﬃﬄﬅﬆ";
const signBase = 1000;
const currencyBase = 2_000_000;
const numberBase = 2_050_000;
const digitBase = 2_100_000;
const latinBase = 2_200_000;
const otherBase = 2_300_000;

type Key = readonly [letters: number[], marks: number[], cases: number[]];

function weightOf(character: string) {
  if (/\s/.test(character)) return 2;
  const sign = before.indexOf(character);
  if (sign >= 0) return 2 + sign;
  const currency = currencies.indexOf(character);
  if (currency >= 0) return currencyBase + currency;
  if (character >= "0" && character <= "9")
    return digitBase + Number(character);
  const letter = latin.indexOf(character);
  if (letter >= 0) return latinBase + letter;
  const code = character.codePointAt(0)!;
  return (/[\p{L}\p{N}]/u.test(character) ? otherBase : signBase) + code;
}

/** What a name is compared by: its letters, then their marks, then their case. */
function keyOf(text: string, numeric: boolean): Key {
  const key: Key = [[], [], []];
  const [letters, accents, cases] = key;
  const add = (weight: number, variant: number) => {
    letters.push(weight);
    accents.push(0);
    cases.push(variant);
  };
  let digits = "";
  // A number counts by its value: how many digits it has, then each of them.
  const endNumber = () => {
    if (!digits) return;
    const value = digits.replace(/^0+(?=.)/, "");
    add(numberBase + value.length, 0);
    for (const digit of value) add(digitBase + Number(digit), 0);
    digits = "";
  };
  for (const character of text.normalize("NFD")) {
    const small = character.toLowerCase();
    // Ligatures follow lowercase letters; circled numbers follow plain ones
    // but precede superscripts. Their spelling alone loses that distinction.
    const compatibility = circled.includes(small)
      ? 1.5
      : ligatures.includes(small)
        ? 0.5
        : undefined;
    const as =
      written[small] ??
      (compatibility === undefined ? small : small.normalize("NFKD"));
    const variant =
      compatibility ??
      (compact.includes(small) ? 2 : character === small ? 0 : 1);
    for (const each of as) {
      // A small digit, as in m², isn't part of a number.
      if (
        numeric &&
        compatibility === undefined &&
        variant < 2 &&
        each >= "0" &&
        each <= "9"
      ) {
        digits += each;
        continue;
      }
      const mark = marks.indexOf(each) + 1;
      if (mark || /[\p{M}\p{C}]/u.test(each)) {
        endNumber();
        if (mark) accents.push(mark);
        continue;
      }
      endNumber();
      add(weightOf(each), variant);
    }
  }
  endNumber();
  return key;
}

function compareKeys(a: Key, b: Key) {
  for (const [level, left] of a.entries()) {
    const right = b[level]!;
    for (const [index, weight] of left.entries()) {
      const other = right[index];
      if (weight !== other)
        return other !== undefined && weight < other ? -1 : 1;
    }
    if (left.length < right.length) return -1;
  }
  return 0;
}

const maxKeys = 512;

class Collator {
  readonly compare: (a: string, b: string) => number;

  constructor(locale?: string, options?: Intl.CollatorOptions) {
    languageOf("collator", locale);
    chosen("collator", options, { numeric: oneOf(true, false) });
    // Sorting asks for each name's many times.
    const keys = new Map<string, Key>();
    const kept = (text: string) => {
      let key = keys.get(text);
      if (!key) {
        if (keys.size === maxKeys) keys.clear();
        keys.set(text, (key = keyOf(text, options?.numeric ?? false)));
      }
      return key;
    };
    this.compare = (a, b) => compareKeys(kept(String(a)), kept(String(b)));
  }
}

export const BoxIntl = {
  DateTimeFormat: Object.assign(
    // Called without `new` too.
    function (locale?: string, options?: Intl.DateTimeFormatOptions) {
      return new DateTimeFormat(locale, options);
    },
    { prototype: DateTimeFormat.prototype },
  ),
  NumberFormat,
  PluralRules,
  ListFormat,
  Collator,
};

const collators = new Map<string | undefined, Collator>();

function refuse(name: string) {
  return () => {
    throw new RangeError(`A box has no ${name}`);
  };
}

/**
 * Puts the languages on the engine's global, and in place of its own
 * `toLocale…` methods, which know no language.
 */
export function addLanguages() {
  const add = (to: object, methods: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(methods)) {
      Object.defineProperty(to, name, {
        value,
        writable: true,
        configurable: true,
      });
    }
  };
  add(globalThis, { Intl: BoxIntl });
  add(String.prototype, {
    localeCompare(
      this: string,
      other: string,
      locale?: string,
      options?: object,
    ) {
      if (options) return new Collator(locale, options).compare(this, other);
      let collator = collators.get(locale);
      if (!collator) {
        collators.set(locale, (collator = new Collator(locale)));
      }
      return collator.compare(this, other);
    },
  });
  add(Number.prototype, {
    toLocaleString(
      this: number,
      locale?: string,
      options?: Intl.NumberFormatOptions,
    ) {
      return new NumberFormat(locale, options).format(Number(this));
    },
  });
  for (const name of [
    "toLocaleString",
    "toLocaleDateString",
    "toLocaleTimeString",
  ]) {
    add(Date.prototype, { [name]: refuse(`Date.${name}`) });
  }
}
