//! Programs end with everything they started, however they are ended.

#![allow(unsafe_code)]

mod support;

use std::io::{Read, Write};
use std::time::{Duration, Instant};

use sanctum_platform::program::{Ending, Program};
use sanctum_platform::socket::{Listener, Stream};
use support::{Folder, Killed, Reports, SOON, assert_gone, command, program, start, wait_for_line};

/// How a program that did as asked ends.
fn asked_to_stop() -> Ending {
    #[cfg(unix)]
    return Ending::Signal(libc::SIGTERM);
    // STATUS_CONTROL_C_EXIT, the system's answer to CTRL_BREAK.
    #[cfg(windows)]
    return Ending::Code(0xC000_013A_u32 as i32);
}

/// How a program that was ended by force ends.
fn ended() -> Ending {
    #[cfg(unix)]
    return Ending::Signal(libc::SIGKILL);
    #[cfg(windows)]
    return Ending::Code(1);
}

#[test]
fn stopping_ends_the_program_and_what_it_started() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let tree = start(program("child", &reports.socket).env("HELPER_IGNORE", "grandchild"));
    let [child, grandchild] = reports.from(["child", "grandchild"]);

    let asked = Instant::now();
    assert_eq!(tree.running.stop(SOON), asked_to_stop());

    assert!(
        asked.elapsed() < SOON,
        "it waited although the program ended"
    );
    assert_gone(child, SOON);
    assert_gone(grandchild, SOON);
}

#[test]
fn a_program_that_ignores_the_request_is_ended_after_the_grace_period() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let tree = start(program("child", &reports.socket).env("HELPER_IGNORE", "child,grandchild"));
    let [child, grandchild] = reports.from(["child", "grandchild"]);

    let grace = Duration::from_millis(500);
    let asked = Instant::now();
    assert_eq!(tree.running.stop(grace), ended());

    assert!(asked.elapsed() >= grace);
    assert_gone(child, SOON);
    assert_gone(grandchild, SOON);
}

#[test]
fn what_a_program_leaves_running_ends_with_it() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let tree = start(program("child", &reports.socket));
    let [mut child, grandchild] = reports.from(["child", "grandchild"]);

    child.write_all(b"x").unwrap();

    assert_eq!(tree.running.wait_timeout(SOON), Some(Ending::Code(0)));
    assert_gone(grandchild, SOON);
}

#[test]
fn dropping_a_program_ends_it() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let tree = start(program("child", &reports.socket));
    let [child, grandchild] = reports.from(["child", "grandchild"]);

    drop(tree.running);

    assert_gone(child, SOON);
    assert_gone(grandchild, SOON);
}

#[test]
fn everything_ends_when_the_program_that_started_it_is_killed() {
    // Killed outright: SIGKILL, or TerminateProcess on Windows.
    kill_parent("");
}

#[test]
fn a_tree_that_ignores_requests_ends_when_its_parent_is_killed() {
    kill_parent("child,grandchild");
}

fn kill_parent(ignore: &str) {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    // The parent is std's to start; its tree is the library's.
    let mut parent = Killed(
        command("parent", &reports.socket)
            .env("HELPER_PASS", ignore)
            .spawn()
            .unwrap(),
    );
    let [_parent, child, grandchild] = reports.from(["parent", "child", "grandchild"]);

    parent.0.kill().unwrap();

    let limit = Duration::from_secs(2);
    assert_gone(child, limit);
    assert_gone(grandchild, limit);
}

#[test]
fn the_environment_is_only_what_was_given_and_output_is_captured() {
    let folder = Folder::new();
    let mut tree = start(program("printer", &folder.join("unused")).env("GREETING", "a b"));
    let (mut out, mut err) = (String::new(), String::new());

    tree.stdout.read_to_string(&mut out).unwrap();
    tree.stderr.read_to_string(&mut err).unwrap();

    assert_eq!(tree.running.wait(), Ending::Code(3));
    assert_eq!(err.trim(), "to standard error");
    let mut names: Vec<&str> = out
        .lines()
        .filter_map(|line| line.strip_prefix("env "))
        .filter_map(|line| line.split('=').next())
        .collect();
    names.sort_unstable();
    #[cfg(unix)]
    assert_eq!(names, ["GREETING", "HELPER_ROLE", "HELPER_SOCKET"]);
    #[cfg(windows)]
    assert_eq!(
        names,
        ["GREETING", "HELPER_ROLE", "HELPER_SOCKET", "SystemRoot"]
    );
    assert!(out.contains("env GREETING=a b"));
}

#[test]
fn a_program_that_is_not_there_does_not_start() {
    let folder = Folder::new();
    let missing = Program::new(folder.join("nothing")).start();
    assert_eq!(missing.err().unwrap().kind(), std::io::ErrorKind::NotFound);
}

#[test]
fn a_finished_program_can_still_be_stopped() {
    let folder = Folder::new();
    let tree = start(program("printer", &folder.join("unused")));

    assert_eq!(tree.running.wait(), Ending::Code(3));
    assert_eq!(tree.running.stop(SOON), Ending::Code(3));
}

#[test]
fn another_start_replaces_what_a_killed_listener_left() {
    let folder = Folder::new();
    let socket = folder.join("s");
    let mut first = Killed(command("listener", &socket).spawn().unwrap());
    wait_for_line(&mut first.0, "listening");
    let taken = Listener::bind(&socket);
    assert_eq!(taken.err().unwrap().kind(), std::io::ErrorKind::AddrInUse);
    // Connected as the listener dies, and still holding on afterwards.
    let mut client = Stream::connect(&socket).unwrap();

    first.0.kill().unwrap();
    first.0.wait().unwrap();
    let mut rest = Vec::new();
    client.read_to_end(&mut rest).unwrap();

    let second = Listener::bind(&socket).unwrap();
    let _client = Stream::connect(&socket).unwrap();
    second.accept().unwrap();
}
