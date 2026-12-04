import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { setImmediate } from "node:timers/promises";

import { Refused, type Player } from "@meetsanctum/apple-home-connect";
import { afterEach, expect, it } from "vitest";

type Message = {
  type?: number;
  identifier?: string;
  errorCode?: number;
} & Partial<Record<`.${string}`, unknown>>;

// Exercise the patched player with its real MRP session over an in-memory transport.
const require = createRequire(import.meta.url);
const library = dirname(require.resolve("@meetsanctum/apple-home-connect"));
const { MRPMessage, MessageType, MRP_ERROR_NO_NOW_PLAYING_CLIENT } = require(
  join(library, "mrp/messages.js"),
) as {
  MRPMessage: {
    encode(message: Message): Buffer;
    decode(data: Buffer): Message;
  };
  MessageType: Record<
    | "DeviceInfo"
    | "DeviceInfoUpdate"
    | "PlaybackQueueRequest"
    | "VolumeControlAvailability"
    | "VolumeDidChange"
    | "GetVolume"
    | "GetVolumeResult"
    | "SetVolume",
    number
  >;
  MRP_ERROR_NO_NOW_PLAYING_CLIENT: number;
};
const { MrpSession } = require(join(library, "mrp/session.js")) as {
  MrpSession: new (
    transport: Speaker,
    options: { clientId: string; name: string },
  ) => object;
};
const { MrpPlayer } = require(join(library, "mrp/player.js")) as {
  MrpPlayer: new (
    session: object,
    homePod: boolean,
  ) => Player & {
    start(): Promise<void>;
  };
};

class Speaker extends EventEmitter {
  readonly sent: Message[] = [];

  async send(data: Buffer) {
    const message = MRPMessage.decode(data);
    this.sent.push(message);
    if (message.type === MessageType.DeviceInfo) {
      this.push({
        type: MessageType.DeviceInfo,
        ".deviceInfoMessage": { deviceUID: "speaker" },
      });
    } else if (message.type === MessageType.PlaybackQueueRequest) {
      this.push({
        identifier: message.identifier,
        errorCode: MRP_ERROR_NO_NOW_PLAYING_CLIENT,
      });
    }
  }

  push(message: Message) {
    this.emit("message", MRPMessage.encode(message));
  }

  capabilities(volumeCapabilities: number) {
    this.push({
      type: MessageType.VolumeControlAvailability,
      ".volumeControlAvailabilityMessage": {
        volumeControlAvailable: true,
        volumeCapabilities,
      },
    });
  }

  volumeChanged(outputDeviceUID: string, volume: number) {
    this.push({
      type: MessageType.VolumeDidChange,
      ".volumeDidChangeMessage": { outputDeviceUID, volume },
    });
  }

  replyToVolume(request: Message, volume?: number) {
    this.push({
      type: MessageType.GetVolumeResult,
      identifier: request.identifier,
      ".getVolumeResultMessage": volume === undefined ? {} : { volume },
    });
  }

  get volumeQueries() {
    return this.sent.filter(
      (message) => message.type === MessageType.GetVolume,
    );
  }

  close() {}
}

const players: Player[] = [];
afterEach(() => {
  for (const player of players.splice(0)) player.close();
});

function setup() {
  const speaker = new Speaker();
  const session = new MrpSession(speaker, { clientId: "client", name: "Test" });
  const player = new MrpPlayer(session, true);
  players.push(player);
  return { speaker, player };
}

it("uses a HomePod's own volume report before it announces capabilities", async () => {
  const { speaker, player } = setup();
  await player.start();

  speaker.volumeChanged("another-output", 0.5);
  speaker.volumeChanged("speaker", 1.5);
  expect(player.volume).toBeNull();
  await expect(player.setVolume(75)).rejects.toBeInstanceOf(Refused);

  speaker.volumeChanged("speaker", 0.5);
  expect(player.volume).toBe(50);
  await player.setVolume(75);
  expect(speaker.sent.at(-1)).toMatchObject({
    type: MessageType.SetVolume,
    ".setVolumeMessage": { outputDeviceUID: "speaker", volume: 0.75 },
  });

  speaker.capabilities(1);
  speaker.volumeChanged("speaker", 0.8);
  expect(player.volume).toBeNull();
  await expect(player.setVolume(75)).rejects.toBeInstanceOf(Refused);
});

it.each([undefined, 1.5])(
  "retries a volume query after a reply of %s",
  async (volume) => {
    const { speaker, player } = setup();
    await player.start();
    speaker.capabilities(2);
    expect(speaker.volumeQueries).toHaveLength(1);

    speaker.replyToVolume(speaker.volumeQueries[0]!, volume);
    await setImmediate();
    expect(player.volume).toBeNull();
    expect(speaker.volumeQueries).toHaveLength(1);

    speaker.capabilities(2);
    expect(speaker.volumeQueries).toHaveLength(2);
    speaker.replyToVolume(speaker.volumeQueries[1]!, 0.5);
    await setImmediate();
    expect(player.volume).toBe(50);
  },
);

it("finishes opening while a newly selected stereo pair's level is still pending", async () => {
  const { speaker, player } = setup();
  speaker.capabilities(2);
  const opening = player.start();
  const opened = opening.then(
    () => true,
    () => false,
  );
  await setImmediate();
  expect(speaker.volumeQueries).toHaveLength(1);

  speaker.push({
    type: MessageType.DeviceInfoUpdate,
    ".deviceInfoMessage": { deviceUID: "speaker", clusterID: "stereo-pair" },
  });
  speaker.replyToVolume(speaker.volumeQueries[0]!, 0.25);
  expect(await Promise.race([opened, setImmediate(false)])).toBe(true);
  expect(player.volume).toBeNull();
  expect(speaker.volumeQueries).toHaveLength(2);
  expect(speaker.volumeQueries[1]).toMatchObject({
    ".getVolumeMessage": { outputDeviceUID: "stereo-pair" },
  });

  speaker.replyToVolume(speaker.volumeQueries[1]!, 0.5);
  await setImmediate();
  expect(player.volume).toBe(50);
});
