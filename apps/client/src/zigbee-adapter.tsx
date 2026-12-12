import type { AppInfo } from "@meetsanctum/app-sdk";
import {
  Button,
  NativeSelect,
  NativeSelectOption,
  useWords,
  type LiveFeed,
} from "@meetsanctum/ui-sdk";
import { ChevronRight, Usb } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { de } from "./adapter-words.de";
import { en } from "./adapter-words.en";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "./components/ui/dialog";
import { CoreError, coreJson } from "./core-fetch";
import { shellWords } from "./shell-words";

const path = "/api/system/zigbee-adapter";
const adapterWords = { en, de };
const types = ["ember", "zstack", "deconz", "zigate", "zboss"];
const speeds = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];

type Choice = {
  path: string;
  label: string;
  adapter?: string | null;
  baudRate?: number;
  rtscts?: boolean;
};
type Settings = {
  revision: string;
  chosen: Choice | null;
  active: boolean;
  bridge?: "online" | "offline" | "unknown";
  firmware?: string;
  candidates: Choice[];
};

function status(data: Settings, words: typeof en) {
  const chosen = data.chosen;
  if (!chosen) return data.candidates.length ? words.select : words.missing;
  if (!data.candidates.some((c) => c.path === chosen.path))
    return words.offline;
  if (!chosen.adapter) return words.chooseType;
  if (data.bridge === "offline") return words.bridgeOffline;
  return data.bridge === "online" ? words.connected : words.selected;
}

