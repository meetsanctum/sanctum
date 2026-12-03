import { diffieHellman, generateKeyPairSync, sign, verify } from "node:crypto";
import { Socket } from "node:net";

import { createDriverCore } from "@meetsanctum/app-testkit";
import { expect, it, vi } from "vitest";

import { parseHTTPMessage } from "../node_modules/@meetsanctum/apple-home-connect/dist/airplay/http-message.js";
import {
  opened,
  sealed,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/auth/setup.js";
import { CompanionSession } from "../node_modules/@meetsanctum/apple-home-connect/dist/companion/companion-session.js";
import {
  encodeFrame,
  FrameType,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/companion/framing.js";
import {
  opackDecode,
  opackEncode,
  type OpackDict,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/companion/opack.js";
import {
  MessageType,
  MRPMessage,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/mrp/messages.js";
import {
  hkdfSha512,
  x25519PublicKeyFromRaw,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/util/crypto.js";
import {
  buildDataStreamFrame,
  parseDataStreamFrame,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/util/data-stream.js";
import { HAPSession } from "../node_modules/@meetsanctum/apple-home-connect/dist/util/hap-session.js";
import {
  parsePlist,
  writePlist,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/util/plist.js";
import {
  tlvDecode,
  tlvEncode,
  TlvTag,
} from "../node_modules/@meetsanctum/apple-home-connect/dist/util/tlv.js";
import { secretOf } from "../src/driver.js";
import { createAppleHomeDevicesApp } from "../src/index.js";
import { registrationOf } from "../src/tv.js";
import { FakeBox } from "./fake-boxes.js";

const airplayPort = 7000;
const companionPort = 49153;
const dataPort = 49154;
const byte = (value: number) => Buffer.from([value]);

function pairedPeer(service: string) {
  const client = generateKeyPairSync("ed25519");
  const tv = generateKeyPairSync("ed25519");
  const clientId = Buffer.from(`sanctum.example.${service}`);
  const serverId = Buffer.from("sanctum.example.tv");
  const saved = {
    clientId: clientId.toString(),
    clientLTSK: client.privateKey
      .export({ type: "pkcs8", format: "der" })
      .subarray(-32)
      .toString("hex"),
    clientLTPK: client.publicKey
      .export({ type: "spki", format: "der" })
      .subarray(-32)
      .toString("hex"),
    serverLTPK: tv.publicKey
      .export({ type: "spki", format: "der" })
      .subarray(-32)
      .toString("hex"),
    serverId: serverId.toString(),
  };
  const ephemeral = generateKeyPairSync("x25519");
  const tvPublic = ephemeral.publicKey
    .export({ type: "spki", format: "der" })
    .subarray(-32);
  let clientPublic: Buffer;
  let shared: Buffer;
  let sessionKey: Buffer;

  return {
    saved,
    async verify(body: Buffer) {
      const fields = tlvDecode(body);
      if (fields[TlvTag.SeqNo]?.[0] === 1) {
        clientPublic = fields[TlvTag.PublicKey]!;
        shared = diffieHellman({
          privateKey: ephemeral.privateKey,
          publicKey: x25519PublicKeyFromRaw(clientPublic),
        });
        sessionKey = await hkdfSha512(
          shared,
          "Pair-Verify-Encrypt-Salt",
          "Pair-Verify-Encrypt-Info",
          32,
        );
        const proof = sign(
          null,
          Buffer.concat([tvPublic, serverId, clientPublic]),
          tv.privateKey,
        );
        const identity = tlvEncode({
          [TlvTag.Identifier]: serverId,
          [TlvTag.Signature]: proof,
        });
        return {
          reply: tlvEncode({
            [TlvTag.SeqNo]: byte(2),
            [TlvTag.PublicKey]: tvPublic,
            [TlvTag.EncryptedData]: sealed(sessionKey, "PV-Msg02", identity),
          }),
        };
      }
      expect(fields[TlvTag.SeqNo]).toEqual(byte(3));
      const identity = tlvDecode(
        opened(
          sessionKey,
          "PV-Msg03",
          fields[TlvTag.EncryptedData]!,
          "Client proof",
        ),
      );
      expect(identity[TlvTag.Identifier]).toEqual(clientId);
      expect(
        verify(
          null,
          Buffer.concat([clientPublic, clientId, tvPublic]),
          client.publicKey,
          identity[TlvTag.Signature]!,
        ),
      ).toBe(true);
      return { reply: tlvEncode({ [TlvTag.SeqNo]: byte(4) }), shared };
    },
  };
}

async function hapSession(
  shared: Buffer,
  salt: string,
  outgoing: string,
  incoming: string,
) {
  return new HAPSession(
    await hkdfSha512(shared, salt, outgoing, 32),
    await hkdfSha512(shared, salt, incoming, 32),
  );
}

function companionPeer() {
  const peer = pairedPeer("companion");
  let session: CompanionSession | undefined;
  return {
    saved: peer.saved,
    async receive(data: Buffer) {
      if (!session) {
        const body = opackDecode(data.subarray(4)) as OpackDict;
        const { reply, shared } = await peer.verify(body.get("_pd") as Buffer);
        if (shared) {
          session = new CompanionSession(
            await hkdfSha512(shared, "", "ServerEncrypt-main", 32),
            await hkdfSha512(shared, "", "ClientEncrypt-main", 32),
          );
        }
        return encodeFrame(
          FrameType.PV_Next,
          opackEncode(new Map([["_pd", reply]])),
        );
      }
      const request = opackDecode(
        session.decrypt(data.subarray(0, 4), data.subarray(4)),
      ) as OpackDict;
      if (request.get("_t") !== 2) return;
      const method = request.get("_i");
      if (method === "TVRCSessionStart") return;
      const reply: OpackDict = new Map([
        ["_t", 3],
        ["_x", request.get("_x")!],
        [
          "_c",
          method === "FetchAttentionState"
            ? new Map([["state", 3]])
            : new Map(),
        ],
      ]);
      return session.encrypt(FrameType.E_OPACK, opackEncode(reply));
    },
  };
}

function airplayPeer() {
  const peer = pairedPeer("airplay");
  let shared: Buffer | undefined;
  let control: HAPSession | undefined;
  let stream: HAPSession;
  return {
    saved: peer.saved,
    async receive(data: Buffer) {
      const request = parseHTTPMessage(
        control ? control.decrypt(data) : data,
        1024 * 1024,
      );
      if (!request) throw new Error("Incomplete AirPlay request");
      const protocol = control ? "RTSP/1.0" : "HTTP/1.1";
      let body = Buffer.alloc(0) as Buffer;
      if (!control) {
        expect(request.startLine).toBe("POST /pair-verify HTTP/1.1");
        const result = await peer.verify(request.body);
        body = result.reply;
        if (result.shared) shared = result.shared;
      } else if (request.startLine.startsWith("SETUP ")) {
        const setup = parsePlist(request.body, 16_384);
        const streams = setup instanceof Map ? setup.get("streams") : undefined;
        if (Array.isArray(streams) && streams[0] instanceof Map) {
          if (!shared) throw new Error("AirPlay has not verified its pairing");
          stream = await hapSession(
            shared,
            `DataStream-Salt${streams[0].get("seed")}`,
            "DataStream-Input-Encryption-Key",
            "DataStream-Output-Encryption-Key",
          );
          body = writePlist(
            new Map([
              [
                "streams",
                [
                  new Map([
                    ["type", 130],
                    ["dataPort", dataPort],
                  ]),
                ],
              ],
            ]),
          );
        }
      }
      const cseq = request.headers.cseq;
      const head = `${protocol} 200 OK\r\nContent-Length: ${body.length}\r\n${cseq ? `CSeq: ${cseq}\r\n` : ""}\r\n`;
      const reply = Buffer.concat([Buffer.from(head), body]);
      if (control) return control.encrypt(reply);
      if (shared) {
        control = await hapSession(
          shared,
          "Control-Salt",
          "Control-Read-Encryption-Key",
          "Control-Write-Encryption-Key",
        );
      }
      return reply;
    },
    receiveStream(data: Buffer) {
      const frame = parseDataStreamFrame(stream.decrypt(data), 0);
      const message = frame?.protobufMessages[0];
      if (!message) return;
      const request = MRPMessage.decode(message);
      if (request.type === MessageType.DeviceInfo) {
        return stream.encrypt(
          buildDataStreamFrame(
            MRPMessage.deviceInfo({
              uniqueIdentifier: "sanctum.example.tv",
              name: "Living Room",
            }),
          ),
        );
      }
      if (request.type === MessageType.PlaybackQueueRequest) {
        return stream.encrypt(
          buildDataStreamFrame(
            MRPMessage.encode({
              type: MessageType.SetState,
              identifier: request.identifier,
              ".setStateMessage": {
                playbackState: 1,
                playbackQueue: {
                  location: 0,
                  contentItems: [
                    {
                      identifier: "track",
                      metadata: { title: "Saved pairing track" },
                    },
                  ],
                },
              },
            }),
          ),
        );
      }
    },
  };
}

type Receiver = (
  data: Buffer,
) => Buffer | undefined | Promise<Buffer | undefined>;

// Only the transport is replaced. Every request and reply passes through the
// installed client's real framing, authentication, encryption and session setup.
function connectToPeers(receivers: Map<number, Receiver>) {
  return vi.spyOn(Socket.prototype, "connect").mockImplementation(function (
    this: Socket,
    options: unknown,
    connected?: () => void,
  ) {
    const { host, port } = options as { host: string; port: number };
    const receive = receivers.get(port);
    if (host !== "127.0.0.1" || !receive || !connected) {
      throw new Error(`Unexpected connection to ${host}:${port}`);
    }
    let writes = Promise.resolve();
    this.write = (data, callback) => {
      writes = writes
        .then(async () => {
          const reply = await receive(Buffer.from(data));
          if (typeof callback === "function") callback();
          if (reply && !this.destroyed) this.emit("data", reply);
        })
        .catch((error: Error) => {
          this.destroy(error);
        });
      return true;
    };
    queueMicrotask(connected);
    return this;
  });
}

it("opens both Apple TV sessions with saved keys when the optional remote session goes unanswered", async () => {
  const airplay = airplayPeer();
  const companion = companionPeer();
  const dial = connectToPeers(
    new Map<number, Receiver>([
      [airplayPort, airplay.receive],
      [companionPort, companion.receive],
      [dataPort, airplay.receiveStream],
    ]),
  );
  const tv = new FakeBox({
    deviceId: "6E:D2:21:38:B4:95",
    name: "Living Room",
    address: "127.0.0.1",
    airplayPort,
  });
  const app = createAppleHomeDevicesApp();
  const core = createDriverCore({
    ...app,
    async start(ctx, info) {
      await ctx.devices.register(
        registrationOf({
          key: tv.key,
          name: tv.name,
          model: tv.model,
          volume: null,
        }),
      );
      await app.start!(ctx, info);
    },
  });
  core.secrets.set(
    secretOf(tv.key),
    JSON.stringify({ airplay: airplay.saved, companion: companion.saved }),
  );
  try {
    await core.start();
    await core.discovered({ found: tv.sightings(), lost: [] });
    await vi.waitFor(
      () => {
        expect(core.availability.get(tv.key)).toBe("online");
        expect(core.latest(tv.key, "media")).toMatchObject({
          on: true,
          activity: "playing",
          media: { title: "Saved pairing track" },
        });
      },
      { timeout: 6_500 },
    );
  } finally {
    await core.stop();
    dial.mockRestore();
  }
}, 8_000);
