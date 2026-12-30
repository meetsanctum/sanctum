import nodesHttp from "node:http";
import {
  connect,
  createServer,
  type AddressInfo,
  type Server,
  type Socket,
} from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import type { BoxCalls } from "../src/box-calls.js";
import { links } from "../src/box-links.js";

// What a box's bundle gets for Node's http, beside Node's own: the same
// requests to the same device, which answers byte for byte as told.

const sockets = new Map<number, Socket>();
let connections = 0;
(globalThis as { sanctumBox?: Partial<BoxCalls> }).sanctumBox = {
  encodeUtf8: (text) => new TextEncoder().encode(text),
  decodeUtf8: (bytes) => new TextDecoder().decode(bytes),
  connect(address, port) {
    const id = (connections += 1);
    const socket = connect(port, address);
    sockets.set(id, socket);
    socket.on("connect", () => links.get(id)?.connected(socket.localAddress));
    socket.on("data", (bytes) =>
      links.get(id)?.data(Uint8Array.from(bytes as Buffer)),
    );
    socket.on("end", () => links.get(id)?.closed());
    socket.on("error", (error: Error & { code?: string }) =>
      links.get(id)?.closed(`${error.code}: ${error.message}`),
    );
    return id;
  },
  write: (id, bytes) => void sockets.get(id)!.write(bytes),
  close: (id) => void sockets.get(id)!.destroy(),
};
const oursHttp = (await import("../src/box-node-http.js")).default;
type Http = typeof oursHttp;

/** What the device does with each thing it hears, one after another. */
type Answer = string | Buffer | ((socket: Socket) => void);
let server: Server | undefined;
const heard: string[] = [];
let accepted = 0;
async function device(...answers: Answer[]) {
  heard.length = 0;
  accepted = 0;
  server = createServer((socket) => {
    accepted += 1;
    socket.on("error", () => {});
    socket.on("data", (bytes) => {
      heard.push(String(bytes));
      const answer = answers.shift();
      if (typeof answer === "function") answer(socket);
      else if (answer !== undefined) socket.write(answer);
    });
  });
  await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
  return (server.address() as AddressInfo).port;
}
afterEach(() => {
  for (const socket of sockets.values()) socket.destroy();
  server?.close();
});

/** One request, as `apple-home-connect` makes it, and all that comes of it. */
function ask(http: Http, agent: InstanceType<Http["Agent"]>, port: number) {
  const events: string[] = [];
  const over = new Promise<string[]>((done) => {
    let body = "";
    const request = http.request(
      {
        ...{ hostname: "127.0.0.1", port, path: "/pair", method: "POST" },
        ...{ agent, headers: { "X-Kind": "3", "Content-Length": "4" } },
      },
      (response) => {
        events.push(`response ${response.statusCode}`);
        response.on("data", (bytes: Buffer) => {
          body += bytes.toString("latin1");
        });
        response.on("end", () => events.push(`end ${body}`));
        response.on("aborted", () => events.push("aborted"));
        response.on("error", (error: Error & { code?: string }) =>
          events.push(`response error ${error.code}`),
        );
      },
    );
    request.on("error", (error: Error & { code?: string }) =>
      events.push(`error ${error.code}`),
    );
    request.on("close", () => {
      events.push("close");
      setImmediate(() => done(events));
    });
    request.write(Buffer.from("a\0b\n"));
    request.end();
  });
  return over;
}

const both: [string, Http][] = [
  ["Node's", nodesHttp as unknown as Http],
  ["a box's", oursHttp],
];
const alive = { keepAlive: true, maxSockets: 1 };
const ok = (body: string, more = "") =>
  `HTTP/1.1 200 OK\r\nContent-Length: ${body.length}\r\n${more}\r\n${body}`;
const later = () => new Promise((done) => setTimeout(done, 20));

it("sends what Node sends", async () => {
  const sent = [];
  for (const [, http] of both) {
    const agent = new http.Agent(alive);
    const port = await device(ok("fine"));
    expect(await ask(http, agent, port)).toEqual([
      "response 200",
      "end fine",
      "close",
    ]);
    agent.destroy();
    server!.close();
    sent.push(
      heard
        .join("")
        .replace(String(port), "port")
        // Node says what HTTP/1.1 means anyway.
        .replace("Connection: keep-alive\r\n", ""),
    );
  }
  expect(sent[1]).toBe(sent[0]);
});

