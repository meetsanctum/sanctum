import type { Language } from "@meetsanctum/app-sdk/languages";
import { number } from "@meetsanctum/app-sdk/words";

/** A percentage with fractional levels and the locale's percent sign. */
export function percent(language: Language, value: number) {
  return number(language, value, {
    style: "unit",
    unit: "percent",
    maximumSignificantDigits: 21,
  });
}
