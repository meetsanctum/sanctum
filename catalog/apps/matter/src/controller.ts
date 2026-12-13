import WebSocket from "ws";
import { z } from "zod";

// Node 24 supports lossless JSON integers. Keep the decimal digits through
// SQLite and emit an unquoted number only when addressing a node.
const { rawJSON } = JSON as JSON & { rawJSON: (value: string) => unknown };
function encode(key: string, value: unknown) {
  return key === "node_id" && typeof value === "string"
    ? rawJSON(value)
    : value;
}

const hello = z.object({
  schema_version: z.number().min(14),
  min_supported_schema_version: z.number().max(15),
  compressed_fabric_id: z.string().regex(/^\d{1,20}$/),
});
const envelope = z.object({
  event: z.string().optional(),
  data: z.unknown().optional(),
  message_id: z.string().optional(),
  result: z.unknown().optional(),
  error_code: z.number().optional(),
  reason: z.string().optional(),
});

// Error details and rejected command arguments can contain pairing material.
export class Rejected extends Error {
  readonly badCode: boolean;
  constructor(reason?: string) {
    super("Matter Server refused the request");
    this.badCode =
      reason === "passcode-mismatch" || reason === "invalid-payload";
  }
}

export type Controller = ReturnType<typeof connect>;

export function connect(
  path: string,
  event: (name: string, data: unknown) => void,
  lost: () => void,
) {
  const socket = new WebSocket("ws+unix://" + path + ":/ws", {
    handshakeTimeout: 5000,
    perMessageDeflate: false,
    maxPayload: 16 * 1024 * 1024,
  });
  let sequence = 0;
  let closed = false;
  let fabric: string | undefined;
  let accept!: (fabric: string) => void;
  let reject!: (error: Error) => void;
  const ready = new Promise<string>((resolve, fail) => {
    accept = resolve;
    reject = fail;
  });
  const timer = setTimeout(close, 6000);
  const pending = new Map<
    string,
    { done: (result: unknown) => void; fail: (error: Error) => void }
  >();
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    socket.terminate();
    const error = new Error("Matter Server disconnected");
    reject(error);
    for (const request of pending.values()) request.fail(error);
    pending.clear();
    lost();
  }

  socket.on("error", close);
  socket.on("close", close);
  socket.on("message", (raw, binary) => {
    if (closed) return;
    try {
      if (binary) return close();
      // The server writes the 64-bit fabric id as an unquoted decimal.
      const value: unknown = JSON.parse(
        raw.toString(),
        (key: string, value: unknown, context?: { source?: string }) =>
          typeof value === "number" &&
          (key === "compressed_fabric_id" ||
            (Number.isInteger(value) && !Number.isSafeInteger(value)))
            ? context?.source
            : value,
      );
      if (!fabric) {
        fabric = hello.parse(value).compressed_fabric_id;
        clearTimeout(timer);
        accept(fabric);
        return;
      }
      const message = envelope.parse(value);
      if (message.event) {
        if (message.event === "server_shutdown") return close();
        event(message.event, message.data);
        return;
      }
      if (!message.message_id) return close();
      const request = pending.get(message.message_id);
      if (!request) return;
      pending.delete(message.message_id);
      if (message.error_code !== undefined)
        request.fail(new Rejected(message.reason));
      else if (Object.hasOwn(message, "result")) request.done(message.result);
      else {
        request.fail(new Error("Missing Matter reply"));
        close();
      }
    } catch {
      close();
    }
  });
  return {
    ready,
    close,
    get closed() {
      return closed;
    },
    call(
      command: string,
      args: Record<string, unknown> = {},
      timeout = 8000,
      receive?: (result: unknown) => unknown,
    ): Promise<unknown> {
      if (closed || !fabric)
        return Promise.reject(new Error("Matter Server unavailable"));
      const message_id = String(++sequence);
      return new Promise((resolve, reject) => {
        // A timeout loses ordering with late events. Rebuild from inventory.
        const deadline = setTimeout(close, timeout);
        pending.set(message_id, {
          done(result) {
            clearTimeout(deadline);
            // Queue readbacks before the next frame's events are delivered.
            try {
              resolve(receive ? receive(result) : result);
            } catch (error) {
              reject(error);
            }
          },
          fail(error) {
            clearTimeout(deadline);
            reject(error);
          },
        });
        try {
          socket.send(
            JSON.stringify({ message_id, command, args }, encode),
            (error) => {
              if (error) close();
            },
          );
        } catch {
          close();
        }
      });
    },
  };
}
