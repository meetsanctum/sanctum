//! The manager and the home's network, on a port of the test's own, which no
//! device listens on, and announcing as a test.

use std::io::Write;
use std::net::{Ipv4Addr, UdpSocket};
use std::sync::Arc;

use mdns_sd::{ServiceDaemon, ServiceInfo};
use sanctum_home_network::{HomeNetwork, Options};
use sanctum_manager::Network;
use serde_json::{Value, json};

use super::*;

const TEST_SERVICE: &str = "_sanctum-test._tcp";
const QUESTION: &str = "/api/discovery?services=_sanctum-test._tcp";

fn free_port() -> u16 {
    let socket = UdpSocket::bind("0.0.0.0:0").unwrap();
    socket.local_addr().unwrap().port()
}

fn on_the_network(folder: &Folder, reports: &Reports, port: u16) -> Settings {
    Settings {
        network: Some(Network {
            announce: Some(TEST_SERVICE.into()),
            port,
        }),
        ..settings(folder, reports, "wait")
    }
}

/// The status and body of the manager's answer.
fn ask(data: &Path, method: &str, path: &str, body: &str) -> (u16, Value) {
    let mut socket = Stream::connect(data.join("manager.sock")).unwrap();
    socket.set_timeout(Some(SOON)).unwrap();
    let length = body.len();
    let request = format!("{method} {path} HTTP/1.1\r\nContent-Length: {length}\r\n\r\n{body}");
    socket.write_all(request.as_bytes()).unwrap();
    let mut answer = String::new();
    socket.read_to_string(&mut answer).unwrap();
    let (head, body) = answer.split_once("\r\n\r\n").unwrap();
    let body = serde_json::from_str(body).unwrap_or(Value::Null);
    (head[9..12].parse().unwrap(), body)
}

/// The first answer that comes from the network itself.
fn found(data: &Path) -> Value {
    let deadline = Instant::now() + SOON;
    loop {
        let (status, answer) = ask(data, "GET", QUESTION, "");
        assert_eq!(status, 200, "{answer}");
        if answer["after"] != "not-yet" {
            return answer;
        }
        assert!(Instant::now() < deadline, "the network never came");
        thread::sleep(Duration::from_millis(50));
    }
}

/// A made-up device on a physical subnet, with none of the host's addresses.
fn device_address() -> Option<Ipv4Addr> {
    let interfaces = if_addrs::get_if_addrs().unwrap();
    let physical = |interface: &if_addrs::Interface| {
        sanctum_platform::network::is_physical(&interface.name, interface.index.unwrap_or(0))
    };
    for interface in &interfaces {
        let if_addrs::IfAddr::V4(v4) = &interface.addr else {
            continue;
        };
        if !interface.is_oper_up()
            || interface.is_loopback()
            || v4.ip.is_link_local()
            || !physical(interface)
        {
            continue;
        }
        let mask = u32::from(v4.netmask);
        let subnet = u32::from(v4.ip) & mask;
        for host in 1..=254u32 {
            if host & mask != 0 || host == !mask {
                continue;
            }
            let address = Ipv4Addr::from(subnet | host);
            let excluded = interfaces.iter().any(|interface| {
                let if_addrs::IfAddr::V4(v4) = &interface.addr else {
                    return false;
                };
                address == v4.ip
                    || (!interface.is_loopback() && !physical(interface) && {
                        let mask = u32::from(v4.netmask);
                        u32::from(address) & mask == u32::from(v4.ip) & mask
                    })
            });
            if !excluded {
                return Some(address);
            }
        }
    }
    assert!(std::env::var_os("CI").is_none(), "no physical IPv4 subnet");
    eprintln!("NOT TESTED: no physical IPv4 subnet for a discovery round");
    None
}

/// Takes the test service off the network even when an assertion fails.
struct Device(ServiceDaemon);

impl Drop for Device {
    fn drop(&mut self) {
        let _ = self.0.shutdown();
    }
}

