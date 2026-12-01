import type { FoundDevice, PairingInfo } from "@meetsanctum/app-sdk";
import type { LiveFeed } from "@meetsanctum/ui-sdk";
import { useEffect, useState } from "react";

import { coreJson } from "./core-fetch";

// Adding devices as the core says it now, read whenever the shell refreshes
// its live feed and kept current by it in between: what drivers found and
// could add, and which drivers let devices join. Settings → Devices counts
// what waits to be added and lists it on each category's page, and Add
// devices lists it too.

export function useAdding(live: LiveFeed) {
  const [adding, setAdding] = useState<PairingInfo>();
  useEffect(() => {
    let isCurrent = true;
    let revision = 0;
    const read = () => {
      const requested = ++revision;
      void coreJson<PairingInfo>("/api/devices/pairing")
        .then((info) => {
          if (isCurrent && requested === revision) setAdding(info);
        })
        .catch(() => undefined);
    };
    read();
    const unsubscribe = live.subscribe({
      message(message) {
        if (message.type === "pairing") {
          revision += 1;
          setAdding(message.pairing);
        }
      },
      refresh: read,
    });
    return () => {
      isCurrent = false;
      unsubscribe();
    };
  }, [live]);
  return adding;
}

/**
 * Whether a found device can be added: one its app lists with a refusal,
 * such as a kind it doesn't support, is shown but not counted. A core from
 * before says no refusal.
 */
export const canAdd = (found: Pick<FoundDevice, "refusal">) =>
  (found.refusal ?? null) === null;

/** Which device an app can't add and why, in the app's words. */
export function cantAddLabel(found: FoundDevice) {
  const which = found.description
    ? `${found.name}, ${found.description}`
    : found.name;
  const why = found.refusal ? found.refusals[found.refusal] : undefined;
  return `${which}: ${why ?? "not supported"}`;
}
