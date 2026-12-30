//! An app's database: what the app may do with it, and what it can't.

mod support;

use std::fs;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use support::{APP, Ended, Program};

const TOO_LONG: &str = "It worked for over 2 seconds without a pause";
const TOO_MUCH_MEMORY: &str = "It went over its 16 MB of memory";
const FULL: &str = "The database is full: the app's data has reached its limit";

const TABLE: &str = "CREATE TABLE items (id INTEGER PRIMARY KEY, value, note TEXT);";

/// What every bundle here begins with.
const HELPERS: &str = "
    const box = sanctumBox;
    const q = (sql, params = [], method = 'all') => box.query(sql, params, method).rows;
    const caught = (go) => { try { return go() ?? 'fine'; } catch (e) { return e.message; } };
    const say = (value) => box.log(JSON.stringify(value));
    const numbers = (n) => `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n LIMIT ${n})`;";

/// Opens the database, then does this at the app's first event.
fn opened(work: &str) -> String {
    format!(
        "{HELPERS} box.openDatabase('migrations');
         box.listen(() => {{ {work} }}); box.setTimer(0);"
    )
}

/// Opens the database, then does these one after another, each in a turn of its
/// own, as a slow computer needs long for much at once. One that returns false
/// is done again. They share `said`.
fn in_turns(steps: &[&str]) -> String {
    let steps: String = steps
        .iter()
        .map(|step| format!("() => {{ {step} }},"))
        .collect();
    format!(
        "{HELPERS} box.openDatabase('migrations'); const said = {{}}; const steps = [{steps}];
         box.listen(() => {{
           if (steps[0]() !== false) steps.shift();
           if (steps.length) box.setTimer(0);
         }}); box.setTimer(0);"
    )
}

/// What an app with a database of its own answers.
fn evaluate(code: &str) -> Value {
    evaluate_with(code, &[TABLE], 64)
}

fn evaluate_with(code: &str, migrations: &[&str], data_mb: u32) -> Value {
    let mut program = Program::new();
    let bundle = opened(&format!("say((() => {{ {code} }})());"));
    program.start_with_data(&bundle, migrations, data_mb);
    program.answer()
}

/// The size of the database with its log, in the bytes a file listing shows.
fn size(program: &Program) -> u64 {
    fs::read_dir(program.data().parent().unwrap())
        .unwrap()
        .map(|file| file.unwrap().metadata().unwrap().len())
        .sum()
}

#[test]
fn rows_go_in_and_come_back() {
    assert_eq!(
        evaluate(
            "const run = box.query('INSERT INTO items (value) VALUES (?)', ['a'], 'run');
             return [run, box.query('INSERT INTO items (value) VALUES (?) RETURNING id', [2n], 'get'),
               box.query('SELECT id, value FROM items', [], 'values'),
               box.query('SELECT id FROM items WHERE id > ?', [1], 'all'),
               'rows' in box.query('SELECT 1 WHERE 0', [], 'get'),
               box.query('SELECT 1 WHERE 0', [], 'get'), box.query('SELECT 1', [], 'run'),
               box.query('UPDATE items SET value = 3', [], 'all')];"
        ),
        json!([
            { "rows": [] },
            { "rows": [2] },
            { "rows": [[1, "a"], [2, 2]] },
            { "rows": [[2]] },
            true,
            {},
            { "rows": [] },
            { "rows": [] }
        ])
    );
}

#[test]
fn get_reports_a_commit_that_fails_after_its_first_row() {
    let tables = "CREATE TABLE parents (id INTEGER PRIMARY KEY);--> statement-breakpoint
        CREATE TABLE children (parent INTEGER REFERENCES parents(id) DEFERRABLE INITIALLY DEFERRED);";
    assert_eq!(
        evaluate_with(
            "const failed = caught(() => q('INSERT INTO children VALUES (1) RETURNING parent', [], 'get'));
             const after = q('SELECT * FROM children');
             q('INSERT INTO parents VALUES (1)');
             return [failed, after, q('INSERT INTO children VALUES (1) RETURNING parent', [], 'get')];",
            &[tables],
            64,
        ),
        json!(["FOREIGN KEY constraint failed", [], [1]])
    );
}

