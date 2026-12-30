//! What each call answers, and what it makes of arguments it can't take.

mod support;

use serde_json::json;
use support::{APP, Program, evaluate};

#[test]
fn the_app_hears_who_it_is() {
    assert_eq!(
        evaluate(
            "const { id, manifest } = box.app();
             return [id, manifest instanceof Uint8Array, JSON.parse(box.decodeUtf8(manifest))];"
        ),
        json!([APP, true, { "id": APP, "version": "1.0.0" }])
    );
}

#[test]
fn text_and_bytes_turn_into_each_other() {
    let answers = evaluate(
        "const bytes = (text) => [...box.encodeUtf8(text)];
         const text = (...bytes) => box.decodeUtf8(new Uint8Array(bytes));
         return {
           ascii: bytes('a\\0b'), wide: bytes('é→😀'), empty: [bytes(''), text()],
           halves: bytes('\\ud83d-\\ude00\\ud83d'),
           back: text(0xc3, 0xa9, 0xe2, 0x86, 0x92, 0xf0, 0x9f, 0x98, 0x80, 0),
           mark: text(0xef, 0xbb, 0xbf, 97),
           view: box.decodeUtf8(new Uint8Array([1, 97, 98, 2]).subarray(1, 3)),
           grown: box.encodeUtf8('a' + 'é'.repeat(5000)).length,
         };",
    );
    assert_eq!(
        answers,
        json!({
            "ascii": [97, 0, 98],
            "wide": "é→😀".as_bytes(),
            "empty": [[], ""],
            "halves": "\u{fffd}-\u{fffd}\u{fffd}".as_bytes(),
            "back": "é→😀\0",
            "mark": "\u{feff}a",
            "view": "ab",
            "grown": 10_001,
        })
    );
}

/// Every sequence of up to four bytes that a decoder tells apart.
#[test]
fn bytes_that_are_not_utf8_decode_as_the_standard_says() {
    const KINDS: [u8; 16] = [
        0x41, 0x80, 0x8f, 0x90, 0x9f, 0xa0, 0xbf, 0xc1, 0xc2, 0xe0, 0xe1, 0xed, 0xf0, 0xf1, 0xf4,
        0xf5,
    ];
    let decoded = evaluate(&format!(
        "const kinds = {KINDS:?}, all = [];
         for (let n = 0; n < 65536; n++)
           all.push(box.decodeUtf8(new Uint8Array([12, 8, 4, 0].map((at) => kinds[(n >> at) & 15]))));
         return box.sha256(box.encodeUtf8(all.join(' '))).join();"
    ));
    // Rust replaces the same bytes together as the Encoding Standard.
    let expected: Vec<String> = (0..65536usize)
        .map(|n| [12, 8, 4, 0].map(|at| KINDS[(n >> at) & 15]))
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
        .collect();
    let hash = <sha2::Sha256 as sha2::Digest>::digest(expected.join(" "));
    let hash: Vec<String> = hash.iter().map(u8::to_string).collect();
    assert_eq!(decoded, json!(hash.join(",")));
}

#[test]
fn hashes_and_random_bytes() {
    let answers = evaluate(
        "const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
         const random = [box.random(32), box.random(32)].map(hex);
         return [hex(box.sha256(box.encodeUtf8('abc'))), hex(box.sha256(new Uint8Array())),
           random[0].length, random[0] !== random[1], box.random(0).length,
           box.random(65536).some((b) => b > 0), Math.random() !== Math.random()];",
    );
    assert_eq!(
        answers,
        json!([
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
            64,
            true,
            0,
            true,
            true
        ])
    );
}

