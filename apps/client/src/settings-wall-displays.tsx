import type { ClientInfo, WallDisplays } from "@meetsanctum/auth-protocol";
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
// address to type on one. Turning it on or off has the host restart the
// core with the port open or closed, which takes a few seconds and says so
// in place; turning it off while displays are paired asks first, naming
// them, since they stop out of sight.

const hint = "text-[13px] leading-[18px] font-medium text-muted-foreground";

// How long a change may take before the card stops waiting and says it
// didn't happen.
const restartLimitMs = 60_000;
// How often it looks while it waits.
const restartPollMs = 1_500;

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
  const [wanted, setWanted] = useState<boolean>();
  const [problem, setProblem] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const id = useId();
  const on = displays?.on ?? false;
  const restarting = wanted !== undefined && wanted !== on;

  // The core goes away while it restarts: look again until it answers with
  // the change, or stop waiting.
  useEffect(() => {
    if (wanted === undefined) return;
    if (wanted === on) {
      setWanted(undefined);
      return;
    }
    const poll = setInterval(onChanged, restartPollMs);
    const limit = setTimeout(() => {
      setWanted(undefined);
      setProblem(wanted ? words.notOn : words.notOff);
    }, restartLimitMs);
    return () => {
      clearInterval(poll);
      clearTimeout(limit);
    };
  }, [wanted, on, onChanged, words]);

  if (!displays) return null;

  const change = async (next: boolean) => {
    setConfirming(false);
    setProblem(undefined);
    try {
      await coreJson("/api/displays", { method: "PUT", json: { on: next } });
      setWanted(next);
    } catch (error) {
      setProblem(
        error instanceof CoreError && error.code === "port_taken"
          ? words.portTaken
          : next
            ? words.notOn
            : words.notOff,
      );
    }
  };

  const names = new Intl.ListFormat(language, { type: "conjunction" }).format(
    paired.map(({ name }) => name),
  );
  const onDisplay = current?.transport === "display";

  return (
    <Section
      id="settings-wall-displays"
      title={words.title}
      titleLang={language}
    >
      <div lang={language} className="flex flex-col gap-5">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={`${id}-connect`} className="text-sm font-medium">
              {words.connect}
            </label>
            <Switch
              id={`${id}-connect`}
              aria-describedby={`${id}-about`}
              checked={restarting ? wanted : on}
              disabled={restarting}
              onCheckedChange={(next) => {
                if (next || paired.length === 0) void change(next);
                else setConfirming(true);
              }}
            />
          </div>
          <span id={`${id}-about`} className={hint}>
            {words.connectAbout}
          </span>
          {problem && (
            <span
              role="alert"
              className="text-[13px] leading-[18px] font-medium text-destructive"
            >
              {problem}
            </span>
          )}
        </div>
        {on && !restarting && displays.port !== null && (
          <span className="flex min-w-0 flex-col gap-1">
            {/* Typed by hand on the display, so selectable text rather
                than a Copy button, which a page on plain HTTP can't offer. */}
            <span className="text-[17px] leading-6 font-medium tabular-nums select-text">
              {displayAddress(displays.port)}
            </span>
            <span className={hint}>{words.fixedAddress}</span>
          </span>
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
            <Button onClick={() => void change(false)}>{words.turnOff}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

// The address a display types: the host's, as this client reaches it,
// which the desktop app finds by its IPv4 address, since displays such as
// Shelly's can't resolve .local names.
export function displayAddress(port: number) {
  const { hostname } = new URL(coreBaseUrl());
  return `http://${hostname}:${port}`;
}
