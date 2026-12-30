//! What an app uses, as the program says it.

mod support;

use std::io::Write;
use std::time::{Duration, Instant};

use support::{APP, Core, Program};

/// The bytes of an app's memory and its milliseconds of a processor.
fn used(program: &mut Program, id: &str) -> (u64, u64) {
    program.say(&format!(r#"{{"usage":{{"id":"{id}"}}}}"#));
    let used = program.report("usage", id);
    (
        used["memoryBytes"].as_u64().unwrap(),
        used["processorMs"].as_u64().unwrap(),
    )
}

#[test]
fn memory_and_processor_time_are_an_apps_own_and_only_grow_while_it_works() {
    const MB: u64 = 1024 * 1024;
    let mut program = Program::new();
    let core = Core::listen(&program);
    program.start("rests", "sanctumBox.listen(() => {});");
    // Keeps working until the test releases it, then takes 20 MB.
    program.start(
        APP,
        "const box = sanctumBox;
         const kept = [];
         let timer;
         box.connectCore();
         box.listen((event) => {
           if (event.type === 'connected') {
             box.log('works');
             timer = box.setTimer(0);
           } else if (event.type === 'timer') {
             for (let n = 0; n < 10000; n++) Math.sqrt(n);
             timer = box.setTimer(0);
           } else if (event.type === 'data') {
             box.clearTimer(timer);
             kept.push(new Uint8Array(20 * 1024 * 1024).fill(1));
             box.log('done');
           }
         });",
    );
    let mut connection = core.accept();
    program.started("rests");
    assert_eq!(program.log(APP), "works");
    let since = Instant::now();
    let while_working = loop {
        let (_, ms) = used(&mut program, APP);
        if ms >= 200 {
            break ms;
        }
        assert!(since.elapsed() < Duration::from_secs(19));
        std::thread::sleep(Duration::from_millis(20));
    };
    assert!(program.logs.is_empty(), "it was done: {:?}", program.logs);
    connection.write_all(b"done").unwrap();
    assert_eq!(program.log(APP), "done");
    // Noted once the turn that logged this is over.
    let (memory, ms) = loop {
        let (memory, ms) = used(&mut program, APP);
        if memory > 20 * MB {
            break (memory, ms);
        }
        assert!(since.elapsed() < Duration::from_secs(19));
    };
    assert!(memory <= 64 * MB, "{memory}");
    assert!(ms >= while_working, "{while_working} then {ms}");

    let (memory, before) = used(&mut program, "rests");
    std::thread::sleep(Duration::from_millis(200));
    assert!((1..10 * MB).contains(&memory), "{memory}");
    assert_eq!(used(&mut program, "rests").1, before);
}

#[test]
fn a_turn_that_goes_on_is_seen_while_it_does() {
    // Its bundle never returns, so this first turn is all there is of it: what
    // is said of it is from within the turn.
    let mut program = Program::with("for (;;);");
    let since = Instant::now();

    while used(&mut program, APP).1 == 0 {
        assert!(since.elapsed() < Duration::from_secs(14));
        std::thread::sleep(Duration::from_millis(20));
    }

    assert!(used(&mut program, APP).0 > 0);
    program.stop(APP, 0);
    assert_eq!(program.ended(APP).reason, "It didn't stop in time");
}

#[test]
fn what_the_database_takes_is_the_apps_even_within_a_statement() {
    const BLOB: u64 = 20 * 1024 * 1024;
    // The last statement never ends, so from its start on nothing but the
    // database works, and what is said is from within that statement.
    let bundle = format!(
        "const box = sanctumBox;
         box.openDatabase('migrations');
         box.query('SELECT length(randomblob({BLOB}))', [], 'get');
         box.query(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n)
           SELECT count(*) FROM n`, [], 'get');"
    );
    let mut program = Program::new();
    program.start_with_data(&bundle, &["CREATE TABLE items (id);"], 64);
    let since = Instant::now();
    let mut used_when = |is: &dyn Fn(u64, u64) -> bool| loop {
        let (memory, ms) = used(&mut program, APP);
        if is(memory, ms) {
            break ms;
        }
        assert!(since.elapsed() < Duration::from_secs(14), "{memory}, {ms}");
        std::thread::sleep(Duration::from_millis(20));
    };

    let before = used_when(&|memory, _| memory > BLOB);
    used_when(&|_, ms| ms >= before + 1_000);

    program.stop(APP, 0);
    assert_eq!(program.ended(APP).reason, "It didn't stop in time");
}

#[test]
fn nothing_is_said_of_an_app_that_is_not_running() {
    let mut program = Program::with("sanctumBox.listen(() => {});");
    program.say(r#"{"usage":{"id":"sanctum.unknown"}}"#);

    used(&mut program, APP);

    assert!(!program.has_said("sanctum.unknown"));
}
