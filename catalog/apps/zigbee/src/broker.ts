import type { AppContext } from "@meetsanctum/app-sdk";
import { randomUUID } from "node:crypto";
import mqtt, { type MqttClient } from "mqtt";

import { firmwareRequests } from "./firmware-updates.js";
import { MessageQueue } from "./message-queue.js";
import { bridgeResponse, createPendingRequests } from "./requests.js";
import { defaultBaseTopic, type ZigbeeMessage } from "./types.js";
import { stringValue } from "./values.js";

// The driver's connection to the broker, through the account the core
// hands it (ctx.services.connection), from the app's start until its stop:
// it reconnects on its own, subscribes again on every connection, hands
// the messages it gets on one at a time and in order, and asks
// Zigbee2MQTT's bridge for things, matching each answer to its request.

// The requests the driver makes of Zigbee2MQTT, answered on
// bridge/response/<name>.
const requestNames = [
  "permit_join",
  "device/remove",
  "device/options",
  ...firmwareRequests,
] as const;
export type RequestName = (typeof requestNames)[number];

const bridgeTopics = [
  "state",
  "info",
  "devices",
  "event",
  ...requestNames.map((name) => `response/${name}`),
];

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export type BrokerOptions = {
  /** How long a command waits for a lost broker connection to come back, in ms. */
  reconnectWaitMs?: number;
  /** How long Zigbee2MQTT has to answer a request, in ms. */
  answerMs?: number;
  /** The topics of devices to subscribe to again on each connection. */
  deviceTopics(): string[];
  /** On each connection to the broker. */
  connected(): void;
  /** When the connection closes. */
  disconnected(): void;
  /** Each message as it arrives, before it waits its turn. */
  arrived(message: ZigbeeMessage): void;
  /** Each message in its turn, one at a time. */
  handle(message: ZigbeeMessage): Promise<void>;
};