#[test]
fn only_what_an_app_may_run_runs() {
    let refused = [
        // Another file.
        "ATTACH 'other.db' AS other",
        "ATTACH ':memory:' AS other",
        "DETACH main",
        "VACUUM",
        "VACUUM INTO 'copy.db'",
        // The connection and the schema.
        "PRAGMA journal_mode = DELETE",
        "PRAGMA locking_mode",
        "PRAGMA max_page_count = 4294967294",
        "PRAGMA writable_schema = 1",
        "CREATE TABLE more (id)",
        "CREATE TEMP TABLE more (id)",
        "CREATE VIEW more AS SELECT 1",
        "CREATE TRIGGER more AFTER INSERT ON items BEGIN SELECT 1; END",
        "CREATE VIRTUAL TABLE more USING json_each",
        "ALTER TABLE items ADD COLUMN more",
        "DROP TABLE items",
        "REINDEX",
        "ANALYZE",
        // Hidden behind something else.
        "EXPLAIN SELECT 1",
        "EXPLAIN QUERY PLAN SELECT 1",
        "/* SELECT */ PRAGMA user_version",
        "-- SELECT\nPRAGMA user_version",
        "/**/ -- x\n /* SELECT 1; */ ATTACH ':memory:' AS other",
        "/* SELECT 1",
        ";PRAGMA user_version",
        "\u{feff}PRAGMA user_version",
        "\u{b}PRAGMA user_version",
        "(SELECT 1)",
        "SELECTED 1",
        "SELECT * FROM pragma_table_info('items')",
        "SELECT * FROM pragma_journal_mode",
        "WITH x AS (SELECT * FROM pragma_database_list) SELECT * FROM x",
        "SELECT load_extension('x')",
        "SELECT readfile('/etc/passwd')",
        "SELECT * FROM dbstat",
        // SQLite's own tables.
        "INSERT INTO sqlite_schema VALUES ('table', 'x', 'x', 0, 'CREATE TABLE x (y)')",
        "UPDATE sqlite_master SET sql = 'x'",
        "UPDATE SQLITE_MASTER SET sql = 'x'",
        "UPDATE \"main\".[sqlite_master] SET sql = 'x'",
        "DELETE FROM sqlite_schema",
        "WITH x AS (SELECT 1) DELETE FROM sqlite_master",
        "REPLACE INTO sqlite_sequence VALUES ('items', 1)",
        "INSERT INTO sqlite_temp_schema VALUES (1, 2, 3, 4, 5)",
        // More than one, or none.
        "SELECT 1; SELECT 2",
        "SELECT 1; PRAGMA user_version",
        "SELECT 1; /* x */ ; -- y\n DROP TABLE items",
        "SELECT 1;\0SELECT 2",
        "SELECT 1\0; DROP TABLE items",
        "SELECT 1; nonsense",
        "BEGIN; COMMIT",
        "",
        " \n",
        "-- nothing",
        ";",
        "\0",
    ];
    let migrations = ["CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, value);"];
    let code = format!(
        "const refused = {};
         q('INSERT INTO items (value) VALUES (1)');
         const before = q('SELECT * FROM sqlite_schema');
         const ran = [];
         for (const sql of refused) for (const method of ['run', 'all', 'values', 'get']) {{
           try {{ box.query(sql, [], method); ran.push(sql); }} catch (error) {{
             if (!(error instanceof Error) || !error.message) ran.push(`${{sql}}: ${{error}}`);
           }}
         }}
         return [ran, JSON.stringify(q('SELECT * FROM sqlite_schema')) === JSON.stringify(before),
           q('SELECT * FROM items'), box.inTransaction()];",
        serde_json::to_string(&refused[..]).unwrap()
    );
    assert_eq!(
        evaluate_with(&code, &migrations, 64),
        json!([[], true, [[1, 1]], false])
    );
}

