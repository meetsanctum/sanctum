import type {
  ClientInfo,
  SetWallDisplays,
  WallDisplays,
} from "@meetsanctum/auth-protocol";
import { Button, Switch, useWords } from "@meetsanctum/ui-sdk";
import { useEffect, useId, useState } from "react";

import { Section } from "./components";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { coreJson, CoreError } from "./core-fetch";
import { coreBaseUrl } from "./core-url";
import { linkedDevicesWords } from "./linked-devices-words";

// Settings → Linked Devices' Wall Displays card: whether displays that only
// have a web view may connect, over plain HTTP on the display port, and the
// address to type on one; and, while they may, Home Assistant compatibility,
// a second address for displays that connect only to Home Assistant.
// Changing either has the host restart the core with its ports open or
// closed, which takes a few seconds and says so in place; turning displays
// off while some are paired asks first, naming them, since they stop out of
// sight.

const hint = "text-[13px] leading-[18px] font-medium text-muted-foreground";
const alert = "text-[13px] leading-[18px] font-medium text-destructive";

// How long a change may take before the card stops waiting and says it
// didn't happen.
const restartLimitMs = 60_000;
// How often it looks while it waits.
const restartPollMs = 1_500;

type Choice = { on: boolean; homeAssistant: boolean };
// What went wrong, under the switch it belongs to.
type Problem = { text: string; homeAssistant: boolean };

const same = (a: Choice, b: Choice) =>
  a.on === b.on && a.homeAssistant === b.homeAssistant;

type Words = (typeof linkedDevicesWords)["en"]["wallDisplays"];

// What a change that didn't happen says, and under which switch: displays'
// own when they were to go on or off, else compatibility's.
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

export function WallDisplaysSection(props: {
  // Whether displays may connect now; null until known.
  displays: WallDisplays | null;
  // The displays paired, and this device.
  paired: readonly ClientInfo[];
  current: ClientInfo | undefined;
  // Reads the state again.
  onChanged: () => void;
}) {
  const { displays, paired, current, onChanged } = props;
  const { language, words: all } = useWords(linkedDevicesWords);
  const words = all.wallDisplays;
  // What was asked for, until the core comes back with it.
  const [wanted, setWanted] = useState<Choice>();
  const [problem, setProblem] = useState<Problem>();
  const [confirming, setConfirming] = useState(false);
  const id = useId();
  const on = displays?.on ?? false;
  const homeAssistant = (displays?.homeAssistantPort ?? null) !== null;
  const now: Choice = { on, homeAssistant };
  const restarting = wanted !== undefined && !same(wanted, now);
  const shown = restarting ? wanted : now;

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

  if (!displays) return null;

  const change = async (next: Choice) => {
    setConfirming(false);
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

  const names = new Intl.ListFormat(language, { type: "conjunction" }).format(
    paired.map(({ name }) => name),
  );
  const onDisplay = current?.transport === "display";
  const off: Choice = { on: false, homeAssistant: false };

  return (
    <Section
      id="settings-wall-displays"
      title={words.title}
      titleLang={language}
    >
      <div lang={language} className="flex flex-col gap-5">
        <Toggle
          id={`${id}-connect`}
          label={words.connect}
          about={words.connectAbout}
          checked={shown.on}
          disabled={restarting}
          problem={problem?.homeAssistant === false ? problem.text : undefined}
          onChange={(next) => {
            if (next) void change({ on: true, homeAssistant: false });
            else if (paired.length === 0) void change(off);
            else setConfirming(true);
          }}
        />
        {on && !restarting && displays.port !== null && (
          <Address port={displays.port} about={words.fixedAddress} />
        )}
        {shown.on && (
          <Toggle
            id={`${id}-home-assistant`}
            label={words.homeAssistant}
            about={words.homeAssistantAbout}
            checked={shown.homeAssistant}
            disabled={restarting}
            problem={problem?.homeAssistant ? problem.text : undefined}
            onChange={(next) => void change({ on: true, homeAssistant: next })}
          />
        )}
        {homeAssistant &&
          !restarting &&
          displays.homeAssistantPort !== null && (
            <Address
              port={displays.homeAssistantPort}
              about={words.homeAssistantAddress}
            />
          )}
        <span role="status" className={`${hint} empty:hidden`}>
          {restarting ? words.restarting : ""}
        </span>
      </div>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent lang={language}>
          <DialogHeader>
            <DialogTitle>{words.turnOffTitle}</DialogTitle>
            <DialogDescription>
              {words.turnOffAbout(names, paired.length)}
              {onDisplay && ` ${words.thisDisplayToo}`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              {all.cancel}
            </Button>
            <Button onClick={() => void change(off)}>{words.turnOff}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

// A switch with its label, what it does under it, and what went wrong.
function Toggle(props: {
  id: string;
  label: string;
  about: string;
  checked: boolean;
  disabled: boolean;
  problem: string | undefined;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={props.id} className="text-sm font-medium">
          {props.label}
        </label>
        <Switch
          id={props.id}
          aria-describedby={`${props.id}-about`}
          checked={props.checked}
          disabled={props.disabled}
          onCheckedChange={props.onChange}
        />
      </div>
      <span id={`${props.id}-about`} className={hint}>
        {props.about}
      </span>
      {props.problem && (
        <span role="alert" className={alert}>
          {props.problem}
        </span>
      )}
    </div>
  );
}

// An address to type on a display, with what to do with it.
function Address(props: { port: number; about: string }) {
  return (
    <span className="flex min-w-0 flex-col gap-1">
      {/* Typed by hand on the display, so selectable text rather than a
          Copy button, which a page on plain HTTP can't offer. */}
      <span className="text-[17px] leading-6 font-medium tabular-nums select-text">
        {displayAddress(props.port)}
      </span>
      <span className={hint}>{props.about}</span>
    </span>
  );
}

// The address a display types: the host's, as this client reaches it,
// which the desktop app finds by its IPv4 address, since displays such as
// Shelly's can't resolve .local names.
export function displayAddress(port: number) {
  const { hostname } = new URL(coreBaseUrl());
  return `http://${hostname}:${port}`;
}
