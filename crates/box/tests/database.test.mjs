// An app's database in a box beside the same file and statements in Node, and
// what is left of it when the program is killed while an app writes. Build the
// program and the app SDK first, then run
// `node --test crates/box/tests/database.test.mjs`.

import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { openAppStorage } from "../../../packages/app-sdk/dist/storage.js";

const require = createRequire(
  new URL("../../../packages/app-testkit/package.json", import.meta.url),
);
const Database = require("better-sqlite3");
const root = fileURLToPath(new URL("../../..", import.meta.url));
const program =
  process.env.SANCTUM_BOX ?? join(root, "target", "debug", "sanctum-box");
const id = "sanctum.example";

/**
 * A package with a migration, and a folder for its database, until the test
 * is over: boxes still running then are killed first.
 */
async function install(t) {
  const folder = await mkdtemp(join(tmpdir(), "box-"));
  const boxes = [];
  t.after(async () => {
    for (const box of boxes) await box.kill();
    await rm(folder, { recursive: true, force: true });
  });
  const files = {
    "sanctum-app.json": "{}",
    "migrations/meta/_journal.json": JSON.stringify({
      entries: [{ when: 1790000000000, tag: "0000_first", breakpoints: true }],
    }),
    "migrations/0000_first.sql": [
      "CREATE TABLE items (id INTEGER PRIMARY KEY, value TEXT);",
      "CREATE INDEX by_value ON items (value);",
      "CREATE TABLE state (n INTEGER);",
      "INSERT INTO state VALUES (0);",
      "CREATE TABLE odd (i INTEGER, r REAL, t TEXT, b BLOB, n NUMERIC, x);",
    ].join("--> statement-breakpoint\n"),
  };
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(folder, name)), { recursive: true });
    await writeFile(join(folder, name), text);
  }
  const data = join(folder, "data", "app.db");
  return { folder, data, boxes, signal: t.signal };
}

/** Runs code in a box, with `query` and `log`. */
async function inBox(app, code, dataMb = 64) {
  await mkdir(join(app.folder, "dist"), { recursive: true });
  await writeFile(
    join(app.folder, "dist/box.js"),
    `const box = sanctumBox;
     const { log, query } = box;
     box.listen(() => {});
     box.openDatabase("migrations");
     ${code}`,
  );
  // A test out of time goes on by itself, its hooks run already: nothing
  // would end a box it started now.
  app.signal.throwIfAborted();
  const child = spawn(program, { stdio: ["pipe", "pipe", "inherit"] });
  const logs = [];
  let end;
  const ended = new Promise((done) => (end = done));
  createInterface({ input: child.stdout }).on("line", (line) => {
    const said = JSON.parse(line);
    if (said.log) logs.push(said.log.line);
    if (said.ended) end(said.ended);
  });
  const over = new Promise((done) => child.once("close", done));
  over.then(() => end({ reason: "The program ended" }));
  const start = {
    id,
    package: app.folder,
    core: join(app.folder, "core.sock"),
    memoryMb: 64,
    data: app.data,
    dataMb,
  };
  child.stdin.write(`${JSON.stringify({ start })}\n`);
  const box = {
    logs,
    ended,
    /** Waits until the app has logged something, or its box is over. */
    async logged() {
      while (!logs.length) {
        const over = await Promise.race([ended, delay(1)]);
        assert.equal(over, undefined, over?.reason);
      }
    },
    async kill() {
      child.kill("SIGKILL");
      await over;
    },
    async close() {
      const { code, reason } = await ended;
      child.stdin.end();
      await over;
      assert.equal(code, 0, reason);
      return logs;
    },
  };
  app.boxes.push(box);
  return box;
}