#[test]
fn allowed_statements_may_be_dressed_up() {
    assert_eq!(
        evaluate(
            "return ['/* a */ -- b\\n select 1', 'SELECT 1;', 'SELECT 1; ; -- done', 'values (1)',
               'WITH x AS (SELECT 1 AS a) SELECT a FROM x', '\\tSELECT 1 /* open']
               .map((sql) => q(sql));"
        ),
        json!([[[1]], [[1]], [[1]], [[1]], [[1]], [[1]]])
    );
}

#[test]
fn a_transaction_holds_or_goes_as_one() {
    assert_eq!(
        evaluate(
            "const said = [box.inTransaction()];
             q('BEGIN'); q('INSERT INTO items (id) VALUES (1)'); said.push(box.inTransaction());
             q('ROLLBACK'); said.push(box.inTransaction(), q('SELECT count(*) FROM items'));
             q('BEGIN IMMEDIATE'); q('INSERT INTO items (id) VALUES (1)');
             q('SAVEPOINT s'); q('INSERT INTO items (id) VALUES (2)'); q('ROLLBACK TO s'); q('RELEASE s');
             said.push(caught(() => box.syncDatabase()));
             q('COMMIT'); said.push(box.inTransaction(), q('SELECT id FROM items'));
             said.push(caught(() => q('INSERT INTO items (id) VALUES (1)')));
             return said;"
        ),
        json!([
            false,
            true,
            false,
            [[0]],
            "database table is locked",
            false,
            [[1]],
            "UNIQUE constraint failed: items.id"
        ])
    );
}

#[test]
fn a_database_is_open_only_in_between() {
    let mut program = Program::new();
    program.start_with_data(
        &format!(
            "{HELPERS} box.listen(() => {{}});
             const calls = [() => q('SELECT 1'), () => box.inTransaction(), () => box.syncDatabase()];
             const said = calls.map(caught);
             box.closeDatabase(); box.openDatabase('migrations');
             said.push(caught(() => box.openDatabase('migrations')), q('SELECT 1'));
             box.closeDatabase(); box.closeDatabase();
             said.push(...calls.map(caught));
             // Closed by a value's getter, in the middle of a query.
             box.openDatabase(null);
             const sly = [1]; Object.defineProperty(sly, 0, {{ get() {{ box.closeDatabase(); return 1; }} }});
             said.push(caught(() => q('SELECT ?', sly)));
             say(said);"
        ),
        &[TABLE],
        64,
    );
    let closed = "The database isn't open";
    assert_eq!(
        program.answer(),
        json!([
            closed,
            closed,
            closed,
            "The database is open already",
            [[1]],
            closed,
            closed,
            closed,
            closed
        ])
    );
}

#[test]
fn a_bad_argument_fails_the_query() {
    assert_eq!(
        evaluate(
            "const all = [undefined, null, 1, {}, [], Symbol(), () => {}];
             const wrong = [];
             const fails = (what, ...args) => {
               try { box.query(...args); wrong.push(what); } catch (e) { if (!(e instanceof Error)) wrong.push(what); }
             };
             for (const a of all) fails('sql', a, [], 'run');
             for (const a of [...all.filter((a) => !Array.isArray(a)), 'x', new Uint8Array(1), { length: 0 }])
               fails('params', 'SELECT 1', a, 'run');
             for (const a of [...all, 'ALL', 'each']) fails('method', 'SELECT 1', [], a);
             for (const a of [true, {}, [], Symbol(), () => {}, new Uint16Array(1), new ArrayBuffer(1), 2n ** 63n])
               fails(typeof a, 'SELECT ?', [a], 'all');
             fails('few', 'SELECT ?, ?', [1], 'all'); fails('many', 'SELECT 1', [1], 'all');
             fails('far too many', 'SELECT 1', Array(1e9), 'all');
             const thrown = []; Object.defineProperty(thrown, 0, { get() { throw new Error('mine'); } });
             return [wrong, caught(() => q('SELECT ?', thrown)), caught(() => q('SELECT nope')),
               caught(() => q('SELECT * FROM nowhere')), q('SELECT 1')];"
        ),
        json!([
            [],
            "mine",
            "no such column: nope",
            "no such table: nowhere",
            [[1]]
        ])
    );
}

