import type { SetWallDisplays, WallDisplays } from "@meetsanctum/auth-protocol";
import { useWords } from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import { LockOpen } from "lucide-react";
import { useEffect, useState } from "react";

import { coreJson, CoreError } from "./core-fetch";
import { coreBaseUrl } from "./core-url";
import { linkedDevicesWords } from "./linked-devices-words";

// Devices without the app: what shows Sanctum in a web browser, such as a
// wall display, over plain HTTP on the display port. What their page in
// Settings and the Without the app side of Add a shared device both use:
// changing whether they're allowed, which has the host restart the core
// with its ports open or closed and says so in place, and the addresses to
// enter on such a device.

// How long a change may take before it stops waiting and says it didn't
// happen.
const restartLimitMs = 60_000;
// How often it looks while it waits.
const restartPollMs = 1_500;

/** Whether such devices are allowed, and Sanctum connects as Home Assistant. */
export type Choice = { on: boolean; homeAssistant: boolean };
/** What went wrong, under the switch it belongs to. */
export type Problem = { text: string; homeAssistant: boolean };

export const noDevices: Choice = { on: false, homeAssistant: false };

type Words = (typeof linkedDevicesWords)["en"]["withoutApp"];

// What a change that didn't happen says, and under which switch: the
// devices' own when they were to be allowed or not, else Home Assistant's.
function failure(asked: Choice, wasOn: boolean, words: Words): Problem {
  return asked.on !== wasOn
    ? { text: asked.on ? words.notOn : words.notOff, homeAssistant: false }
    : {
        text: asked.homeAssistant
          ? words.homeAssistantNotOn
          : words.homeAssistantNotOff,
        homeAssistant: true,
      };
}

/**
 * Changes whether devices without the app are allowed, and Home Assistant
 * with them: what was asked shows at once, while the core restarts, which
 * is looked for through `onChanged` until it comes back with the change or
 * a minute has passed.
 */
export function useDevicesWithoutApp(
  displays: WallDisplays | null,
  onChanged: () => void,
) {
  const words = useWords(linkedDevicesWords).words.withoutApp;
  // What was asked for, until the core comes back with it.
  const [wanted, setWanted] = useState<Choice>();
  const [problem, setProblem] = useState<Problem>();
  const on = displays?.on ?? false;
  const homeAssistant = (displays?.homeAssistantPort ?? null) !== null;
  const restarting =
    wanted !== undefined &&
    (wanted.on !== on || wanted.homeAssistant !== homeAssistant);

  // The core goes away while it restarts: look again until it answers with
  // the change, or stop waiting.
  useEffect(() => {
    if (wanted === undefined) return;
    if (wanted.on === on && wanted.homeAssistant === homeAssistant) {
      setWanted(undefined);
      return;
    }
    const poll = setInterval(onChanged, restartPollMs);
    const limit = setTimeout(() => {
      setWanted(undefined);
      setProblem(failure(wanted, on, words));
    }, restartLimitMs);
    return () => {
      clearInterval(poll);
      clearTimeout(limit);
    };
  }, [wanted, on, homeAssistant, onChanged, words]);

  const change = async (next: Choice) => {
    setProblem(undefined);
    try {
      await coreJson("/api/displays", {
        method: "PUT",
        json: next satisfies SetWallDisplays,
      });
      setWanted(next);
    } catch (error) {
      const code = error instanceof CoreError ? error.code : undefined;
      setProblem(
        code === "port_taken"
          ? { text: words.portTaken, homeAssistant: false }
          : code === "home_assistant_port_taken"
            ? { text: words.homeAssistantPortTaken, homeAssistant: true }
            : failure(next, on, words),
      );
    }
  };

  return {
    /** What the switches show: what was asked, while it takes effect. */
    shown: restarting ? wanted : { on, homeAssistant },
    restarting,
    problem,
    change,
  };
}

/**
 * The addresses to enter on a device without the app, each by where it
 * goes: the one a web browser opens, and Home Assistant's while Sanctum
 * connects as Home Assistant. Typed by hand on the device, so selectable
 * text rather than a Copy button, which a page on plain HTTP can't offer.
 */
export function Addresses(props: { displays: WallDisplays }) {
  const { language, words } = useWords(linkedDevicesWords);
  const { port, homeAssistantPort } = props.displays;
  if (port === null) return null;
  return (
    <dl
      lang={language}
      className="m-0 flex flex-col gap-2.5 rounded-md bg-foreground/6 p-3"
    >
      <Address
        label={words.withoutApp.inBrowser}
        address={displayAddress(port)}
      />
      {homeAssistantPort !== null && (
        <Address
          label={words.withoutApp.asksForHomeAssistant}
          address={displayAddress(homeAssistantPort)}
        />
      )}
    </dl>
  );
}

function Address(props: { label: string; address: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[13px] text-muted-foreground">{props.label}</dt>
      <dd className="m-0 text-[15px] font-medium break-all tabular-nums select-text">
        {props.address}
      </dd>
    </div>
  );
}

/** That such devices connect without encryption, by an open lock. */
export function NotEncryptedNote(props: { className?: string }) {
  const { language, words } = useWords(linkedDevicesWords);
  return (
    <p
      lang={language}
      className={cn(
        "m-0 flex gap-2 text-[13px] leading-[18px] font-medium text-muted-foreground",
        props.className,
      )}
    >
      <LockOpen aria-hidden="true" className="mt-px size-4 shrink-0" />
      {words.withoutApp.notEncryptedNote}
    </p>
  );
}

// The address a device without the app enters: the host's, as this client
// reaches it, which the desktop app finds by its IPv4 address, since
// displays such as Shelly's can't resolve .local names.
export function displayAddress(port: number) {
  const { hostname } = new URL(coreBaseUrl());
  return `http://${hostname}:${port}`;
}
