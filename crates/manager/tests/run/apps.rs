//! What the manager answers the core about the apps it runs: which go on, what
//! they may reach, how they ended, and which it refuses to start.

use super::*;

const APP: &str = "sanctum.example";
const DEVICE: &str = "192.168.1.40";

/// A manager whose core and groups run.
fn running(folder: &Folder, reports: &Reports) -> Running {
    let manager = Running::start(&settings(folder, reports, "wait"));
    reports.all(["core", "group", "group"]);
    manager
}

/// A policy of this run of the core.
fn policy(count: u32, addresses: &[&str]) -> Value {
    json!({ "core": "core-1", "count": count, "addresses": addresses, "ports": [80] })
}

impl Running {
    /// Starts an app and takes in that it did, and what it was told.
    fn begin(&self, reports: &Reports, id: &str, more: Value) -> (Value, Value) {
        let (status, answer) = self.start_app(id, more);
        assert_eq!(status, 200, "{answer}");
        assert_eq!(self.event(), started(id));
        let [app] = reports.all([id]);
        let told = serde_json::from_str(app.line("start ").unwrap()).unwrap();
        (answer, told)
    }

    /// Changes what the app may reach, in the run that `lan` names.
    fn reach(&self, id: &str, lan: &Value, change: Value) -> (u16, Value) {
        let mut body = change;
        for name in ["manager", "holder"] {
            if body.get(name).is_none() {
                body[name] = lan[name].clone();
            }
        }
        let path = format!("/api/apps/{id}/container/lan");
        ask(&self.data, "PUT", &path, &body.to_string())
    }

    fn remove(&self, id: &str) -> u16 {
        let path = format!("/api/apps/{id}/container");
        ask(&self.data, "DELETE", &path, "").0
    }
}

/// What a stand-in was told an app may reach from now on.
fn told(reports: &Reports) -> Value {
    let [change] = reports.all(["reach"]);
    serde_json::from_str(change.line("reach ").unwrap()).unwrap()
}

#[test]
fn a_core_that_starts_again_keeps_the_apps_that_run_as_it_would_start_them() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = running(&folder, &reports);
    manager.begin(&reports, APP, json!({ "keep": true }));

    let kept = manager.start_app(APP, json!({ "keep": true }));

    assert_eq!(kept, (200, json!({ "kept": true })));
    // One with another limit isn't that one, and without the word none is.
    for more in [json!({ "keep": true, "memoryMb": 65 }), json!({})] {
        let answer = manager.start_app(APP, more);
        assert_eq!(answer, anew());
        assert_eq!(manager.event(), stopped(APP));
        assert_eq!(manager.event(), started(APP));
        let [_again] = reports.all([APP]);
    }
}

#[test]
fn the_core_chooses_an_apps_group_and_can_move_it_between_groups() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = running(&folder, &reports);
    manager.begin(&reports, APP, json!({ "priority": "high" }));
    manager.begin(&reports, "sanctum.one", json!({ "priority": "background" }));

    // Moving the same app stops its old run first, even when keep is requested.
    assert_eq!(
        manager.start_app(APP, json!({ "priority": "background", "keep": true })),
        anew()
    );
    assert_eq!(manager.event(), stopped(APP));
    assert_eq!(manager.event(), started(APP));
    reports.all([APP]);
    assert_eq!(manager.state(APP), json!({ "state": "running" }));

    // Ending the high-priority program leaves both background apps running.
    manager.begin(&reports, "sanctum.hang", json!({ "priority": "high" }));
    assert_eq!(manager.stop_app("sanctum.hang"), 204);
    for id in [APP, "sanctum.one"] {
        assert_eq!(manager.state(id), json!({ "state": "running" }));
    }
}