describe.each(both)("%s http", (_, http) => {
  it("asks again on the same connection, one request after another", async () => {
    const port = await device(ok("one"), ok("two"), ok(""));
    const agent = new http.Agent(alive);
    const [first, second] = [ask(http, agent, port), ask(http, agent, port)];
    expect(await first).toEqual(["response 200", "end one", "close"]);
    expect(await second).toEqual(["response 200", "end two", "close"]);
    expect(await ask(http, agent, port)).toEqual([
      "response 200",
      "end ",
      "close",
    ]);
    expect([accepted, heard.length]).toEqual([1, 3]);
    agent.destroy();
  });

  it("opens another connection where the device ends the first", async () => {
    const closing = ok("one", "Connection: close\r\n");
    const port = await device((socket) => socket.end(closing), ok("two"));
    const agent = new http.Agent(alive);
    const answers = [ask(http, agent, port), ask(http, agent, port)];
    expect((await Promise.all(answers)).map((each) => each[1])).toEqual([
      "end one",
      "end two",
    ]);
    expect(accepted).toBe(2);
    agent.destroy();
  });

  it.each<[string, Answer, string[]]>([
    [
      "comes in pieces",
      (socket) => {
        void (async () => {
          for (const part of ["HTT", "P/1.1 200 OK\r", "\nContent-Le"]) {
            socket.write(part);
            await later();
          }
          socket.write("ngth:  6 \r\n\r");
          await later();
          socket.write("\nabc");
          await later();
          socket.write("def");
        })();
      },
      ["response 200", "end abcdef", "close"],
    ],
    [
      "comes after another that says to wait",
      `HTTP/1.1 100 Continue\r\n\r\n${ok("now")}`,
      ["response 200", "end now", "close"],
    ],
    [
      "refuses",
      "HTTP/1.1 470 Connection Authorization Required\r\nContent-Length: 0\r\n\r\n",
      ["response 470", "end ", "close"],
    ],
    ["has no body", "HTTP/1.1 204\r\n\r\n", ["response 204", "end ", "close"]],
    [
      "lasts as long as its connection",
      (socket) => socket.end("HTTP/1.1 200 OK\r\n\r\nall of it"),
      ["response 200", "end all of it", "close"],
    ],
    [
      "never comes, as the device hangs up",
      (socket) => socket.end(),
      ["error ECONNRESET", "close"],
    ],
    [
      "never comes, as the device resets the connection",
      (socket) => socket.resetAndDestroy(),
      ["error ECONNRESET", "close"],
    ],
    [
      "breaks off in its head",
      (socket) => socket.end("HTTP/1.1 200 OK\r\nConte"),
      ["error ECONNRESET", "close"],
    ],
    [
      "breaks off in its body",
      (socket) => socket.end(ok("whole").slice(0, -2)),
      ["response 200", "aborted", "close", "response error ECONNRESET"],
    ],
    ["isn't HTTP", "FTP/1.0 200 OK\r\n\r\n", ["error HPE_", "close"]],
    ["is nonsense", Buffer.alloc(3, 255), ["error HPE_", "close"]],
    [
      "has a broken header",
      "HTTP/1.1 200 OK\r\nno header\r\n\r\n",
      ["error HPE_", "close"],
    ],
    [
      "says its length twice",
      ok("ab", "Content-Length: 1\r\n"),
      ["error HPE_", "close"],
    ],
    [
      "says a length that is no number",
      "HTTP/1.1 200 OK\r\nContent-Length: -1\r\n\r\n",
      ["error HPE_", "close"],
    ],
    [
      "never ends its head",
      `HTTP/1.1 200 OK\r\nX: ${"x".repeat(20_000)}`,
      ["error HPE_", "close"],
    ],
  ])("takes an answer that %s", async (_name, answer, expected) => {
    const port = await device(answer);
    const agent = new http.Agent(alive);
    const said = (await ask(http, agent, port)).map((each) =>
      // Node tells more ways apart in which an answer is broken.
      each.replace(/HPE_\w+/, "HPE_"),
    );
    expect(said).toEqual(expected);
    agent.destroy();
  });

  it("fails where nothing listens", async () => {
    const port = await device();
    server!.close();
    await later();
    const agent = new http.Agent(alive);
    expect(await ask(http, agent, port)).toEqual([
      "error ECONNREFUSED",
      "close",
    ]);
  });

  it("goes on with the next request once one is let go of", async () => {
    const port = await device(() => {}, ok("two"));
    const agent = new http.Agent(alive);
    const events: string[] = [];
    const options = {
      ...{ hostname: "127.0.0.1", port, path: "/", method: "GET" },
      ...{ agent, headers: {} },
    };
    const first = http.request(options, () => events.push("response"));
    first.on("error", (error: Error & { code?: string }) =>
      events.push(`${error.code} ${error.message}`),
    );
    first.end();
    const second = ask(http, agent, port);
    while (heard.length === 0) await later();
    first.destroy();
    expect(await second).toEqual(["response 200", "end two", "close"]);
    expect(events).toEqual(["ECONNRESET socket hang up"]);
    agent.destroy();
  });
});

describe("a box's http", () => {
  it("refuses what it doesn't do", async () => {
    expect(() => new oursHttp.Agent()).toThrow("keeps one connection alive");
    const agent = new oursHttp.Agent(alive);
    const options = {
      ...{ hostname: "127.0.0.1", port: 1, path: "/", method: "GET" },
      ...{ agent, headers: {} },
    };
    const request = (more: object) => () =>
      oursHttp.request({ ...options, ...more }, () => {});
    expect(request({ path: "/ HTTP/1.1\r\nX: 1" })).toThrow("No request for");
    expect(request({ headers: { A: "1\r\nB: 2" } })).toThrow("no header");
    const port = await device(
      "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n",
    );
    expect(await ask(oursHttp, agent, port)).toEqual([
      "error HPE_INVALID_TRANSFER_ENCODING",
      "close",
    ]);
  });
});