#[test]
fn a_statement_that_does_not_end_is_stopped() {
    let endless = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n)";
    // How long a turn may take: 2 seconds, and 10 more for the disk.
    let (alone, with_disk) = (Duration::from_secs(6), Duration::from_secs(16));
    let works = [
        format!("q(`{endless} SELECT i FROM n`, [], 'run');"),
        format!("q(`{endless} SELECT count(*) FROM n`);"),
        format!("q(`{endless} INSERT INTO items (value) SELECT 1 FROM n WHERE i < 0`);"),
        "q(`SELECT 'a' LIKE '${'%a'.repeat(20000)}b' OR ${'1+'.repeat(900)}1 IN (SELECT 1)`); for (;;) q('SELECT 1');".into(),
        "for (;;) { q('BEGIN'); q('COMMIT'); }".into(),
        "for (;;) { box.closeDatabase(); box.openDatabase('migrations'); }".into(),
        "for (;;) { q('INSERT INTO items (value) VALUES (1)'); box.syncDatabase(); }".into(),
    ];
    std::thread::scope(|scope| {
        for work in works {
            let most = if work.contains("box.") {
                with_disk
            } else {
                alone
            };
            scope.spawn(move || {
                let mut program = Program::new();
                program.start_with_data(&opened(&work), &[TABLE], 64);
                program.started(APP);
                let since = Instant::now();
                assert_eq!(program.ended(APP).reason, TOO_LONG, "{work}");
                assert!(since.elapsed() < most, "{work}");
            });
        }
    });
}

#[test]
fn opening_may_take_the_time_to_load_and_no_more() {
    let endless = "CREATE TABLE t AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT count(*) FROM n;";
    let late = format!(
        "{HELPERS} box.listen(() => {{ const at = Date.now(); box.openDatabase('migrations');
           say([Date.now() - at, q('SELECT c FROM t')]); }}); box.setTimer(0);"
    );
    std::thread::scope(|scope| {
        scope.spawn(|| {
            // Half as much again each time, until it takes longer than a turn
            // may: how much that is depends on the computer and what else it
            // does just then.
            let mut rows = 1_000_000_u64;
            loop {
                let slow = format!(
                    "CREATE TABLE t AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n LIMIT {rows}) SELECT count(*) AS c FROM n;"
                );
                let mut program = Program::new();
                program.start_with_data(&late, &[&slow], 64);
                let answer = program.answer();
                assert_eq!(answer[1], json!([[rows]]));
                if answer[0].as_u64() > Some(2_000) {
                    break;
                }
                assert!(rows < 1_000_000_000, "{answer}");
                rows += rows / 2;
            }
        });
        scope.spawn(|| {
            let mut program = Program::new();
            program.start_with_data(&late, &[endless], 64);
            let reason = "It took over 15 seconds to load";
            assert_eq!(program.ended(APP).reason, reason);
        });
    });
}

#[test]
fn what_sqlite_holds_counts_as_the_apps_memory() {
    let works = [
        "q(`${numbers(1e9)} SELECT randomblob(1000) FROM n ORDER BY random()`);",
        "q(`${numbers(1e9)} SELECT DISTINCT hex(randomblob(500)) FROM n`, [], 'run');",
        "q(`${numbers(1e9)} SELECT group_concat(hex(randomblob(500))) FROM n`);",
        "q('SELECT zeroblob(900000000)');",
        "q(`SELECT ${Array(100).fill('zeroblob(1000000)').join()}`);",
        "q(`${numbers(1e9)} SELECT randomblob(1000) FROM n`);",
        "q(`SELECT replace(hex(zeroblob(5000000)), '0', 'xxxxxxxxxxxxxxxx')`);",
    ];
    std::thread::scope(|scope| {
        for work in works {
            scope.spawn(move || {
                let mut program = Program::new();
                // Little, so that a slow computer fills it in time.
                program.memory_mb = 16;
                program.start_with_data(&opened(work), &[TABLE], 64);
                assert_eq!(program.ended(APP).reason, TOO_MUCH_MEMORY, "{work}");
            });
        }
    });
}

