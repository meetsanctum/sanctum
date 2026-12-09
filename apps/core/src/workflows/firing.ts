import type { WorkflowNode } from "@meetsanctum/app-sdk";

import type { EmittedEvent } from "../app-host/app-work.js";
import type { DeviceChange } from "../devices/devices.js";
import { placeKey, type MotionChange } from "../devices/motion.js";
import type { Press } from "../devices/presses.js";
import { storedKind } from "../devices/views.js";
import type { EntityChange } from "../entities/entities.js";
import type { Engine, WorkflowRow } from "./engine.js";
import { changeFires, sameValue, statePasses } from "./graph.js";
import { comparedState } from "./media.js";
import type {
  CycleTriggerConfig,
  DeviceTriggerConfig,
  EntityTriggerConfig,
  MotionTriggerConfig,
  NoMotionTriggerConfig,
  PressTriggerConfig,
} from "./core-pieces.js";
import type { Pieces } from "./pieces.js";
import type { Timers } from "./timers.js";

// What starts a workflow other than a timer or Run: an app's event, a
// device's change, motion in a place, a remote's press and an app's entity
// changing, each matched against the triggers of the workflows that may run.
// A workflow an app keeps runs only while the app runs and its grants cover
// it: not while the app is absent or paused, or the workflow suspended
// (kept-grants.ts). A place's motion, as Motion keeps it, starts motion
// triggers as the place goes from no motion to motion, once, however many
// sensors see it, and sets no-motion triggers' timers (timers.ts). A device
// trigger that asks for its change to hold (forSeconds) waits that long in
// memory, and lets it go if the device changes back before: a wait of
// seconds that a restart forgets, as the change it waited on is forgotten.
// A machine's cycle starts cycle triggers as it starts running and as it
// finishes, from a cycle the core knew.