// Runs on both sides, so it uses only the language. It keeps odd values in
// columns of every kind, and answers with what comes back of them, as text.
function oddValues(query, log) {
  const shown = (value) => {
    if (value instanceof Uint8Array) return `bytes ${[...value]}`;
    if (Object.is(value, -0)) return "number -0";
    if (Array.isArray(value)) return `[${value.map(shown).join(", ")}]`;
    return `${typeof value} ${typeof value === "string" ? JSON.stringify(value) : value}`;
  };
  const ask = (sql, params = [], method = "all") => {
    let answer;
    try {
      answer = shown(query(sql, params, method).rows);
    } catch (error) {
      answer = `failed: ${error.message}`;
    }
    log(`${sql} ${shown(params)} ${method}: ${answer}`.slice(0, 2_000));
  };
  const bytes = (...values) => Uint8Array.from(values);
  const values = [
    ...[null, undefined, 0, -0, 1, 5, 1.5, 0.1 + 0.2, 1e21, 1e-7, 5e-324],
    ...[NaN, Infinity, -Infinity, 1.7976931348623157e308, 123456789012],
    ...[2 ** 53 - 1, 2 ** 53, 2 ** 53 + 2, -(2 ** 53) - 2, 2 ** 63, 2 ** 64],
    ...[0n, 5n, -1n, 2n ** 53n, 2n ** 53n + 1n, 2n ** 63n - 1n, -(2n ** 63n)],
    ...[2n ** 63n, -(2n ** 63n) - 1n, 2n ** 64n, true, {}, [], Symbol.iterator],
    ...["", " ", "5", "5.0", "1e3", "abc", "a\0b", "é", "é", "🌙", "\ufeffx"],
    ...["\ud83c", "a\udf19b", "\udf19\ud83c", "\uffff", "0x10", "9".repeat(30)],
    ...[bytes(), bytes(0), bytes(53), bytes(255, 254, 0), new Uint8Array(300)],
  ].map((value) => (typeof value === "symbol" ? { odd: 1 } : value));
  const kept = (columns) => {
    const asked = columns.flatMap((name) => [name, `typeof(${name})`]);
    return `SELECT ${asked.join(", ")}, length(x), hex(x) FROM odd`;
  };
  for (const value of values) {
    ask("DELETE FROM odd", [], "run");
    ask(
      "INSERT INTO odd VALUES (?, ?, ?, ?, ?, ?)",
      Array(6).fill(value),
      "run",
    );
    // SQLite keeps -0 in a column of numbers since 3.55, which the box has.
    // Before, as in Node here, it made it 0, its equal.
    const numbers = Object.is(value, -0) ? [] : ["i", "r", "n"];
    ask(kept([...numbers, "t", "b", "x"]));
    ask("SELECT ?, typeof(?), quote(?)", [value, value, value], "get");
    ask("SELECT count(*) FROM odd WHERE x IS ? AND t IS ?", [value, value]);
  }
  for (const sql of [
    "SELECT 9007199254740993, -9223372036854775808, 9223372036854775807",
    "SELECT x'', x'c3', CAST(x'c3' AS TEXT), CAST(x'61ff62' AS TEXT)",
    "SELECT CAST(x'eda080' AS TEXT), CAST(x'f0908d' AS TEXT), CAST(x'610062' AS TEXT)",
    "SELECT 1 / 2, 1 / 0, 5 % 3, 1.0 / 3, 0.1 + 0.2, 1e400, -1e400, round(2.5)",
    "SELECT 9223372036854775807 + 1, abs(-5), max(1, 2.0), 'a' || 1.0 || 1e100",
    "SELECT json_extract('{\"a\":[1,2.5,null,\"x\"]}', '$.a'), json_array(1, 2.0)",
    "SELECT upper('äb'), lower('ÄB'), 'ä' = 'Ä' COLLATE NOCASE, 'a' LIKE 'A'",
    "SELECT date('2026-02-29'), datetime(0, 'unixepoch'), strftime('%s', '2026-12-30')",
    "SELECT sum(value), total(value), avg(value), group_concat(value) FROM json_each('[1,2,3.5]')",
    "SELECT value FROM json_each('[3,1,2]') ORDER BY value",
    "WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 5) SELECT n FROM c",
    "SELECT 1 WHERE 0",
    "VALUES (1, 'a'), (2, 'b')",
    "SELECT nope FROM items",
    "SELECT * FROM nope",
    "SELECT 1; SELECT 2",
    "SELECT 1; -- and nothing more",
    // To the digits that every system's own functions agree on.
    "SELECT ceil(1.2), floor(-1.2), trunc(-1.7), mod(7, 3), sign(-2), pi() > 3.14",
    "SELECT round(sqrt(2), 12), round(pow(2, 0.5), 12), round(exp(1), 12), round(ln(10), 12)",
    "SELECT round(log(1000), 12), round(log2(8), 12), round(sin(1), 12), round(atan2(1, 2), 12)",
    "SELECT sqrt(-1), ln(0), acos(2), degrees(radians(180))",
  ]) {
    for (const method of ["all", "values", "get"]) ask(sql, [], method);
  }
  for (const params of [[], [1], [1, 2, 3]]) ask("SELECT ?, ?", params);
  ask("INSERT INTO items VALUES (1, 'a'), (2, 'b') RETURNING id, value");
  ask("INSERT INTO items VALUES (1, 'again')", [], "run");
  ask("UPDATE items SET value = 'c' WHERE id = 1 RETURNING *", [], "get");
  ask("UPDATE items SET value = 'd'", [], "all");
  ask("DELETE FROM items RETURNING id", [], "values");
  ask("ROLLBACK", [], "run");
  ask("BEGIN", [], "run");
  ask("BEGIN", [], "run");
  ask("COMMIT", [], "get");
}