const MB: u64 = 1024 * 1024;

#[test]
fn a_full_database_says_so_and_goes_on() {
    let mut program = Program::new();
    program.start_with_data(
        &in_turns(&[
            // 4 MB in each turn, until no more fit.
            "said.row = 'INSERT INTO items (value) VALUES (randomblob(?))'; said.kept ??= 0;
             const over = caught(() => {
               for (let n = 0; n < 40; n++) { q(said.row, [100000]); said.kept++; }
             });
             if (over === 'fine') return false;
             said.full = [over, caught(() => q(said.row, [100000]))];",
            "said.inside = q('SELECT count(*), sum(length(value)) FROM items')[0];",
            "said.many = caught(() => q('UPDATE items SET value = randomblob(200000)'));
             said.after = [box.inTransaction()];",
            "said.after.push(q('SELECT count(*), sum(length(value)) FROM items')[0]);",
            "q('DELETE FROM items WHERE id % 2'); q(said.row, [100000]);",
            "said.left = q('SELECT count(*) FROM items')[0][0];
             box.syncDatabase(); say(said);",
        ]),
        &[TABLE],
        32,
    );
    let said = program.answer();
    assert_eq!(said["full"], json!([FULL, FULL]));
    assert_eq!(said["many"], FULL);
    let kept = said["kept"].as_u64().unwrap();
    // 32 MB, less what goes to the pages themselves.
    assert!((310..=335).contains(&kept), "{kept}");
    assert_eq!(said["inside"], json!([kept, kept * 100_000]));
    assert_eq!(said["after"], json!([false, said["inside"]]));
    assert_eq!(said["left"], kept / 2 + 1);
    assert!(size(&program) <= 32 * MB, "{}", size(&program));
}

/// Fills the table with small rows, some in each turn, then does these as
/// `in_turns` does.
fn filled(until: &str, then: &[&str]) -> String {
    let fill = format!(
        "const rows = `${{numbers(20000)}} INSERT INTO items (value) SELECT hex(randomblob(50)) FROM n`;
         return caught(() => {{ q(rows); }}) === `{FULL}` || {until};"
    );
    in_turns(&[&[fill.as_str()], then].concat())
}

#[test]
fn a_full_database_lets_go_of_every_other_row() {
    let mut program = Program::new();
    program.start_with_data(
        &filled(
            "false",
            &[
                "said.before = q('SELECT count(*) FROM items')[0][0];",
                // In one transaction, so that the log holds every page.
                "q('BEGIN'); said.done = 0;",
                "q('DELETE FROM items WHERE id % 2 AND id > ? AND id <= ?', [said.done, said.done += 40000]);
                 return said.done >= said.before;",
                "q('COMMIT');",
                "said.after = q('SELECT count(*) FROM items')[0][0];",
                "const between = `${numbers(20000)} INSERT INTO items (id, value) SELECT 2 * i - 1, hex(randomblob(50)) FROM n`;
                 say([said.before, said.after, caught(() => { q(between); })]);",
            ],
        ),
        &[TABLE],
        32,
    );
    let said = program.answer();
    let (before, after) = (said[0].as_u64().unwrap(), said[1].as_u64().unwrap());
    assert!(before > 200_000, "{said}");
    assert_eq!(after, before / 2);
    // And has room again where they were.
    assert_eq!(said[2], "fine");
    // The log, which held every page, is cut back.
    assert!(size(&program) <= 40 * MB, "{}", size(&program));
}