#[test]
fn urls_are_parsed_as_the_standard_says() {
    let answers = evaluate(
        "return [
           box.parseUrl('HTTP://me:pw@Zürich.example:8080/a/../ü?q=é#top'),
           box.parseUrl('../b', 'https://a.example/x/y/z').href,
           box.parseUrl('data:text/plain,hi').origin,
           box.parseUrl('http://a:80/').port,
           box.parseUrl('http://a/\\ud800\\0x').pathname,
           box.parseUrl('b'), box.parseUrl('b', 'a'), box.parseUrl('http://['), box.parseUrl(''),
         ];",
    );
    assert_eq!(
        answers,
        json!([
            {
                "href": "http://me:pw@xn--zrich-kva.example:8080/%C3%BC?q=%C3%A9#top",
                "origin": "http://xn--zrich-kva.example:8080",
                "protocol": "http:",
                "username": "me",
                "password": "pw",
                "host": "xn--zrich-kva.example:8080",
                "hostname": "xn--zrich-kva.example",
                "port": "8080",
                "pathname": "/%C3%BC",
                "search": "?q=%C3%A9",
                "hash": "#top",
            },
            "https://a.example/x/b",
            "null",
            "",
            "/%EF%BF%BD%00x",
            null,
            null,
            null,
            null
        ])
    );
}

#[test]
fn a_zones_offset_comes_with_the_program() {
    assert_eq!(
        evaluate(
            "const at = Date.UTC(2025, 6, 1);
             return ['Europe/Zurich', 'America/St_Johns', 'UTC', 'Mars/Base', '', '\\ud800', 'x'.repeat(1e6)]
               .map((zone) => box.zoneOffset(zone, at))
               .concat([NaN, Infinity, -Infinity].map((at) => box.zoneOffset('UTC', at)));"
        ),
        json!([7200, -9000, 0, null, null, null, null, 0, 0, 0])
    );
}

#[test]
fn a_bad_argument_fails_the_call_and_runs_nothing_of_the_apps() {
    let answers = evaluate(
        "let ran = 0;
         const sly = new Proxy(() => {}, { get() { ran++; throw 1; }, getPrototypeOf() { ran++; } });
         const asText = { toString() { ran++; return 'x'; }, valueOf() { ran++; return 1; } };
         const detached = new Uint8Array(8); detached.buffer.transfer();
         const shrunk = new ArrayBuffer(8, { maxByteLength: 16 });
         const outside = new Uint8Array(shrunk, 4, 4); shrunk.resize(2);
         const all = [undefined, null, true, Symbol(), 1n, '1', [], {}, sly, asText,
           new Uint16Array(2), new DataView(new ArrayBuffer(2)), new ArrayBuffer(2),
           new Uint8ClampedArray(2), new Proxy(new Uint8Array(2), {})];
         const isText = (value) => typeof value === 'string';
         const takes = {
           listen: [[all.filter((value) => value !== sly).concat(1)]],
           end: [[all, ['x']], [[0], all.filter((value) => !isText(value)).concat(1)]],
           log: [[all.filter((value) => !isText(value)).concat(1)]],
           write: [[all, [new Uint8Array(1)]], [[1], all.concat(1, detached, outside)]],
           close: [[all]], setTimer: [[all]], clearTimer: [[all]],
           random: [[all.concat(-1, 1.5, 65537, NaN, Infinity, 2 ** 32)]],
           sha256: [[all.concat(1, detached, outside)]],
           encodeUtf8: [[all.filter((value) => !isText(value)).concat(1)]],
           decodeUtf8: [[all.concat(1, detached, outside)]],
           zoneOffset: [[all.filter((value) => !isText(value)).concat(1), [0]], [['UTC'], all]],
           parseUrl: [[all.filter((value) => !isText(value)).concat(1), ['x']],
             [['x'], all.filter((value) => !isText(value) && value !== undefined).concat(1)]],
         };
         const wrong = [];
         let tried = 0;
         for (const [name, each] of Object.entries(takes))
           for (const [first, second = [undefined]] of each)
             for (const a of first) for (const b of second) {
               tried++;
               try { box[name](a, b); wrong.push(`${name} took ${typeof a} ${typeof b}`); }
               catch (error) {
                 if (!(error instanceof TypeError || error instanceof RangeError))
                   wrong.push(`${name} threw ${error}`);
               }
             }
         return { wrong, ran, tried: tried > 200 };",
    );
    assert_eq!(answers, json!({ "wrong": [], "ran": 0, "tried": true }));
}

