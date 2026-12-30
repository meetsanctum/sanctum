import { EventEmitter } from "node:events";
import { connect, createServer, type Socket } from "node:net";
import { beforeEach, expect, it, vi } from "vitest";

import { Line } from "./line.js";

vi.mock("node:net", () => ({
  connect: vi.fn(),
  createServer: vi.fn(),
}));
vi.mock("./network-box.js", () => ({ listen: async () => 1234 }));

beforeEach(() => vi.clearAllMocks());

function socket() {
  return Object.assign(new EventEmitter(), {
    write: vi.fn(),
    destroyed: false,
    destroy: vi.fn(),
  });
}

async function start(protocol: "airplay" | "companion") {
  const app = socket();
  const box = socket();
  vi.mocked(connect).mockReturnValue(box as unknown as Socket);
  const line = await Line.open(5678, protocol);
  const accept = vi.mocked(createServer).mock.calls[0]![0] as (
    socket: Socket,
  ) => void;
  accept(app as unknown as Socket);
  return { app, box, line };
}

const http = (first: string, body: string) =>
  Buffer.from(`${first}\r\nContent-Length: ${body.length}\r\n\r\n${body}`);

const companion = (body: string) => {
  const head = Buffer.alloc(4);
  head[0] = 4;
  head.writeUIntBE(body.length, 1, 3);
  return Buffer.concat([head, Buffer.from(body)]);
};

it.each(["airplay", "companion"] as const)(
  "counts complete %s requests and changes complete answers across TCP cuts",
  async (protocol) => {
    const { app, box, line } = await start(protocol);
    const request = (body: string) =>
      protocol === "airplay"
        ? http("POST /pair-setup HTTP/1.1", body)
        : companion(body);
    const answer = (body: string) =>
      protocol === "airplay" ? http("HTTP/1.1 200 OK", body) : companion(body);
    const first = request("first");
    const second = request("second");
    const third = request("third");
    const reply1 = answer("one");
    const reply2 = answer("two");
    const reply3 = answer("three");
    const changed = Buffer.from("changed");
    const way = vi.fn((message: Buffer, _socket: Socket, nth: number) =>
      nth === 2 ? changed : message,
    );
    line.way = way;

    app.emit("data", first.subarray(0, 1));
    app.emit("data", first.subarray(1, -1));
    expect(box.write).not.toHaveBeenCalled();
    app.emit("data", Buffer.concat([first.subarray(-1), second, third]));
    expect(box.write.mock.calls).toEqual([[first], [second], [third]]);

    if (protocol === "companion") {
      const empty = companion("");
      box.emit("data", empty.subarray(0, 2));
      box.emit("data", empty.subarray(2));
      expect(app.write.mock.calls).toEqual([[empty]]);
      app.write.mockClear();
    }
    box.emit("data", reply1.subarray(0, 1));
    box.emit("data", reply1.subarray(1, -1));
    expect(way).not.toHaveBeenCalled();
    box.emit("data", Buffer.concat([reply1.subarray(-1), reply2, reply3]));
    expect(way.mock.calls.map(([message, , nth]) => [message, nth])).toEqual([
      [reply1, 1],
      [reply2, 2],
      [reply3, 3],
    ]);
    expect(app.write.mock.calls).toEqual([[reply1], [changed], [reply3]]);
  },
);

it("forwards complete sealed AirPlay records after the plain exchange", async () => {
  const { app, box, line } = await start("airplay");
  app.emit("data", http("POST /pair-verify HTTP/1.1", "request"));
  box.emit("data", http("HTTP/1.1 200 OK", "answer"));
  const record = Buffer.alloc(2 + 256 + 16, 7);
  record.writeUInt16LE(256);
  const way = vi.fn((message: Buffer) => message);
  line.way = way;
  app.emit("data", record.subarray(0, 1));
  app.emit("data", record.subarray(1));
  expect(box.write).toHaveBeenLastCalledWith(record);
  box.emit("data", record.subarray(0, -1));
  expect(way).not.toHaveBeenCalled();
  box.emit("data", record.subarray(-1));
  expect(way).toHaveBeenCalledOnce();
  expect(app.write).toHaveBeenLastCalledWith(record);
});