export function createBroker(ctx: AppContext, options: BrokerOptions) {
  const reconnectWaitMs = options.reconnectWaitMs ?? 3_000;
  const requests = createPendingRequests(options.answerMs ?? 10_000);
  let state: "connecting" | "connected" | "disconnected" = "connecting";
  let base = defaultBaseTopic;
  let queue: MessageQueue | undefined;
  let client: MqttClient | undefined;
  let closed = false;
  let draining = false;
  let handling = Promise.resolve();
  let lastError: string | undefined;
  let droppedLoggedAt = 0;

  const topic = (...parts: string[]) => [base, ...parts].join("/");

  // A resume catches up between messages, so an older list cannot finish
  // after a newer one or report a device the newer list no longer has.
  function inOrder(work: () => Promise<void>) {
    const next = handling.then(work);
    handling = next.catch(() => undefined);
    return next;
  }

  function subscribe(topics: string[]) {
    if (topics.length > 0 && client?.connected) {
      client.subscribeAsync(topics).catch((error: unknown) => {
        ctx.log(
          `could not subscribe to ${topics.join(", ")} (${messageOf(error)})`,
        );
      });
    }
  }

  function unsubscribe(topics: string[]) {
    if (topics.length > 0 && client?.connected) {
      client.unsubscribeAsync(topics).catch(() => undefined);
    }
  }

  // The client once the broker answers; a command does not wait long for
  // a connection that was lost.
  async function connected() {
    const deadline = Date.now() + reconnectWaitMs;
    while (!closed && !client?.connected) {
      if (Date.now() >= deadline) {
        throw new Error("not connected to the broker");
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    if (closed || !client) {
      throw new Error("the Zigbee app has stopped");
    }
    return client;
  }

  async function publish(to: string, payload: unknown) {
    const mqttClient = await connected();
    await mqttClient.publishAsync(to, JSON.stringify(payload), { qos: 0 });
  }

  // Handles waiting messages one at a time, in order.
  async function drain() {
    draining = true;
    try {
      for (
        let message = queue?.next();
        message && !closed;
        message = queue?.next()
      ) {
        try {
          const current = message;
          await inOrder(() => options.handle(current));
        } catch (error) {
          ctx.log(`could not handle ${message.topic} (${messageOf(error)})`);
        }
      }
    } finally {
      draining = false;
    }
  }

  // Asks Zigbee2MQTT's bridge for something, resolving once the request
  // is out with its answer to come, told apart from others by its
  // transaction.
  async function send(
    name: RequestName,
    payload: Record<string, unknown>,
    ms?: number,
  ) {
    const transaction = `sanctum-${randomUUID()}`;
    const answer = requests.wait(transaction, name.replace(/[_/]/g, " "), ms);
    // Awaited once the request is out; until then a refusal or a timeout
    // must not go unhandled.
    answer.catch(() => undefined);
    try {
      await publish(topic("bridge", "request", name), {
        ...payload,
        transaction,
      });
    } catch (error) {
      requests.forget(transaction);
      throw error;
    }
    return { answer };
  }

  function receive(message: ZigbeeMessage) {
    if (closed || !queue) {
      return;
    }
    options.arrived(message);
    if (
      requestNames.some(
        (name) => message.topic === topic("bridge", "response", name),
      )
    ) {
      requests.answer(bridgeResponse(message.payload));
      return;
    }
    const { dropped } = queue.enqueue(message);
    if (dropped > 0 && Date.now() - droppedLoggedAt > 30_000) {
      droppedLoggedAt = Date.now();
      ctx.log(`dropped ${dropped} messages it could not keep up with`);
    }
    if (!draining) {
      void drain();
    }
  }

  return {
    /**
     * Gets the broker account from the core, then connects and keeps
     * reconnecting until close. Resolves once it has started connecting.
     */
    async open() {
      const connection = await ctx.services.connection("zigbee2mqtt");
      const account = connection.mqtt;
      if (closed) {
        return;
      }
      if (!account) {
        throw new Error(
          "the zigbee2mqtt service came without a broker account",
        );
      }
      base = stringValue(connection.baseTopic) ?? defaultBaseTopic;
      queue = new MessageQueue(base);
      const mqttClient = mqtt.connect(account.url, {
        username: account.username,
        password: account.password,
        clientId: `sanctum-zigbee-${randomUUID().slice(0, 8)}`,
        reconnectPeriod: 2_000,
        // It subscribes again itself on every connection.
        resubscribe: false,
        // A command that waited for the broker would switch a light long
        // after it was asked.
        queueQoSZero: false,
      });
      client = mqttClient;
      mqttClient.on("connect", () => {
        options.connected();
        state = "connected";
        lastError = undefined;
        ctx.log(`connected to the broker at ${account.url}`);
        subscribe([
          ...bridgeTopics.map((each) => topic("bridge", each)),
          ...options.deviceTopics(),
        ]);
      });
      mqttClient.on("close", () => {
        if (state === "connected" && !closed) {
          ctx.log("lost the broker; reconnecting");
        }
        state = "disconnected";
        options.disconnected();
      });
      mqttClient.on("error", (error) => {
        // Said once, not on every attempt to reconnect.
        if (error.message !== lastError) {
          lastError = error.message;
          ctx.log(`broker: ${error.message}`);
        }
      });
      mqttClient.on("message", (to, payload, packet) =>
        receive({ topic: to, payload, retained: packet.retain }),
      );
    },

    /** A topic under Zigbee2MQTT's base topic. */
    topic,
    /** The base topic, as the core's connection says it. */
    base: () => base,
    state: () => state,
    isConnected: () => !!client?.connected,
    isClosed: () => closed,
    inOrder,
    subscribe,
    unsubscribe,
    publish,
    send,
    /** Asks and waits for the answer. */
    async request(
      name: RequestName,
      payload: Record<string, unknown>,
      ms?: number,
    ) {
      return (await send(name, payload, ms)).answer;
    },

    /** Takes no more messages and refuses to publish, at once. */
    stop() {
      closed = true;
    },

    /** Stops, drops what waits and ends the connection. */
    async close() {
      closed = true;
      queue?.clear();
      requests.cancel("the Zigbee app stopped");
      const mqttClient = client;
      client = undefined;
      await mqttClient?.endAsync(true);
    },
  };
}

export type Broker = ReturnType<typeof createBroker>;
