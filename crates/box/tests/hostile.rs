//! An app that means harm can't get out, hold up others or use more than it
//! may.

mod support;

use std::time::{Duration, Instant};

use serde_json::json;
use support::{APP, Program, end_of, evaluate};

const TOO_LONG_TO_LOAD: &str = "It took over 15 seconds to load";
const TOO_LONG: &str = "It worked for over 2 seconds without a pause";
const TOO_MUCH_MEMORY: &str = "It went over its 16 MB of memory";

/// An app that does this at its first event, once it has started.
fn later(work: &str) -> String {
    format!(
        "const box = sanctumBox; box.listen(() => {{ {work} }}); box.setTimer(0);
         function forever() {{ for (;;); }}"
    )
}

/// Each app in a program of its own, all at once.
fn ends(apps: &[(&str, String)], memory_mb: u32, reason: &str, cause: &str) {
    std::thread::scope(|scope| {
        for (name, bundle) in apps {
            scope.spawn(move || {
                let mut program = Program::new();
                program.start_with(APP, bundle, memory_mb);
                program.started(APP);
                let since = Instant::now();
                let ended = program.ended(APP);
                assert_eq!(ended.cause, cause, "{name}");
                assert_eq!((ended.code, ended.reason.as_str()), (1, reason), "{name}");
                // The limit, a little for the clock, and more for a busy computer.
                let within = Duration::from_secs(6);
                assert!(since.elapsed() < within, "{name}: {:?}", since.elapsed());
            });
        }
    });
}

#[test]
fn a_turn_that_does_not_end_is_stopped() {
    let apps = [
        ("a listener", later("forever();")),
        ("a job", later("Promise.resolve().then(forever);")),
        (
            "jobs that make jobs",
            later("const again = () => { Promise.resolve().then(again); }; again();"),
        ),
        (
            "a regular expression",
            later("/^(a+)+$/.test('a'.repeat(64) + 'b');"),
        ),
        (
            "a call that never looks up",
            later("const s = new Set(); s.add(1); s.forEach((n) => { s.delete(n); s.add(n); });"),
        ),
        (
            "a native loop",
            later("Array.prototype.indexOf.call({ length: 2 ** 53 - 1 }, 1);"),
        ),
        (
            "catching what stops it",
            later("for (;;) try { forever(); } catch {} finally { continue; }"),
        ),
        (
            "a getter while it is being ended",
            later("throw { get message() { forever(); }, toString: forever };"),
        ),
        (
            "calls of ours",
            later("const b = new Uint8Array(4e7); for (;;) box.sha256(b);"),
        ),
        (
            "encrypting",
            later(
                "const b = new Uint8Array(1e6), k = b.slice(0, 32), n = b.slice(0, 12);
                 for (;;) box.seal(k, n, n, b);",
            ),
        ),
        (
            "an HMAC",
            later("const b = new Uint8Array(4e7); for (;;) box.hmac('sha512', b.slice(0, 9), b);"),
        ),
        (
            "signing",
            later("const s = new Uint8Array(32); for (;;) box.ed25519Sign(s, s);"),
        ),
        (
            "timers it clears again",
            later("for (;;) box.clearTimer(box.setTimer(9));"),
        ),
    ];
    ends(&apps, 64, TOO_LONG, "app");
}

#[test]
fn a_bundle_that_does_not_end_is_stopped() {
    let since = Instant::now();
    let ended = end_of("for (;;);");
    assert_eq!((ended.code, ended.reason.as_str()), (1, TOO_LONG_TO_LOAD));
    let took = since.elapsed();
    assert!(took >= Duration::from_secs(15) && took < Duration::from_secs(19));
}

#[test]
fn memory_has_an_end() {
    let apps = [
        ("arrays", later("const a = []; for (;;) a.push([1, 2, 3]);")),
        (
            "strings",
            later("const a = []; for (let n = 0; ; n++) a.push('x'.repeat(9999) + n);"),
        ),
        ("one huge buffer", later("new Uint8Array(2 ** 31 - 1);")),
        (
            "one huge string",
            later("('é'.repeat(2 ** 29) + 'x').split('');"),
        ),
        (
            "catching it",
            later("const a = []; for (;;) try { a.push(new ArrayBuffer(1e6)); } catch {}"),
        ),
        (
            "bytes from us",
            later("const a = []; for (;;) a.push(box.random(65536));"),
        ),
        (
            "text that grows as we read it",
            later("box.decodeUtf8(new Uint8Array(4e6).fill(255));"),
        ),
        (
            "promises",
            later("const a = []; for (;;) a.push(new Promise(() => {}));"),
        ),
        (
            "rejections",
            later("for (;;) Promise.reject(new Error('x'.repeat(100)));"),
        ),
    ];
    // Little enough to fill well before the time runs out, on a slow computer
    // too.
    ends(&apps, 16, TOO_MUCH_MEMORY, "memory");
}

