import {
  controlPermission,
  isActionError,
  lightColours,
  middleWhite,
  permissionWords,
  replyTextMaxLength,
  type AssistantRequestCall,
  type RequestContext,
  type RequestReply,
} from "@meetsanctum/app-sdk";

import { match, normalized, type HomeNames, type Matched } from "./matching.js";
import {
  replies,
  type LightsState,
  type Replies,
  type Subject,
} from "./replies.js";
import { askModel, modelAvailability, needsModel } from "./model.js";
import { confirmsLights, lightProposal } from "./light-proposal.js";
import { readMoods, runMood } from "./moods.js";
import { languageSentences, type Look } from "./sentences.js";
import {
  agentsPage,
  callTool,
  type LightAnswer,
  type Overview,
} from "./tools.js";

// Answers a request: matches its words against the sentences with the
// home's names, then does what it asks through the tools every AI agent
// gets, so it can do only what the household lets AI agents do. Words
// outside the sentences, or a name the home doesn't have, go to the home's
// AI model, which acts through the same tools (./model.ts).

const lightControlTitle = permissionWords(
  "en",
  controlPermission("light"),
).title;

// One light in a command or restore result.
// `by` names the app that changed a light since, where one did.
type RestoreAnswer = Omit<LightAnswer, "name"> & { by?: string | null };

type Place =
  | { kind: "room" | "floor"; id: string }
  | { kind: "home" }
  | { kind: "lights"; lights: { device: string; capability: string }[] };

const lightsOf = (device: Overview["devices"][number]) =>
  device.capabilities.filter((capability) => capability.kind === "light");

function namesOf(overview: Overview): HomeNames {
  return {
    room: overview.rooms.map((room) => room.name),
    floor: overview.floors.map((floor) => floor.name),
    light: overview.devices
      .filter((device) => lightsOf(device).length > 0)
      .map((device) => device.name),
    // No mood is a name the Assistant knows.
    mood: [],
  };
}

type Target = { place: Place; subject: Subject } | { reply: string };

// No names at all, for what needs none: one object, so its expressions are
// made once.
const none: HomeNames = { room: [], floor: [], light: [], mood: [] };

function targetOf(
  matched: Matched,
  where: Exclude<
    Matched["intent"],
    { do: "restore" | "timer" | "mood" }
  >["where"],
  overview: Overview,
  request: AssistantRequestCall,
  words: Replies,
): Target | null {
  if (where === "home") {
    return { place: { kind: "home" }, subject: { kind: "home" } };
  }
  if (where === "here") {
    if (request.from.kind === "client") return { reply: words.whichRoom };
    if (!request.room) return { reply: words.notInARoom };
    return {
      place: { kind: "room", id: request.room.id },
      subject: { kind: "room", name: request.room.name },
    };
  }
  const name = matched.names[where];
  if (name === undefined) return null;
  const said = normalized(name);
  if (where === "room" || where === "floor") {
    const places = (where === "room" ? overview.rooms : overview.floors).filter(
      (place) => normalized(place.name) === said,
    );
    if (places.length > 1) return { reply: words.whichNamed(where, name) };
    const [found] = places;
    if (!found) return null;
    return {
      place: { kind: where, id: found.id },
      subject: { kind: where, name: found.name },
    };
  }
  if (where === "light") {
    let devices = overview.devices.filter(
      (device) =>
        normalized(device.name) === said && lightsOf(device).length > 0,
    );
    const room = request.room;
    if (devices.length > 1 && room) {
      const nearby = devices.filter((device) => device.roomId === room.id);
      if (nearby.length === 1) devices = nearby;
    }
    if (devices.length > 1) return { reply: words.whichNamed(where, name) };
    const [device] = devices;
    if (!device) return null;
    const lights = lightsOf(device).map((capability) => ({
      device: device.id,
      capability: capability.id,
    }));
    return {
      place: { kind: "lights", lights },
      subject: { kind: "light", name: device.name },
    };
  }
  return null;
}

const done = (light: RestoreAnswer) =>
  light.result === "sent" || light.result === "confirmed";
const already = (light: LightAnswer) =>
  light.result === "skipped" && light.why === "already";