#[test]
fn an_app_reaches_what_the_newest_policy_of_its_run_says() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = running(&folder, &reports);
    let first = policy(4, &[DEVICE, "8.8.8.8", "127.0.0.1"]);

    let (answer, start) = manager.begin(&reports, APP, json!({ "lan": first }));

    let lan = &answer["lan"];
    assert_eq!((&lan["core"], &lan["count"]), (&json!("core-1"), &json!(4)));
    // Only a home's addresses went on.
    assert_eq!(start["reach"]["addresses"], json!([DEVICE]));
    assert_eq!(start["reach"]["ports"], json!([80]));

    let (status, changed) = manager.reach(APP, lan, policy(5, &[]));
    assert_eq!(status, 200, "{changed}");
    assert_eq!(changed["count"], 5);
    assert_eq!(changed["holder"], lan["holder"]);
    let narrower = told(&reports);
    assert_eq!(narrower["addresses"], json!([]));
    assert!(narrower["count"].as_u64() > start["reach"]["count"].as_u64());

    let mut other_core = policy(9, &[DEVICE]);
    other_core["core"] = json!("core-2");
    let with = |name: &str, value: &str| {
        let mut policy = policy(9, &[DEVICE]);
        policy[name] = json!(value);
        policy
    };
    for stale in [
        policy(5, &[DEVICE]),
        policy(4, &[DEVICE]),
        other_core,
        with("manager", "another"),
        with("holder", "run-999"),
        with("holder", "another"),
    ] {
        assert_eq!(manager.reach(APP, lan, stale.clone()).0, 409, "{stale}");
    }
    assert_eq!(manager.reach(APP, lan, with("ports", "80")).0, 400);

    // A core that started again brings its own policy, for the same run.
    let mut again = policy(1, &[DEVICE]);
    again["core"] = json!("core-2");
    let (_, kept) = manager.start_app(APP, json!({ "keep": true, "lan": again }));
    assert_eq!(kept["kept"], true);
    assert_eq!(kept["lan"]["holder"], lan["holder"]);
    assert_eq!(told(&reports)["addresses"], json!([DEVICE]));
    // And one that names none takes away what there was.
    assert_eq!(manager.start_app(APP, json!({ "keep": true })).0, 200);
    assert_eq!(told(&reports)["addresses"], json!([]));

    // Another run of the app is another holder.
    assert_eq!(manager.stop_app(APP), 204);
    assert_eq!(manager.event(), stopped(APP));
    assert_eq!(manager.reach(APP, lan, policy(10, &[DEVICE])).0, 409);
    let (next, _) = manager.begin(&reports, APP, json!({ "lan": policy(11, &[]) }));
    assert_ne!(next["lan"]["holder"], lan["holder"]);
    assert_eq!(next["lan"]["manager"], lan["manager"]);
    assert_eq!(manager.reach(APP, lan, policy(12, &[DEVICE])).0, 409);
}

#[test]
fn a_reach_nobody_confirms_is_not_said_to_hold() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = running(&folder, &reports);
    let id = "sanctum.mute";
    let lan = json!({ "lan": policy(1, &[DEVICE]) });
    let (answer, _) = manager.begin(&reports, id, lan);

    let (status, _) = manager.reach(id, &answer["lan"], policy(2, &[]));

    assert_eq!(status, 503);
    assert_eq!(manager.state(id), json!({ "state": "running" }));
}

#[test]
fn how_an_app_ended_is_kept_until_it_is_removed() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = running(&folder, &reports);
    let id = "sanctum.full";
    manager.begin(&reports, id, json!({}));
    assert!(matches!(manager.event(), AppEvent::Ended { .. }));

    let full = json!({ "state": "stopped", "exitCode": 1, "outOfMemory": true });
    assert_eq!(manager.state(id), full);

    assert_eq!(manager.remove(id), 204);
    assert_eq!(manager.state(id), json!({ "state": "none" }));
    assert_eq!(manager.remove(id), 204);
    // One that runs stops first.
    manager.begin(&reports, APP, json!({}));
    assert_eq!(manager.remove(APP), 204);
    assert_eq!(manager.event(), stopped(APP));
    assert_eq!(manager.state(APP), json!({ "state": "none" }));
}

