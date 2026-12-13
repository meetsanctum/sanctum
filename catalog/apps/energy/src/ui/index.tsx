import {
  Button,
  PageBar,
  Problem,
  defineAppUi,
  useAppClient,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import { version } from "../../sanctum-app.json";
import type { Change, Snapshot } from "../model";
import { oil } from "../oil";
import { energyWords } from "../words";
import { Overview } from "./overview";
import { Settings } from "./settings";
import { RecordOil } from "./record";

function Main() {
  const { language, words: w } = useWords(energyWords);
  const client = useAppClient();
  const [page, setPage] = useState<
    "name" | "settings" | "reading" | "delivery"
  >("name");
  const [refresh, refreshChart] = useState(0);
  const [data, set] = useState<Snapshot>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState(false);
  function open(next: typeof page) {
    fail(false);
    setPage(next);
  }
  const revision = useRef(0);
  const shown = useRef<Snapshot | undefined>(undefined);
  const load = useCallback(async () => {
    const preview = page === "settings";
    const id = ++revision.current;
    try {
      const next = (await client.call("energy.overview", {
        weatherHistory: false,
        ...(preview && { previewWeather: true }),
      })) as Snapshot;
      if (id === revision.current) {
        if (preview) {
          // Only refresh readings. Saving must still check the revision the edit began on.
          if (shown.current)
            shown.current = { ...shown.current, sensors: next.sensors };
          set(
            (current) =>
              current && {
                ...current,
                sensors: next.sensors,
                weather: next.weather,
              },
          );
          return;
        }
        shown.current = next;
        set(next);
        fail(false);
      }
    } catch {
      if (id !== revision.current) return;
      if (preview) {
        // Keep the choices but don't show old readings as current.
        set(
          (current) =>
            current && {
              ...current,
              weather: null,
              sensors: current.sensors.map((sensor) => ({
                ...sensor,
                value: null,
              })),
            },
        );
      } else fail(true);
    }
  }, [client, page]);
  useEffect(() => {
    if (page !== "name" && page !== "settings") return;
    const preview = page === "settings";
    if (
      !preview ||
      shown.current?.canReadSensors ||
      (shown.current?.canReadWeather &&
        shown.current.settings.outside !== "weather")
    )
      void load();
    const stop = client.subscribe({
      refresh: () => {
        refreshChart((n) => n + 1);
        void load();
      },
      message: (m) => {
        const settings = shown.current?.settings;
        if (!settings) return;
        if (
          m.type === "device" &&
          ((preview &&
            shown.current?.sensors.some((sensor) => sensor.device === m.id)) ||
            [settings.flow, settings.back, settings.outside].some(
              (part) =>
                part && typeof part === "object" && part.device === m.id,
            ))
        )
          void load();
        if (
          m.type === "entity" &&
          (preview || settings.outside === "weather") &&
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
  }, [page, client, load]);
  async function save(change: Change) {
    if (!data || busy) return;
    wait(true);
    fail(false);
    try {
      await client.call("energy.update", { revision: data.revision, change });
      set(undefined);
      fail(false);
      open("name");
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (error && page === "settings")
      document
        .getElementById("energy-save-error")
        ?.scrollIntoView?.({ block: "nearest" });
  }, [error, page]);
  const editing = page !== "name";
  const amount = data
    ? oil(data.settings, data.entries, data.today).amount
    : null;
  const canDeliver =
    data &&
    data.settings.storage === "tank" &&
    amount !== null &&
    amount < data.settings.capacity;
  return (
    <>
      <PageBar
        title={w[page]}
        titleLang={language}
        actions={
          editing
            ? [
                {
                  id: "cancel",
                  label: w.cancel,
                  disabled: busy,
                  onPress: () => {
                    fail(false);
                    open("name");
                  },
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
            : data
              ? [
                  {
                    id: "settings",
                    label: w.settings,
                    onPress: () => open("settings"),
                  },
                  ...(canDeliver
                    ? [
                        {
                          id: "delivery",
                          label: w.delivery,
                          primary: true,
                          onPress: () => open("delivery"),
                        },
                      ]
                    : []),
                ]
              : []
        }
      />
      {error && page === "settings" && (
        <div id="energy-save-error">
          <Problem title={w.notSaved}>{w.saveHelp}</Problem>
        </div>
      )}
      {error && page !== "settings" && (
        <div role="alert">
          {editing ? w.invalid : w.failed}{" "}
          {!editing && (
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
          {page === "name" ? (
            <Overview refresh={refresh} data={data} open={open} />
          ) : page === "settings" ? (
            <Settings
              data={data}
              save={(settings) => void save({ type: "setup", settings })}
            />
          ) : (
            <RecordOil
              data={data}
              amount={amount}
              delivery={page === "delivery"}
              save={(entry) => void save({ type: "record", entry })}
            />
          )}
        </div>
      )}
    </>
  );
}
export default defineAppUi({
  id: "sanctum.energy",
  version,
  pages: { main: Main },
});
