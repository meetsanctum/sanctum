import {
  Button,
  PageBar,
  defineAppUi,
  useAppClient,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import { version } from "../../sanctum-app.json";
import type { Change, Setup, Snapshot } from "../model";
import { oil } from "../oil";
import { energyWords } from "../words";
import { Overview } from "./overview";
import { RecordOil } from "./record";
import { PartList, SetupSheet, type Apply, type Opened } from "./setup";
import { addable, type Part } from "./parts";

// Energy's page: what is tracked, with each part set up and edited in its
// own sheet over it, and the tank's readings and deliveries recorded on a
// page of their own. There is no Settings page: an empty Energy asks what to
// track, and the overview offers the rest in place.

function Main() {
  const { language, words: w } = useWords(energyWords);
  const client = useAppClient();
  const [page, setPage] = useState<"name" | "reading" | "delivery">("name");
  const [sheet, openSheet] = useState<Opened>();
  const [refresh, refreshChart] = useState(0);
  const [data, set] = useState<Snapshot>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState(false);
  const [problem, report] = useState<string>();
  function open(next: typeof page) {
    fail(false);
    setPage(next);
  }
  const revision = useRef(0);
  const shown = useRef<Snapshot | undefined>(undefined);
  const draftRevision = useRef(0);
  const session = useRef(0);
  const [sheetKey, resetSheet] = useState(0);
  const savedSetup = useRef<Setup | undefined>(undefined);
  function setup(part: Part, editing: boolean) {
    session.current++;
    savedSetup.current = undefined;
    draftRevision.current = shown.current!.revision;
    openSheet({ part, editing });
  }
  // Changes made in a sheet go one at a time, each on the revision the one
  // before it made, so saving as you go never trips over itself.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const heatingOpen = sheet?.part === "heating";
  const load = useCallback(async () => {
    const id = ++revision.current;
    try {
      const next = (await client.call("energy.overview", {
        weatherHistory: false,
        ...(heatingOpen && { previewWeather: true }),
      })) as Snapshot;
      if (
        id !== revision.current ||
        (shown.current && next.revision < shown.current.revision)
      )
        return;
      shown.current = next;
      set(next);
      fail(false);
      return next;
    } catch {
      if (id === revision.current) fail(true);
    }
  }, [client, heatingOpen]);
  useEffect(() => {
    if (page !== "name") return;
    void load();
    const stop = client.subscribe({
      refresh: () => {
        refreshChart((n) => n + 1);
        void load();
      },
      message: (m) => {
        const current = shown.current;
        if (!current) return;
        const s = current.settings;
        if (
          m.type === "device" &&
          ((heatingOpen &&
            current.sensors.some((sensor) => sensor.device === m.id)) ||
            [s.flow, s.back, s.outside].some(
              (part) =>
                part && typeof part === "object" && part.device === m.id,
            ))
        )
          void load();
        if (
          m.type === "entity" &&
          (heatingOpen || s.outside === "weather") &&
          (m.entity?.type === "weather.forecast" ||
            m.was === "weather.forecast")
        )
          void load();
        if (m.type === "places") void load();
      },
    });
    const timer = setInterval(load, 60000);
    return () => {
      revision.current++;
      stop();
      clearInterval(timer);
    };
  }, [page, client, load, heatingOpen]);
  async function call(change: Change) {
    const current = shown.current!;
    const expected = draftRevision.current;
    const result = (await client.call("energy.update", {
      revision: expected,
      change,
    })) as { revision?: number } | undefined;
    draftRevision.current = result?.revision ?? expected + 1;
    const next: Snapshot = {
      ...current,
      revision: draftRevision.current,
      ...(change.type === "setup"
        ? { settings: change.settings }
        : { entries: [...current.entries, change.entry] }),
    };
    shown.current = next;
    set(next);
  }
  const apply: Apply = (settings, first) => {
    const id = session.current;
    const run = queue.current.then(async () => {
      if (id !== session.current) return false;
      wait(true);
      report(undefined);
      try {
        if (!first || savedSetup.current !== settings) {
          await call({ type: "setup", settings });
          if (first) savedSetup.current = settings;
        }
        if (first) {
          await call({ type: "record", entry: first });
          savedSetup.current = undefined;
        }
        void load();
        return true;
      } catch {
        report(w.changeFailed);
        const next = await load();
        if (next && id === session.current) {
          draftRevision.current = next.revision;
          if (sheet?.editing) {
            // A refreshed revision belongs to a refreshed draft, including
            // any changes another client saved. Drop its queued old edits.
            session.current++;
            resetSheet((n) => n + 1);
          }
        }
        return false;
      } finally {
        wait(false);
      }
    });
    queue.current = run;
    return run;
  };
  async function record(change: Change) {
    if (!data || busy) return;
    wait(true);
    fail(false);
    try {
      await client.call("energy.update", { revision: data.revision, change });
      set(undefined);
      open("name");
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  const recording = page !== "name";
  const amount = data
    ? oil(data.settings, data.entries, data.today).amount
    : null;
  const canDeliver =
    data &&
    data.settings.storage === "tank" &&
    amount !== null &&
    amount < data.settings.capacity;
  const empty = data && addable(data.settings).length === 3;
  return (
    <>
      <PageBar
        title={w[page]}
        titleLang={language}
        actions={
          recording
            ? [
                {
                  id: "cancel",
                  label: w.cancel,
                  disabled: busy,
                  onPress: () => open("name"),
                },
                {
                  id: "save",
                  label: w.save,
                  primary: true,
                  disabled: busy,
                  onPress: () =>
                    document
                      .querySelector<HTMLFormElement>("#energy-edit")
                      ?.requestSubmit(),
                },
              ]
            : canDeliver
              ? [
                  {
                    id: "delivery",
                    label: w.delivery,
                    primary: true,
                    onPress: () => open("delivery"),
                  },
                ]
              : []
        }
      />
      {error && (
        <div role="alert">
          {recording ? w.invalid : w.failed}{" "}
          {!recording && (
            <Button variant="link" size="label" onClick={load}>
              {w.retry}
            </Button>
          )}
        </div>
      )}
      {!data && !error && <p role="status">{w.loading}</p>}
      {data && (
        <div
          className="flex min-w-0 flex-col gap-6"
          lang={language}
          onChange={error ? () => fail(false) : undefined}
        >
          {recording ? (
            <RecordOil
              data={data}
              amount={amount}
              delivery={page === "delivery"}
              save={(entry) => void record({ type: "record", entry })}
            />
          ) : empty ? (
            <PartList
              settings={data.settings}
              start
              open={(part) => setup(part, false)}
            />
          ) : (
            <>
              <Overview
                refresh={refresh}
                data={data}
                open={open}
                edit={(part) => setup(part, true)}
              />
              <PartList
                settings={data.settings}
                start={false}
                open={(part) => setup(part, false)}
              />
            </>
          )}
        </div>
      )}
      {data && sheet && !recording && (
        <SetupSheet
          key={sheet.part + sheet.editing + sheetKey}
          opened={sheet}
          data={data}
          busy={busy}
          problem={problem}
          apply={apply}
          close={() => {
            // Changes still queued save after the sheet closes: Done never
            // drops what was just chosen.
            report(undefined);
            openSheet(undefined);
          }}
        />
      )}
    </>
  );
}
export default defineAppUi({
  id: "sanctum.energy",
  version,
  pages: { main: Main },
});