export function ZigbeeAdapter({
  live,
  state,
  statusApp,
}: {
  live: LiveFeed;
  state: AppInfo["state"];
  statusApp?: string;
}) {
  const { language, words } = useWords(adapterWords);
  const shell = useWords(shellWords).words;
  const [data, setData] = useState<Settings>();
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState(0);
  const revision = useRef(0);
  // Keep a scan stable while the person is editing or the bridge restarts.
  const running = !open && state === "running";
  const bridge = open || running ? statusApp : undefined;
  const read = useCallback(async () => {
    const request = ++revision.current;
    setFailed(false);
    try {
      const next = await coreJson<Settings>(path);
      if (request === revision.current) {
        setData(next);
        setScan((n) => n + 1);
        if (bridge && next.active) {
          const info = await coreJson<{
            broker: string;
            bridge: string;
            firmware?: string | null;
          }>(`/api/apps/${encodeURIComponent(bridge)}/actions/zigbee.status`, {
            method: "POST",
            json: {},
          }).catch(() => null);
          if (request !== revision.current || !info) return;
          const online =
            info.broker === "connected" && info.bridge === "online";
          setData({
            ...next,
            bridge: online
              ? "online"
              : info.bridge === "offline" || info.broker === "disconnected"
                ? "offline"
                : "unknown",
            firmware:
              online && typeof info.firmware === "string"
                ? info.firmware
                : undefined,
          });
        }
      }
    } catch {
      if (request === revision.current) {
        setData(undefined);
        setFailed(true);
      }
    }
  }, [bridge]);
  useEffect(() => {
    void read();
    if (open) return;
    const off = live.subscribe({ refresh: () => void read() });
    return () => {
      revision.current++;
      off();
    };
  }, [read, open, live, running]);
  const refresh = () => {
    setData(undefined);
    void read();
  };
  const chosen = data?.chosen;
  const summary = data
    ? status(data, words)
    : failed
      ? words.unavailable
      : words.checking;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) {
          setOpen(value);
          if (value) setData(undefined);
        }
      }}
    >
      <div className="rounded-lg bg-card/80 p-2">
        <DialogTrigger asChild>
          <Button variant="row" size="row">
            <Usb aria-hidden="true" className="size-5" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm font-medium">
              {words.title}
              <span className="break-words font-normal text-muted-foreground">
                {[chosen?.label, summary].filter(Boolean).join(" · ")}
                {data?.firmware && (
                  <span className="block">{words.firmware(data.firmware)}</span>
                )}
              </span>
              <span>{chosen?.adapter ? words.configure : words.choose}</span>
            </span>
            <ChevronRight
              aria-hidden="true"
              className="text-muted-foreground"
            />
          </Button>
        </DialogTrigger>
      </div>
      <DialogContent
        lang={language}
        showCloseButton={!busy}
        className="max-h-[90dvh] overflow-y-auto"
      >
        {data ? (
          <AdapterForm
            key={scan}
            data={data}
            refresh={refresh}
            busy={busy}
            close={() => setOpen(false)}
            save={async (change) => {
              setBusy(true);
              try {
                const next = await coreJson<Settings>(path, {
                  method: "POST",
                  json: change,
                });
                setData(next);
                setOpen(false);
              } finally {
                setBusy(false);
              }
            }}
          />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{words.title}</DialogTitle>
              <DialogDescription>{summary}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                {shell.cancel}
              </Button>
              {failed && <Button onClick={refresh}>{shell.tryAgain}</Button>}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AdapterForm({
  data,
  busy,
  save,
  refresh,
  close,
}: {
  data: Settings;
  busy: boolean;
  save: (change: object) => Promise<void>;
  refresh: () => void;
  close: () => void;
}) {
  const { words } = useWords(adapterWords);
  const shell = useWords(shellWords).words;
  const { chosen, candidates } = data;
  const present = candidates.find((c) => c.path === chosen?.path);
  const [port, setPort] = useState(present?.path ?? "");
  const [type, setType] = useState(chosen?.adapter ?? "");
  const [baud, setBaud] = useState(chosen?.baudRate?.toString() ?? "");
  const [flow, setFlow] = useState(chosen?.rtscts?.toString() ?? "");
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const selected = candidates.find((c) => c.path === port);
  const replace = !!chosen && !!selected && port !== chosen.path;
  const changed =
    port !== chosen?.path ||
    type !== chosen.adapter ||
    baud !== (chosen.baudRate?.toString() ?? "") ||
    flow !== (chosen.rtscts?.toString() ?? "");
  const apply = async () => {
    if (!selected || !type || busy || error || !changed) return;
    if (replace && !confirm) {
      setConfirm(true);
      return;
    }
    try {
      await save({
        revision: data.revision,
        path: port,
        adapter: type,
        replace,
        baudRate: baud ? Number(baud) : undefined,
        rtscts: flow ? flow === "true" : undefined,
      });
    } catch (reason) {
      setError(
        reason instanceof CoreError && reason.status === 409
          ? words.conflict
          : words.failed,
      );
      setConfirm(false);
    }
  };
  const defaults = type === selected?.adapter;
  const speed = defaults
    ? selected?.baudRate
    : type === "deconz"
      ? 38400
      : 115200;
  const automaticFlow = defaults && selected?.rtscts ? words.yes : words.no;
  // Include an unplugged original when distinguishing identical models.
  const choices = chosen && !present ? [...candidates, chosen] : candidates;
  const label = (c: Choice) =>
    choices.some((other) => other.path !== c.path && other.label === c.label)
      ? c.label + " · " + c.path
      : c.label;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{confirm ? words.replace : words.title}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {confirm && chosen && selected
            ? words.change(label(chosen), label(selected))
            : chosen
              ? chosen.label + " · " + status(data, words)
              : candidates.length
                ? words.select
                : words.missing}
        </DialogDescription>
      </DialogHeader>
      {confirm ? (
        <p role="alert" className="m-0">
          {words.warning}
        </p>
      ) : (
        <>
          {chosen && !present && <p className="m-0">{words.unplugged}</p>}
          {candidates.length > 0 && (
            <fieldset className="flex min-w-0 flex-col gap-4" disabled={busy}>
              <label className="flex min-w-0 flex-col gap-1.5">
                {words.port}
                <NativeSelect
                  value={port}
                  className="w-full"
                  onChange={(event) => {
                    const next = candidates.find(
                      (each) => each.path === event.target.value,
                    );
                    const initial =
                      next?.path === chosen?.path ? chosen : undefined;
                    setPort(event.target.value);
                    setType(initial?.adapter ?? next?.adapter ?? "");
                    setBaud(initial?.baudRate?.toString() ?? "");
                    setFlow(initial?.rtscts?.toString() ?? "");
                  }}
                >
                  <NativeSelectOption value="">
                    {words.select}
                  </NativeSelectOption>
                  {candidates.map((c) => (
                    <NativeSelectOption key={c.path} value={c.path}>
                      {label(c)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              {selected && (
                <>
                  <span className="text-xs break-all text-muted-foreground">
                    {port}
                  </span>
                  {!selected.adapter && (
                    <p className="m-0">{words.notRecognised}</p>
                  )}
                  <label className="flex flex-col gap-1.5">
                    {words.type}
                    <NativeSelect
                      value={type}
                      className="w-full"
                      onChange={(e) => {
                        setType(e.target.value);
                        setBaud("");
                        setFlow("");
                      }}
                    >
                      <NativeSelectOption value="">
                        {words.chooseType}
                      </NativeSelectOption>
                      {types.map((t) => (
                        <NativeSelectOption key={t} value={t}>
                          {t}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </label>
                  {type && (
                    <details>
                      <summary>{words.advanced}</summary>
                      <label className="mt-3 flex flex-col gap-1.5">
                        {words.baud}
                        <NativeSelect
                          value={baud}
                          className="w-full"
                          onChange={(e) => setBaud(e.target.value)}
                        >
                          <NativeSelectOption value="">
                            {words.automatic} ({speed})
                          </NativeSelectOption>
                          {speeds.map((n) => (
                            <NativeSelectOption key={n} value={n}>
                              {n}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </label>
                      <label className="mt-3 flex flex-col gap-1.5">
                        {words.flow}
                        <NativeSelect
                          value={flow}
                          className="w-full"
                          onChange={(e) => setFlow(e.target.value)}
                        >
                          <NativeSelectOption value="">
                            {words.automatic} ({automaticFlow})
                          </NativeSelectOption>
                          <NativeSelectOption value="true">
                            {words.yes}
                          </NativeSelectOption>
                          <NativeSelectOption value="false">
                            {words.no}
                          </NativeSelectOption>
                        </NativeSelect>
                      </label>
                    </details>
                  )}
                </>
              )}
            </fieldset>
          )}
          {changed && port && !replace && (
            <p className="m-0 text-muted-foreground">{words.restart}</p>
          )}
          {error && (
            <p role="alert" className="m-0 text-destructive">
              {error}
            </p>
          )}
        </>
      )}
      <DialogFooter>
        <Button
          variant="outline"
          disabled={busy}
          onClick={confirm ? () => setConfirm(false) : close}
          autoFocus={confirm}
        >
          {confirm ? shell.back : shell.cancel}
        </Button>
        {!confirm && (
          <Button variant="outline" disabled={busy} onClick={refresh}>
            {words.refresh}
          </Button>
        )}
        {selected && (
          <Button
            key={confirm ? "confirm" : "apply"}
            variant={confirm ? "destructive" : "default"}
            disabled={!type || busy || !changed || !!error}
            onClick={() => void apply()}
          >
            {busy
              ? words.saving
              : confirm
                ? words.confirm
                : replace
                  ? words.replace
                  : shell.save}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
