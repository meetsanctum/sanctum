import type { Me } from "@meetsanctum/auth-protocol";
import { useEffect, useSyncExternalStore } from "react";

import { chooseDrawing, isDrawingChoices } from "./effects";
import { getShell } from "./shell";

// Reduce effects and Reduce motion for this client, and whether its rooms'
// pages lead with a big lights switch, as set on any client (Settings →
// Linked Devices): the core keeps them, and they arrive in Me, and this
// device keeps a copy, so its first frame and the screens before it is
// paired draw as set too.

const preferenceKey = "drawing";
let drawingFromMe = false;

// The big lights switch, off until it is turned on, and what is drawn with
// it, told when it changes.
let bigLightsSwitch = false;
const bigLightsSwitchListeners = new Set<() => void>();

function chooseBigLightsSwitch(on: boolean) {
  if (on === bigLightsSwitch) return;
  bigLightsSwitch = on;
  for (const listener of bigLightsSwitchListeners) listener();
}

const subscribeBigLightsSwitch = (listener: () => void) => {
  bigLightsSwitchListeners.add(listener);
  return () => {
    bigLightsSwitchListeners.delete(listener);
  };
};

/** Whether a room's page on this device leads with a big lights switch. */
export function useBigLightsSwitch() {
  return useSyncExternalStore(
    subscribeBigLightsSwitch,
    () => bigLightsSwitch,
    () => false,
  );
}

/** The copy this device keeps, applied as soon as it is read. */
export async function followStoredDrawing() {
  try {
    const stored = await getShell().preferences.get(preferenceKey);
    if (drawingFromMe) return;
    const choices: unknown = stored && JSON.parse(stored);
    if (isDrawingChoices(choices)) {
      chooseDrawing({
        reduceEffects: choices.reduceEffects,
        reduceMotion: choices.reduceMotion,
      });
      // A copy kept before the big lights switch has none: it stays off.
      chooseBigLightsSwitch(
        "bigLightsSwitch" in choices && choices.bigLightsSwitch === true,
      );
    }
  } catch {
    // A copy it can't read is left to Me.
  }
}

/** Draws as Me says, and keeps a copy. */
export function useDrawing(me: Me | undefined) {
  const reduceEffects = me?.client.reduceEffects;
  const reduceMotion = me?.client.reduceMotion;
  // A core from before the big lights switch doesn't say it: it is off.
  const bigSwitch = me?.client.bigLightsSwitch === true;

  useEffect(() => {
    // A core from before the two were switches says something else.
    const choices = { reduceEffects, reduceMotion };
    if (!isDrawingChoices(choices)) return;
    drawingFromMe = true;
    chooseDrawing(choices);
    chooseBigLightsSwitch(bigSwitch);
    void getShell()
      .preferences.set(
        preferenceKey,
        JSON.stringify({ ...choices, bigLightsSwitch: bigSwitch }),
      )
      .catch(() => undefined);
  }, [reduceEffects, reduceMotion, bigSwitch]);
}
