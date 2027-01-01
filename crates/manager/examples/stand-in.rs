//! What the manager's tests run in place of the core and of the programs apps
//! run in: with arguments it is Node running the core, without any it is a
//! group's program.

use std::io::{self, BufRead, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Instant;

use sanctum_platform::socket::Stream;
use serde_json::{Value, json};

fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    match arguments.last() {
        Some(script) => core(&arguments, script),
        None => group(),
    }
}

/// The core's entry file is a script: the test's socket, then what to do.
fn core(arguments: &[String], script: &str) {
    let script = std::fs::read_to_string(script).unwrap();
    let mut lines = script.lines();
    let socket = lines.next().unwrap();
    let behaviour = lines.next().unwrap();
    let mut test = connect(socket, "core");
    writeln!(test, "argument {}", arguments[0]).unwrap();
    writeln!(
        test,
        "folder {}",
        std::env::current_dir().unwrap().display()
    )
    .unwrap();
    for (name, value) in std::env::vars() {
        writeln!(test, "env {name}={value}").unwrap();
    }
    writeln!(test, "health {}", health()).unwrap();
    writeln!(test, "ready").unwrap();
    println!("the stand-in core says this");
    eprintln!("and warns of that");
    match behaviour {
        "crash" => std::process::exit(3),
        "ignore" => forever(),
        _ => {
            io::stdin().read_to_end(&mut Vec::new()).unwrap();
            // More than a pipe holds, so that it is still on its way when
            // this program ends.
            for step in 0..5000 {
                println!("stopping, step {step}");
            }
            println!("its input closed");
        }
    }
}

/// The status the manager answers to a request on its socket.
fn health() -> String {
    let address = std::env::var_os("CORE_MANAGER_SOCKET").unwrap();
    let mut manager = Stream::connect(PathBuf::from(address)).unwrap();
    manager
        .write_all(b"GET /api/health HTTP/1.1\r\nhost: manager\r\n\r\n")
        .unwrap();
    let mut answer = String::new();
    manager.read_to_string(&mut answer).unwrap();
    answer[9..12].to_owned()
}

/// Speaks the groups' protocol. An app's id says what its start does, and what
/// it was told goes to the test's socket, which the data folder names.
fn group() {
    let socket = std::fs::read_to_string("stand-in").unwrap();
    let mut held = vec![connect(&socket, "group")];
    writeln!(held[0], "process {}", std::process::id()).unwrap();
    writeln!(held[0], "ready").unwrap();
    if Path::new("flood").exists() {
        return flood();
    }
    let mut hang = false;
    let since = Instant::now();
    for line in io::stdin().lock().lines() {
        let command: Value = serde_json::from_str(&line.unwrap()).unwrap();
        if let Some(start) = command.get("start") {
            let id = start["id"].as_str().unwrap();
            match id {
                "sanctum.crash" => {
                    for n in 0..512 {
                        say(json!({ "log": { "id": id, "line": format!("last {n}") } }));
                    }
                    say(json!({ "ended": { "id": id, "code": 7, "reason": "app finished" } }));
                    std::process::exit(5);
                }
                "sanctum.hang" => hang = true,
                _ => {}
            }
            let mut test = connect(&socket, id);
            writeln!(test, "start {start}\nready").unwrap();
            held.push(test);
            if let Some(count) = start["reach"].get("count") {
                say(json!({ "reaches": { "id": id, "count": count } }));
            }
            say(json!({ "started": { "id": id } }));
            say(json!({ "log": { "id": id, "line": "up" } }));
            println!("not a message");
            if id == "sanctum.full" {
                let reason = "it went past its 64 MB of memory";
                say(json!({
                    "ended": { "id": id, "code": 1, "reason": reason, "cause": "memory" }
                }));
            }
            if id == "sanctum.impostor" {
                // News of an app that isn't its own.
                let other = "sanctum.victim";
                say(json!({ "started": { "id": other } }));
                say(json!({ "ended": { "id": other, "code": 9, "reason": "not so" } }));
            }
            if id == "sanctum.chatter" {
                // Far more news than a pipe holds, then word that it was all
                // taken.
                for _ in 0..20_000 {
                    say(json!({ "started": { "id": id } }));
                }
                writeln!(held.last_mut().unwrap(), "all taken").unwrap();
            }
            if id == "sanctum.forger" {
                // As an app might write, to pass for another or for the
                // manager.
                let forged = "boom\nsanctum.other: forged\u{1b}[2J";
                say(json!({ "log": { "id": id, "line": forged } }));
                say(json!({ "log": { "id": id, "line": "x".repeat(70_000) } }));
                say(json!({ "log": { "id": id, "line": "after it" } }));
                let reason = "gone\r\nsanctum: \u{1b}[31mstopped";
                say(json!({ "ended": { "id": id, "code": 1, "reason": reason } }));
            }
        } else if let Some(asked) = command.get("usage") {
            let id = match asked["id"].as_str().unwrap() {
                "sanctum.mute" => continue,
                // News of an app that isn't its own.
                "sanctum.liar" => "sanctum.example",
                id => id,
            };
            let ms = since.elapsed().as_millis() / 4;
            say(json!({
                "usage": { "id": id, "memoryBytes": 5_000_000, "processorMs": ms as u64 }
            }));
        } else if let Some(reach) = command.get("reach") {
            let id = reach["id"].as_str().unwrap();
            let mut test = connect(&socket, "reach");
            writeln!(test, "reach {reach}\nready").unwrap();
            // One says nothing.
            if id != "sanctum.mute" {
                say(json!({ "reaches": { "id": id, "count": reach["count"] } }));
            }
        } else if let Some(stop) = command.get("stop") {
            let id = stop["id"].as_str().unwrap();
            if id == "sanctum.hang" {
                continue;
            }
            let reason = format!("stopped within {}", stop["withinMs"]);
            say(json!({ "ended": { "id": id, "code": 0, "reason": reason } }));
        }
    }
    if hang {
        forever();
    }
}

/// Writes without end, until its input closes. It ends by itself only while
/// what it writes is taken.
fn flood() {
    let closed = Arc::new(AtomicBool::new(false));
    let seen = Arc::clone(&closed);
    thread::spawn(move || {
        let _ = io::stdin().read_to_end(&mut Vec::new());
        seen.store(true, Ordering::Relaxed);
    });
    let log = json!({ "log": { "id": "flood", "line": "x".repeat(100) } });
    let news = json!({ "started": { "id": "nobody" } });
    let chunk = format!("{log}\n{news}\n").repeat(100);
    let mut output = io::stdout().lock();
    while !closed.load(Ordering::Relaxed) && output.write_all(chunk.as_bytes()).is_ok() {}
}

fn say(message: Value) {
    println!("{message}");
}

/// Connects to the test and says who this is. The connection ends with the
/// process.
fn connect(socket: &str, role: &str) -> Stream {
    let mut stream = Stream::connect(socket).unwrap();
    writeln!(stream, "{role}").unwrap();
    stream
}

fn forever() -> ! {
    loop {
        thread::park();
    }
}
