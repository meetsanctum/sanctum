import type { LightsPlace, LightsResult, Places } from "@meetsanctum/app-sdk";
import { useCallback, useRef } from "react";

const keyOf = (place: LightsPlace) =>
  place.kind === "room" || place.kind === "floor"
    ? `${place.kind}:${place.id}`
    : undefined;

// The core skips lights already in the requested state. Room and floor
// requests that share lights go to the core in the order they were made.
export function useLightsQueue(places: Places | undefined) {
  const pending = useRef(new Map<string, Promise<LightsResult>>());
  const waitingFor = useCallback(
    (place: LightsPlace) => {
      const key = keyOf(place);
      if (key === undefined || pending.current.size === 0) return [];
      const keys = [key];
      if (place.kind === "room") {
        const floorId = places?.rooms.find(
          (room) => room.id === place.id,
        )?.floorId;
        if (floorId != null) keys.push(`floor:${floorId}`);
      } else if (place.kind === "floor") {
        for (const room of places?.rooms ?? []) {
          if (room.floorId === place.id) keys.push(`room:${room.id}`);
        }
      }
      return keys.flatMap((key) => {
        const request = pending.current.get(key);
        return request ? [request] : [];
      });
    },
    [places],
  );

  const inTurn = useCallback(
    async (place: LightsPlace, request: () => Promise<LightsResult>) => {
      const key = keyOf(place);
      if (key === undefined) return request();
      const previous = waitingFor(place);
      const result = previous.length
        ? Promise.allSettled(previous).then(request)
        : request();
      pending.current.set(key, result);
      try {
        return await result;
      } finally {
        if (pending.current.get(key) === result) pending.current.delete(key);
      }
    },
    [waitingFor],
  );

  return { inTurn, waitingFor };
}
