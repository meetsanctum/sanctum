import { createRequire } from "node:module";

import { AirPlayConnection, Credentials } from "node-appletv-remote";
import {
  parseHTTPMessage,
  type ParsedHTTP,
} from "node-appletv-remote/dist/connection.js";
import {
  TlvTag,
  tlvDecode,
  tlvEncode,
} from "node-appletv-remote/dist/util/tlv.js";
import { describe, expect, it } from "vitest";

import { errorOf, NotAllowed } from "../src/boxes.js";

const require = createRequire(import.meta.url);
const requireAirPlay = createRequire(require.resolve("node-appletv-remote"));
const { SRP, SrpServer } = requireAirPlay("fast-srp-hap") as {
  SRP: { params: { hap: unknown } };
  SrpServer: new (
    params: unknown,
    salt: Buffer,
    username: Buffer,
    password: Buffer,
    secret: Buffer,
  ) => {
    computeB(): Buffer;
    setA(key: Buffer): void;
    checkM1(proof: Buffer): void;
    computeM2(): Buffer;
    computeK(): Buffer;
  };
};

const byte = (value: number) => Buffer.from([value]);

function reply(body: Buffer = Buffer.alloc(0), status = "200 OK") {
  return Buffer.concat([
    Buffer.from(`HTTP/1.1 ${status}\r\nContent-Length: ${body.length}\r\n\r\n`),
    body,
  ]);
}

async function pairWith(receive: (request: ParsedHTTP) => Buffer) {
  const connection = new AirPlayConnection(
    "127.0.0.1",
    7000,
    Credentials.transient(),
  );
  const wire = connection as unknown as {
    socket: { write(data: Buffer): void; destroy(): void };
    onRawData(data: Buffer): void;
    pairVerifyOnSocket(): Promise<{
      sharedSecret: Buffer;
      inputKey: Buffer;
      outputKey: Buffer;
    }>;
  };
  // All pairing messages pass through the real HTTP and TLV handlers. The
  // scripted receiver supplies the bytes a TCP socket would deliver.
  wire.socket = {
    write(data) {
      const response = receive(parseHTTPMessage(data)!);
      queueMicrotask(() => wire.onRawData(response));
    },
    destroy() {},
  };
  try {
    return await wire.pairVerifyOnSocket();
  } catch (error) {
    throw errorOf(error);
  } finally {
    connection.close();
  }
}

describe("transient AirPlay pairing", () => {
  it("negotiates a session with a receiver without a user-entered code", async () => {
    const salt = Buffer.alloc(16, 4);
    const server = new SrpServer(
      SRP.params.hap,
      salt,
      Buffer.from("Pair-Setup"),
      Buffer.from("3939"),
      Buffer.alloc(32, 7),
    );
    const requests: string[] = [];
    const paired = await pairWith(({ startLine, headers, body }) => {
      requests.push(startLine);
      expect(headers["x-apple-hkp"]).toBe("4");
      if (requests.length === 1) {
        expect(body).toHaveLength(0);
        return reply();
      }
      const fields = tlvDecode(body);
      if (requests.length === 2) {
        expect(fields).toEqual({
          [TlvTag.Method]: byte(0),
          [TlvTag.SeqNo]: byte(1),
          [TlvTag.Flags]: byte(16),
        });
        return reply(
          tlvEncode({
            [TlvTag.SeqNo]: byte(2),
            [TlvTag.Salt]: salt,
            [TlvTag.PublicKey]: server.computeB(),
          }),
        );
      }
      expect(fields[TlvTag.SeqNo]).toEqual(byte(3));
      server.setA(fields[TlvTag.PublicKey]!);
      server.checkM1(fields[TlvTag.Proof]!);
      return reply(
        tlvEncode({
          [TlvTag.SeqNo]: byte(4),
          [TlvTag.Proof]: server.computeM2(),
        }),
      );
    });
    expect(requests).toEqual([
      "POST /pair-pin-start HTTP/1.1",
      "POST /pair-setup HTTP/1.1",
      "POST /pair-setup HTTP/1.1",
    ]);
    expect(paired.sharedSecret).toEqual(server.computeK());
    expect(paired.inputKey).toHaveLength(32);
    expect(paired.outputKey).toHaveLength(32);
  });

  it("reports a refused pairing start before sending setup", async () => {
    let requests = 0;
    await expect(
      pairWith(() => {
        requests += 1;
        return reply(Buffer.alloc(0), "403 Forbidden");
      }),
    ).rejects.toBeInstanceOf(NotAllowed);
    expect(requests).toBe(1);
  });

  it("rejects an explicit setup refusal", async () => {
    await expect(
      pairWith(({ startLine }) =>
        startLine.includes("/pair-pin-start")
          ? reply()
          : reply(
              tlvEncode({ [TlvTag.SeqNo]: byte(2), [TlvTag.Error]: byte(2) }),
            ),
      ),
    ).rejects.toBeInstanceOf(NotAllowed);
  });

  it("rejects a setup reply above the pairing size limit before reading its body", async () => {
    await expect(
      pairWith(({ startLine }) =>
        startLine.includes("/pair-pin-start")
          ? reply()
          : Buffer.from("HTTP/1.1 200 OK\r\nContent-Length: 1025\r\n\r\n"),
      ),
    ).rejects.toThrow("HTTP body size limit exceeded");
  });
});