const offline = (light: LightAnswer) => light.result === "offline";
const off = (light: LightAnswer) =>
  light.result === "skipped" && light.why === "off";
// A light the room's rule keeps off when the room comes on, as its Lights
// tile does: the household's choice, so what was asked, not one that missed.
const keptOff = (light: LightAnswer) =>
  light.result === "skipped" && light.why === "kept_off";

// A light that takes none of what was asked: one a colour can't show, or a
// lit one that only dims, which is as white as it gets.
const unsupported = (light: LightAnswer) =>
  light.result === "skipped" && light.why === "unsupported";

// Warm and cool whites, 2,700 K and 6,500 K in mireds; the core keeps each
// light within its own range.
const warmWhite = 370;
const coolWhite = 154;
// Any white does for lights without whites of their own: those with colour
// lose their saturation, and those that only dim come on.
const neutralWhite = 250;

type Range = { min: number; max: number };

function whiteRangeOf(features: unknown): Range | null {
  if (typeof features !== "object" || features === null) return null;
  const range = (features as { colorTemperature?: unknown }).colorTemperature;
  if (typeof range !== "object" || range === null) return null;
  const { min, max } = range as Partial<Range>;
  return typeof min === "number" && typeof max === "number"
    ? { min, max }
    : null;
}

// The lights of a place, by their capabilities in the overview.
function lightsIn(place: Place, overview: Overview) {
  let inPlace: (
    device: Overview["devices"][number],
    capability: string,
  ) => boolean;
  if (place.kind === "home") inPlace = () => true;
  else if (place.kind === "lights") {
    const chosen = new Set(
      place.lights.map(({ device, capability }) => `${device}/${capability}`),
    );
    inPlace = (device, capability) => chosen.has(`${device.id}/${capability}`);
  } else {
    const rooms = new Set(
      place.kind === "room"
        ? [place.id]
        : overview.rooms
            .filter((room) => room.floorId === place.id)
            .map((room) => room.id),
    );
    inPlace = (device) => device.roomId !== null && rooms.has(device.roomId);
  }
  return overview.devices.flatMap((device) =>
    lightsOf(device)
      .filter((capability) => inPlace(device, capability.id))
      .map(({ features }) => ({ features, availability: device.availability })),
  );
}

// What the lights tool sets for a look. The white a picker starts on is
// the middle of the whites across its reachable lights' ranges. When all
// are offline, use all their ranges, as the room's Lights tile does.
function lookSet(look: Look, place: Place, overview: Overview) {
  if ("colour" in look) {
    const { hue } = lightColours.find(({ name }) => name === look.colour)!;
    return { hue, saturation: 100 };
  }
  if (look.white === "warm") return { colorTemperature: warmWhite };
  if (look.white === "cool") return { colorTemperature: coolWhite };
  const lights = lightsIn(place, overview);
  const reachable = lights.filter(
    ({ availability }) => availability !== "offline",
  );
  const ranges = (reachable.length > 0 ? reachable : lights).flatMap(
    (light) => {
      const range = whiteRangeOf(light.features);
      return range ? [range] : [];
    },
  );
  const colorTemperature =
    ranges.length > 0
      ? middleWhite({
          min: Math.min(...ranges.map(({ min }) => min)),
          max: Math.max(...ranges.map(({ max }) => max)),
        })
      : neutralWhite;
  return { colorTemperature, ...(look.bright ? { brightness: 100 } : {}) };
}