/** The statements as an app's container runs them on better-sqlite3. */
function nodeAnswers(file) {
  const sqlite = new Database(file);
  const logs = [];
  const query = (sql, params, method) => {
    const statement = sqlite.prepare(sql);
    if (method === "run" || !statement.reader) {
      statement.run(params);
      return { rows: [] };
    }
    statement.raw(true);
    return { rows: statement[method === "get" ? "get" : "all"](params) };
  };
  try {
    oddValues(query, (line) => logs.push(line));
  } finally {
    sqlite.close();
  }
  return logs;
}

test("values bind and come back as with better-sqlite3", async (t) => {
  const [here, there] = [await install(t), await install(t)];
  const options = {
    appId: id,
    migrationsFolder: join(here.folder, "migrations"),
  };
  openAppStorage(here.data, options).close();
  const wanted = nodeAnswers(here.data);
  // A box may log so many lines at once, and has a limit on each.
  const box = await inBox(
    there,
    `const lines = [];
     (${oddValues})(query, (line) => lines.push(line));
     for (const line of lines) log(line);
     box.end(0, "");`,
  );
  const answers = await box.close();
  const other = [];
  wanted.forEach((line, at) => {
    if (answers[at] !== line) other.push(`Node: ${line}\n Box: ${answers[at]}`);
  });
  assert.equal(other.length, 0, `${other.length} differ\n${other.join("\n")}`);
  assert.equal(answers.length, wanted.length);
  t.diagnostic(`${wanted.length} answers`);
});

test("a file goes from Node to a box and back", async (t) => {
  const app = await install(t);
  const migrationsFolder = join(app.folder, "migrations");
  const inNode = async (sql, method) => {
    const storage = openAppStorage(app.data, { appId: id, migrationsFolder });
    try {
      return await storage.call().query({ sql, params: [], method });
    } finally {
      storage.close();
    }
  };
  await inNode("INSERT INTO items VALUES (1, 'from Node')", "run");
  const say =
    "log(JSON.stringify(query('SELECT * FROM items', [], 'all').rows));";
  const first = await inBox(
    app,
    `${say} query("INSERT INTO items VALUES (2, 'from a box')", [], "run"); box.end(0, "");`,
  );
  assert.deepEqual(await first.close(), ['[[1,"from Node"]]']);
  const both = [
    [1, "from Node"],
    [2, "from a box"],
  ];
  const { rows } = await inNode("SELECT * FROM items", "all");
  assert.deepEqual(rows, both);
  const again = await inBox(app, `${say} box.end(0, "");`);
  assert.deepEqual(await again.close(), [JSON.stringify(both)]);
});

// A transaction at a time, each on several pages. A box may log 1,000 lines.
const longWork = `
  let [[n]] = query("SELECT n FROM state", [], "all").rows;
  for (let i = 0; i < 900; i++) {
    n += 1;
    query("BEGIN", [], "run");
    query("INSERT INTO items VALUES (?, ?)", [BigInt(n), String(n).repeat(n % 900 + 1)], "run");
    query("DELETE FROM items WHERE id = ?", [BigInt(n - 200)], "run");
    query("UPDATE state SET n = ?", [BigInt(n)], "run");
    query("COMMIT", [], "run");
    if (n % 25 === 0) box.syncDatabase();
    log(String(n));
  }`;

test("a program killed while an app writes loses nothing committed", async (t) => {
  const app = await install(t);
  let least = 0;
  const kills = 40;
  for (let kill = 0; kill < kills; kill++) {
    const box = await inBox(app, longWork);
    await box.logged();
    await delay((kill * 7) % 60);
    await box.kill();
    const said = Number(box.logs.at(-1));
    assert.ok(said > least, `${said} after ${least}`);

    // On a copy, so that the next box finds the files as the kill left them.
    const copy = join(app.folder, `copy-${kill}`);
    await cp(dirname(app.data), copy, { recursive: true });
    const file = new Database(join(copy, "app.db"));
    assert.equal(file.pragma("integrity_check", { simple: true }), "ok");
    const { n } = file.prepare("SELECT n FROM state").get();
    const { first, last, count } = file
      .prepare("SELECT min(id) first, max(id) last, count(*) count FROM items")
      .get();
    file.close();
    // What was committed as it died may not have been said.
    assert.ok(n >= said, `${n}, though the app said ${said}`);
    assert.deepEqual({ last, count }, { last: n, count: Math.min(n, 200) });
    assert.equal(first, Math.max(1, n - 199));
    least = n;
  }
  t.diagnostic(`${kills} kills over ${least} transactions`);
});

test("a database is one program's at a time, and free once that is killed", async (t) => {
  const app = await install(t);
  const holds = "query('SELECT 1', [], 'all'); log('open');";
  const first = await inBox(app, holds);
  await first.logged();
  const second = await inBox(app, holds);
  const { code, reason } = await second.ended;
  await second.kill();
  assert.equal(code, 1);
  assert.equal(reason, "Error: The database is in use already");
  await first.kill();
  const third = await inBox(app, `${holds} box.end(0, "");`);
  assert.deepEqual(await third.close(), ["open"]);
});

