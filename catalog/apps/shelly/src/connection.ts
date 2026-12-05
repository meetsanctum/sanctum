import {
  openSession,
  PasswordNeeded,
  Unreachable,
  WrongPassword,
  type Notification,
  type Session,
} from "./rpc.js";
import { keyOf } from "./sightings.js";

// The connection Sanctum keeps to each Shelly it added: one socket, opened
// again whenever it closes, sooner while the device was only just lost and
// further apart the longer it stays away, and at once when the network
// announces it anew. A device is said to be unreachable only after a
// minute without a connection, so one on a weak link that drops and comes
// back in seconds stays online. While connected it holds what the device
// is, how it's set up and how it is now: read whole as it connects, kept
// current by what the device sends of each change, and read whole again
// now and then in case a change went missing.

export type Address = { host: string; port: number };

export type Timings = {
  /** How long a device may take to connect or answer a call. */
  answerMs: number;
  /** How long it may go without a connection before it's offline. */
  offlineMs: number;
  /** The first wait before connecting again, doubled each time after. */
  firstPauseMs: number;
  longestPauseMs: number;
  /** How often its whole status is read again while connected. */
  refreshMs: number;
};

export const defaultTimings: Timings = {
  // A Wall Display can take over 10 s to answer its first call.
  answerMs: 20_000,
  offlineMs: 60_000,
  firstPauseMs: 1_000,
  longestPauseMs: 30_000,
  refreshMs: 60_000,
};

/** One component's status or configuration, as switch:0's. */
export type Component = Record<string, unknown>;
/** Every component's, by its key, as "switch:0" or "sys". */
export type Components = Record<string, Component>;

