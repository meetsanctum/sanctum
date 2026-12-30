//! What the manager answers the core that depends on what runs and on what is
//! kept: the certificate, what apps use, their data and what it did itself.

use sanctum_manager::{Entry, Outcome};
use serde_json::json;

use super::*;

const APP: &str = "sanctum.example";

/// A manager whose core and groups run.
fn running(folder: &Folder, reports: &Reports) -> Running {
    let manager = Running::start(&settings(folder, reports, "wait"));
    reports.all(["core", "group", "group"]);
    manager
}

/// Starts an app in a group and waits until it says so.
fn start(manager: &Running, reports: &Reports, priority: Priority, id: &str) {
    manager.handle.start_app(priority, app(id, reports));
    assert_eq!(manager.event(), started(id));
}

#[test]
fn a_core_that_serves_https_gets_its_certificate_and_the_same_ca_after_a_restart() {
    const KEY: &str = "-----BEGIN PUBLIC KEY-----\n\
        MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEaxfR8uEsQkf4vOblY6RA8ncDfYEt\n\
        6zOg9KE5RdiYwpZP40Li/hp/m47n60p8D54WK84zV2sxXs7LtkBoN79R9Q==\n\
        -----END PUBLIC KEY-----\n";
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = Settings {
        plain_http: false,
        this_computer_only: true,
        ..settings(&folder, &reports, "wait")
    };
    let sign = |key: &str| {
        let body = json!({ "publicKey": key }).to_string();
        ask(&folder.data(), "POST", "/api/certificate", &body)
    };
    let mut authority = Vec::new();
    for _ in 0..2 {
        let manager = Running::start(&settings);
        let [core, ..] = reports.all(["core", "group", "group"]);
        assert_eq!(core.line("env CORE_PLAIN_HTTP="), None);

        let (status, issued) = sign(KEY);

        assert_eq!(status, 200, "{issued}");
        let is_certificate = |name: &str| {
            let text = issued[name].as_str().unwrap();
            text.starts_with("-----BEGIN CERTIFICATE-----\n") && text.ends_with("-----\n")
        };
        assert!(is_certificate("certificate") && is_certificate("ca"));
        assert!(!issued.to_string().contains("PRIVATE"));
        let (status, ca) = ask(&folder.data(), "GET", "/api/certificate/ca", "");
        assert_eq!((status, &ca["certificate"]), (200, &issued["ca"]));
        authority.push(ca);
        assert_eq!(sign("not a key").0, 400);
        assert_eq!(ask(&folder.data(), "POST", "/api/certificate", "{}").0, 400);
        manager.stop();
    }
    assert_eq!(authority[0], authority[1]);
}

#[test]
fn a_manager_with_a_damaged_ca_does_not_start() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = settings(&folder, &reports, "wait");
    let file = folder.data().join("host-ca.json");
    std::fs::write(&file, "{\"certificate\":\"").unwrap();

    let error = Manager::new(&settings).err().expect("it started");

    assert!(error.to_string().contains("host-ca.json is damaged"));
    let left = std::fs::read_to_string(file).unwrap();
    assert_eq!(left, "{\"certificate\":\"");
}

#[test]
fn what_an_app_uses_is_its_programs_word_and_null_while_it_does_not_run() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = running(&folder, &reports);
    let usage = |id: &str| {
        let (status, usage) = ask(&folder.data(), "GET", &format!("/api/apps/{id}/usage"), "");
        assert_eq!(status, 200, "{usage}");
        usage
    };
    let data = folder.data().join("apps").join(APP);
    std::fs::create_dir_all(&data).unwrap();
    std::fs::write(data.join("app.db"), "12345").unwrap();
    let asleep = usage(APP);
    start(&manager, &reports, Priority::Background, APP);

    let awake = usage(APP);

    assert_eq!(
        asleep,
        json!({ "memoryBytes": null, "processor": null, "dataBytes": 5 })
    );
    assert_eq!(awake["memoryBytes"], 5_000_000);
    assert_eq!(awake["dataBytes"], 5);
    // The stand-in says it used a quarter of the time that passed.
    let processor = awake["processor"].as_f64().unwrap();
    assert!((10.0..40.0).contains(&processor), "{processor}");
}

