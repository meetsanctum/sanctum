//! The manager with the real box program, whose example lets an app reach
//! devices on this computer.

use std::net::{Ipv4Addr, TcpListener};
use std::time::SystemTime;

use super::*;

const APP: &str = "sanctum.example";

/// `examples/devices-here.rs` of the box, which cargo builds with the box's
/// tests. None where only the manager's are built; CI builds both.
fn devices_here() -> Option<PathBuf> {
    let built = sanctum().parent().unwrap().join("examples");
    let program = built.join(format!("devices-here{}", std::env::consts::EXE_SUFFIX));
    if program.is_file() {
        return Some(program);
    }
    assert!(std::env::var_os("CI").is_none(), "no {}", program.display());
    eprintln!("left out: run `cargo build -p sanctum-box --examples` first");
    None
}

fn now() -> u128 {
    let since = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH);
    since.unwrap().as_millis()
}

#[test]
fn nothing_leaves_an_app_once_the_answer_says_its_permission_is_off() {
    let Some(box_program) = devices_here() else {
        return;
    };
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = Settings {
        box_program,
        is_home: |address| address.is_loopback(),
        ..settings(&folder, &reports, "wait")
    };
    let device = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = device.local_addr().unwrap().port();
    // Writes the time to the device for as long as it can.
    let bundle = format!(
        "const box = sanctumBox;
         const to = box.connect('127.0.0.1', {port});
         box.listen((event) => {{
           if (event.type === 'closed') return box.log('closed');
           box.write(to, box.encodeUtf8(Date.now() + '\\n'));
           box.setTimer(1);
         }});"
    );
    std::fs::write(folder.built().join(APP).join("dist/box.js"), bundle).unwrap();
    let manager = Running::start(&settings);
    let [_core] = reports.all(["core"]);
    let policy = |count: u32, addresses: &[&str]| json!({ "core": "core-1", "count": count, "addresses": addresses, "ports": [port] });
    let lan = json!({ "lan": policy(1, &["127.0.0.1"]) });
    let (status, answer) = manager.start_app(APP, lan);
    assert_eq!(status, 200, "{answer}");
    let (stream, _) = device.accept().unwrap();
    stream.set_read_timeout(Some(SOON)).unwrap();
    let mut lines = BufReader::new(stream);
    for _ in 0..20 {
        assert!(lines.read_line(&mut String::new()).unwrap() > 0);
    }

    let mut off = policy(2, &[]);
    for name in ["manager", "holder"] {
        off[name] = answer["lan"][name].clone();
    }
    let path = format!("/api/apps/{APP}/container/lan");
    let (status, answer) = ask(&manager.data, "PUT", &path, &off.to_string());
    let answered = now();

    assert_eq!(status, 200, "{answer}");
    // What was on its way comes, and then the end or a cut.
    let mut times = Vec::new();
    loop {
        let mut line = String::new();
        match lines.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => times.extend(line.trim().parse::<u128>()),
            Err(error) if error.kind() == std::io::ErrorKind::ConnectionReset => break,
            Err(error) => panic!("the connection is still there: {error}"),
        }
    }
    assert!(times.iter().all(|&at| at <= answered), "{times:?}");
    // The app itself goes on.
    assert_eq!(manager.state(APP), json!({ "state": "running" }));
}

#[test]
fn an_app_that_throws_hangs_or_fills_its_memory_ends_alone_and_to_its_own_account() {
    let Some(box_program) = devices_here() else {
        return;
    };
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = Settings {
        box_program,
        ..settings(&folder, &reports, "wait")
    };
    // All in one program, each once it has loaded.
    let fails = [
        ("sanctum.one", "throw new Error('on purpose');"),
        ("sanctum.two", "for (;;);"),
        (
            "sanctum.full",
            "const held = []; for (;;) held.push(new Uint8Array(1e6).fill(1));",
        ),
    ];
    let bundle =
        |work: &str| format!("sanctumBox.listen(() => {{ {work} }}); sanctumBox.setTimer(1);");
    for (id, work) in fails.into_iter().chain([(APP, "")]) {
        std::fs::write(folder.built().join(id).join("dist/box.js"), bundle(work)).unwrap();
    }
    let manager = Running::start(&settings);
    let [_core] = reports.all(["core"]);

    for id in [APP, "sanctum.one", "sanctum.two", "sanctum.full"] {
        let (status, answer) = manager.start_app(id, json!({}));
        assert_eq!(status, 200, "{id}: {answer}");
    }

    let mut reasons = std::collections::BTreeMap::new();
    while reasons.len() < fails.len() {
        if let AppEvent::Ended { id, reason, .. } = manager.event() {
            reasons.insert(id, reason);
        }
    }
    assert!(reasons["sanctum.one"].contains("on purpose"), "{reasons:?}");
    assert!(
        reasons["sanctum.two"].contains("without a pause"),
        "{reasons:?}"
    );
    assert!(
        reasons["sanctum.full"].contains("64 MB of memory"),
        "{reasons:?}"
    );
    let failed = json!({ "state": "stopped", "exitCode": 1 });
    assert_eq!(manager.state("sanctum.one"), failed);
    assert_eq!(manager.state("sanctum.two"), failed);
    let full = json!({ "state": "stopped", "exitCode": 1, "outOfMemory": true });
    assert_eq!(manager.state("sanctum.full"), full);
    assert_eq!(manager.state(APP), json!({ "state": "running" }));
}
