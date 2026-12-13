import {
  ActionError,
  createAppContext,
  entityTypeOf,
  type ActionDefinition,
  type ActionInput,
  type ActionOutput,
  type Actor,
  type CoreCalls,
  type CoreEvent,
  type CoreEventHandlers,
  type DeviceInfo,
  type DeviceCommand,
  type EntityPublication,
  type Job,
  type JobRequest,
  type Places,
  type WorkflowInfo,
  permissionIds,
  picked,
} from "@meetsanctum/app-sdk";
import { createTestStorage } from "@meetsanctum/app-testkit";
import { fileURLToPath } from "node:url";
import { onTestFinished } from "vitest";

import moodsApp, { moodsPublished } from "../../src/index.js";
import { lightCapability, places } from "./home.js";

// A core for the tests that start Moods: its own database, migrated as the
// core migrates it; the places and devices a test changes; and the
// entities Moods publishes, checked against its types as the core checks
// them. It keeps Moods' start context's handlers, as the app host does,
// and hands them what a test changes, as Moods may read it.

const migrationsFolder = fileURLToPath(
  new URL("../../migrations", import.meta.url),
);
const alex: Actor = { kind: "user", id: "alex" };
const itself: Actor = { kind: "app", id: moodsApp.id };

export function startableHome(options: { devices?: DeviceInfo[] } = {}) {
  const storage = createTestStorage({ migrationsFolder });
  onTestFinished(() => storage.close());
  const state = {
    places: structuredClone(places) as Places,
    devices: structuredClone(options.devices ?? []),
    followed: [] as string[],
    // What the home has of Moods', by key, as the core keeps it.
    entities: new Map<string, EntityPublication>(),
    // How often Moods published a mood, an unchanged state included.
    publications: 0,
    // While true, the core refuses to publish or take out entities.
    refusing: false,
    // Held, the next read of the devices waits until it is let go.
    hold: null as { reached: () => void; until: Promise<void> } | null,
    // How often Moods read every device from the core.
    deviceReads: 0,
    // How many statements Moods ran that write to its database.
    writes: 0,
    // A one-shot failure of that read.
    failDeviceReads: 0,
    // Held, the next publication waits until it is let go.
    holdPublication: null as {
      reached: () => void;
      until: Promise<void>;
    } | null,
    // The workflows Moods keeps, by key, as the core keeps them.
    workflows: new Map<string, WorkflowInfo>(),
    // A one-shot failure for tests of app data/workflow reconciliation.
    failWorkflowPuts: 0,
    // Moods' jobs, by key, as the core keeps them.
    jobs: new Map<string, JobRequest>(),
    scheduledJobs: [] as JobRequest[],
    // The commands Moods sent, as itself or for the caller.
    commands: [] as DeviceCommand[],
    // What the household lets Moods do: all it asks for unless a test
    // takes some away (grant()).
    granted: permissionIds(moodsApp.permissions),
    // Grows with each change to what Moods may do, as the core's does.
    revision: 0,
    // Stands in for what the core's read of the devices showed, as when
    // the grants changed and back while it ran.
    readDevices: null as ((devices: DeviceInfo[]) => DeviceInfo[]) | null,
  };
  // A device as Moods may see it: only the capabilities of the kinds it
  // may read, and none at all without any.
  const reads = (kind: string) =>
    state.granted.includes(`devices.read:${kind}`) ||
    state.granted.includes(`devices.control:${kind}`);
  const seen = (device: DeviceInfo) => {
    const capabilities = device.capabilities.filter((each) => reads(each.kind));
    return capabilities.length > 0 ? { ...device, capabilities } : null;
  };
  const keepsWorkflows = () => {
    if (!state.granted.includes("workflows.manage")) {
      throw new Error("Moods does not hold workflows.manage");
    }
  };
  const handlers: CoreEventHandlers = new Map();
  const unused = async (): Promise<never> => {
    throw new Error("not in this test");
  };
  const core: CoreCalls = {
    query(query) {
      if (/^\s*(insert|update|delete|replace)\b/i.test(query.sql)) {
        state.writes += 1;
      }
      return storage.query(query);
    },
    serviceConnection: unused,
    settings: unused,
    permissions: async () => [...state.granted],
    permissionsRevision: async () => state.revision,
    register: unused,
    report: unused,
    async device(id) {
      const found = state.devices.find((device) => device.id === id);
      const shown = found && seen(found);
      if (!shown) throw new ActionError("not_found");
      return structuredClone(shown);
    },
    location: unused,
    async publish(entity) {
      if (state.refusing) throw new Error("The core is stopping");
      const type = entityTypeOf(moodsApp, entity.type);
      if (!type) throw new Error(`Moods does not provide ${entity.type}`);
      type.state.parse(entity.state);
      if (entity.type === "mood") state.publications += 1;
      const hold = state.holdPublication;
      state.holdPublication = null;
      if (hold) {
        hold.reached();
        await hold.until;
      }
      // Named in the home's language, as the core names it.
      state.entities.set(entity.key, {
        ...structuredClone(entity),
        name: picked(entity.name, state.places.home.language ?? "en"),
      });
    },
    async unpublish(key) {
      if (state.refusing) throw new Error("The core is stopping");
      state.entities.delete(key);
    },
    entities: unused,
    // Its own, as the core keeps them.
    async ownEntities(type) {
      return [...state.entities.values()]
        .filter((entity) => type === undefined || entity.type === type)
        .map((entity) => ({
          app: moodsApp.id,
          key: entity.key,
          type: entity.type,
          name: picked(entity.name, "en"),
          state: structuredClone(entity.state),
          updatedAt: new Date(0).toISOString(),
        }));
    },
    fetch: unused,
    people: unused,
    places: async () => structuredClone(state.places),
    async historyStatistics() {
      throw new Error("No sensor history");
    },
    async outsideTemperature() {
      return null;
    },
    async outsideHistory() {
      throw new Error("No outside temperature history");
    },
    async devices() {
      state.deviceReads += 1;
      if (state.failDeviceReads > 0) {
        state.failDeviceReads -= 1;
        throw new Error("device read failed");
      }
      const hold = state.hold;
      state.hold = null;
      if (hold) {
        hold.reached();
        await hold.until;
      }
      const shown = structuredClone(
        state.devices.flatMap((device) => seen(device) ?? []),
      );
      return state.readDevices ? state.readDevices(shown) : shown;
    },
    async command(command) {
      state.commands.push(structuredClone(command));
      return lightCapability({ on: true });
    },
    present: unused,
    press: unused,
    release: unused,
    emit: unused,
    async follow(name) {
      const allowed =
        name === "permissions.changed" ||
        (name.startsWith("place.")
          ? state.granted.includes("places.read")
          : state.granted.includes("devices.control:light"));
      if (!allowed) throw new Error(`Moods may not follow ${name}`);
      state.followed.push(name);
    },
    async scheduleJob(job) {
      state.scheduledJobs.push(structuredClone(job));
      state.jobs.set(job.key, structuredClone(job));
      return { ...job, nextAt: null } as Job;
    },
    async cancelJob(key) {
      state.jobs.delete(key);
    },
    jobs: async () =>
      [...state.jobs.values()].map((job) => ({ ...job, nextAt: null }) as Job),
    async putWorkflow({ key, name, graph }) {
      keepsWorkflows();
      if (state.failWorkflowPuts > 0) {
        state.failWorkflowPuts -= 1;
        throw new Error("workflow put failed");
      }
      const workflow = {
        id: key,
        name,
        enabled: true,
        runMode: "queued",
        graph,
        version: 1,
        createdBy: null,
        app: moodsApp.id,
        appKey: key,
        problems: [],
        warnings: [],
        suspended: [],
        lastRun: null,
        nextRun: null,
        createdAt: "2026-10-30T12:00:00.000Z",
        updatedAt: "2026-10-30T12:00:00.000Z",
      } as WorkflowInfo;
      state.workflows.set(key, workflow);
      return workflow;
    },
    async removeWorkflow(key) {
      keepsWorkflows();
      state.workflows.delete(key);
    },
    async workflows() {
      keepsWorkflows();
      return [...state.workflows.values()];
    },
    firmware: unused,
    joining: unused,
    problem: unused,
    found: unused,
    secret: unused,
    putSecret: unused,
    removeSecret: unused,
    putBlob: unused,
    modelSource: unused,
    openModel: unused,
    readModel: unused,
    cancelModel: unused,
    hostResources: unused,
    homeClock: async () => ({
      timeZone: state.places.home.timeZone ?? "UTC",
      hourCycle: state.places.home.hourCycle,
    }),
    aiTools: unused,
    callAiTool: unused,
    replyRequest: unused,
    progressRequest: unused,
    openListen: unused,
    sendListen: unused,
    readListen: unused,
    closeListen: unused,
    log() {},
  };
  const context = (actor: Actor) => {
    const forbidden = async () => {
      throw new ActionError("forbidden");
    };
    return createAppContext({
      appId: moodsApp.id,
      actor,
      core:
        actor.kind === "assistant-run"
          ? {
              ...core,
              scheduleJob: forbidden,
              cancelJob: forbidden,
              putWorkflow: forbidden,
              removeWorkflow: forbidden,
            }
          : core,
      handlers: actor === itself ? handlers : undefined,
    });
  };

  // An event, as the core hands it: done once its handlers are.
  async function handOnly(event: CoreEvent) {
    if (!state.followed.includes(event.name)) return;
    for (const handler of handlers.get(event.name) ?? []) {
      await handler(structuredClone(event));
    }
  }

  // An event and what follows from it: the moods it changed are published
  // apart from its handler, once their pass comes.
  async function hand(event: CoreEvent) {
    await handOnly(event);
    await moodsPublished();
  }

  // A device's change as its event, without what follows from it.
  function changed(id: string, change: (device: DeviceInfo) => void) {
    const index = state.devices.findIndex((each) => each.id === id);
    const before = state.devices[index]!;
    const device = structuredClone(before);
    change(device);
    state.devices[index] = device;
    return { name: "device.changed" as const, device, before };
  }

  return {
    core,
    storage,
    state,
    start: () => moodsApp.start!(context(itself), { reason: "started" }),
    // As the core does once it restarted while Moods ran on.
    resume: () => moodsApp.resume!(context(itself), { reason: "started" }),
    // A context acting as Moods itself, as its jobs and syncs run.
    context: () => context(itself),
    // As the core calls an action: its input and output checked.
    async call<Action extends ActionDefinition>(
      action: Action,
      input: ActionInput<Action>,
      actor: Actor = alex,
    ): Promise<ActionOutput<Action>> {
      return action.output.parse(
        await action.run(context(actor), action.input.parse(input)),
      ) as ActionOutput<Action>;
    },
    hand,
    // The household grants Moods a permission it asks for, or takes it
    // away; the core tells Moods, as it tells a running app.
    async grant(permission: string, granted: boolean) {
      const before = [...state.granted];
      state.granted = permissionIds(moodsApp.permissions).filter((each) =>
        each === permission ? granted : before.includes(each),
      );
      state.revision += 1;
      await hand({
        name: "permissions.changed",
        granted: [...state.granted],
        before,
      });
    },
    // Someone deletes a room; the core tells Moods only when it follows.
    async deleteRoom(roomId: string) {
      const room = state.places.rooms.find((each) => each.id === roomId)!;
      state.places.rooms = state.places.rooms.filter((each) => each !== room);
      await hand({ name: "place.removed", place: { kind: "room", ...room } });
    },
    // A device reports, goes offline or moves room.
    async changeDevice(id: string, change: (device: DeviceInfo) => void) {
      await hand(changed(id, change));
    },
    // A device reports, and the core takes its handler's answer, as it
    // does before handing the next event, whatever Moods does after.
    async reportDevice(id: string, change: (device: DeviceInfo) => void) {
      await handOnly(changed(id, change));
    },
    // Until the moods Moods has heard to change are published.
    published: moodsPublished,
    async addDevice(device: DeviceInfo) {
      state.devices.push(device);
      await hand({ name: "device.added", device });
    },
    async removeDevice(id: string) {
      const device = state.devices.find((each) => each.id === id)!;
      state.devices = state.devices.filter((each) => each !== device);
      await hand({ name: "device.removed", device });
    },
    // The next read of the devices waits, once reached, until released.
    holdDevices() {
      let reached!: () => void;
      let release!: () => void;
      const reaching = new Promise<void>((resolve) => (reached = resolve));
      const until = new Promise<void>((resolve) => (release = resolve));
      state.hold = { reached, until };
      return { reached: reaching, release };
    },
    // The next publication waits, once reached, until released.
    holdPublication() {
      let reached!: () => void;
      let release!: () => void;
      const reaching = new Promise<void>((resolve) => (reached = resolve));
      const until = new Promise<void>((resolve) => (release = resolve));
      state.holdPublication = { reached, until };
      return { reached: reaching, release };
    },
  };
}