#[test]
fn a_migration_may_write_a_large_table_anew() {
    // As drizzle-kit does it.
    let anew = "PRAGMA foreign_keys=OFF;--> statement-breakpoint
        CREATE TABLE __new_items (id INTEGER PRIMARY KEY, value TEXT NOT NULL, note TEXT);--> statement-breakpoint
        INSERT INTO __new_items (id, value, note) SELECT id, value, note FROM items;--> statement-breakpoint
        DROP TABLE items;--> statement-breakpoint
        ALTER TABLE __new_items RENAME TO items;--> statement-breakpoint
        PRAGMA foreign_keys=ON;";
    let mut program = Program::new();
    let count = "q('SELECT count(*), sum(length(value)) FROM items')[0]";
    let say = format!("say({count}); box.closeDatabase(); box.end(0, '');");
    // About 14 MB.
    program.start_with_data(
        &filled("q('SELECT max(id) FROM items')[0][0] >= 120000", &[&say]),
        &[TABLE],
        32,
    );
    assert_eq!(program.answer(), json!([120_000, 12_000_000]));
    program.ended(APP);
    assert!(size(&program) > 12 * MB, "{}", size(&program));
    program.start_with_data(&opened(&say), &[TABLE, anew], 32);
    assert_eq!(program.answer(), json!([120_000, 12_000_000]));
}

#[test]
fn the_log_takes_one_transaction_over_everything() {
    let mut program = Program::new();
    program.start_with_data(
        &in_turns(&[
            // 5 MB in each turn, here and below.
            "for (let n = 0; n < 100; n++) q('INSERT INTO items (value) VALUES (zeroblob(50000))');
             return q('SELECT count(*) FROM items')[0][0] >= 500;",
            "q('BEGIN'); said.part = 0;",
            // However often it changes them, each page is in the log once.
            "q('UPDATE items SET value = randomblob(50000) WHERE id % 5 = ?', [said.part % 5]);
             return ++said.part === 4 * 5;",
            "said.inside = box.inTransaction(); q('ROLLBACK');",
            "q('UPDATE items SET note = 1 WHERE id = 1');
             say([said.inside, q('SELECT count(*) FROM items WHERE value = zeroblob(50000)')]);",
        ]),
        &[TABLE],
        32,
    );
    // 25 MB fit the database, and its log as well.
    assert_eq!(program.answer(), json!([true, [[500]]]));
    // What was undone leaves its log at the next commit.
    assert!(size(&program) <= 33 * MB, "{}", size(&program));
}

#[test]
fn migrations_are_applied_once_and_all_together() {
    let more = "ALTER TABLE items ADD COLUMN more INTEGER DEFAULT 7 NOT NULL;--> statement-breakpoint\nINSERT INTO items (value) VALUES ('from the second');";
    let mut program = Program::new();
    let bundle = opened(
        "say(q('SELECT * FROM items')); q(`INSERT INTO items (value) VALUES ('mine')`);
         box.closeDatabase(); box.end(0, '');",
    );
    let mut next = |migrations: &[&str]| {
        program.start_with_data(&bundle, migrations, 64);
        let answer = program.answer();
        program.ended(APP);
        answer
    };
    assert_eq!(next(&[TABLE]), json!([]));
    assert_eq!(next(&[TABLE]), json!([[1, "mine", null]]));
    let both = json!([
        [1, "mine", null, 7],
        [2, "mine", null, 7],
        [3, "from the second", null, 7]
    ]);
    assert_eq!(next(&[TABLE, more]), both);
    assert_eq!(next(&[TABLE, more])[3], json!([4, "mine", null, 7]));
}

/// Opens a database with these migrations, after one with those, and answers
/// what the app hears.
fn reopened(before: &[&str], rows: &str, after: &[&str]) -> Value {
    let mut program = Program::new();
    program.start_with_data(
        &opened(&format!("{rows} box.closeDatabase(); box.end(0, '');")),
        before,
        64,
    );
    assert_eq!(
        program.ended(APP),
        Ended {
            code: 0,
            reason: String::new(),
            cause: "app".into(),
        }
    );
    program.start_with_data(
        &format!(
            "{HELPERS} box.listen(() => {{}});
             const said = caught(() => box.openDatabase('migrations'));
             box.closeDatabase(); box.openDatabase(null);
             say([said, q('SELECT count(*) FROM __drizzle_migrations')[0][0],
               q(`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE '\\\\_%' ESCAPE '\\\\'`).flat()]);"
        ),
        after,
        64,
    );
    program.answer()
}

