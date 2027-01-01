//! How the manager drives the program.

mod support;

use std::time::{Duration, Instant};

use support::{APP, Ended, Program, end_of};

const STOPS: &str = "const box = sanctumBox;
    box.listen((event) => {
      if (event.type === 'stop') box.end(0, `Stopped within ${event.withinMs}`);
    });";
const IGNORES_STOP: &str = "sanctumBox.listen(() => {});";
const HANGS_ON_STOP: &str = "sanctumBox.listen(() => { for (;;); });";

fn ended(code: i64, reason: &str) -> Ended {
    Ended {
        code,
        reason: reason.into(),
        cause: "app".into(),
    }
}

#[test]
fn an_app_cannot_disguise_its_exit_as_a_program_or_memory_failure() {
    for reason in [
        "Its program runs 64 apps already",
        "It went over its 64 MB of memory",
    ] {
        let bundle = format!("sanctumBox.end(1, {reason:?});");
        let ended = end_of(&bundle);
        assert_eq!(ended.reason, reason);
        assert_eq!(ended.cause, "app");
    }
}

#[test]
fn an_app_starts_and_stops_and_can_start_again() {
    let mut program = Program::new();
    for _ in 0..3 {
        program.start(APP, STOPS);
        program.started(APP);
        program.stop(APP, 700);
        assert_eq!(program.ended(APP), ended(0, "Stopped within 700"));
    }
}

#[test]
fn bad_orders_are_refused_and_the_boxes_go_on() {
    let mut program = Program::with(STOPS);
    program.started(APP);
    program.say("");
    program.say("{\"start\":");
    program.say("{\"start\":{\"id\":\"sanctum.example\"}}");
    program.say("[1]");
    program.say(&"x".repeat(1_000_000));
    // It runs already.
    program.start(APP, STOPS);
    program.stop("sanctum.unknown", 1);
    program.stop(APP, 9);
    assert_eq!(program.ended(APP), ended(0, "Stopped within 9"));
}

#[test]
fn an_app_too_many_is_answered_with_its_end() {
    let mut program = Program::new();
    let ids: Vec<_> = (0..64).map(|n| format!("app{n}")).collect();
    for id in &ids {
        program.start(id, STOPS);
    }
    program.start("more", STOPS);
    let refused = Ended {
        cause: "program".into(),
        ..ended(1, "Its program runs 64 apps already")
    };
    assert_eq!(program.ended("more"), refused);
    // Not said of one that runs, and there is room once one has ended.
    program.started("app0");
    program.start("app0", STOPS);
    program.stop("app0", 9_000);
    assert_eq!(program.ended("app0"), ended(0, "Stopped within 9000"));
    program.start("more", STOPS);
    program.started("more");
}

#[test]
fn a_box_that_does_not_stop_is_ended() {
    let mut program = Program::new();
    for (id, bundle) in [("ignores", IGNORES_STOP), ("hangs", HANGS_ON_STOP)] {
        program.start(id, bundle);
        program.started(id);
        let since = Instant::now();
        program.stop(id, 100);
        assert_eq!(program.ended(id), ended(1, "It didn't stop in time"));
        assert!(since.elapsed() < Duration::from_millis(1_900));
    }
}

#[test]
fn the_program_ends_with_its_input() {
    let mut program = Program::new();
    program.start("stops", STOPS);
    program.start("ignores", IGNORES_STOP);
    program.start("hangs", HANGS_ON_STOP);
    // One that is still loading hears of it too.
    program.start("loads", "for (;;);");
    for id in ["stops", "ignores", "hangs"] {
        program.started(id);
    }
    program.close_input();
    assert!(program.exited(Duration::from_secs(4)));
    assert_eq!(program.ended("stops"), ended(0, "Stopped within 1500"));
    for id in ["ignores", "hangs", "loads"] {
        assert_eq!(program.ended(id), ended(1, "It didn't stop in time"));
    }
}

#[test]
fn a_program_without_boxes_ends_at_once() {
    // Up and running once a box of it has ended: a system may take its time
    // to start a new program.
    let mut program = Program::with("sanctumBox.end(0, 'Done');");
    program.ended(APP);
    let since = Instant::now();
    program.close_input();
    assert!(program.exited(Duration::from_secs(4)));
    assert!(since.elapsed() < Duration::from_secs(2));
}

#[test]
fn what_an_app_throws_ends_it_with_its_message() {
    let listen = "sanctumBox.listen(() => {});";
    for (bundle, reason) in [
        ("throw new TypeError('Sorry');", "TypeError: Sorry"),
        ("syntax error", "SyntaxError: "),
        ("missing;", "ReferenceError: missing is not defined"),
        ("throw 7;", "7"),
        ("throw null;", "null"),
        (
            "throw { toString() { throw 1; } };",
            "Something that can't be written as text was thrown",
        ),
        (
            "Promise.reject(new Error('Nobody listens'));",
            "Error: Nobody listens",
        ),
        (
            "Promise.resolve().then(() => { throw new Error('In a job'); });",
            "Error: In a job",
        ),
        // Handled within the turn, though not at once.
        (
            "const late = Promise.reject(1);
             Promise.resolve().then(() => late.catch(() => sanctumBox.end(0, 'Fine')));",
            "Fine",
        ),
        (
            "sanctumBox.end(3, 'Enough'); sanctumBox.end(4, 'More');",
            "Enough",
        ),
    ] {
        let ended = end_of(&format!("{listen} {bundle}"));
        assert!(ended.reason.starts_with(reason), "{bundle}: {ended:?}");
        let code = match reason {
            "Fine" => 0,
            "Enough" => 3,
            _ => 1,
        };
        assert_eq!(ended.code, code, "{bundle}");
    }
    assert_eq!(
        end_of("1;"),
        ended(1, "Its bundle doesn't listen for events")
    );
}

#[test]
fn a_package_without_its_files_does_not_start() {
    let mut program = Program::new();
    let missing = program.folder.join("missing");
    program.start_package(APP, &missing, 64);
    let ended = program.ended(APP);
    assert!(
        ended.reason.starts_with("Its package's dist/box.js"),
        "{ended:?}"
    );

    let package = program.folder.package("folder", "");
    std::fs::remove_file(package.join("sanctum-app.json")).unwrap();
    std::fs::create_dir(package.join("sanctum-app.json")).unwrap();
    program.start_package("folder", &package, 64);
    assert_eq!(
        program.ended("folder").reason,
        "Its sanctum-app.json isn't a file"
    );
}

#[test]
fn a_package_cannot_lead_to_a_file_outside_it() {
    let mut program = Program::new();
    let secret = program.folder.join("secret");
    std::fs::write(&secret, "a secret").unwrap();
    let package = program.folder.package(APP, "");
    let manifest = package.join("sanctum-app.json");
    std::fs::remove_file(&manifest).unwrap();
    let linked = std::process::Command::new("ln")
        .arg("-s")
        .args([&secret, &manifest])
        .status();
    let is_link = std::fs::symlink_metadata(&manifest).is_ok_and(|file| file.is_symlink());
    if linked.is_err() || !is_link {
        eprintln!("Skipped: no links on this system");
        return;
    }
    program.start_package(APP, &package, 64);
    assert_eq!(
        program.ended(APP).reason,
        "Its sanctum-app.json leads out of its package"
    );
}