#[test]
fn a_program_that_does_not_answer_holds_the_question_up_for_moments() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = running(&folder, &reports);
    // One says nothing, one speaks for another.
    for (id, priority) in [
        ("sanctum.mute", Priority::High),
        ("sanctum.liar", Priority::High),
        (APP, Priority::Background),
    ] {
        start(&manager, &reports, priority, id);
    }

    for id in ["sanctum.mute", "sanctum.liar"] {
        let asked = Instant::now();
        let (status, usage) = ask(&folder.data(), "GET", &format!("/api/apps/{id}/usage"), "");

        assert!(asked.elapsed() < Duration::from_secs(3));
        assert_eq!(status, 200);
        let nothing = json!({ "memoryBytes": null, "processor": null, "dataBytes": null });
        assert_eq!(usage, nothing, "{id}");
    }
    manager.stop();
    let log = std::fs::read_to_string(folder.data().join("logs/apps.log")).unwrap();
    assert!(
        log.contains(&format!("left out news of {APP}, which isn't in this")),
        "{log}"
    );
}

#[test]
fn an_apps_data_is_deleted_once_it_has_stopped_and_again_without_complaint() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = running(&folder, &reports);
    let data = folder.data().join("apps").join(APP);
    std::fs::create_dir_all(&data).unwrap();
    std::fs::write(data.join("app.db"), "data").unwrap();
    let delete = |id: &str| {
        let path = format!("/api/apps/{id}/data");
        ask(&folder.data(), "DELETE", &path, "").0
    };
    assert_eq!(
        ask(&folder.data(), "GET", "/api/capabilities", "").1["deletesData"],
        true
    );
    start(&manager, &reports, Priority::High, APP);

    assert_eq!(delete(APP), 409);
    // Another way to write it is no other app's.
    assert_eq!(delete("Sanctum.Example"), 400);
    assert!(data.join("app.db").exists());
    manager.handle.stop_app(APP, SOON);
    assert!(matches!(manager.event(), AppEvent::Ended { .. }));

    assert_eq!(delete(APP), 204);
    assert!(!data.exists());
    assert_eq!(delete(APP), 204);
    // It can be added and run again.
    start(&manager, &reports, Priority::High, APP);
}

#[test]
fn no_request_deletes_anything_outside_the_apps_folder() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let _manager = running(&folder, &reports);
    let kept = ["core/data", "core/kept", "apps/sanctum.other"].map(|name| {
        let path = folder.data().join(name);
        std::fs::create_dir_all(&path).unwrap();
        path
    });

    for id in [
        "..",
        "../core",
        "sanctum.example/../../core",
        "sanctum.example/..",
        "..%2fcore",
        "%2e%2e%2Fcore",
        "..\\core",
        "",
        ".",
        "SANCTUM.OTHER",
        "sanctum.other.",
        "sanctum.other%20",
        "nul.other",
        "sanctum.other:data",
    ] {
        let (status, _) = ask(
            &folder.data(),
            "DELETE",
            &format!("/api/apps/{id}/data"),
            "",
        );
        assert!((400..=503).contains(&status), "{id}: {status}");
    }

    for path in kept {
        assert!(path.exists(), "{} is gone", path.display());
    }
}

#[test]
fn the_core_hears_what_the_manager_did_after_an_entry() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = running(&folder, &reports);
    let did = |action: &str| Entry {
        action: action.into(),
        outcome: Outcome::Ok,
        reason: None,
        detail: None,
    };
    manager.handle.record(did("service.start"));
    manager.handle.record(did("service.stop"));

    let (status, all) = ask(&folder.data(), "GET", "/api/audit", "");
    let (_, new) = ask(&folder.data(), "GET", "/api/audit?after=1", "");

    assert_eq!(status, 200);
    assert_eq!(all["entries"].as_array().unwrap().len(), 2);
    assert_eq!(new["audit"], all["audit"]);
    assert_eq!(new["entries"], json!([all["entries"][1]]));
    for query in ["after=-1", "after=x", "after=1.5"] {
        assert_eq!(
            ask(&folder.data(), "GET", &format!("/api/audit?{query}"), "").0,
            400
        );
    }
}

#[test]
fn a_reset_home_gets_a_new_ca_and_a_home_that_was_never_claimed_keeps_its_own() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let _manager = running(&folder, &reports);
    let after = |claimed: bool| {
        let body = json!({ "claimed": claimed, "homeId": "test-home-0001" }).to_string();
        assert_eq!(ask(&folder.data(), "PUT", "/api/claimed", &body).0, 204);
        ask(&folder.data(), "GET", "/api/certificate/ca", "").1
    };

    let first = after(false);
    assert_eq!(after(true), first);
    assert_eq!(after(true), first);
    let second = after(false);
    assert_ne!(second, first);
    assert_eq!(after(false), second);
}