// What the lights tool did, in a reply.
function lightsReply(
  answered: LightAnswer[],
  subject: Subject,
  state: LightsState,
  words: Replies,
  reserved = 0,
): RequestReply {
  if (answered.length === 0) return { text: words.noLights(subject) };
  // A colour leaves the lights that can't show one as they are, as the
  // room's Lights tile does: they are named, but nothing failed.
  if (state.is === "look" && "colour" in state.look) {
    const cannot = answered.filter(unsupported);
    if (cannot.length === answered.length) {
      return { text: words.noColour(subject) };
    }
    if (cannot.length > 0) {
      const warning = words.cannotShowColour(cannot.map((light) => light.name));
      const reply = lightsReply(
        answered.filter((light) => !unsupported(light)),
        subject,
        state,
        words,
        warning.minimumLength,
      );
      return { ...reply, text: warning.appendTo(reply.text) };
    }
  }
  // A white leaves only lights that are as white as they get.
  const lights =
    state.is === "look"
      ? answered.filter((light) => !unsupported(light))
      : answered;
  if (lights.length === 0) {
    const plainWhite =
      state.is === "look" &&
      "white" in state.look &&
      state.look.white === "picker" &&
      !state.look.bright;
    return {
      text: plainWhite ? words.already(subject, state) : words.nothingChanged,
    };
  }
  if (lights.every(offline)) {
    return { text: words.notAnswering(subject), problem: true };
  }
  if (lights.every(already)) {
    return { text: words.already(subject, state) };
  }
  if (lights.every(off)) {
    return { text: words.allOff(subject) };
  }
  const changed = lights.some(done);
  const followsRoomRules = subject.kind === "home" && lights.some(keptOff);
  const changedText = () =>
    followsRoomRules
      ? words.roomRules(state, false)
      : words.changed(subject, state);
  // Lights left off, or kept off by their room's rule, were what was asked.
  const missed = lights.filter(
    (light) =>
      !done(light) && !already(light) && !off(light) && !keptOff(light),
  );
  if (missed.length === 0) {
    if (changed) return { text: changedText(), confirmation: true };
    // Already as asked, where their rooms' rules let them be.
    const isAlready =
      lights.some(already) &&
      lights.every((light) => already(light) || keptOff(light));
    if (!isAlready) return { text: words.nothingChanged };
    return {
      text: followsRoomRules
        ? words.roomRules(state, true)
        : words.already(subject, state),
    };
  }
  return {
    text: words.missedLights(
      changed ? changedText() : words.nothingChanged,
      missed.map((light) => light.name),
      missed.every(offline),
      reserved,
    ),
    problem: true,
  };
}

/** What a command did, or null for a name the home doesn't have. */
async function changeLights(
  ctx: RequestContext,
  matched: Matched,
  overview: Overview,
  request: AssistantRequestCall,
  words: Replies,
): Promise<RequestReply | null> {
  const { intent } = matched;
  if (
    intent.do === "restore" ||
    intent.do === "timer" ||
    intent.do === "mood"
  ) {
    throw new Error("Not a change of lights");
  }
  const target = targetOf(matched, intent.where, overview, request, words);
  if (!target) return null;
  if ("reply" in target) return { text: target.reply };

  let input: Record<string, unknown>;
  let state: LightsState;
  if (intent.do === "set") {
    const percent = matched.choices.percent;
    if (percent === undefined) {
      return { text: languageSentences[request.language].notUnderstood };
    }
    input = { place: target.place, set: { brightness: percent } };
    state = { is: "at", percent };
  } else if (intent.do === "look") {
    const look = matched.choices.look;
    if (look === undefined) {
      return { text: languageSentences[request.language].notUnderstood };
    }
    input = {
      place: target.place,
      set: lookSet(look, target.place, overview),
    };
    state = { is: "look", look };
  } else {
    const to =
      intent.do === "switch"
        ? matched.choices.switch
        : (intent.to ?? matched.choices.step);
    if (to === undefined) {
      return { text: languageSentences[request.language].notUnderstood };
    }
    input = { place: target.place, to };
    state = { is: to };
  }
  const answer = await callTool(ctx, "lights", input);
  if (!answer.ok) return { text: words.refused(answer.refusal), problem: true };
  const { lights } = answer.value as { lights: LightAnswer[] };
  return lightsReply(lights, target.subject, state, words);
}

