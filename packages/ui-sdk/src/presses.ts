import {
  buttonLabel,
  pressCaptureDurationMs,
  pressLabel,
  pressParts,
  pressPhrase,
  type LivePress,
  type PressCapture,
} from "@meetsanctum/app-sdk";

import type { Language } from "@meetsanctum/app-sdk/languages";

import type { CoreBridge } from "./client";

// A remote's presses on screen: its presses by button, and capturing the
// next presses while someone picks one, as binding a button to a mood or
// choosing a press trigger does. What each action and button is called comes
// from app-sdk, which apps' pages read here, as they import only ui-sdk at
// run time.

export { buttonLabel, pressLabel, pressPhrase };

/** One of a remote's buttons, by its label, with its presses; none named on a remote with one. */
export type PressGroup = {
  button: string | null;
  presses: { action: string; label: string; phrase?: string }[];
};

/**
 * A remote's presses by button, where it names more than one, such as a
 * Hue dimmer's on, up, down and off buttons, each with its press and hold.
 * A remote with one button, or whose actions name none, is one group.
 * English unless a language is given.
 */
export function pressGroups(
  actions: readonly string[],
  language: Language = "en",
): PressGroup[] {
  const buttons = new Set(actions.map((action) => pressParts(action).button));
  if (buttons.size < 2 || buttons.has(null)) {
    return [
      {
        button: null,
        presses: actions.map((action) => ({
          action,
          label: pressLabel(action, language),
        })),
      },
    ];
  }
  const groups = new Map<string, PressGroup>();
  for (const action of actions) {
    const { button, press } = pressParts(action);
    const group = groups.get(button!) ?? {
      button: buttonLabel(button!, language),
      presses: [],
    };
    group.presses.push({
      action,
      label: pressLabel(press, language),
      phrase: pressPhrase(press, language),
    });
    groups.set(button!, group);
  }
  return [...groups.values()];
}

/**
 * A press as its own page names it among its remote's: "Up button, hold"
 * where the remote has several buttons, "Double press" where it has one.
 * Uses the group's wording when it has the action, otherwise English
 * unless a language is given.
 */
export function pressTitle(
  action: string,
  groups: readonly PressGroup[],
  language: Language = "en",
) {
  for (const group of groups) {
    const press = group.presses.find((each) => each.action === action);
    if (press) {
      return group.button
        ? `${group.button}, ${press.phrase ?? press.label.toLowerCase()}`
        : press.label;
    }
  }
  return pressLabel(action, language);
}

export type PressCaptureListener = {
  /** A press of the remote, which no workflow or app heard. */
  press(press: LivePress): void;
  /**
   * The capture ended without being stopped: after five minutes, or when
   * it could not start or the core no longer held it, as after a restart,
   * which a press reaching workflows shows. Start another to go on.
   */
  ended?(reason: "expired" | "failed"): void;
};

/**
 * Captures a remote's presses until it is stopped, for five minutes at
 * most: the core holds them back from workflows and apps meanwhile, and
 * each reaches the listener instead. Every client may, shared ones too.
 * For an app's page, the capture is the app's too, and ends when the app
 * pauses or may no longer read remotes' buttons.
 */
export function capturePresses(
  bridge: Pick<CoreBridge, "json" | "live">,
  device: string,
  listener: PressCaptureListener,
  app?: string,
) {
  let capture: PressCapture | undefined;
  let pendingPress: LivePress | undefined;
  let isStopped = false;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  const requestedAt = performance.now();
  // Only presses the core held back: before it has, they reached
  // workflows too.
  const unsubscribe = bridge.live.subscribe({
    message(message) {
      if (!isStopped && message.type === "press" && message.device === device) {
        if (!capture) {
          // The live event may beat the HTTP start response. Keep the
          // latest suppressed press until we know this capture's lifetime.
          if (message.isCaptured) pendingPress = message;
          return;
        }
        // Browser timers can be delayed while a tab sleeps. Both times
        // here come from the core, so its expiry still wins.
        if (Date.parse(message.at) >= Date.parse(capture.until)) {
          end("expired");
          return;
        }
        // The WebSocket may deliver an earlier, uncaptured press after
        // the HTTP start response. Only the core knows it was suppressed.
        if (message.isCaptured) {
          listener.press(message);
        } else if (
          Date.parse(message.at) >=
          Date.parse(capture.until) - pressCaptureDurationMs
        ) {
          // One from after the capture began reached workflows: the core
          // no longer holds it, as after a restart. A refresh of the live
          // feed, which the shell makes every so often, says nothing of
          // that, so it ends nothing.
          end("failed");
        }
      }
    },
  });

  function end(reason: "expired" | "failed") {
    if (isStopped) return;
    isStopped = true;
    pendingPress = undefined;
    clearTimeout(expiry);
    unsubscribe();
    // The local deadline counts request time too, so it may precede the
    // server's expiry. Release any remaining suppression.
    if (capture) void release(capture.id).catch(() => undefined);
    listener.ended?.(reason);
  }

  async function release(id: string) {
    await bridge.json("/api/devices/capture/stop", {
      method: "POST",
      json: { id },
    });
    if (capture?.id === id) capture = undefined;
  }

  // The capture, once the core has answered: true once it began. What
  // follows, timers and a press held meanwhile, is apart, so a listener
  // that throws on that press fails as the page's own and never holds up
  // a stop.
  const starting = bridge
    .json<PressCapture>("/api/devices/capture/start", {
      method: "POST",
      json: { device, ...(app && { app }) },
    })
    .then(
      (started) => {
        capture = started;
        return true;
      },
      () => false,
    );
  void starting.then((isStarted) => {
    if (!isStarted) {
      if (!isStopped) end("failed");
      return;
    }
    if (isStopped || !capture) return;
    const started = capture;
    expiry = setTimeout(
      () => end("expired"),
      // The two machines' clocks need not agree. Count elapsed time
      // against their shared lifetime, including the start request.
      Math.max(0, pressCaptureDurationMs - (performance.now() - requestedAt)),
    );
    if (pendingPress) {
      const held = pendingPress;
      pendingPress = undefined;
      const at = Date.parse(held.at);
      const until = Date.parse(started.until);
      if (at >= until - pressCaptureDurationMs && at < until) {
        listener.press(held);
      }
    }
  });

  return {
    /** Ends the capture. A failed release rejects and can be retried. */
    async stop() {
      isStopped = true;
      pendingPress = undefined;
      clearTimeout(expiry);
      unsubscribe();
      // A stop is complete only once even a pending start has been
      // released. Its failure then rejects this same, retryable stop.
      await starting;
      if (capture) {
        await release(capture.id);
      }
    },
  };
}