test("no other SQLite gets at a database while a box has it, nor a box at another's", async (t) => {
  const app = await install(t);
  const holds = "query('SELECT 1', [], 'all'); log('open');";
  const box = await inBox(app, holds);
  await box.logged();
  const before = await stat(`${app.data}-wal`);
  assert.throws(() => {
    const file = new Database(app.data, { timeout: 0 });
    try {
      file.prepare("SELECT * FROM items").all();
    } finally {
      file.close();
    }
  });
  // It would have put the log in the database and deleted it.
  assert.equal((await stat(`${app.data}-wal`)).size, before.size);
  await box.kill();

  const file = new Database(app.data);
  assert.deepEqual(file.prepare("SELECT * FROM items").all(), []);
  const refused = await inBox(app, holds);
  const { code, reason } = await refused.ended;
  await refused.kill();
  assert.equal(code, 1);
  assert.equal(reason, "Error: The database is in use already");
  file.close();
  const again = await inBox(app, `${holds} box.end(0, "");`);
  assert.deepEqual(await again.close(), ["open"]);
});

test("a log that waits fits the database, whatever the limit is by now", async (t) => {
  const app = await install(t);
  const made = await inBox(app, 'box.end(0, "");');
  await made.close();
  // 80 MB, the index with them, that never got from the log to the database, as
  // after a kill.
  const file = new Database(app.data);
  file.pragma("wal_autocheckpoint = 0");
  const insert = file.prepare("INSERT INTO items VALUES (?, ?)");
  file.transaction(() => {
    for (let id = 1; id <= 400; id++) insert.run(id, "x".repeat(100_000));
  })();
  const left = join(app.folder, "left");
  await cp(dirname(app.data), left, { recursive: true });
  file.close();
  await rm(join(left, "app.db-shm"), { force: true });
  assert.ok((await stat(join(left, "app.db"))).size < 1_000_000);
  assert.ok((await stat(join(left, "app.db-wal"))).size > 80_000_000);

  // Also when the next transaction changes all of it, which takes as much log.
  const same = join(app.folder, "same");
  await cp(left, same, { recursive: true });
  const all = await inBox(
    { ...app, data: join(same, "app.db") },
    `query("UPDATE items SET value = upper(value)", [], "run");
     log(query("SELECT min(value) = max(value), count(*) FROM items", [], "get").rows.join());
     box.end(0, "");`,
    90,
  );
  assert.deepEqual(await all.close(), ["1,400"]);

  const box = await inBox(
    { ...app, data: join(left, "app.db") },
    `const count = () => query("SELECT count(*) FROM items", [], "get").rows[0];
     const add = (id) => query("INSERT INTO items VALUES (?, ?)", [id, "y".repeat(100000)], "run");
     log(String(count()));
     box.syncDatabase();
     try { for (let id = 1000n; ; id++) add(id); } catch (error) { log(error.message); }
     query("DELETE FROM items WHERE id > 100", [], "run");
     box.syncDatabase();
     add(2000n);
     box.syncDatabase();
     log(String(count()));
     box.end(0, "");`,
    32,
  );
  assert.deepEqual(await box.close(), [
    "400",
    "The database is full: the app's data has reached its limit",
    "101",
  ]);
});

// Building the test takes longer than the rest.
const withBuild = { timeout: 300_000 };

test(
  "SQLite in Node finds what every kill and power cut leaves whole",
  withBuild,
  async (t) => {
    // The Rust test stops a box at every step and leaves the files here, each
    // folder named for the first and last transaction they may be at.
    const copies = await mkdtemp(join(tmpdir(), "box-stops-"));
    t.after(() => rm(copies, { recursive: true, force: true }));
    await promisify(execFile)(
      "cargo",
      ["test", "-p", "sanctum-box", "--locked", "--lib", "crashes"],
      { cwd: root, env: { ...process.env, SANCTUM_BOX_STOPS: copies } },
    );
    let looked = 0;
    for (const name of await readdir(copies)) {
      const [, first, last] = name.split(" ").map(Number);
      const file = new Database(join(copies, name, "app.db"));
      try {
        const check = file.pragma("integrity_check", { simple: true });
        assert.equal(check, "ok", name);
        const { state } = file
          .prepare(
            "SELECT count(*) state FROM sqlite_master WHERE name = 'state'",
          )
          .get();
        // Before its migrations are done there is nothing else to be there.
        const n = state ? file.prepare("SELECT n FROM state").get().n : 0;
        assert.ok(n >= first && n <= last, `${name}: at ${n}`);
        looked++;
      } finally {
        file.close();
      }
    }
    assert.ok(looked > 1_000, `${looked}`);
    t.diagnostic(`${looked} states of the files`);
  },
);
