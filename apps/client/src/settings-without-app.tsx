import type { ClientInfo, WallDisplays } from "@meetsanctum/auth-protocol";
import { Button, PageBar, Switch, useWords } from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ApproveDevice } from "./approve-device";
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
import {
  Addresses,
  noDevices,
  NotEncryptedNote,
  useDevicesWithoutApp,
} from "./devices-without-app";
import { linkedDevicesWords } from "./linked-devices-words";
import { settingsTitles } from "./settings-title-words";
import { everyWhileShown } from "./while-shown";

// Settings → Linked Devices → Devices without the app: whether devices that
// can't run the app may show Sanctum in a web browser, over plain HTTP on
// the display port, which a note under the switch says is unencrypted;
// while they may, how to add one, in three steps that end in Add a shared
// device's Without the app side, and whether Sanctum also connects as Home
// Assistant, for displays that connect to nothing else. Stopping them while
// some are added asks first, naming them, since they stop out of sight.

const hint = "text-[13px] leading-[18px] font-medium text-muted-foreground";

export function WithoutAppPage(props: {
  // The way back to Linked Devices.
  page?: ReactNode;
}) {
  const { language, words: all } = useWords(linkedDevicesWords);
  const words = all.withoutApp;
  const titles = useWords(settingsTitles).words;
  // Null for a core without them; undefined until read.
  const [displays, setDisplays] = useState<WallDisplays | null>();
  const [clients, setClients] = useState<ClientInfo[]>();
  const [confirming, setConfirming] = useState(false);
  const [adding, setAdding] = useState(false);
  const id = useId();
  const refreshId = useRef(0);
  const lastAppliedRefresh = useRef(0);

  const update = useCallback(() => {
    const ask = ++refreshId.current;
    void Promise.all([
      // A core without them answers 404. Another failure keeps what was
      // read last.
      coreJson<WallDisplays>("/api/displays").catch((error: unknown) =>
        error instanceof CoreError && error.status === 404 ? null : undefined,
      ),
      coreJson<ClientInfo[]>("/api/auth/clients").catch(() => undefined),
    ]).then(([nextDisplays, nextClients]) => {
      if (ask < lastAppliedRefresh.current) return;
      lastAppliedRefresh.current = ask;
      if (nextDisplays !== undefined) setDisplays(nextDisplays);
      if (nextClients) setClients(nextClients);
    });
  }, []);

  // A device added here shows up in the turning-off question once it has
  // collected its token.
  useEffect(() => {
    update();
    const stopPolling = everyWhileShown(5_000, update);
    return () => stopPolling();
  }, [update]);

  const { shown, restarting, problem, change } = useDevicesWithoutApp(
    displays ?? null,
    update,
  );

  const bar = (
    <PageBar
      title={titles.withoutApp}
      titleLang={language}
      leading={props.page}
    />
  );
  if (!displays) return bar;

  const on = displays.on;
  // Which switch's change is taking effect.
  const restartingDevices = restarting && shown.on !== on;
  const paired =
    clients?.filter(({ transport }) => transport === "display") ?? [];
  const names = new Intl.ListFormat(language, { type: "conjunction" }).format(
    paired.map(({ name }) => name),
  );
  const onSuchDevice = clients?.find(({ current }) => current)?.transport;

  return (
    <>
      {bar}
      <div lang={language} className="flex min-w-0 shrink-0 flex-col gap-2">
        <section
          aria-label={titles.withoutApp}
          className="flex min-w-0 flex-col gap-3 rounded-lg bg-card px-4 py-3.5 text-card-foreground"
        >
          <Toggle
            id={`${id}-allow`}
            label={words.allow}
            about={words.about}
            checked={shown.on}
            disabled={restarting || (shown.on && clients === undefined)}
            restarting={restartingDevices && words.restarting}
            problem={
              problem?.homeAssistant === false ? problem.text : undefined
            }
            onChange={(next) => {
              if (next) void change({ on: true, homeAssistant: false });
              else if (paired.length === 0) void change(noDevices);
              else setConfirming(true);
            }}
          />
        </section>
        <NotEncryptedNote className="px-4" />
      </div>
      {on && displays.port !== null && (
        <div lang={language} className="flex min-w-0 shrink-0 flex-col gap-2">
          <Section id={`${id}-add`} title={words.addTitle} titleLang={language}>
            <ol className="m-0 flex list-none flex-col gap-4 p-0">
              <Step number={1}>
                <span className="text-sm leading-6 font-medium">
                  {words.stepOpen}
                </span>
                <Addresses displays={displays} />
              </Step>
              <Step number={2}>
                <span className="text-sm leading-6 font-medium">
                  {words.stepCode}
                </span>
              </Step>
              <Step number={3} centred>
                <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <span className="text-sm leading-6 font-medium">
                    {words.stepEnter}
                  </span>
                  <Button onClick={() => setAdding(true)}>
                    {words.enterCode}
                  </Button>
                </span>
              </Step>
            </ol>
          </Section>
          <p className={cn("m-0 px-4", hint)}>{words.fixedAddress}</p>
        </div>
      )}
      {shown.on && (
        <Section
          id={`${id}-home-assistant`}
          title={words.homeAssistantTitle}
          titleLang={language}
        >
          <Toggle
            id={`${id}-home-assistant-switch`}
            label={words.homeAssistant}
            about={words.homeAssistantAbout}
            checked={shown.homeAssistant}
            disabled={restarting}
            restarting={restarting && !restartingDevices && words.restarting}
            problem={problem?.homeAssistant ? problem.text : undefined}
            onChange={(next) => void change({ on: true, homeAssistant: next })}
          />
        </Section>
      )}
      <ApproveDevice
        open={adding}
        onOpenChange={setAdding}
        onApproved={update}
        displays={displays}
        onDisplaysChanged={update}
        withoutApp
      />
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent lang={language}>
          <DialogHeader>
            <DialogTitle>{words.turnOffTitle}</DialogTitle>
            <DialogDescription>
              {words.turnOffAbout(names, paired.length)}
              {onSuchDevice === "display" && ` ${words.thisDeviceToo}`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              {all.cancel}
            </Button>
            <Button
              onClick={() => {
                setConfirming(false);
                void change(noDevices);
              }}
            >
              {words.turnOff}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// One step of adding a device, by its number, beside its first line, or
// centred on a step that is one line with a button.
function Step(props: {
  number: number;
  centred?: boolean;
  children: ReactNode;
}) {
  return (
    <li className={cn("flex gap-3", props.centred && "items-center")}>
      <span
        aria-hidden="true"
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground/8 text-[13px] font-medium tabular-nums"
      >
        {props.number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        {props.children}
      </div>
    </li>
  );
}

// A switch with its label, what it does under it, that its change is
// taking effect, and what went wrong.
function Toggle(props: {
  id: string;
  label: string;
  about: string;
  checked: boolean;
  disabled: boolean;
  restarting: string | false;
  problem: string | undefined;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex min-h-7 items-center justify-between gap-3">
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
      <span role="status" className={cn(hint, "text-foreground empty:sr-only")}>
        {props.restarting || ""}
      </span>
      {props.problem && (
        <span role="alert" className={cn(hint, "text-destructive")}>
          {props.problem}
        </span>
      )}
    </div>
  );
}