#[test]
fn an_announced_device_reaches_the_core_through_the_manager() {
    let Some(address) = device_address() else {
        return;
    };
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let port = free_port();
    let mut settings = on_the_network(&folder, &reports, port);
    settings.network.as_mut().unwrap().announce = None;
    let manager = Running::start(&settings);
    let _running = reports.all(["core", "group", "group"]);
    let data = folder.data();
    found(&data);
    let device = Device(ServiceDaemon::new_with_port(port).unwrap());
    let info = ServiceInfo::new(
        &format!("{TEST_SERVICE}.local."),
        "Sanctum test device",
        "test-device.local.",
        address.to_string().as_str(),
        4997,
        &[("id", "test-device-0001")][..],
    )
    .unwrap();
    device.0.register(info).unwrap();

    let deadline = Instant::now() + Duration::from_secs(60);
    let sighting = loop {
        let (status, answer) = ask(&data, "GET", QUESTION, "");
        assert_eq!(status, 200, "{answer}");
        if let Some(sighting) = answer["found"]
            .as_array()
            .unwrap()
            .iter()
            .find(|sighting| sighting["name"] == "Sanctum test device")
        {
            break sighting.clone();
        }
        assert!(Instant::now() < deadline, "no device sighting: {answer}");
        thread::sleep(Duration::from_millis(100));
    };

    assert_eq!(
        sighting,
        json!({
            "service": TEST_SERVICE,
            "name": "Sanctum test device",
            "host": "test-device.local",
            "addresses": [address.to_string()],
            "port": 4997,
            "txt": { "id": "test-device-0001" },
        })
    );
    manager.stop();
}

#[test]
fn the_core_asks_what_is_found_and_its_report_is_kept_over_a_restart() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let settings = on_the_network(&folder, &reports, free_port());
    let manager = Running::start(&settings);
    let _running = reports.all(["core", "group", "group"]);
    let data = folder.data();

    let (status, capabilities) = ask(&data, "GET", "/api/capabilities", "");
    assert_eq!(
        (status, &capabilities["discovery"]),
        (200, &Value::Bool(true))
    );
    let answer = found(&data);
    assert_eq!(answer["full"], true, "{answer}");
    assert!(answer["found"].is_array() && answer["lost"].is_array());
    let report = json!({ "claimed": true, "homeId": "test-home-0001" }).to_string();
    assert_eq!(ask(&data, "PUT", "/api/claimed", &report).0, 204);
    assert_eq!(ask(&data, "PUT", "/api/claimed", "{}").0, 400);
    manager.stop();

    let kept = std::fs::read(data.join("manager.json")).unwrap();
    let kept: Value = serde_json::from_slice(&kept).unwrap();
    assert_eq!(kept["claimed"], true);
    assert_eq!(kept["homeId"], "test-home-0001");
    let again = Running::start(&settings);
    let _running = reports.all(["core", "group", "group"]);
    let (_, host) = ask(&data, "GET", "/api/host", "");
    assert_eq!(host["id"], kept["hostId"]);
    again.stop();
}

#[test]
fn it_starts_without_the_port_and_takes_it_once_free() {
    // Without the options that let others share it.
    let held = UdpSocket::bind("[::]:0").unwrap();
    let port = held.local_addr().unwrap().port();
    // Where the system keeps the two families apart.
    let also = UdpSocket::bind(("0.0.0.0", port));
    let options = Options {
        announcement: None,
        log: Arc::new(|_| {}),
    };
    if HomeNetwork::start_at(port, options).is_ok() {
        // This system shares a port that is held all the same.
        return;
    }
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = Running::start(&on_the_network(&folder, &reports, port));
    let _running = reports.all(["core", "group", "group"]);
    let data = folder.data();

    let (status, answer) = ask(&data, "GET", QUESTION, "");
    assert_eq!(status, 200);
    assert_eq!(
        answer,
        json!({ "after": "not-yet", "full": true, "found": [], "lost": [] })
    );

    drop((held, also));
    assert_eq!(found(&data)["full"], true);
    manager.stop();
}

#[test]
fn a_question_that_waits_is_answered_by_the_stop_which_it_does_not_slow() {
    let folder = Folder::new();
    let reports = Reports::new(&folder);
    let manager = Running::start(&on_the_network(&folder, &reports, free_port()));
    let _running = reports.all(["core", "group", "group"]);
    let data = folder.data();
    let after = found(&data)["after"].as_str().unwrap().to_owned();
    let waiting = {
        let data = data.clone();
        thread::spawn(move || ask(&data, "GET", &format!("{QUESTION}&after={after}"), ""))
    };
    thread::sleep(Duration::from_millis(500));
    assert!(!waiting.is_finished(), "it did not wait");

    let asked = Instant::now();
    manager.stop();

    let took = asked.elapsed();
    assert!(took < Duration::from_secs(5), "{took:?}");
    assert_eq!(waiting.join().unwrap().0, 200);
}

#[test]
fn the_network_options_are_checked() {
    for (options, why) in [
        (&["--announce-as", "sanctum"][..], "needs a service type"),
        (
            &["--announce-as", TEST_SERVICE, "--no-discovery"][..],
            "rule each other out",
        ),
    ] {
        let output = Command::new(sanctum())
            .args(["run", "--plain-http", "--node", "n", "--core", "c"])
            .args(options)
            .output()
            .unwrap();

        assert_eq!(output.status.code(), Some(2));
        let said = String::from_utf8_lossy(&output.stderr);
        assert!(said.contains(why), "{said}");
    }
}
