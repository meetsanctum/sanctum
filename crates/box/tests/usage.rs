//! What an app uses, as the program says it.

mod support;

use std::time::{Duration, Instant};

use support::{APP, Program};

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
    program.start("rests", "sanctumBox.listen(() => {});");
    // Works for a while, and is seen at it, then takes 20 MB.
    program.start(
        APP,
        "const box = sanctumBox;
         const kept = [];
         box.listen(() => {
           box.log('works');
           for (const until = Date.now() + 1500; Date.now() < until;);
           kept.push(new Uint8Array(20 * 1024 * 1024).fill(1));
           box.log('done');
         });
         box.setTimer(0);",
    );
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
fn nothing_is_said_of_an_app_that_is_not_running() {
    let mut program = Program::with("sanctumBox.listen(() => {});");
    program.say(r#"{"usage":{"id":"sanctum.unknown"}}"#);

    used(&mut program, APP);

    assert!(!program.has_said("sanctum.unknown"));
}