export function createFiring(options: {
  rows: () => WorkflowRow[];
  pieces: Pieces;
  engine: Pick<Engine, "fire">;
  // Whether a workflow's triggers may start it now.
  mayRun: (workflow: WorkflowRow) => boolean;
  timers: Pick<Timers, "quiet">;
}) {
  const { pieces, engine } = options;
  const parsed = <T>(node: WorkflowNode) => pieces.parse<T>(node);

  type DeviceData = Record<string, unknown> & {
    device: string;
    capability: string;
  };
  type Match = {
    hold: Hold;
    node: string;
    data: DeviceData;
    config: DeviceTriggerConfig;
  };
  type Hold = {
    workflow: string;
    timer: ReturnType<typeof setTimeout>;
    matches: Map<string, Match>;
  };
  // Each pending trigger is tracked per capability. Matches from one report
  // that are due together share a timer and start one run.
  const pending = new Map<string, Match>();
  // A reading a part can't have is no change to a trigger: while a part is
  // in a reading error, what it says to triggers keeps its last good
  // reading, so the reading after the error is compared with the one
  // before it. Kept by device and part only while the error lasts.
  const beforeErrors = new Map<string, Map<string, unknown>>();

  // What a part says to triggers: what it reports, with a reading it can't
  // have replaced by the last good one. A sensor reports nothing else; a
  // thermostat's mode, targets and action still count.
  function triggerState(
    capability: { observed: unknown; readingError: boolean },
    lastGood: unknown,
  ) {
    if (!capability.readingError) return capability.observed;
    if (capability.observed === null) return lastGood;
    const last = lastGood as { temperature?: unknown } | null;
    return {
      ...(capability.observed as Record<string, unknown>),
      temperature: last?.temperature ?? null,
    };
  }

  function lastStateOf(change: DeviceChange, device: string, part: string) {
    const remembered = beforeErrors.get(device);
    return remembered?.has(part)
      ? remembered.get(part)
      : (change.before?.capabilities.find((each) => each.id === part)
          ?.observed ?? null);
  }
  let started = false;

  function letGo(key: string, { hold }: Match) {
    pending.delete(key);
    hold.matches.delete(key);
    if (hold.matches.size === 0) {
      clearTimeout(hold.timer);
    }
  }

  function waitFor(
    groups: Map<string, Hold>,
    workflow: WorkflowRow,
    node: WorkflowNode,
    config: DeviceTriggerConfig,
    seconds: number,
    data: DeviceData,
  ) {
    const key = JSON.stringify([
      workflow.id,
      node.id,
      data.device,
      data.capability,
    ]);
    if (!started || pending.has(key)) {
      return;
    }
    const group = JSON.stringify([workflow.id, seconds]);
    let hold = groups.get(group);
    if (!hold) {
      const matches = new Map<string, Match>();
      const timer = setTimeout(() => {
        for (const key of matches.keys()) pending.delete(key);
        const current = options.rows().find((each) => each.id === workflow.id);
        if (
          !current?.enabled ||
          current.version !== workflow.version ||
          !options.mayRun(current)
        ) {
          return;
        }
        const nodes = new Set<string>();
        let first: DeviceData | undefined;
        for (const match of matches.values()) {
          first ??= match.data;
          nodes.add(match.node);
        }
        if (first)
          engine.fire(current, { nodes: [...nodes], key: null, data: first });
      }, seconds * 1000);
      hold = { workflow: workflow.id, timer, matches };
      groups.set(group, hold);
    }
    const match = { hold, node: node.id, data, config };
    hold.matches.set(key, match);
    pending.set(key, match);
  }

  // Each running workflow's trigger nodes that a firing matches.
  function matching(
    match: (workflow: WorkflowRow, node: WorkflowNode) => boolean,
  ) {
    return options.rows().flatMap((workflow) => {
      if (!workflow.enabled || !options.mayRun(workflow)) {
        return [];
      }
      const nodes = workflow.graph.nodes.filter(
        (node) => node.kind === "trigger" && match(workflow, node),
      );
      return nodes.length > 0 ? [{ workflow, nodes }] : [];
    });
  }

  // A place's motion changed (motion.ts): its no-motion triggers' timers
  // follow it, and its motion triggers fire as it goes from no motion to
  // motion, once, however many sensors see it, when a sensor's own report
  // made it. A sensor moved or a change of the places fires nothing, since
  // nobody moved.
  function motionChanged({ places, sensedBy }: MotionChange) {
    const changes = new Map(
      places.map((change) => [placeKey(change.place), change]),
    );
    const fired = matching((workflow, node) => {
      if (node.app || (node.piece !== "motion" && node.piece !== "noMotion")) {
        return false;
      }
      if (node.piece === "noMotion") {
        const config = parsed<NoMotionTriggerConfig>(node);
        const change = config && changes.get(placeKey(config.place));
        if (change) {
          options.timers.quiet(workflow, node, change.after, config.forMinutes);
        }
        return false;
      }
      const config = parsed<MotionTriggerConfig>(node);
      const change = config && changes.get(placeKey(config.place));
      return (
        change !== undefined &&
        sensedBy !== null &&
        !change.before.motion &&
        change.after.motion
      );
    });
    for (const { workflow, nodes } of fired) {
      engine.fire(workflow, {
        nodes: nodes.map((node) => node.id),
        key: null,
        data: { device: sensedBy, motion: true },
      });
    }
  }

  // A machine's cycle changed (devices/cycles.ts): it starts as it goes to
  // running, and finishes as it goes from running to finished. One found
  // running, or added, has not just started; one cut short has not
  // finished.
  function cycleChanged(change: DeviceChange) {
    const { before, after } = change;
    if (!before || !after) return;
    const was = before.cycle;
    const now = after.cycle;
    const event =
      now?.state === "running" &&
      !(was?.state === "running" && was.since === now.since)
        ? "starts"
        : now?.state === "finished" && was?.state === "running"
          ? "finishes"
          : null;
    if (!event) return;
    const fired = matching((_workflow, node) => {
      if (node.app || node.piece !== "cycle") return false;
      const config = parsed<CycleTriggerConfig>(node);
      return config?.device === after.id && config.event === event;
    });
    for (const { workflow, nodes } of fired) {
      engine.fire(workflow, {
        nodes: nodes.map((node) => node.id),
        key: null,
        data: { device: after.id, event, since: now!.since },
      });
    }
  }

  return {
    /**
     * An event an app emitted: it starts at most one run of each workflow
     * whose triggers match it, by the fields their configs set.
     */
    appEvent(event: EmittedEvent) {
      const fired = matching((_workflow, node) => {
        if (node.app !== event.app) {
          return false;
        }
        const piece = pieces.find(node);
        if (!piece || piece.app === null || piece.kind !== "trigger") {
          return false;
        }
        const config = parsed<Record<string, unknown>>(node);
        const payload = (event.payload ?? {}) as Record<string, unknown>;
        return (
          piece.trigger.event === event.event &&
          config !== undefined &&
          Object.entries(config).every(
            ([field, value]) =>
              value === undefined || sameValue(value, payload[field]),
          )
        );
      });
      for (const { workflow, nodes } of fired) {
        engine.fire(workflow, {
          nodes: nodes.map((node) => node.id),
          key: `event:${event.id}`,
          data: { event: event.event, payload: event.payload },
        });
      }
    },

    /**
     * A device's change: `device` triggers compare what each capability
     * reported before and after, and `cycle` triggers its cycle.
     */
    deviceChanged(change: DeviceChange) {
      const after = change.after;
      const id = (after ?? change.before)?.id;
      // A change undone lets the triggers waiting on it go: a device gone,
      // or a state that no longer passes.
      for (const [key, held] of pending) {
        if (held.data.device !== id) {
          continue;
        }
        const capability = after?.capabilities.find(
          (each) => each.id === held.data.capability,
        );
        if (
          !capability ||
          !statePasses(
            held.config,
            comparedState(
              capability.kind,
              triggerState(
                capability,
                lastStateOf(change, held.data.device, capability.id),
              ),
              held.config.loadingIsPlaying,
            ),
          )
        ) {
          letGo(key, held);
        }
      }
      if (!after) {
        if (id) beforeErrors.delete(id);
        return;
      }
      cycleChanged(change);
      const errors = new Map<string, unknown>();
      const changed = after.capabilities.flatMap((capability) => {
        const before = lastStateOf(change, after.id, capability.id);
        const now = triggerState(capability, before);
        if (capability.readingError) errors.set(capability.id, now);
        return sameValue(before, now) ? [] : [{ capability, before, now }];
      });
      if (errors.size > 0) beforeErrors.set(after.id, errors);
      else beforeErrors.delete(after.id);
      if (changed.length === 0) {
        return;
      }
      const seen = new Map<string, (typeof changed)[number]>();
      const groups = new Map<string, Hold>();
      const fired = matching((workflow, node) => {
        if (node.app || node.piece !== "device") {
          return false;
        }
        const config = parsed<DeviceTriggerConfig>(node);
        if (!config || (config.device && config.device !== after.id)) {
          return false;
        }
        const matches = ({
          capability,
          before,
          now,
        }: (typeof changed)[number]) =>
          (!config.capability || config.capability === capability.id) &&
          (!config.kind ||
            config.kind === capability.kind ||
            (config.kind === "switch" &&
              storedKind(after, capability) === "switch")) &&
          changeFires(
            config,
            comparedState(capability.kind, before, config.loadingIsPlaying),
            comparedState(capability.kind, now, config.loadingIsPlaying),
          );
        if (config.forSeconds !== undefined) {
          for (const { capability, before, now } of changed.filter(matches)) {
            waitFor(groups, workflow, node, config, config.forSeconds, {
              device: after.id,
              capability: capability.id,
              kind: capability.kind,
              before,
              after: now,
            });
          }
          return false;
        }
        const hit = changed.find(matches);
        if (hit && !seen.has(workflow.id)) {
          seen.set(workflow.id, hit);
        }
        return hit !== undefined;
      });
      for (const { workflow, nodes } of fired) {
        const { capability, before, now } = seen.get(workflow.id)!;
        engine.fire(workflow, {
          nodes: nodes.map((node) => node.id),
          key: null,
          data: {
            device: after.id,
            capability: capability.id,
            kind: capability.kind,
            before,
            after: now,
          },
        });
      }
    },

    /**
     * A remote's press, which no capture holds: it starts at most one run
     * of each workflow with a `press` trigger for that remote and action,
     * once for each press.
     */
    pressed(press: Pick<Press, "id" | "device" | "capability" | "action">) {
      const { device, capability, action } = press;
      const fired = matching((_workflow, node) => {
        if (node.app || node.piece !== "press") {
          return false;
        }
        const config = parsed<PressTriggerConfig>(node);
        return (
          config !== undefined &&
          config.device === device.id &&
          (!config.capability || config.capability === capability) &&
          (!config.action || config.action === action)
        );
      });
      for (const { workflow, nodes } of fired) {
        engine.fire(workflow, {
          nodes: nodes.map((node) => node.id),
          key: `press:${press.id}`,
          data: { device: device.id, capability, action },
        });
      }
    },

    motionChanged,

    start() {
      started = true;
    },

    /** Cancels a workflow's holds when its graph changes or it turns off. */
    forget(workflow: string) {
      for (const [key, match] of pending) {
        if (match.hold.workflow === workflow) letGo(key, match);
      }
    },

    /** Lets every held trigger go, as workflows stop. */
    stop() {
      started = false;
      beforeErrors.clear();
      for (const [key, match] of pending) {
        letGo(key, match);
      }
    },

    /**
     * An app's entity changed: `entity` triggers compare its state before
     * and after by the rules of `device` triggers. One that went fires
     * nothing, and a key that changed type is a new entity of its new type.
     */
    entityChanged(change: EntityChange) {
      const { app, key, after } = change;
      if (!after) {
        return;
      }
      const { type } = after;
      const before = change.before?.type === type ? change.before.state : null;
      const fired = matching((_workflow, node) => {
        if (node.app || node.piece !== "entity") {
          return false;
        }
        const config = parsed<EntityTriggerConfig>(node);
        return (
          config !== undefined &&
          (!config.type || config.type === type) &&
          (!config.app || config.app === app) &&
          (!config.key || config.key === key) &&
          changeFires(config, before, after.state)
        );
      });
      for (const { workflow, nodes } of fired) {
        engine.fire(workflow, {
          nodes: nodes.map((node) => node.id),
          key: null,
          data: { type, app, key, before, after: after.state },
        });
      }
    },
  };
}