#[test]
fn migrations_that_cannot_be_applied_change_nothing() {
    let other = "CREATE TABLE other (id);";
    let newer = "sanctum.example's database migration history does not match this build; it was written by a newer or different build";
    assert_eq!(
        reopened(&[TABLE, other], "", &[TABLE]),
        json!([newer, 2, ["items", "other"]])
    );
    assert_eq!(
        reopened(&[TABLE], "", &[other]),
        json!([newer, 1, ["items"]])
    );
    assert_eq!(reopened(&[TABLE], "", &[]), json!([newer, 1, ["items"]]));
    for (migration, reason) in [
        (
            "CREATE TABLE b (id);--> statement-breakpoint\nnonsense;",
            "near \"nonsense\": syntax error",
        ),
        (
            "CREATE TABLE b (id);--> statement-breakpoint\n",
            "The supplied SQL string contains no statements",
        ),
        (
            "CREATE TABLE b (id); CREATE TABLE c (id);",
            "The supplied SQL string contains more than one statement",
        ),
        (
            "CREATE TABLE b (id);--> statement-breakpoint\nROLLBACK;",
            "not authorized",
        ),
        ("COMMIT;", "not authorized"),
        ("ATTACH ':memory:' AS other;", "not authorized"),
        ("PRAGMA max_page_count = 1000000;", "not authorized"),
        ("PRAGMA writable_schema = 1;", "not authorized"),
        (
            "INSERT INTO sqlite_schema VALUES (1, 2, 3, 4, 5);",
            "table sqlite_master may not be modified",
        ),
        (
            "VACUUM INTO 'copy.db';",
            "cannot VACUUM from within a transaction",
        ),
    ] {
        let said = reopened(&[TABLE], "", &[TABLE, migration]);
        assert_eq!(said, json!([reason, 1, ["items"]]), "{migration}");
    }
}

#[test]
fn a_migration_may_add_a_column_that_sqlite_checks() {
    let tables = "CREATE TABLE a (id INTEGER PRIMARY KEY, n INTEGER);--> statement-breakpoint
        CREATE TABLE b (id INTEGER PRIMARY KEY, n INTEGER) STRICT;--> statement-breakpoint
        INSERT INTO a VALUES (1, 5);--> statement-breakpoint
        INSERT INTO b VALUES (1, 5);";
    for (column, reason) in [
        ("a ADD COLUMN more INTEGER CHECK (more > 0)", "fine"),
        (
            "a ADD COLUMN more INTEGER DEFAULT 0 CHECK (more > 0)",
            "CHECK constraint failed",
        ),
        (
            "a ADD COLUMN more INTEGER GENERATED ALWAYS AS (n + 1) VIRTUAL NOT NULL",
            "fine",
        ),
        (
            "a ADD COLUMN more INTEGER GENERATED ALWAYS AS (nullif(n, 5)) VIRTUAL NOT NULL",
            "NOT NULL constraint failed",
        ),
        ("b ADD COLUMN more TEXT DEFAULT 'x'", "fine"),
        (
            "b ADD COLUMN more INTEGER DEFAULT 'x'",
            "type mismatch on DEFAULT",
        ),
    ] {
        let add = format!("ALTER TABLE {column};");
        let said = reopened(&[tables], "", &[tables, &add]);
        let applied = if reason == "fine" { 2 } else { 1 };
        assert_eq!(said, json!([reason, applied, ["a", "b"]]), "{column}");
    }
}

#[test]
fn a_broken_foreign_key_stops_the_migrations() {
    let tables = "CREATE TABLE rooms (id TEXT PRIMARY KEY);--> statement-breakpoint\nCREATE TABLE lamps (id, room TEXT REFERENCES rooms(id) ON DELETE CASCADE);";
    let rows = "q(`INSERT INTO rooms VALUES ('a')`); q(`INSERT INTO lamps VALUES (1, 'a')`);";
    let breaks = "PRAGMA foreign_keys=OFF;--> statement-breakpoint\nDELETE FROM rooms;";
    let after = "sanctum.example's database has a broken foreign key in lamps after its migrations";
    let kept = json!(["rooms", "lamps"]);
    assert_eq!(
        reopened(&[tables], rows, &[tables, breaks]),
        json!([after, 1, kept])
    );
    // And no row of the app's own may refer to nothing.
    let mut program = Program::new();
    program.start_with_data(
        &opened("say([caught(() => q(`INSERT INTO lamps VALUES (1, 'nowhere')`)), q('SELECT * FROM lamps')]);"),
        &[tables],
        64,
    );
    assert_eq!(
        program.answer(),
        json!(["FOREIGN KEY constraint failed", []])
    );
}