#[test]
fn a_view_of_a_buffer_that_changes_size_gives_what_is_there() {
    assert_eq!(
        evaluate(
            "const buffer = new ArrayBuffer(4, { maxByteLength: 8 });
             const bytes = new Uint8Array(buffer).fill(97);
             const texts = [box.decodeUtf8(bytes)];
             buffer.resize(2); texts.push(box.decodeUtf8(bytes));
             buffer.resize(6); texts.push(box.decodeUtf8(bytes));
             buffer.resize(0); texts.push(box.decodeUtf8(bytes));
             return texts;"
        ),
        json!(["aaaa", "aa", "aa\0\0\0\0", ""])
    );
}

#[test]
fn numbers_that_name_nothing_do_nothing() {
    assert_eq!(
        evaluate(
            "for (const n of [0, -0, -1, 0.5, 99, NaN, Infinity, -Infinity, 2 ** 53, 1e300]) {
               box.write(n, new Uint8Array(3)); box.close(n); box.clearTimer(n);
             }
             return 'fine';"
        ),
        json!("fine")
    );
}

#[test]
fn a_box_has_one_listener_and_no_database() {
    assert_eq!(
        evaluate(
            "const tries = [
               () => box.listen(() => {}), () => box.openDatabase(null), () => box.query('', [], 'run'),
               () => box.inTransaction(), () => box.syncDatabase(), () => box.closeDatabase(),
             ];
             return tries.map((go) => { try { return `${go()}`; } catch (e) { return e.message; } });"
        ),
        json!([
            "This box has a listener already",
            "This box has no database",
            "This box has no database",
            "This box has no database",
            "This box has no database",
            "undefined"
        ])
    );
}

#[test]
fn the_calls_are_all_there() {
    let names = evaluate("return Object.getOwnPropertyNames(box).sort();");
    assert_eq!(
        names,
        json!([
            "app",
            "clearTimer",
            "close",
            "closeDatabase",
            "connectCore",
            "decodeUtf8",
            "encodeUtf8",
            "end",
            "inTransaction",
            "listen",
            "log",
            "openDatabase",
            "parseUrl",
            "query",
            "random",
            "setTimer",
            "sha256",
            "syncDatabase",
            "write",
            "zoneOffset"
        ])
    );
}

#[test]
fn timers_run_in_their_order_and_once() {
    let mut program = Program::with(
        "const box = sanctumBox, names = new Map(), ran = [], since = Date.now();
         const set = (name, ms) => names.set(box.setTimer(ms), name);
         let early = 0;
         box.listen(({ timer }) => {
           ran.push(names.get(timer));
           if (names.get(timer) === 'late' && Date.now() - since < 60) early++;
           if (names.get(timer) === 'first') { set('from a timer', 0); box.clearTimer(gone); }
           if (names.get(timer) === 'last') box.log(JSON.stringify({ ran, early }));
           box.clearTimer(timer);
         });
         set('late', 60); set('first', 0); set('second', -5); set('third', NaN);
         set('last', 90); set('never', Infinity); set('never', 1e300);
         const gone = box.setTimer(30); names.set(gone, 'gone');",
    );
    assert_eq!(
        program.answer(),
        json!({
            "ran": ["first", "second", "third", "from a timer", "late", "last"],
            "early": 0
        })
    );
}

#[test]
fn the_clock_is_utc() {
    let answer = evaluate(
        "return [new Date(2026, 6, 1).toISOString(), new Date().getTimezoneOffset(), Date.now()];",
    );
    assert_eq!(answer[0], "2026-07-01T00:00:00.000Z");
    assert_eq!(answer[1], 0);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64;
    assert!((now - answer[2].as_i64().unwrap()).abs() < 60_000);
}

#[test]
fn a_waiting_box_does_no_work_until_its_timer() {
    let mut program = Program::with(
        "const since = Date.now();
         sanctumBox.listen(() => sanctumBox.log(JSON.stringify(Date.now() - since)));
         sanctumBox.setTimer(300);",
    );
    program.started(APP);
    let elapsed = program.answer().as_u64().unwrap();
    assert!(elapsed >= 200, "{elapsed} ms");
}
