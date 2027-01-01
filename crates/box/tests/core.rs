//! A box's connections to the core.

mod support;

use std::io::{Read, Write};
use std::time::{Duration, Instant};

use serde_json::json;
use support::{APP, Core, Ended, Program, read};

/// An app that connects and logs its events, answering `bytes` with their
/// lengths. `work` runs at each event.
fn connects(work: &str) -> String {
    format!(
        "const box = sanctumBox; const core = box.connectCore();
         const say = (value) => box.log(JSON.stringify(value));
         box.write(core, new Uint8Array([1]));
         box.listen((event) => {{ {work} }});"
    )
}

/// The program is there before the core listens, so its app starts after.
fn with_core(bundle: &str) -> (Program, Core) {
    let mut program = Program::new();
    let core = Core::listen(&program);
    program.start(APP, bundle);
    (program, core)
}

#[test]
fn a_connection_opens_and_carries_bytes_both_ways() {
    let (mut program, core) = with_core(&connects(
        "if (event.type === 'connected') { say(event); box.write(core, box.encodeUtf8('hello')); }
         if (event.type === 'data') {
           if (!(event.bytes instanceof Uint8Array)) throw new Error('No bytes');
           const bytes = event.bytes.slice();
           box.write(core, event.bytes); event.bytes.fill(0); box.write(core, bytes);
         }
         if (event.type === 'closed') say(event);",
    ));
    let mut stream = core.accept();
    assert_eq!(
        program.answer(),
        json!({ "type": "connected", "connection": 1 })
    );
    // What was written before it opened is gone.
    assert_eq!(read(&mut stream, 5), b"hello");
    stream.write_all(&[0, 255, 128, 10]).unwrap();
    // Each write took a copy of its bytes.
    assert_eq!(read(&mut stream, 8), [0, 255, 128, 10, 0, 255, 128, 10]);
    drop(stream);
    assert_eq!(
        program.answer(),
        json!({ "type": "closed", "connection": 1 })
    );
}

#[test]
fn a_core_that_does_not_listen_closes_the_connection_with_the_reason() {
    let mut program = Program::with(&connects("say(event);"));
    let event = program.answer();
    assert_eq!(event["type"], "closed");
    assert!(!event["error"].as_str().unwrap().is_empty(), "{event}");
}

#[test]
fn a_turns_writes_arrive_in_order() {
    let (_program, core) = with_core(&connects(
        "if (event.type !== 'connected') return;
         for (let n = 0; n < 1000; n++) box.write(core, new Uint8Array(20).fill(n));
         Promise.resolve().then(() => box.write(core, new Uint8Array([7])));",
    ));
    let mut stream = core.accept();
    let mut expected: Vec<u8> = (0..1000).flat_map(|n| [n as u8; 20]).collect();
    expected.push(7);
    assert_eq!(read(&mut stream, expected.len()), expected);
}

#[test]
fn a_closed_connection_ends_after_what_was_written_and_says_nothing_more() {
    let (mut program, core) = with_core(&connects(
        "if (event.type === 'connected') {
           box.write(core, new Uint8Array(3e6).fill(9)); box.close(core);
           box.write(core, new Uint8Array([1])); box.setTimer(200);
         } else say(event.type);",
    ));
    let mut stream = core.accept();
    let _ = stream.write_all(b"unheard");
    let mut all = Vec::new();
    stream.read_to_end(&mut all).unwrap();
    assert_eq!(all, vec![9; 3_000_000]);
    assert_eq!(program.answer(), "timer");
}

#[test]
fn ending_sends_what_was_written_and_closes() {
    let (mut program, core) = with_core(&connects(
        "if (event.type === 'connected') { box.write(core, box.encodeUtf8('bye')); box.end(0, 'Done'); }",
    ));
    let mut stream = core.accept();
    let mut all = Vec::new();
    stream.read_to_end(&mut all).unwrap();
    assert_eq!(all, b"bye");
    assert_eq!(program.ended(APP).reason, "Done");
}

#[test]
fn writes_nobody_takes_end_the_box_and_not_the_others() {
    let bundle = connects(
        "if (event.type === 'connected' || event.type === 'timer') {
           box.write(core, new Uint8Array(1e6)); box.setTimer(0);
         }",
    );
    let (mut program, core) = with_core(&bundle);
    let _never_read = core.accept();
    let since = Instant::now();
    assert_eq!(
        program.ended(APP),
        Ended {
            code: 1,
            reason: "It wrote over 16 MB that nobody has taken".into(),
            cause: "app".into(),
        }
    );
    assert!(since.elapsed() < Duration::from_secs(5));
    program.start("next", "sanctumBox.listen(() => {});");
    program.started("next");
}

#[test]
fn a_box_that_hangs_holds_up_its_core_and_no_more() {
    let (mut program, core) = with_core(&connects("if (event.type === 'data') for (;;);"));
    let mut stream = core.accept();
    // The box takes a few chunks and no more, until it is ended.
    let mut sent = 0;
    while stream.write_all(&[0; 65_536]).is_ok() {
        sent += 65_536;
        assert!(sent < 32 * 1024 * 1024);
    }
    assert_eq!(program.ended(APP).code, 1);
}

#[test]
fn a_big_message_arrives_whole() {
    let (_program, core) = with_core(&connects(
        "if (event.type !== 'data') return;
         globalThis.parts ??= []; parts.push(event.bytes);
         const length = parts.reduce((sum, part) => sum + part.length, 0);
         if (length < 5e6) return;
         const whole = new Uint8Array(length); let at = 0;
         for (const part of parts) { whole.set(part, at); at += part.length; }
         box.write(core, box.sha256(whole));",
    ));
    let mut stream = core.accept();
    let bytes: Vec<u8> = (0..5_000_000u32).map(|n| (n * 7 / 3) as u8).collect();
    stream.write_all(&bytes).unwrap();
    let hash = <sha2::Sha256 as sha2::Digest>::digest(&bytes);
    assert_eq!(read(&mut stream, 32), hash.as_slice());
}

#[test]
fn it_connects_again_and_again() {
    let (mut program, core) = with_core(
        "const box = sanctumBox; let left = 100, now = box.connectCore();
         box.listen((event) => {
           if (event.type === 'connected') box.close(event.connection);
           else if (event.type !== 'timer') throw new Error(event.type);
           if (event.type === 'connected') { box.setTimer(10); return; }
           if (--left === 0) box.end(0, 'Done'); else box.connectCore();
         });",
    );
    for _ in 0..100 {
        core.accept();
    }
    assert_eq!(program.ended(APP).reason, "Done");
}

#[test]
fn every_box_gets_its_connections_where_few_files_may_be_open() {
    // This test holds the other ends.
    sanctum_platform::open_files::allow(2_048).unwrap();
    let mut program = Program::with_few_open_files();
    let core = Core::listen(&program);
    let ids: Vec<_> = (0..64).map(|n| format!("app{n}")).collect();
    // All stay open until the end.
    let mut held = Vec::new();
    // In groups, as macOS refuses connections once 128 wait to be accepted.
    for group in ids.chunks(16) {
        for id in group {
            program.start(
                id,
                "const box = sanctumBox; let open = 0;
                 for (let n = 0; n < 4; n++) box.connectCore();
                 box.listen((event) => {
                   if (event.type !== 'connected') box.log(JSON.stringify(event));
                   else if (++open === 4) box.log('All open');
                 });",
            );
        }
        for id in group {
            assert_eq!(program.log(id), "All open", "{id}");
        }
        held.extend((0..group.len() * 4).map(|_| core.accept()));
    }
    drop(held);
}
