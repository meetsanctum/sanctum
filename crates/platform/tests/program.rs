//! Programs end with everything they started, however they are ended.

#![allow(unsafe_code)]

mod support;

use std::io::{Read, Write};
use std::time::{Duration, Instant};
#[cfg(unix)]
use std::{io::BufReader, thread};

use sanctum_platform::program::{Ending, Program};
use sanctum_platform::socket::{Listener, Stream};
use support::{Folder, Killed, Reports, SOON, assert_gone, command, program, start, wait_for_line};
#[cfg(unix)]
use support::{forker, wait_for_forking};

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
fn a_program_hears_that_it_is_asked_to_stop() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let tree = start(program("asked", &reports.socket));
    let [_asked] = reports.from(["asked"]);

    assert_eq!(tree.running.stop(SOON), Ending::Code(7));
}

#[test]
#[cfg(unix)]
fn a_program_hears_ctrl_c() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let tree = start(program("asked", &reports.socket));
    let [_asked] = reports.from(["asked"]);

    // SAFETY: kill takes no pointers, and the program has not been reaped.
    unsafe { libc::kill(tree.running.id() as libc::pid_t, libc::SIGINT) };

    assert_eq!(tree.running.wait_timeout(SOON), Some(Ending::Code(7)));
}

#[test]
fn closing_the_input_of_a_program_that_ends_with_it_asks_it_to_stop() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let mut tree = start(program("reader", &reports.socket).ends_with_input());
    let [_reader] = reports.from(["reader"]);
    assert_eq!(tree.running.wait_timeout(Duration::from_millis(200)), None);

    drop(tree.stdin.take());

    assert_eq!(tree.running.stop(SOON), Ending::Code(0));
}

#[test]
fn a_program_that_ends_with_its_input_and_does_not_is_ended() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let mut tree = start(program("child", &reports.socket).ends_with_input());
    let [child, grandchild] = reports.from(["child", "grandchild"]);
    drop(tree.stdin.take());

    let grace = Duration::from_millis(500);
    let asked = Instant::now();
    assert_eq!(tree.running.stop(grace), ended());

    assert!(asked.elapsed() >= grace);
    assert_gone(child, SOON);
    assert_gone(grandchild, SOON);
}

#[test]
fn a_program_that_ends_with_its_input_needs_nothing_else_when_its_parent_is_killed() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let mut parent = Killed(command("owner", &reports.socket).spawn().unwrap());
    let [_owner, reader] = reports.from(["owner", "reader"]);

    parent.0.kill().unwrap();

    assert_gone(reader, SOON);
}

#[test]
fn a_program_with_piped_input_is_guarded_when_its_parent_is_killed() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let mut parent = Killed(command("input-parent", &reports.socket).spawn().unwrap());
    let [_parent, mut child] = reports.from(["input-parent", "input-child"]);
    child.set_timeout(Some(SOON)).unwrap();
    let mut input = [0; 11];
    child.read_exact(&mut input).unwrap();
    assert_eq!(&input, b"piped input");

    parent.0.kill().unwrap();

    assert_eq!(child.read(&mut [0]).unwrap(), 0);
}

#[test]
fn a_program_tells_when_it_has_ended() {
    let folder = Folder::new();
    let (sender, told) = std::sync::mpsc::channel();
    let _tree = program("printer", &folder.join("unused"))
        .start_watched(move |ending| sender.send(ending).unwrap())
        .unwrap();

    assert_eq!(told.recv_timeout(SOON).unwrap(), Ending::Code(3));
}

#[test]
fn a_background_program_has_a_lower_priority() {
    let folder = Folder::new();
    let priority = |program: Program| {
        let mut tree = start(program);
        let mut out = String::new();
        tree.stdout.read_to_string(&mut out).unwrap();
        out.lines()
            .find_map(|line| line.strip_prefix("priority "))
            .expect("the helper says its priority")
            .parse::<i64>()
            .unwrap()
    };
    let usual = priority(program("priority", &folder.join("unused")));
    let background = priority(program("priority", &folder.join("unused")).background());

    // These tests may themselves run below the usual priority, as on a build
    // server, so what is checked is what was asked for.
    //
    // A niceness is higher the less a process is preferred.
    #[cfg(unix)]
    assert_eq!(background, usual.max(10));
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::Threading::BELOW_NORMAL_PRIORITY_CLASS;
        let _ = usual;
        assert_eq!(background, i64::from(BELOW_NORMAL_PRIORITY_CLASS));
    }
}

#[test]
fn a_program_starts_in_the_folder_given() {
    let folder = Folder::new();
    let mut tree = start(program("printer", &folder.join("unused")).current_dir(&folder.0));
    let mut out = String::new();

    tree.stdout.read_to_string(&mut out).unwrap();

    let found = out
        .lines()
        .find_map(|line| line.strip_prefix("folder "))
        .expect("the helper says its folder");
    assert_eq!(
        std::fs::canonicalize(found).unwrap(),
        std::fs::canonicalize(&folder.0).unwrap()
    );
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

/// A moment within the first ten milliseconds, another for each `run`.
#[cfg(unix)]
fn moment(run: u64) -> Duration {
    Duration::from_micros(run % 20 * 500)
}

#[test]
#[cfg(unix)]
fn nothing_of_a_group_is_left_once_waiting_for_it_returns() {
    // Often enough to meet a process half forked as the group is signalled,
    // which one end in ten or so does.
    for run in 0..60 {
        let forker = match run % 2 {
            0 => forker(""),
            _ => forker("").ends_with_input(),
        };
        let started = start(forker);
        let mut output = BufReader::new(started.stdout);
        wait_for_forking(&mut output);
        thread::sleep(moment(run / 2));

        started.running.end();
        started.running.wait();

        assert_gone(output, SOON / 2);
    }
}

#[test]
#[cfg(unix)]
fn a_guard_leaves_nothing_of_a_group_that_forks_as_its_parent_is_killed() {
    let folder = Folder::new();
    // A group signalled once keeps a process nearly every time.
    for run in 0..15 {
        let mut owner = Killed(command("forking-owner", &folder.0).spawn().unwrap());
        let mut output = BufReader::new(owner.0.stdout.take().unwrap());
        wait_for_forking(&mut output);
        thread::sleep(moment(run));

        owner.0.kill().unwrap();

        assert_gone(output, SOON / 2);
    }
}
