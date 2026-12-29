import { box } from "./box-host.js";

// Date formatting uses the box program's locale and time-zone data rather
// than carrying that data in every app's bundle.
class BoxDateTimeFormat {
  private readonly options: Intl.ResolvedDateTimeFormatOptions &
    Intl.DateTimeFormatOptions;

  constructor(
    locales?: string | string[],
    options: Intl.DateTimeFormatOptions = {},
  ) {
    this.options = box.dateTimeOptions(locales, options) as typeof this.options;
  }

  resolvedOptions() {
    return { ...this.options };
  }

  readonly format = (at: Date | number = Date.now()) =>
    box.formatDateTime(this.options.locale, this.options, Number(at)).text;

  formatToParts(at: Date | number = Date.now()) {
    return box.formatDateTime(this.options.locale, this.options, Number(at))
      .parts;
  }
}

// Intl.DateTimeFormat accepts both a call and construction with `new`.
export function dateTimeFormat(
  locales?: string | string[],
  options?: Intl.DateTimeFormatOptions,
) {
  return new BoxDateTimeFormat(locales, options);
}