/** A device as its connection last read it. */
export type Snapshot = {
  info: Component;
  config: Components;
  status: Components;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Components by their keys, in lower case: a Wall Display names its system
 * "Sys" in what it sends unasked. A timestamp is no component.
 */
export function componentsOf(value: unknown): Components {
  if (!isRecord(value)) return {};
  const components: Components = {};
  for (const [key, each] of Object.entries(value)) {
    if (key === "ts" || !isRecord(each)) continue;
    components[key.toLowerCase()] = each;
  }
  return components;
}

/** What a device is, how it's set up and how it is, read whole. */
export async function readDevice(session: Session): Promise<Snapshot> {
  const info = await session.call("Shelly.GetDeviceInfo");
  const config = await session.call("Shelly.GetConfig");
  const status = await session.call("Shelly.GetStatus");
  if (!isRecord(info) || typeof info.id !== "string") {
    throw new Error("It didn't say what it is");
  }
  return { info, config: componentsOf(config), status: componentsOf(status) };
}

export class DeviceChanged extends Error {}

/** A session Add opened and read, which the device's connection takes over. */
export type Opened = {
  session: Session;
  snapshot: Snapshot;
  /** Hands what it sends from now on, and what it sent meanwhile, to its owner. */
  follow(notified: (notification: Notification) => void): void;
};

/**
 * Connects to a device once and reads it, as Add does to check it's the
 * device listed and, where it has a password, that the one typed is right.
 */
export async function connectOnce(options: {
  key: string;
  address: Address;
  password: string | null;
  timings: Timings;
}): Promise<Opened> {
  const meanwhile: Notification[] = [];
  let owner: ((notification: Notification) => void) | null = null;
  const session = await openSession({
    url: urlOf(options.address),
    password: options.password,
    answerMs: options.timings.answerMs,
    notified: (notification) =>
      owner ? owner(notification) : meanwhile.push(notification),
  });
  try {
    const snapshot = await readDevice(session);
    if (keyOf(String(snapshot.info.id)) !== options.key) {
      throw new DeviceChanged("Another device answered at its address");
    }
    return {
      session,
      snapshot,
      follow(notified) {
        owner = notified;
        for (const each of meanwhile.splice(0)) notified(each);
      },
    };
  } catch (error) {
    session.close();
    throw error;
  }
}

const urlOf = ({ host, port }: Address) =>
  `ws://${host}${port === 80 ? "" : `:${port}`}/rpc`;

export type ConnectionEvents = {
  /** What it is now, after each change. */
  changed(snapshot: Snapshot): void;
  reachable(reachable: boolean): void;
  /** It asks a password Sanctum hasn't, or refused the one it has; null once it took it. */
  locked(locked: boolean): void;
};

export function createConnection(options: {
  key: string;
  address: () => Address | null;
  password: () => Promise<string | null>;
  timings: Timings;
  events: ConnectionEvents;
  log: (message: string) => void;
}) {
  const { timings, events } = options;
  let session: Session | null = null;
  let snapshot: Snapshot | null = null;
  let stopped = true;
  let connecting = false;
  let generation = 0;
  let pause = timings.firstPauseMs;
  let reachable: boolean | null = null;
  let locked: boolean | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let offline: ReturnType<typeof setTimeout> | undefined;
  let refresh: ReturnType<typeof setInterval> | undefined;

  function say(now: boolean) {
    if (reachable === now) return;
    reachable = now;
    events.reachable(now);
  }

  function lock(now: boolean) {
    if (locked === now) return;
    locked = now;
    events.locked(now);
  }

  // Offline once it has gone a while without a connection.
  function awaitOffline() {
    if (offline || reachable === false) return;
    offline = setTimeout(() => {
      offline = undefined;
      if (!session && !stopped) say(false);
    }, timings.offlineMs);
  }

  function schedule() {
    if (stopped || retry) return;
    retry = setTimeout(() => {
      retry = undefined;
      void connect();
    }, pause);
    pause = Math.min(pause * 2, timings.longestPauseMs);
  }

  function heard(notification: Notification) {
    if (!snapshot) return;
    if (notification.method === "NotifyStatus") {
      for (const [key, value] of Object.entries(notification.params)) {
        if (key === "ts") continue;
        const component = key.toLowerCase();
        if (value === null) delete snapshot.status[component];
        else if (isRecord(value)) {
          snapshot.status[component] = {
            ...snapshot.status[component],
            ...value,
          };
        }
      }
      events.changed(snapshot);
    } else if (notification.method === "NotifyFullStatus") {
      snapshot.status = componentsOf(notification.params);
      events.changed(snapshot);
    } else if (notification.method === "NotifyEvent") {
      const list = notification.params.events;
      const changedConfig =
        Array.isArray(list) &&
        list.some((each) => isRecord(each) && each.event === "config_changed");
      if (changedConfig) void reread();
    }
  }

  // Its configuration changed, as its thermostat taking its relay: read
  // it whole again.
  async function reread() {
    const current = session;
    if (!current) return;
    try {
      const read = await readDevice(current);
      if (session !== current) return;
      snapshot = read;
      events.changed(read);
    } catch (error) {
      failed(current, error);
      options.log(`could not read it again (${String(error)})`);
    }
  }

  function failed(current: Session, error: unknown) {
    if (session !== current) return;
    if (error instanceof PasswordNeeded || error instanceof WrongPassword) {
      lock(true);
      pause = timings.longestPauseMs;
      current.close();
    }
  }

  async function call(method: string, params?: Record<string, unknown>) {
    const current = session;
    if (!current) throw new Unreachable("It isn't connected");
    try {
      return await current.call(method, params);
    } catch (error) {
      failed(current, error);
      throw error;
    }
  }

  function attach(opened: Session, read: Snapshot, follow?: Opened["follow"]) {
    session = opened;
    snapshot = { info: read.info, config: read.config, status: read.status };
    pause = timings.firstPauseMs;
    clearTimeout(offline);
    offline = undefined;
    lock(false);
    say(true);
    events.changed(snapshot);
    follow?.(heard);
    refresh = setInterval(() => {
      call("Shelly.GetStatus").then(
        (status) => {
          if (session !== opened || !snapshot) return;
          snapshot.status = componentsOf(status);
          events.changed(snapshot);
        },
        // Failed connections and password refusals close the socket and retry.
        () => undefined,
      );
    }, timings.refreshMs);
    void opened.closed.then((reason) => {
      if (session !== opened) return;
      clearInterval(refresh);
      session = null;
      if (stopped) return;
      // Why it went, for when a device keeps going: closed on purpose, as
      // for a new password, it says nothing.
      if (reason) options.log(`lost its connection (${reason})`);
      awaitOffline();
      schedule();
    });
  }

  async function connect() {
    if (stopped || session || connecting) return;
    const address = options.address();
    if (!address) {
      // Waits for the network to announce it.
      awaitOffline();
      return;
    }
    connecting = true;
    const attempt = generation;
    let opened: Opened | null = null;
    try {
      const password = await options.password();
      opened = await connectOnce({
        key: options.key,
        address,
        password,
        timings,
      });
      if (stopped || attempt !== generation) {
        opened.session.close();
        return;
      }
      attach(opened.session, opened.snapshot, opened.follow);
    } catch (error) {
      opened?.session.close();
      if (stopped || attempt !== generation) return;
      if (error instanceof PasswordNeeded || error instanceof WrongPassword) {
        lock(true);
        // Nothing changes until someone gives it a password, so it's only
        // asked again now and then.
        pause = timings.longestPauseMs;
      } else if (!(error instanceof Unreachable)) {
        options.log(`could not connect (${String(error)})`);
      }
      awaitOffline();
      schedule();
    } finally {
      connecting = false;
      if (!stopped && attempt !== generation) void connect();
    }
  }

  return {
    get session() {
      return session;
    },
    get snapshot() {
      return session ? snapshot : null;
    },

    start() {
      stopped = false;
      awaitOffline();
      void connect();
    },

    /** Takes over a session Add opened, so the device isn't connected twice. */
    adopt(opened: Opened) {
      stopped = false;
      attach(opened.session, opened.snapshot, opened.follow);
    },

    /** Its address may have changed: connect now, if it isn't connected. */
    seen() {
      if (stopped || session) return;
      clearTimeout(retry);
      retry = undefined;
      pause = timings.firstPauseMs;
      void connect();
    },

    /** Connects again from the start, as with a new password. */
    renew() {
      if (stopped) return;
      generation += 1;
      clearTimeout(retry);
      retry = undefined;
      pause = timings.firstPauseMs;
      if (session) session.close();
      else void connect();
    },

    /** Calls a method on it, connected. */
    call,

    /** Takes in one component's status, as read after a command. */
    update(key: string, status: unknown) {
      if (!snapshot) return;
      if (isRecord(status)) {
        snapshot.status[key] = { ...snapshot.status[key], ...status };
      }
      events.changed(snapshot);
    },

    stop() {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(offline);
      clearInterval(refresh);
      retry = offline = refresh = undefined;
      const open = session;
      session = null;
      open?.close();
      return open?.closed ?? Promise.resolve();
    },
  };
}

export type Connection = ReturnType<typeof createConnection>;
