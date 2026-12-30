//! An app with a database and connections to devices at once: whatever ends it,
//! both are let go of, and what it uses is said while it works with both.

mod support;

use std::io::Write;
use std::net::TcpStream;
use std::time::{Duration, Instant};

use serde_json::json;
use support::device::{Device, nothing_more_comes, reach};
use support::{APP, Core, Program, SOON, used};

const TABLE: &str = "CREATE TABLE items (id INTEGER PRIMARY KEY, value);";

/// The files of a program with one box besides what the box may have open, in
/// which nothing may stay behind from one box to the next.
const OTHER_FILES: usize = 8;

/// Counts the rows there are, adds one, leaves a transaction open with another
/// and more for its device than that takes, then does `end` when the device
/// says so.
fn works(port: u16, end: &str) -> String {
    format!(
        "const box = sanctumBox;
         const q = (sql) => box.query(sql, [], 'all').rows;
         box.openDatabase('migrations');
         const to = box.connect('127.0.0.1', {port});
         box.listen((event) => {{
           if (event.type === 'connected') {{
             const [[n]] = q('SELECT count(*) FROM items');
             q('INSERT INTO items (value) VALUES (1)');
             q('BEGIN'); q('INSERT INTO items (value) VALUES (zeroblob(100000))');
             box.write(to, new Uint8Array(1e6));
             box.log(JSON.stringify(n));
           }} else {{ {end} }}
         }});"
    )
}

#[test]
fn however_an_app_ends_its_device_and_its_database_are_free_again() {
    let device = Device::new();
    let mut program = Program::with_devices_here();
    program.reach = reach(1, &[device.port]);
    let ends = [
        ("box.end(3, 'Done');", "Done"),
        ("throw new Error('Broken');", "Broken"),
        ("for (;;);", "It worked for over 2 seconds without a pause"),
        (
            "const all = []; for (;;) all.push(new Uint8Array(1e6).fill(1));",
            "It went over its 64 MB of memory",
        ),
        (
            "q(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT max(i) FROM n`);",
            "It worked for over 2 seconds without a pause",
        ),
        (
            "if (event.type === 'stop') box.end(0, 'Stopped');",
            "Stopped",
        ),
        ("", "It didn't stop in time"),
    ];
    for (row, (end, reason)) in ends.into_iter().enumerate() {
        // At once after the last one's end, in the same program.
        program.start_with_data(&works(device.port, end), &[TABLE], 32);
        let mut stream = device.accept();
        // What was committed is there, and nothing of what wasn't.
        assert_eq!(program.answer(), row, "before {end}");
        stream.write_all(b"x").unwrap();
        if reason.contains("top") {
            program.stop(APP, 100);
        }
        assert!(program.ended(APP).reason.contains(reason), "{end}");
        nothing_more_comes(&mut stream);
        assert!(device.is_alone());
        // What was thrown is logged too.
        program.logs.clear();
    }
}

/// Everything a box may have open fits what the program reckons with, and none
/// of it is left when the next one starts.
#[test]
fn a_box_with_all_it_may_have_fits_its_files_each_time() {
    // As src/limits.rs counts them: 4 connections to the core with 5 each, 128
    // to devices with 4 besides, and the database's 4.
    let its = 4 * 5 + 128 + 4 + 4;
    let device = Device::new();
    // This test holds the other ends.
    sanctum_platform::open_files::allow(1_024).unwrap();
    let mut program = Program::with_devices_here_and_files(its + OTHER_FILES);
    program.reach = reach(1, &[device.port]);
    let core = Core::listen(&program);
    let bundle = format!(
        "const box = sanctumBox; let open = 0;
         for (let n = 0; n < 4; n++) box.connectCore();
         for (let n = 0; n < 128; n++) box.connect('127.0.0.1', {});
         box.listen((event) => {{
           if (event.type === 'closed') box.log(event.error ?? 'closed');
           if (event.type === 'data') box.end(0, 'Done');
           if (event.type !== 'connected' || ++open < 132) return;
           box.openDatabase('migrations');
           box.query('INSERT INTO items (value) VALUES (1)', [], 'run');
           box.syncDatabase();
           box.log(JSON.stringify(box.query('SELECT count(*) FROM items', [], 'all').rows));
         }});",
        device.port
    );
    // One round more than there are files to spare, so that one left behind each
    // time shows. Not many: the system keeps closed connections' ports a while.
    for round in 1..=OTHER_FILES + 1 {
        program.start_with_data(&bundle, &[TABLE], 32);
        let mut sockets: Vec<TcpStream> = (0..128).map(|_| device.accept()).collect();
        let cores: Vec<_> = (0..4).map(|_| core.accept()).collect();
        assert_eq!(program.answer(), json!([[round]]));
        sockets[0].write_all(b"x").unwrap();
        // So that it needn't wait for them.
        drop((sockets, cores));
        assert_eq!(program.ended(APP).reason, "Done");
        // It may have heard first that others closed.
        program.logs.clear();
    }
}

