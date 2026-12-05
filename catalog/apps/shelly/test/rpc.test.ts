import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { openSession } from "../src/rpc.js";

const { Socket } = vi.hoisted(() => {
  class Socket {
    static readonly OPEN = 1;
    static instances: Socket[] = [];
    readyState = 0;
    onopen = () => {};
    onerror = () => {};
    onclose = () => {};
    onmessage = (_message: { data: string }) => {};
    send = vi.fn();
    close = vi.fn();
    terminate = vi.fn(() => {
      this.readyState = 3;
      queueMicrotask(() => this.onclose());
    });
    constructor(_url: string) {
      Socket.instances.push(this);
    }
  }
  return { Socket };
});

vi.mock("ws", () => ({ default: Socket }));

beforeEach(() => {
  vi.useFakeTimers();
  Socket.instances.length = 0;
});
afterEach(() => vi.useRealTimers());

const options = {
  url: "ws://127.0.0.1/rpc",
  password: null,
  answerMs: 100,
  notified: vi.fn(),
};

async function opened() {
  const opening = openSession(options);
  const socket = Socket.instances[0]!;
  socket.readyState = Socket.OPEN;
  socket.onopen();
  return { socket, session: await opening };
}

it("terminates a silent peer and settles every pending call and closure", async () => {
  const { socket, session } = await opened();
  const first = expect(session.call("Shelly.GetStatus")).rejects.toThrow(
    "didn't answer",
  );
  await vi.advanceTimersByTimeAsync(50);
  const second = expect(session.call("Shelly.GetConfig")).rejects.toThrow(
    "closed the connection",
  );
  const closed = vi.fn();
  void session.closed.then(closed);

  await vi.advanceTimersByTimeAsync(50);
  await Promise.all([first, second]);
  expect(socket.terminate).toHaveBeenCalledOnce();
  expect(socket.close).not.toHaveBeenCalled();
  expect(closed).toHaveBeenCalledOnce();
});

it("stops without waiting for a peer to acknowledge closure", async () => {
  const { socket, session } = await opened();
  const pending = expect(session.call("Shelly.GetStatus")).rejects.toThrow(
    "closed the connection",
  );
  session.close();
  await Promise.all([pending, session.closed]);
  expect(socket.terminate).toHaveBeenCalledOnce();
});

it("terminates a connection that never opens", async () => {
  const opening = expect(openSession(options)).rejects.toThrow(
    "didn't connect",
  );
  await vi.advanceTimersByTimeAsync(options.answerMs);
  await opening;
  expect(Socket.instances[0]!.terminate).toHaveBeenCalledOnce();
});