#[test]
fn the_memory_is_the_manifests() {
    for memory_mb in [16, 200] {
        let mut program = Program::new();
        let fits = format!("const kept = new Uint8Array({memory_mb} * 1048576 - 12e6).fill(1);");
        let work = format!("{fits} box.log('fits'); new Uint8Array(12e6);");
        program.start_with(APP, &later(&work), memory_mb);
        assert_eq!(program.log(APP), "fits");
        assert_eq!(
            program.ended(APP).reason,
            format!("It went over its {memory_mb} MB of memory")
        );
    }
    // Too little for the engine itself.
    let mut program = Program::new();
    program.start_with(APP, "", 1);
    assert_eq!(program.ended(APP).reason, "It went over its 1 MB of memory");
}

#[test]
fn each_count_has_an_end() {
    for (work, reason) in [
        (
            "for (;;) box.setTimer(1e9);",
            "It had over 10000 timers at once",
        ),
        (
            "for (let n = 0; ; n++) box.log(`${n}`);",
            "It logged over 1000 lines in 10 seconds",
        ),
        (
            "for (;;) box.connectCore();",
            "It had over 4 connections at once",
        ),
        (
            "box.parseUrl('http://a/' + 'x'.repeat(2 ** 20));",
            "It parsed a URL of over 1 MB",
        ),
    ] {
        assert_eq!(end_of(&later(work)).reason, reason);
    }
}

#[test]
fn a_long_line_is_cut() {
    let mut program = Program::with(&later(
        "box.log('é'.repeat(1e6)); box.end(1, 'x'.repeat(1e6));",
    ));
    let logged = program.log(APP);
    assert_eq!(logged, "é".repeat(4096) + "…");
    assert_eq!(program.ended(APP).reason, "x".repeat(8192) + "…");
}

/// JSON writes a control character of one byte as six.
#[test]
fn a_report_of_control_characters_is_cut_to_what_the_manager_reads() {
    let control = "'\\u0001'.repeat(1e5)";
    // The harness checks every line's length.
    let mut program = Program::with(&later(&format!(
        "const error = new Error({control}); error.stack = {control}; throw error;"
    )));
    let logged = program.log(APP);
    assert!(logged.starts_with("Error: \u{1}") && logged.ends_with("\u{1}…"));
    // The text came whole, and then as much of the stack as fits.
    assert!(logged.contains("…\n\u{1}") && logged.len() > 10_000);
    let ended = program.ended(APP);
    assert!(ended.reason.starts_with("Error: \u{1}") && ended.reason.ends_with('…'));

    let mut program = Program::with(&later(&format!(
        "box.log({control}); box.end(1, {control});"
    )));
    let cut = "\u{1}".repeat(8192) + "…";
    assert_eq!(program.log(APP), cut);
    assert_eq!(program.ended(APP).reason, cut);
}

#[test]
fn recursion_without_an_end_is_the_apps_to_catch() {
    let caught = evaluate(
        "const deep = [
           () => { const f = () => f() + 1; f(); },
           () => { const o = { get x() { return this.x; } }; o.x; },
           () => { const o = { toString() { return `${this}`; } }; `${o}`; },
           () => { let a = []; for (let n = 0; n < 1e5; n++) a = [a]; JSON.stringify(a); },
           () => { let a = []; for (let n = 0; n < 1e5; n++) a = [a]; a.flat(Infinity); },
           () => { JSON.parse('['.repeat(1e5)); },
           () => { eval('('.repeat(1e5)); },
           () => { new RegExp('('.repeat(1e5)); },
           () => { class A { constructor() { new A(); } } new A(); },
           () => { let p = {}; for (let n = 0; n < 1e5; n++) p = new Proxy(p, {}); p.x; },
           () => { const a = [1, 2]; a.sort(function f() { return a.sort(f); }); },
           () => { 'x'.replace(/x/, function f() { return 'x'.replace(/x/, f); }); },
         ];
         return deep.map((go) => { try { go(); return 'no error'; } catch (e) { return e.name; } });",
    );
    let names: Vec<_> = caught.as_array().unwrap().iter().collect();
    assert_eq!(names.len(), 12);
    for (index, name) in names.iter().enumerate() {
        let name = name.as_str().unwrap();
        assert!(
            ["RangeError", "SyntaxError", "InternalError"].contains(&name),
            "{index}: {names:?}"
        );
    }
}

