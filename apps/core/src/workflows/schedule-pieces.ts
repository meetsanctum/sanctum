import {
  choice,
  daysOfWeek,
  fieldTitle,
  sunOffset,
  timeOfDay,
  type SunEvent,
  type WorkflowRefinementCode,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

const days = daysOfWeek.meta(fieldTitle({ en: "Days", de: "Tage" }));

export const timeTrigger = {
  title: { en: "At a time of day", de: "Zu einer Uhrzeit" },
  config: z.strictObject({
    time: timeOfDay.meta(fieldTitle({ en: "Time", de: "Uhrzeit" })),
    days,
  }),
  group: "Time",
  words: {
    sentence: { en: "At {time} {days}", de: "Um {time} {days}" },
    card: { name: "{time}", specifics: "{days}" },
    icon: "clock",
  },
} as const;

export const sunTrigger = {
  title: {
    en: "At sunrise or sunset",
    de: "Bei Sonnenaufgang oder Sonnenuntergang",
  },
  config: z.strictObject({
    event: choice({
      sunrise: { en: "sunrise", de: "Sonnenaufgang" },
      sunset: { en: "sunset", de: "Sonnenuntergang" },
    }).meta(
      fieldTitle({ en: "Event", de: "Ereignis" }),
    ) satisfies z.ZodType<SunEvent>,
    offsetMinutes: sunOffset.meta(
      fieldTitle({ en: "Offset", de: "Zeitversatz" }),
    ),
  }),
  group: "Sunrise and sunset",
  words: {
    sentence: {
      en: "At {event}, {offsetMinutes}",
      de: "Bei {event}, {offsetMinutes}",
    },
    card: { name: "{event}", specifics: "{offsetMinutes}" },
    icon: "sunset",
    presets: [
      {
        title: { en: "At sunrise", de: "Bei Sonnenaufgang" },
        sentence: {
          en: "At sunrise, {offsetMinutes}",
          de: "Bei Sonnenaufgang, {offsetMinutes}",
        },
        icon: "sunrise",
        config: { event: "sunrise" },
      },
      {
        title: { en: "At sunset", de: "Bei Sonnenuntergang" },
        sentence: {
          en: "At sunset, {offsetMinutes}",
          de: "Bei Sonnenuntergang, {offsetMinutes}",
        },
        icon: "sunset",
        config: { event: "sunset" },
      },
    ],
  },
} as const;

export const timeCondition = {
  title: { en: "The time is between", de: "Die Uhrzeit liegt zwischen" },
  config: z
    .strictObject({
      after: timeOfDay.meta(fieldTitle({ en: "After", de: "Nach" })),
      before: timeOfDay.meta(fieldTitle({ en: "Before", de: "Vor" })),
      days,
    })
    .refine((span) => span.after !== span.before, {
      message: "the times must differ",
      params: {
        code: "times_must_differ" satisfies WorkflowRefinementCode,
      },
    }),
  words: {
    sentence: {
      en: "Between {after} and {before} {days}",
      de: "Zwischen {after} und {before} {days}",
    },
    icon: "clock",
  },
} as const;
