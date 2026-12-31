import { BoxBuffer } from "./box-buffer.js";
import { EventEmitter } from "./box-node-events.js";
import { Socket } from "./box-node-net.js";
import { currentCall, queueMicrotask, runAs } from "./box-promises.js";

// What a box's bundle gets for "node:http": requests to a device one after
// another over one lasting connection, which some devices pair on. `fetch`
// is the core's, and opens a connection for each.

type Options = {
  hostname: string;
  port: number;
  path: string;
  method: string;
  agent: Agent;
  headers: Record<string, string>;
};

// As much of an answer's head as Node reads.
const headLimit = 16 * 1024;
const headEnd = BoxBuffer.from("\r\n\r\n");
const headStart = BoxBuffer.from("HTTP/1.");

const failure = (code: string, text: string) =>
  Object.assign(new Error(text), { code });

const notHttp = () => failure("HPE_INVALID_CONSTANT", "The answer isn't HTTP");

type Head = {
  status: number;
  /** How long the body is; without one it lasts as long as the connection. */
  length: number | undefined;
  lasts: boolean;
};

/** Reads an answer's head, throwing Node's codes for what isn't one. */
function readHead(text: string, method: string): Head {
  const [first, ...lines] = text.split("\r\n");
  const start = /^HTTP\/1\.([01]) (\d{3})(?: .*)?$/.exec(first!);
  if (!start) throw notHttp();
  const headers = new Map<string, string>();
  for (const line of lines) {
    const header = /^([!#$%&'*+.^_`|~\w-]+):[ \t]*(.*?)[ \t]*$/.exec(line);
    if (!header) {
      throw failure("HPE_INVALID_HEADER_TOKEN", "The answer's head is broken");
    }
    const name = header[1]!.toLowerCase();
    if (name === "content-length" && headers.has(name)) {
      throw failure(
        "HPE_UNEXPECTED_CONTENT_LENGTH",
        "The answer says its length twice",
      );
    }
    headers.set(name, header[2]!);
  }
  if (headers.has("transfer-encoding")) {
    throw failure(
      "HPE_INVALID_TRANSFER_ENCODING",
      "A box's http reads no answer in chunks",
    );
  }
  const status = Number(start[2]);
  const said = headers.get("content-length");
  if (said !== undefined && !/^\d{1,15}$/.test(said)) {
    throw failure(
      "HPE_INVALID_CONTENT_LENGTH",
      "The answer's length is no number",
    );
  }
  const hasNone =
    method === "HEAD" || status < 200 || status === 204 || status === 304;
  const connection = headers.get("connection")?.toLowerCase();
  return {
    status,
    length: hasNone ? 0 : said === undefined ? undefined : Number(said),
    lasts:
      start[1] === "1" ? connection !== "close" : connection === "keep-alive",
  };
}

/** Node's `Agent`, for one connection kept open between requests. */
export class Agent {
  #socket: Socket | undefined;
  readonly #waiting: ClientRequest[] = [];
  #current: ClientRequest | undefined;

  constructor({
    keepAlive,
    maxSockets,
  }: { keepAlive?: boolean; maxSockets?: number } = {}) {
    if (!keepAlive || maxSockets !== 1) {
      throw new Error("A box's http.Agent keeps one connection alive");
    }
  }

  /** The request's turn on the connection, once those ahead of it are done. */
  take(request: ClientRequest) {
    this.#waiting.push(request);
    this.#next();
  }

  #next() {
    if (this.#current) return;
    const request = this.#waiting.shift();
    if (!request) return;
    this.#current = request;
    request.start((this.#socket ??= this.#open(request)));
  }

  #open({ options: { hostname, port } }: ClientRequest) {
    const socket = new Socket();
    let failed: Error | undefined;
    socket.on("data", (bytes) => {
      const request = this.#current;
      if (request) runAs(request.call, () => request.read(bytes));
      // Nobody asked for anything.
      else socket.destroy();
    });
    socket.on("error", (error) => {
      failed = error;
    });
    socket.on("close", () => {
      if (this.#socket === socket) this.#socket = undefined;
      const request = this.#current;
      if (request?.socket === socket) {
        runAs(request.call, () => request.over(failed));
      }
    });
    return socket.connect({ host: hostname, port });
  }

  /** The request is over, and whether another can follow on its connection. */
  done(request: ClientRequest, lasts: boolean) {
    const at = this.#waiting.indexOf(request);
    if (at >= 0) this.#waiting.splice(at, 1);
    if (this.#current !== request) return;
    this.#current = undefined;
    if (!lasts) {
      this.#socket?.destroy();
      this.#socket = undefined;
    }
    this.#next();
  }

  destroy() {
    this.#socket?.destroy();
  }
}

/** Node's `IncomingMessage`, whose body comes as `data` and ends with `end`. */
class IncomingMessage extends EventEmitter {
  constructor(
    readonly statusCode: number,
    readonly destroy: () => void,
  ) {
    super();
  }
}

class ClientRequest extends EventEmitter {
  /** What its events come as: the connection may be an earlier request's. */
  readonly call = currentCall();
  socket: Socket | undefined;
  readonly #body: Uint8Array[] = [];
  #isOver = false;
  #unread = new BoxBuffer(0);
  #head: Head | undefined;
  #response: IncomingMessage | undefined;
  /** How much of the body has come. */
  #read = 0;

  constructor(
    readonly options: Options,
    answered: (response: IncomingMessage) => void,
  ) {
    super();
    for (const text of [options.path, options.method]) {
      if (!/^[!-~]+$/.test(text)) throw new TypeError(`No request for ${text}`);
    }
    for (const [name, value] of Object.entries(options.headers)) {
      if (!/^[\w-]+$/.test(name) || !/^[\t -~]*$/.test(value)) {
        throw new TypeError(`${name} is no header of a request`);
      }
    }
    this.once("response", answered);
  }

  write(bytes: Uint8Array) {
    this.#body.push(bytes);
    return true;
  }

  end() {
    queueMicrotask(() => {
      if (!this.#isOver) this.options.agent.take(this);
    });
  }

  start(socket: Socket) {
    this.socket = socket;
    this.emit("socket", socket);
    if (this.#isOver) return;
    const { method, path, headers, hostname, port } = this.options;
    const host = port === 80 ? hostname : `${hostname}:${port}`;
    const head = [
      `${method} ${path} HTTP/1.1`,
      ...Object.entries({ ...headers, Host: host }).map(
        ([name, value]) => `${name}: ${value}`,
      ),
    ];
    socket.write(
      BoxBuffer.concat([
        BoxBuffer.from(`${head.join("\r\n")}\r\n\r\n`),
        ...this.#body,
      ]),
    );
  }

  /** Takes what arrived, as far as it goes: the answer comes cut anywhere. */
  read(bytes: Uint8Array) {
    this.#unread = BoxBuffer.concat([this.#unread, bytes]);
    try {
      while (!this.#head) {
        // Told from its first bytes on: anything else may never end a head.
        const start = this.#unread.subarray(0, headStart.length);
        if (start.some((byte, at) => byte !== headStart[at])) throw notHttp();
        const end = this.#unread.indexOf(headEnd);
        if ((end < 0 ? this.#unread.length : end) > headLimit) {
          throw failure("HPE_HEADER_OVERFLOW", "The answer's head is too long");
        }
        if (end < 0) return;
        const head = readHead(
          this.#unread.toString("latin1", 0, end),
          this.options.method,
        );
        this.#unread = this.#unread.subarray(end + headEnd.length) as BoxBuffer;
        // One below 200 only says that the answer is still to come.
        if (head.status >= 200) this.#head = head;
      }
    } catch (error) {
      this.destroy(error as Error);
      return;
    }
    const { status, length = Infinity, lasts } = this.#head;
    if (!this.#response) {
      this.#response = new IncomingMessage(status, () => this.#fail());
      this.emit("response", this.#response);
    }
    const part = this.#unread.subarray(0, length - this.#read);
    const more = this.#unread.length - part.length;
    this.#unread = new BoxBuffer(0);
    this.#read += part.length;
    if (part.length > 0 && !this.#isOver) this.#response.emit("data", part);
    if (this.#read === length) this.#finish(lasts && more === 0);
  }

  /** Its connection closed: the end of an answer that said no length. */
  over(error: Error | undefined) {
    const isWhole = this.#head && this.#head.length === undefined && !error;
    if (isWhole) this.#finish(false);
    else this.#fail(error);
  }

  #finish(lasts: boolean) {
    if (this.#isOver) return;
    this.#isOver = true;
    this.options.agent.done(this, lasts);
    this.#response!.emit("end");
    this.emit("close");
  }

  destroy(error?: Error) {
    this.#fail(error);
    return this;
  }

  /** Ends it without its whole answer, and the connection with it. */
  #fail(error?: Error) {
    if (this.#isOver) return;
    this.#isOver = true;
    this.options.agent.done(this, false);
    const lost = (text: string) => failure("ECONNRESET", text);
    runAs(this.call, () =>
      queueMicrotask(() => {
        const response = this.#response;
        if (error || !response) {
          this.emit("error", error ?? lost("socket hang up"));
        }
        response?.emit("aborted");
        this.emit("close");
        response?.emit("error", lost("aborted"));
      }),
    );
  }
}

export const request = (
  options: Options,
  answered: (response: IncomingMessage) => void,
) => new ClientRequest(options, answered);

export default { Agent, request };
