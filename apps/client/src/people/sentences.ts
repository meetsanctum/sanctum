import type { Language } from "@meetsanctum/app-sdk";
import {
  calendarDaysBetween,
  type HomeClock,
} from "@meetsanctum/app-sdk/clock";
import type {
  AgentInfo,
  ClientInfo,
  PersonInfo,
} from "@meetsanctum/auth-protocol";
import { list } from "@meetsanctum/app-sdk/words";

import type { SignIn } from "./data";
import { peopleWords } from "./people-words";

// What Settings → People says. A shared tablet shows the same, so nothing
// here gives a username in the list or a time of day a device was used:
// names, avatars and whether someone signs in are the household's to see.

/** Names as people list them: "Alex", "Alex and Maya", "Alex, Maya and Sam". */
export function listed(language: Language, names: readonly string[]) {
  return list(language, names);
}

/** Settings' row: everyone up to three, then the first and how many more. */
export function peopleSummary(language: Language, names: readonly string[]) {
  if (names.length <= 3) return listed(language, names);
  return peopleWords[language].andMore(names[0]!, names.length - 1);
}

/** The name a sentence calls someone by after the first time: Maya for Maya Keller. */
export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

const clockIn = (clock: HomeClock, language: Language) =>
  clock.language === language ? clock : clock.inLanguage(language);

/** When something ends, as people say it: today at 21:40, tomorrow at 21:40. */
export function untilText(
  language: Language,
  clock: HomeClock,
  at: string,
  now = new Date(),
) {
  const words = peopleWords[language].until;
  const end = new Date(at);
  const days = calendarDaysBetween(
    now.getTime(),
    end.getTime(),
    clock.timeZone,
  );
  const time = clock.timeText(end);
  if (days === 0) return words.today(time);
  if (days === 1) return words.tomorrow(time);
  return words.on(clockIn(clock, language).dayText(end), time);
}

/** A person's row in the list. */
export function signInLine(
  language: Language,
  clock: HomeClock,
  signIn: SignIn,
  now?: Date,
) {
  const words = peopleWords[language];
  switch (signIn.state) {
    case "signs-in":
      return words.signsIn;
    case "invited":
      return words.inviteWorksUntil(
        untilText(language, clock, signIn.invite.endsAt, now),
      );
    case "invite-ended":
      return words.inviteEnded;
    case "none":
      return words.doesntSignIn;
  }
}

/** When a recovery code was made: "Made today", "Made on 3 November". */
export function madeText(
  language: Language,
  clock: HomeClock,
  at: string,
  now = new Date(),
) {
  const words = peopleWords[language].made;
  const made = new Date(at);
  const days = calendarDaysBetween(
    made.getTime(),
    now.getTime(),
    clock.timeZone,
  );
  if (days <= 0) return words.today;
  if (days === 1) return words.yesterday;
  return words.on(clockIn(clock, language).dayText(made));
}

/**
 * What signs out with a person's sign-in, for its alerts: "Maya's iPhone and
 * MacBook Air sign out now." and "This device signs out now." Nothing when
 * no device is signed in.
 */
export function signsOutText(
  language: Language,
  devices: readonly ClientInfo[],
) {
  const words = peopleWords[language];
  const others = devices.filter((client) => !client.current);
  const lines: string[] = [];
  if (others.length > 0) {
    lines.push(
      words.signOutNow(
        listed(
          language,
          others.map((client) => client.name),
        ),
        others.length,
      ),
    );
  }
  if (devices.some((client) => client.current)) {
    lines.push(words.thisDeviceSignsOut);
  }
  return lines.join(" ");
}

/**
 * The AI agents a person added, which go with them: "Maya's AI agent
 * Claude is removed." Nothing when they added none.
 */
export function agentsGoText(
  language: Language,
  agents: readonly AgentInfo[],
  person: PersonInfo,
) {
  const words = peopleWords[language];
  const names = agents
    .filter(({ addedBy }) => addedBy.kind === "person")
    .filter(({ addedBy }) => addedBy.id === person.id)
    .map(({ name }) => name);
  if (names.length === 0) return null;
  const whose = firstName(person.name);
  return names.length === 1
    ? words.agentRemoved(whose, names[0]!)
    : words.agentsRemoved(whose, listed(language, names));
}