#[test]
fn a_start_that_cannot_go_is_refused_for_good() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = running(&folder, &reports);
    let data = folder.data().join("apps").join(APP);
    std::fs::create_dir_all(&data).unwrap();
    // Takes no room on the disk.
    let file = std::fs::File::create(data.join("app.db")).unwrap();
    file.set_len(200 * 1024 * 1024).unwrap();

    for (more, status) in [
        (json!({ "folder": "1.0.0+0000000000000000" }), 404),
        (json!({ "folder": "../sanctum.one" }), 404),
        (json!({ "folder": null }), 400),
        (json!({ "memoryMb": 0 }), 400),
        (json!({ "priority": "urgent" }), 400),
        (json!({ "memoryMb": 1025 }), 400),
        (json!({ "dataMb": 16 }), 400),
        (json!({ "lan": policy(0, &[]) }), 400),
        // More than twice as much and what its log may hold.
        (json!({ "dataMb": 64 }), 409),
    ] {
        let (answered, body) = manager.start_app(APP, more.clone());
        assert_eq!(answered, status, "{more}: {body}");
        assert!(body["error"].is_string());
        assert_eq!(manager.state(APP), json!({ "state": "none" }), "{more}");
    }
    assert_eq!(manager.start_app(APP, json!({ "dataMb": 128 })), anew());
}

#[test]
fn an_app_started_twice_at_once_runs_once() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = running(&folder, &reports);

    let data = &manager.data;
    thread::scope(|scope| {
        let starts = [(); 2].map(|()| scope.spawn(|| start_app(data, APP, json!({}))));
        for start in starts {
            assert_eq!(start.join().unwrap(), anew());
        }
    });

    // The second waited for the first, and took its place.
    for event in [started(APP), stopped(APP), started(APP)] {
        assert_eq!(manager.event(), event);
    }
    let [first, second] = reports.all([APP, APP]);
    assert_eq!(first.line("start "), second.line("start "));
    assert_eq!(manager.state(APP), json!({ "state": "running" }));
}

#[test]
fn an_app_its_program_does_not_end_goes_with_the_program() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = running(&folder, &reports);
    for id in ["sanctum.hang", "sanctum.other", APP] {
        manager.begin(&reports, id, json!({}));
    }

    assert_eq!(manager.stop_app("sanctum.hang"), 204);

    let spared = json!({ "state": "stopped", "blameless": true });
    assert_eq!(manager.state("sanctum.other"), spared);
    // The other program's went on, and this one is back.
    assert_eq!(manager.state(APP), json!({ "state": "running" }));
    let [_group] = reports.all(["group"]);
    assert_eq!(manager.start_app("sanctum.other", json!({})), anew());
}

#[test]
fn a_new_build_is_another_folder_after_a_restart_and_the_old_one_is_gone() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = settings(&folder, &reports, "wait");
    let staged = || {
        let manager = Running::start(&settings);
        reports.all(["core", "group", "group"]);
        let (_, staged) = ask(&folder.data(), "GET", "/api/apps/staged", "");
        manager.stop();
        staged["apps"].clone()
    };
    let before = staged();
    assert_eq!(
        before.as_object().unwrap().len(),
        APPS.len() + DRIVERS.len()
    );
    build(&folder, APP, "1.1.0", &[]);

    let after = staged();

    assert_eq!(after[APP]["version"], "1.1.0");
    let kept = std::fs::read_dir(folder.data().join("packages").join(APP)).unwrap();
    let kept: Vec<_> = kept.map(|entry| entry.unwrap().file_name()).collect();
    assert_eq!(kept, [after[APP]["folder"].as_str().unwrap()]);
    assert_eq!(after["sanctum.one"], before["sanctum.one"]);
}