#[test]
fn others_go_on_while_one_misbehaves() {
    let mut program = Program::new();
    // Says how late the latest of its timers was, in ms.
    program.start(
        "steady",
        "const box = sanctumBox; let last = Date.now(), worst = 0;
         box.listen((event) => {
           if (event.type === 'stop') { box.log(`${worst}`); box.end(0, ''); return; }
           const now = Date.now();
           worst = Math.max(worst, now - last - 10); last = now;
           box.setTimer(10);
         });
         box.setTimer(10);",
    );
    program.started("steady");
    for (id, work) in [
        ("hangs", "forever();"),
        ("grows", "const a = []; for (;;) a.push([1, 2, 3]);"),
        ("throws", "throw new Error('Sorry');"),
        ("logs", "for (;;) box.log('x');"),
    ] {
        program.start(id, &later(work));
    }
    for id in ["hangs", "grows", "throws", "logs"] {
        assert_eq!(program.ended(id).code, 1);
    }
    program.stop("steady", 1000);
    let worst: u64 = program.log("steady").parse().unwrap();
    assert!(worst < 500, "a timer was {worst} ms late");
    assert_eq!(program.ended("steady").code, 0);
}

#[test]
fn there_is_nothing_but_the_language_and_our_calls() {
    let globals = evaluate("return Reflect.ownKeys(globalThis).map(String);");
    let outside = [
        "process",
        "require",
        "module",
        "std",
        "os",
        "bjson",
        "fetch",
        "XMLHttpRequest",
        "WebSocket",
        "setTimeout",
        "setInterval",
        "print",
        "console",
        "performance",
        "WebAssembly",
        "Worker",
        "navigator",
        "scriptArgs",
        "Intl",
        "Atomics",
        "gc",
    ];
    for name in globals.as_array().unwrap() {
        assert!(!outside.contains(&name.as_str().unwrap()), "{name}");
    }
    let mut program = Program::with(
        "const box = sanctumBox; box.listen(() => {});
         const tries = [import('fs'), import('./box.js'), import('data:text/javascript,1')];
         Promise.allSettled(tries).then((results) => box.log(JSON.stringify([
           typeof new Function('return this')().process,
           results.map((result) => result.status), typeof eval('this').require,
         ])));",
    );
    assert_eq!(
        program.answer(),
        json!([
            "undefined",
            ["rejected", "rejected", "rejected"],
            "undefined"
        ])
    );
}

#[test]
fn the_calls_are_gone_once_the_sdk_took_them() {
    // As the SDK does it, with the app's code after it in the same bundle.
    let mut program = Program::with(
        "(() => { const box = globalThis.sanctumBox; delete globalThis.sanctumBox;
           const app = () => {
             const found = [];
             const look = (at, depth) => {
               if (depth > 6 || (typeof at !== 'object' && typeof at !== 'function') || !at) return;
               if (found.includes(at)) return;
               found.push(at);
               for (const key of Reflect.ownKeys(at)) {
                 const one = Reflect.getOwnPropertyDescriptor(at, key);
                 for (const next of [one.value, one.get, one.set]) look(next, depth + 1);
               }
               look(Object.getPrototypeOf(at), depth + 1);
             };
             look(globalThis, 0);
             const names = found.filter((at) => typeof at === 'function').map((at) => at.name);
             return { looked: found.length > 500, there: 'sanctumBox' in globalThis,
               calls: names.filter((name) => ['connectCore', 'openDatabase'].includes(name)) };
           };
           box.listen(() => {}); box.log(JSON.stringify(app())); })();",
    );
    assert_eq!(
        program.answer(),
        json!({ "looked": true, "there": false, "calls": [] })
    );
}

#[test]
fn changed_built_ins_do_not_reach_the_calls() {
    let mut program = Program::with(
        "const box = sanctumBox, seen = [];
         const trap = (name) => ({ configurable: true,
           get() { seen.push(`get ${name}`); }, set() { seen.push(`set ${name}`); } });
         for (const name of ['id', 'manifest', 'type', 'timer', 'href', 'host', 'bytes', 'then'])
           Object.defineProperty(Object.prototype, name, trap(name));
         for (const kind of [Uint8Array, ArrayBuffer]) {
           kind.prototype.constructor = null;
           Object.defineProperty(kind, Symbol.species, trap('species'));
         }
         Object.defineProperty(Object.getPrototypeOf(Uint8Array.prototype), 'length', trap('length'));
         Array.prototype[Symbol.iterator] = Function.prototype.call = null;
         globalThis.Uint8Array = globalThis.Object = globalThis.Promise = globalThis.Error = null;
         box.listen((event) => {
           const app = box.app(), url = box.parseUrl('http://a/b');
           const hash = box.sha256(box.encodeUtf8('abc'));
           const text = [event.type, event.timer, app.id, hash[0], url.href, url.host,
             box.decodeUtf8(app.manifest)[0], seen.length];
           box.log(JSON.stringify(text));
         });
         box.setTimer(0);",
    );
    assert_eq!(
        program.answer(),
        json!(["timer", 1, APP, 186, "http://a/b", "a", "{", 0])
    );
}
