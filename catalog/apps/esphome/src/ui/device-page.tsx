import type { Language } from "@meetsanctum/app-sdk";
import {
  Card,
  list,
  number,
  Problem,
  useAppClient,
  useWords,
  type DevicePageProps,
} from "@meetsanctum/ui-sdk";
import { useEffect, useState } from "react";

import type { DeviceFacts } from "../facts";
import type { DeviceAction } from "../page";
import { esphomeWords, type EsphomeWords } from "../words";
import { SpeakerCards } from "./speaker-cards";

// ESPHome's page in its devices' detail: on a smart speaker its ring
// first, then how the device is reached, what it runs, its Wi-Fi
// signal, and what it has that the app doesn't bring in.

type Said = { language: Language; words: EsphomeWords };

/** A Wi-Fi signal in words, then in dBm with a true minus sign. */
export function signalWords({ language, words }: Said, dBm: number) {
  const { signal } = words.connection;
  const quality =
    dBm >= -67 ? signal.good : dBm >= -75 ? signal.fair : signal.weak;
  const strength = `${dBm < 0 ? "−" : ""}${number(language, Math.abs(dBm))} dBm`;
  return words.connection.strength(quality, strength);
}

function Row(props: { label: string; children: string; alert?: boolean }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 px-2.5 py-2 text-[15px] leading-5">
      <dt className="shrink-0 text-muted-foreground">{props.label}</dt>
      <dd
        className={
          props.alert
            ? "m-0 min-w-0 truncate text-right text-destructive"
            : "m-0 min-w-0 truncate text-right"
        }
      >
        {props.children}
      </dd>
    </div>
  );
}

export function DevicePage(props: DevicePageProps) {
  const { device } = props;
  const client = useAppClient();
  const said = useWords(esphomeWords);
  const { connection } = said.words;
  const [facts, setFacts] = useState<DeviceFacts | null>(null);
  const [problem, setProblem] = useState(false);

  useEffect(() => {
    let current = true;
    client
      .call<DeviceAction>("esphome.device", { device: device.id })
      .then((loaded) => {
        if (!current) return;
        setFacts(loaded);
        setProblem(false);
      })
      .catch(() => {
        if (current) setProblem(true);
      });
    return () => {
      current = false;
    };
  }, [client, device.id, device.availability, device.problem?.id]);

  if (problem && !facts) {
    return (
      <div lang={said.language} className="contents">
        <Problem title={connection.didntLoad}>
          {connection.didntLoadHelp}
        </Problem>
      </div>
    );
  }
  if (!facts) return null;
  return (
    <div lang={said.language} className="flex flex-col gap-5">
      {device.type === "smart-speaker" && (
        <SpeakerCards key={device.id} device={device} />
      )}
      <ConnectionSection facts={facts} said={said} />
    </div>
  );
}

function ConnectionSection(props: { facts: DeviceFacts; said: Said }) {
  const { facts, said } = props;
  const { connection } = said.words;
  return (
    <section aria-label={connection.title} className="flex flex-col gap-3">
      <Card>
        <dl className="m-0">
          <Row label={connection.address}>
            {facts.address.replace(/:6053$/, "")}
          </Row>
          <Row label={connection.connection} alert={!facts.encrypted}>
            {facts.encrypted ? connection.encrypted : connection.notEncrypted}
          </Row>
          {facts.version && (
            <Row label={connection.firmware}>
              {connection.version(facts.version)}
            </Row>
          )}
          {facts.signal !== null && (
            <Row label={connection.wifi}>{signalWords(said, facts.signal)}</Row>
          )}
        </dl>
      </Card>
      {facts.unused.length > 0 && (
        <p className="m-0 px-1 text-[15px] leading-5 text-muted-foreground">
          {connection.alsoHas(list(said.language, facts.unused))}
        </p>
      )}
    </section>
  );
}
