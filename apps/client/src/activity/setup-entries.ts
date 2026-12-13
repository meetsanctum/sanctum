import type { ActivityInfo } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type { Language } from "@meetsanctum/app-sdk/languages";

import { byWords, whoWords } from "./actors";
import type { Words } from "./entries";
import { setupEntryWords } from "./setup-words";

// How the activity log's entries of what the household sets up read:
// places, dashboards and automations, people, their sign-ins and invites,
// shared devices joining, apps added, removed and run, and the home.

// The things people set up, by what they are, and what was done to them.
const things = ["room", "floor", "zone", "workflow", "dashboard"] as const;
const changes = ["add", "update", "remove"] as const;

const isOneOf = <T extends string>(
  values: readonly T[],
  value: string | undefined,
): value is T => values.includes(value as T);

export function setupEntry(
  language: Language,
  clock: HomeClock,
  entry: ActivityInfo,
): Words | null {
  const words = setupEntryWords[language];
  const by = byWords(language, clock, entry);
  const name = entry.subject?.name ?? undefined;
  const [noun, verb] = entry.action.split(".");
  const ok = entry.outcome === "ok";
  const said = (title: string) => ({ title, detail: by, problem: !ok });
  // An app by the name the entry kept, for an app that's gone since.
  const kept = entry.detail?.name;
  const app = entry.app?.name ?? (typeof kept === "string" ? kept : undefined);
  if (isOneOf(changes, verb)) {
    if (isOneOf(things, noun)) return said(words[noun][verb](name));
    if (noun === "person") return said(words.person[verb](name));
  }
  switch (entry.action) {
    case "dashboard.order":
      return said(words.rearranged(name));
    case "settings.update":
      return said(ok ? words.appSettings : words.appSettingsFailed);
    case "app.delete":
      return {
        title: ok ? words.deletedData(app) : words.couldntDeleteData(app),
        // Sanctum, once its 30 days were over, or whoever asked.
        detail: whoWords(language, entry.who),
        problem: !ok,
      };
    // The app is what was added or removed, so only who did it follows.
    case "app.add":
      return {
        title: ok ? words.addedApp(app) : words.couldntAddApp(app),
        detail: whoWords(language, entry.who),
        problem: !ok,
      };
    case "app.remove":
      return {
        title: ok ? words.removedApp(app) : words.couldntRemoveApp(app),
        detail: whoWords(language, entry.who),
        problem: !ok,
      };
    case "turn-off":
      return said(ok ? words.app.turnedOff : words.app.couldntTurnOff);
    case "turn-on":
      return said(ok ? words.app.turnedOn : words.app.couldntTurnOn);
    case "restart":
      return said(ok ? words.app.restarted : words.app.couldntRestart);
    case "go-back":
      return said(ok ? words.app.wentBack : words.app.couldntGoBack);
    case "allow-update":
      return said(ok ? words.app.allowed : words.app.couldntAllow);
    case "home.update":
      return said(words.homeDetails);
    case "home.language":
      return said(
        words.homeLanguage[entry.detail?.language === "de" ? "de" : "en"],
      );
    case "home.suggestLocation":
      return said(words.lookedUpHome);
    case "outside.choose":
      return said(words.outside.chose);
    case "outside.keepWeather":
      return said(words.outside.keptWeather);
    case "outside.forgetWeather":
      return said(words.outside.forgotWeather);
    case "login.set":
      return said(words.setSignIn(name));
    case "login.remove":
      return said(words.removedSignIn(name));
    case "password.change":
      return said(words.changedPassword(name));
    case "password.choose":
      return said(words.choseNewPassword);
    case "invite.create":
      return said(
        entry.reason === "recovery"
          ? words.madeRecoveryCode
          : entry.reason === "reset"
            ? words.madeResetCode(name)
            : words.invited(name),
      );
    case "invite.cancel":
      return said(words.cancelledInvite(name));
    case "invite.redeem":
      if (ok) {
        return said(
          entry.reason === "recovery"
            ? words.choseWithRecoveryCode
            : entry.reason === "reset"
              ? words.choseWithCode
              : words.joinedWithInvite,
        );
      }
      // A right code from a device that wasn't connected directly, one
      // tried too often, or a check that didn't go through.
      return {
        title:
          entry.reason === "channel_mismatch"
            ? words.inviteNotDirect
            : entry.reason === "too_many_attempts"
              ? words.inviteTriedTooOften(name)
              : words.inviteDidntCheck,
        detail: by,
        problem: true,
      };
    case "sign-in":
      return ok
        ? said(words.signedIn)
        : { title: words.signInDidntWork, detail: by, problem: true };
    case "host.claim":
      return said(words.setUp);
    case "pair.request":
      return said(words.pairAsked);
    case "pair.approve":
      return said(words.pairApproved);
    case "pair.check":
      // The core couldn't check a shared device that asked to join, so it
      // can't join with that code.
      return {
        title:
          entry.reason === "channel_mismatch"
            ? words.pairNotDirect
            : words.pairCouldntCheck,
        detail: by,
        problem: true,
      };
    case "client.pair":
      return said(words.paired(name));
    case "client.rename": {
      const renamedTo = entry.detail?.name;
      if (entry.detail?.kind === "agent" && typeof renamedTo === "string") {
        return said(words.renamedAgent(renamedTo));
      }
      return said(words.renamedDevice(name));
    }
    case "client.revoke":
      return said(
        entry.detail?.kind === "agent"
          ? words.removedAgent(name)
          : words.signedOut(name),
      );
    case "pairing.open":
      return said(words.letDevicesJoin);
    case "pairing.close":
      return said(words.stoppedDevicesJoining);
    case "displays.on":
      return said(ok ? words.allowedWithoutApp : words.couldntAllowWithoutApp);
    case "displays.off":
      return said(
        ok
          ? words.stoppedAllowingWithoutApp
          : words.couldntStopAllowingWithoutApp,
      );
    case "displays.home-assistant.on":
      return said(
        ok ? words.turnedOnHomeAssistant : words.couldntTurnOnHomeAssistant,
      );
    case "displays.home-assistant.off":
      return said(
        ok ? words.turnedOffHomeAssistant : words.couldntTurnOffHomeAssistant,
      );
  }
  return null;
}
