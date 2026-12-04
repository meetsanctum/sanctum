import type {
  DeviceInfo,
  Hearing,
  Language,
  LiveDevice,
  Places,
} from "@meetsanctum/app-sdk";
import { compare, useAppClient } from "@meetsanctum/ui-sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { AssistantModel } from "../index";
import { listeningAudio } from "./words";

// What the Assistant's page shows, read once and then followed live: how
// speech recognition is doing, the smart speakers (devices whose
// microphones listen), the rooms they're in and the AI model in use. The
// speakers are in order of their names, as the screen's language sorts them.

function updateSpeakers(current: DeviceInfo[], { id, device }: LiveDevice) {
  if (device && listeningAudio(device)) {
    return [...current.filter((each) => each.id !== id), device];
  }
  return current.some((each) => each.id === id)
    ? current.filter((each) => each.id !== id)
    : current;
}

type PendingRead = {
  hearing?: Hearing;
  rooms?: Places["rooms"];
  devices: Map<string, LiveDevice>;
};

export function useAssistant(language: Language) {
  const client = useAppClient();
  const [hearing, setHearing] = useState<Hearing>();
  const [speakers, setSpeakers] = useState<DeviceInfo[]>();
  const [rooms, setRooms] = useState<Places["rooms"]>([]);
  const [model, setModel] = useState<AssistantModel>();
  const [hasFailed, setHasFailed] = useState(false);
  const pending = useRef<PendingRead | undefined>(undefined);
  const modelRead = useRef(0);

  const loadModel = useCallback(async () => {
    const read = ++modelRead.current;
    try {
      const next = (await client.call("assistant.model", {})) as AssistantModel;
      if (modelRead.current === read) setModel(next);
    } catch {
      // A failed lookup leaves the last known status alone.
    }
  }, [client]);

  const load = useCallback(async () => {
    const reading: PendingRead = { devices: new Map() };
    pending.current = reading;
    try {
      const [nextHearing, devices, places] = await Promise.all([
        client.hearing(),
        client.devices(),
        client.places(),
      ]);
      if (pending.current !== reading) return;
      let nextSpeakers = devices.filter(listeningAudio);
      for (const update of reading.devices.values()) {
        nextSpeakers = updateSpeakers(nextSpeakers, update);
      }
      setHearing(reading.hearing ?? nextHearing);
      setSpeakers(nextSpeakers);
      setRooms(reading.rooms ?? places.rooms);
      setHasFailed(false);
    } catch {
      if (pending.current === reading) setHasFailed(true);
    } finally {
      if (pending.current === reading) pending.current = undefined;
    }
  }, [client]);

  const reload = useCallback(
    () => Promise.all([load(), loadModel()]),
    [load, loadModel],
  );

  useEffect(() => {
    const unsubscribe = client.subscribe({
      refresh: () => void reload(),
      message(message) {
        const reading = pending.current;
        if (message.type === "hearing") {
          if (reading) reading.hearing = message.hearing;
          setHearing(message.hearing);
        } else if (message.type === "places") {
          if (reading) reading.rooms = message.places.rooms;
          setRooms(message.places.rooms);
        } else if (message.type === "device") {
          reading?.devices.set(message.id, message);
          setSpeakers((current) =>
            current ? updateSpeakers(current, message) : current,
          );
        } else if (message.type === "models.source") {
          setModel(undefined);
          void loadModel();
        }
      },
    });
    void reload();
    return () => {
      pending.current = undefined;
      modelRead.current++;
      unsubscribe();
    };
  }, [client, loadModel, reload]);

  const sorted = useMemo(() => {
    const byName = compare(language);
    return speakers && [...speakers].sort((a, b) => byName(a.name, b.name));
  }, [language, speakers]);
  const roomName = useCallback(
    (id: string | null) => rooms.find((room) => room.id === id)?.name ?? null,
    [rooms],
  );
  const modelState = !model
    ? "unknown"
    : !model.source
      ? "none"
      : model.source.downSince
        ? "down"
        : "ready";

  return {
    hearing,
    speakers: sorted,
    roomName,
    model,
    modelState,
    hasFailed,
    reload,
  };
}