#[test]
fn what_an_app_uses_is_said_while_a_device_fills_its_database() {
    const SENT: u64 = 8 * 1024 * 1024;
    let device = Device::new();
    let mut program = Program::with_devices_here();
    program.reach = reach(1, &[device.port]);
    // Keeps all it gets, in its memory as in its database.
    let bundle = format!(
        "const box = sanctumBox; const kept = [];
         box.openDatabase('migrations');
         box.connect('127.0.0.1', {});
         box.listen((event) => {{
           if (event.type === 'closed') {{
             const all = 'SELECT sum(length(value)) FROM items';
             box.log(JSON.stringify(box.query(all, [], 'all').rows));
           }}
           if (event.type !== 'data') return;
           kept.push(event.bytes);
           box.query('INSERT INTO items (value) VALUES (?)', [event.bytes], 'run');
         }});",
        device.port
    );
    program.start_with_data(&bundle, &[TABLE], 32);
    let mut stream = device.accept();
    program.started(APP);
    let (memory, ms) = used(&mut program, APP);
    assert!(memory < SENT, "{memory}");

    let part = vec![7; SENT as usize / 16];
    let mut last = ms;
    for _ in 0..16 {
        stream.write_all(&part).unwrap();
        let (_, ms) = used(&mut program, APP);
        assert!(ms >= last, "{last} then {ms}");
        last = ms;
    }
    drop(stream);

    assert_eq!(program.answer(), json!([[SENT]]));
    let (memory, after) = used(&mut program, APP);
    assert!((SENT..=64 * 1024 * 1024).contains(&memory), "{memory}");
    assert!(after > ms, "{ms} then {after}");
}

/// The statement never ends, so all that is said and done here is within it.
#[test]
fn a_permission_goes_and_what_an_app_uses_is_said_within_a_statement() {
    let device = Device::new();
    let mut program = Program::with_devices_here();
    program.reach = reach(1, &[device.port]);
    let bundle = format!(
        "const box = sanctumBox;
         box.openDatabase('migrations');
         box.connect('127.0.0.1', {});
         box.query(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n)
           SELECT count(*) FROM n`, [], 'get');",
        device.port
    );
    program.start_with_data(&bundle, &[TABLE], 32);
    let mut stream = device.accept();
    assert_eq!(program.reaches(APP), 1);
    let since = Instant::now();
    let works_past = |program: &mut Program, before: u64| loop {
        let (_, ms) = used(program, APP);
        if ms > before {
            break ms;
        }
        assert!(since.elapsed() < SOON, "{ms}");
        std::thread::sleep(Duration::from_millis(20));
    };

    let before = works_past(&mut program, 0);
    program.reach(APP, &reach(2, &[]));
    assert_eq!(program.reaches(APP), 2);
    nothing_more_comes(&mut stream);
    works_past(&mut program, before);

    program.stop(APP, 0);
    assert_eq!(program.ended(APP).reason, "It didn't stop in time");
    assert!(device.is_alone());
}
