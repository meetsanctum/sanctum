import type { AssistantRequestCall, LightsPlace } from "@meetsanctum/app-sdk";
import { z } from "zod";

import { normalized } from "./matching.js";
import type { Overview } from "./tools.js";

const id = z.string().min(1).max(128);
const place = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("home") }),
  z.strictObject({ kind: z.literal("room"), id }),
  z.strictObject({ kind: z.literal("floor"), id }),
  z.strictObject({
    kind: z.literal("lights"),
    lights: z
      .array(z.strictObject({ device: id, capability: id }))
      .min(1)
      .max(8),
  }),
]) satisfies z.ZodType<LightsPlace>;

const brightness = z.number().int().min(1).max(100);
const command = z.union([
  z.strictObject({ place, to: z.enum(["on", "off", "brighter", "dimmer"]) }),
  z.strictObject({
    place,
    set: z.union([
      z.strictObject({ brightness }),
      z.strictObject({
        brightness: brightness.optional(),
        colorTemperature: z.number().int().min(50).max(1000),
      }),
      z.strictObject({
        brightness: brightness.optional(),
        hue: z.number().min(0).max(360),
        saturation: z.number().min(0).max(100),
      }),
    ]),
  }),
]);

export const here =
  /(?<!\p{L})(?:here|in this room|hier|in diesem raum)(?!\p{L})/iu;
const wholeHome =
  /(?<!\p{L})(?:everywhere|(?:whole|entire) (?:home|house)|all (?:the )?lights (?:in|throughout) the (?:home|house)|überall|im ganzen haus|das ganze haus|im gesamten haus)(?!\p{L})/iu;

const label = (name: string) => `“${name.replace(/[\p{Cc}\p{Cf}“”]/gu, " ")}”`;
const sameName = (first: string, second: string) =>
  label(first).toLocaleLowerCase() === label(second).toLocaleLowerCase();

export function lightProposal(
  input: unknown,
  text: string,
  room: AssistantRequestCall["room"],
  overview: Overview,
  language: AssistantRequestCall["language"],
) {
  const parsed = command.safeParse(input);
  if (!parsed.success) return null;
  const proposed = parsed.data;
  const target = proposed.place;
  const de = language === "de";
  const devices =
    target.kind === "lights"
      ? target.lights.map(({ device, capability }) =>
          overview.devices.find(
            (item) =>
              item.id === device &&
              item.capabilities.some(
                (part) => part.id === capability && part.kind === "light",
              ),
          ),
        )
      : [];
  if (devices.some((device) => !device)) return null;
  const asked = ` ${normalized(text)} `;
  const rooms = new Set(
    overview.rooms
      .filter(({ name }) => asked.includes(` ${normalized(name)} `))
      .map(({ id }) => id),
  );
  if (here.test(text)) {
    if (!room) return null;
    rooms.clear();
    rooms.add(room.id);
  }
  if (rooms.size > 0 && (here.test(text) || !wholeHome.test(text))) {
    const inScope =
      target.kind === "room"
        ? rooms.has(target.id)
        : target.kind === "lights" &&
          devices.every((device) => device?.roomId && rooms.has(device.roomId));
    if (!inScope) return null;
  }
  let where: string;
  if (target.kind === "home") {
    if (!wholeHome.test(text)) return null;
    where = de ? "alle Lichter im Haus" : "all lights in the home";
  } else if (target.kind === "lights") {
    const names: string[] = [];
    for (const device of new Set(devices)) {
      if (!device) return null;
      const duplicates = overview.devices.filter((item) =>
        sameName(item.name, device.name),
      );
      const name = label(device.name);
      if (duplicates.length === 1) {
        names.push(name);
        continue;
      }
      const room = overview.rooms.find(({ id }) => id === device.roomId);
      if (
        !room ||
        duplicates.filter((item) => item.roomId === room.id).length > 1 ||
        overview.rooms.filter((item) => sameName(item.name, room.name)).length >
          1
      )
        return null;
      names.push(`${name} in ${label(room.name)}`);
    }
    where = names.join(", ");
  } else {
    const places = target.kind === "room" ? overview.rooms : overview.floors;
    const named = places.find(({ id }) => id === target.id);
    if (!named) return null;
    if (places.filter((item) => sameName(item.name, named.name)).length > 1)
      return null;
    where = de
      ? `die Lichter in ${label(named.name)}`
      : `the lights in ${label(named.name)}`;
  }

  const change =
    "to" in proposed
      ? (de
          ? {
              on: "einschalten",
              off: "ausschalten",
              brighter: "heller stellen",
              dimmer: "dimmen",
            }
          : {
              on: "turn on",
              off: "turn off",
              brighter: "brighten",
              dimmer: "dim",
            })[proposed.to]
      : changeTo(proposed.set, de);
  const reply = de
    ? `Soll ich ${where} ${change}? Sag oder schreib „Bestätigen“.`
    : `Should I ${change} ${where}? Say or type “Confirm”.`;
  return { input: proposed, reply };
}

function changeTo(
  set: Extract<z.infer<typeof command>, { set: unknown }>["set"],
  de: boolean,
): string {
  const details = [
    ...(set.brightness === undefined ? [] : [`${set.brightness}%`]),
    ...("colorTemperature" in set
      ? [`${Math.round(1_000_000 / set.colorTemperature)} K`]
      : "hue" in set
        ? [
            de
              ? `Farbton ${set.hue}°, Sättigung ${set.saturation}%`
              : `hue ${set.hue}°, saturation ${set.saturation}%`,
          ]
        : []),
  ].join(", ");
  return de ? `auf ${details} stellen` : `apply these settings (${details}) to`;
}

export function confirmsLights(request: AssistantRequestCall): boolean {
  const text = request.text.trim().replace(/[.!?]+$/u, "");
  return request.language === "de"
    ? /^bestätigen$/iu.test(text)
    : /^confirm$/iu.test(text);
}
