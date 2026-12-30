import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { openSession } from "../src/rpc.js";

// A session to a device that goes silent ends at once: its calls fail and
// it counts as closed without waiting for the socket, whose close a silent
// device never answers.

class Socket {
  static readonly OPEN = 1;
  static instances: Socket[] = [];
  readyState = 0;
  onopen = () => {};
  onerror = () => {};
  onclose = () => {};
  onmessage = (_message: { data: string }) => {};
  send = vi.fn();
  // A silent device never answers the close, so it never finishes.
  close = vi.fn();
  constructor(_url: string) {
    Socket.instances.push(this);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Socket);
  Socket.instances.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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

it("ends when a call goes unanswered, failing every call and closing", async () => {
  const { socket, session } = await opened();
  const first = expect(session.call("Shelly.GetStatus")).rejects.toThrow(
    "didn't answer",
  );
  await vi.advanceTimersByTimeAsync(50);
  const second = expect(session.call("Shelly.GetConfig")).rejects.toThrow(
    "stopped answering",
  );
  const closed = vi.fn();
  void session.closed.then(closed);

  await vi.advanceTimersByTimeAsync(50);
  await Promise.all([first, second]);
  expect(closed).toHaveBeenCalledExactlyOnceWith("It stopped answering");
  expect(socket.close).toHaveBeenCalledOnce();
  await expect(session.call("Shelly.GetStatus")).rejects.toThrow(
    "isn't connected",
  );

  // What still arrives is dropped.
  socket.onmessage({
    data: JSON.stringify({ method: "NotifyStatus", params: {} }),
  });
  expect(options.notified).not.toHaveBeenCalled();
});

it("is closed as soon as it's closed, its calls failed", async () => {
  const { session } = await opened();
  const pending = expect(session.call("Shelly.GetStatus")).rejects.toThrow(
    "was closed",
  );
  session.close();
  await Promise.all([pending, expect(session.closed).resolves.toBeNull()]);
});

it("says when the device closes the connection", async () => {
  const { socket, session } = await opened();
  socket.onclose();
  await expect(session.closed).resolves.toBe("It closed the connection");
});

it("gives up on a connection that never opens", async () => {
  const opening = expect(openSession(options)).rejects.toThrow(
    "didn't connect",
  );
  await vi.advanceTimersByTimeAsync(options.answerMs);
  await opening;
  expect(Socket.instances[0]!.close).toHaveBeenCalledOnce();
});

// As Node does with a device whose link is silent: it gives up well before
// the time the device has.
it("tries a silent device again until its time is over", async () => {
  const opening = openSession({ ...options, answerMs: 20_000 });
  await vi.advanceTimersByTimeAsync(10_500);
  Socket.instances[0]!.onerror();
  await vi.advanceTimersByTimeAsync(0);
  expect(Socket.instances).toHaveLength(2);
  const socket = Socket.instances[1]!;
  socket.readyState = Socket.OPEN;
  await vi.advanceTimersByTimeAsync(9_000);
  socket.onopen();
  await expect(opening).resolves.toHaveProperty("call");
});

it("gives up on a silent device once its time is over", async () => {
  const opening = expect(
    openSession({ ...options, answerMs: 20_000 }),
  ).rejects.toThrow("didn't connect");
  await vi.advanceTimersByTimeAsync(10_500);
  Socket.instances[0]!.onerror();
  await vi.advanceTimersByTimeAsync(9_500);
  await opening;
  expect(Socket.instances).toHaveLength(2);
});

it("takes a device that turns it away at its word", async () => {
  const opening = expect(
    openSession({ ...options, answerMs: 20_000 }),
  ).rejects.toThrow("didn't connect");
  await vi.advanceTimersByTimeAsync(20);
  Socket.instances[0]!.onerror();
  await opening;
  expect(Socket.instances).toHaveLength(1);
});