#[test]
fn migrations_come_from_the_package_alone() {
    let mut program = Program::new();
    let package = program.folder.package(APP, "");
    let outside = program.folder.join("outside");
    support::write_migrations(&outside, &[TABLE]);
    fs::write(
        program.folder.join("secret.sql"),
        "CREATE TABLE secret (id);",
    )
    .unwrap();
    // A journal inside whose migration is outside.
    support::write_migrations(&package.join("sly"), &[TABLE]);
    let journal = fs::read_to_string(package.join("sly/meta/_journal.json")).unwrap();
    let journal = journal.replace("0000_step", "../../secret");
    fs::write(package.join("sly/meta/_journal.json"), journal).unwrap();
    let mut folders = vec![
        json!("../outside"),
        json!(outside),
        json!("sly"),
        json!("migrations/../../outside"),
        json!("nowhere"),
        json!(""),
        json!("dist/box.js"),
        json!("migrations\0"),
        json!("x".repeat(1025)),
    ];
    if link(&outside, &package.join("linked")) {
        folders.push(json!("linked"));
    }
    program.start_with_data(
        &format!(
            "{HELPERS} box.listen(() => {{}});
             const opened = {}.filter((folder) => {{
               try {{ box.openDatabase(folder); return true; }} catch {{ return false; }} }});
             box.openDatabase('migrations');
             say([opened, q('SELECT name FROM sqlite_schema WHERE name IN (\\'items\\', \\'secret\\')')]);",
            Value::from(folders)
        ),
        &[TABLE],
        64,
    );
    assert_eq!(program.answer(), json!([[], [["items"]]]));
}

/// A link to a folder, where this computer lets a test make one. The `ln` that
/// comes with Git for Windows makes a copy instead.
fn link(to: &std::path::Path, at: &std::path::Path) -> bool {
    let made = std::process::Command::new("ln")
        .arg("-s")
        .args([to, at])
        .status();
    made.is_ok_and(|status| status.success()) && at.is_symlink()
}

#[test]
fn a_database_is_one_boxs_at_a_time() {
    let mut program = Program::new();
    let holds = opened("say(q('SELECT 1'));");
    program.start_with_data(&holds, &[TABLE], 64);
    program.answer();
    let package = program
        .folder
        .package("other", &holds.replace("'migrations'", "null"));
    let start = json!({ "id": "other", "package": package, "core": "unused", "memoryMb": 64,
        "data": program.data(), "dataMb": 64 });
    program.say(&json!({ "start": start }).to_string());
    let ended = program.ended("other").reason;
    assert_eq!(ended, "Error: The database is in use already");
    // And free again once that box is over, however it ended.
    program.stop(APP, 0);
    program.ended(APP);
    program.start_with_data(&holds, &[TABLE], 64);
    assert_eq!(program.answer(), json!([[1]]));
}

#[test]
fn a_box_without_data_has_no_database() {
    assert_eq!(
        support::evaluate("try { box.openDatabase(null); } catch (e) { return e.message; }"),
        json!("This box has no database")
    );
}

#[test]
fn a_damaged_file_fails_the_calls_and_nothing_else() {
    let mut program = Program::new();
    fs::create_dir_all(program.data().parent().unwrap()).unwrap();
    fs::write(
        program.data(),
        "not a database, though long enough to look at".repeat(500),
    )
    .unwrap();
    let bundle = format!(
        "{HELPERS} box.listen(() => {{}}); say(caught(() => box.openDatabase('migrations')));"
    );
    program.start_with_data(&bundle, &[TABLE], 64);
    assert_eq!(program.answer(), json!("file is not a database"));
}