async function putBack(
  ctx: RequestContext,
  words: Replies,
): Promise<RequestReply> {
  const answer = await callTool(ctx, "restore", {});
  if (!answer.ok) return { text: words.refused(answer.refusal), problem: true };
  const { changed } = answer.value as { changed: RestoreAnswer[] };
  if (changed.length === 0) return { text: words.cannotPutBack, problem: true };
  const missed = changed.filter((light) => !done(light));
  if (missed.length === 0) return { text: words.putBack, confirmation: true };
  const restored = missed.length < changed.length;
  if (!restored && missed.every(({ result }) => result === "changed")) {
    const apps = new Set(missed.map(({ by }) => by ?? null));
    const [by] = apps.size === 1 ? [...apps] : [null];
    const text = words.changedSince(by ?? null, missed.length);
    return {
      text:
        text.length <= replyTextMaxLength
          ? text
          : words.changedSince(null, missed.length),
      problem: true,
    };
  }
  const issues = new Set(
    missed.map(({ result, why }) => {
      if (why === "limited") return "limited";
      if (
        result === "changed" ||
        result === "offline" ||
        result === "uncertain"
      ) {
        return result;
      }
      return "failed";
    }),
  );
  return {
    text: [
      restored ? words.somePutBack : words.nothingPutBack,
      ...Array.from(issues, (issue) => words.restoreIssues[issue]),
    ].join(" "),
    problem: true,
  };
}

/**
 * What the Assistant answers a request, in the request's language; null
 * when the request ended before there was an answer.
 */
export async function answerRequest(
  ctx: RequestContext,
  request: AssistantRequestCall,
): Promise<RequestReply | null> {
  const language = languageSentences[request.language];
  const words = replies[request.language];
  try {
    // Undo and timer requests don't need the home's names. Lighting phrases
    // can name a device even when they also match a room or whole-home phrase.
    const unnamed = match(request.text, language, none);
    if (unnamed?.intent.do === "timer") return { text: words.noTimers };
    if (unnamed?.intent.do === "restore") return await putBack(ctx, words);

    const read = await callTool(ctx, "home_overview", {});
    if (!read.ok) return { text: words.refused(read.refusal), problem: true };
    const overview = read.value as Overview;
    if (confirmsLights(request)) {
      const previous = request.earlier.at(-1);
      const confirmed =
        previous?.modelUsed &&
        previous.lightProposal &&
        lightProposal(
          previous.lightProposal,
          previous.asked,
          request.room,
          overview,
          request.language,
        );
      if (!confirmed || confirmed.reply !== previous?.reply) {
        return { text: words.nothingChanged };
      }
      const model = await modelAvailability(ctx);
      if (model === "off") return { text: words.modelOff, problem: true };
      if (model === "unselected") return needsModel(request, words);
      return await askModel(ctx, request, overview, words, {
        asked: previous.asked,
        input: confirmed.input,
      });
    }
    const names = namesOf(overview);
    const matched = match(request.text, language, names);
    if (matched) {
      const changed = await changeLights(
        ctx,
        matched,
        overview,
        request,
        words,
      );
      if (changed) return changed;
      // A name the home doesn't have, such as a room said another way.
      const model = await modelAvailability(ctx);
      if (model === "off") return { text: words.modelOff, problem: true };
      if (model === "ready") {
        return await askModel(ctx, request, overview, words);
      }
      return { text: language.notUnderstood };
    }

    // A mood's name only after nothing else matched: its list is a read of
    // its own, which lights don't wait for.
    const lookedUp = await readMoods(ctx);
    if (!lookedUp.ok) {
      return { text: words.refused(lookedUp.refusal), problem: true };
    }
    const { moods } = lookedUp;
    const named = match(request.text, language, {
      ...names,
      mood: moods.map((mood) => mood.name),
    });
    if (named?.intent.do === "mood") {
      return await runMood(ctx, named, moods, overview, request, words);
    }
    const model = await modelAvailability(ctx);
    if (model === "off") return { text: words.modelOff, problem: true };
    if (model === "ready") {
      return await askModel(ctx, request, overview, words);
    }
    const lightsHidden = overview.notAllowed.some(
      ({ title, where }) => title === lightControlTitle && where === agentsPage,
    );
    return lightsHidden
      ? { text: words.notAllowed }
      : needsModel(request, words);
  } catch (error) {
    // The core refused a call: what can be used is off in Settings.
    if (isActionError(error) && error.code === "forbidden") {
      return { text: words.notAllowed, problem: true };
    }
    throw error;
  }
}
