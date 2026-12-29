//! Rounds over mDNS itself, on one of the computer's own interfaces and a
//! port of the test's own, so that nothing else on the network hears them.

use std::io::Write;
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use mdns_sd::{ServiceDaemon, ServiceEvent};
use socket2::{Domain, Protocol, Socket, Type};

use crate::addresses::{HostNetworks, Subnet};
use crate::announce::Announcement;
use crate::sighting::Sighting;
use crate::worker::Config;
use crate::{HomeNetwork, Options, State, interfaces};

const GROUP: Ipv4Addr = Ipv4Addr::new(224, 0, 0, 251);

struct Local {
    name: String,
    subnet: Subnet,
    port: u16,
}

/// A physical interface with an address, else any but loopback. Says so when
/// there is none, past the capture of a test's output.
fn local() -> Option<Local> {
    static NEXT: AtomicU16 = AtomicU16::new(0);
    let base = 20_000 + u16::try_from(std::process::id() % 20_000).unwrap();
    let port = base + NEXT.fetch_add(1, Ordering::Relaxed);
    let usable = if_addrs::get_if_addrs()
        .unwrap()
        .into_iter()
        .filter(|interface| interface.is_oper_up() && !interface.is_loopback())
        .filter_map(|interface| match interface.addr {
            if_addrs::IfAddr::V4(v4) if !v4.ip.is_link_local() => {
                let physical = interfaces::is_physical(&interface.name, interface.index?);
                let subnet = Subnet {
                    address: v4.ip,
                    netmask: v4.netmask,
                };
                Some((physical, interface.name, subnet))
            }
            _ => None,
        });
    let found = usable.max_by_key(|(physical, _, _)| *physical);
    if found.is_none() {
        let _ = writeln!(
            std::io::stderr(),
            "NOT TESTED: no network interface for a round over mDNS"
        );
    }
    found.map(|(_, name, subnet)| Local { name, subnet, port })
}

#[derive(Default, Clone)]
struct Lines(Arc<Mutex<Vec<String>>>);

impl Lines {
    fn has(&self, part: &str) -> bool {
        self.0
            .lock()
            .unwrap()
            .iter()
            .any(|line| line.contains(part))
    }
}

/// A home network on the one interface, whose own address counts as a
/// device's, as the other end of the test runs on this computer.
fn start(local: &Local, announcement: Option<Announcement>, lines: &Lines) -> HomeNetwork {
    let (name, subnet, lines) = (local.name.clone(), local.subnet, lines.clone());
    let config = Config {
        port: local.port,
        physical: Arc::new(move |interface, _| interface == name),
        networks: Box::new(move || HostNetworks {
            home: vec![subnet],
            ..HostNetworks::default()
        }),
    };
    let options = Options {
        announcement,
        log: Arc::new(move |line| lines.0.lock().unwrap().push(line.to_string())),
    };
    HomeNetwork::start_on(config, options).unwrap()
}

/// Asks until a sighting passes, for as long as `patience`.
fn wait_for(
    network: &HomeNetwork,
    services: &[&str],
    patience: Duration,
    pass: impl Fn(&Sighting) -> bool,
) -> Sighting {
    let until = Instant::now() + patience;
    let mut after = None;
    let mut seen = Vec::new();
    while Instant::now() < until {
        let answer = network.answer_within(Duration::from_millis(500), after.as_deref(), services);
        if let Some(found) = answer.found.iter().find(|found| pass(found)) {
            return found.clone();
        }
        seen.extend(answer.found);
        after = Some(answer.after);
    }
    panic!("not found within {patience:?}; saw {seen:?}");
}

fn text(sighting: &Sighting) -> Vec<(&str, &str)> {
    sighting
        .txt
        .0
        .iter()
        .map(|(key, value)| (key.as_str(), value.as_str()))
        .collect()
}

#[test]
fn announces_follows_reports_renames_and_takes_back() {
    let Some(local) = local() else { return };
    const SERVICE: &str = "_sanctum-test._tcp";
    let services = [SERVICE];
    let announcement = |host_id: &str| Announcement {
        service: SERVICE.to_string(),
        name: "Sanctum test".to_string(),
        host_id: host_id.to_string(),
        home_id: None,
        claimed: false,
        port: 4999,
    };
    let (first_log, second_log) = (Lines::default(), Lines::default());
    let first = start(&local, Some(announcement("test-host-0001")), &first_log);
    let finder = start(&local, None, &Lines::default());
    let patience = Duration::from_secs(20);

    let found = wait_for(&finder, &services, patience, |found| {
        found.name == "Sanctum test"
    });
    assert_eq!(found.host, "Sanctum-test.local");
    assert_eq!(found.port, 4999);
    assert_eq!(found.addresses, [local.subnet.address]);
    assert_eq!(text(&found), [("id", "test-host-0001"), ("claimed", "0")]);
    assert_eq!(first.state(), State::Open);

    first.report(true, Some("test-home-0001"));
    let claimed = [
        ("id", "test-host-0001"),
        ("home", "test-home-0001"),
        ("claimed", "1"),
    ];
    wait_for(&finder, &services, patience, |found| text(found) == claimed);

    // A raw browser, to hear the goodbye, which a sighting outlives.
    let raw = ServiceDaemon::new_with_port(local.port).unwrap();
    let events = raw.browse(&format!("{SERVICE}.local.")).unwrap();
    let hears = |wanted: &dyn Fn(&ServiceEvent) -> bool| {
        let until = Instant::now() + patience;
        while let Ok(event) = events.recv_timeout(until.saturating_duration_since(Instant::now())) {
            if wanted(&event) {
                return true;
            }
        }
        false
    };
    assert!(hears(&|event| matches!(
        event,
        ServiceEvent::ServiceResolved(_)
    )));

    // The name is taken.
    let mut other = announcement("test-host-0002");
    other.port = 4998;
    let second = start(&local, Some(other), &second_log);
    let renamed = wait_for(&finder, &services, patience, |found| found.port == 4998);
    assert_eq!(renamed.name, "Sanctum test (2)");
    assert!(second_log.has("announcing as \"Sanctum test (2)\""));

    second.stop();
    assert!(hears(&|event| matches!(
        event,
        ServiceEvent::ServiceRemoved(_, name) if name.starts_with("Sanctum test (2).")
    )));
    first.stop();
    assert!(hears(&|event| matches!(
        event,
        ServiceEvent::ServiceRemoved(_, name) if name.starts_with("Sanctum test.")
    )));
    let _ = raw.shutdown();
}

/// A socket that hears and speaks mDNS as a device would.
fn device(local: &Local) -> UdpSocket {
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP)).unwrap();
    socket.set_reuse_address(true).unwrap();
    #[cfg(unix)]
    socket.set_reuse_port(true).unwrap();
    let any = SocketAddr::from((Ipv4Addr::UNSPECIFIED, local.port));
    socket.bind(&any.into()).unwrap();
    socket
        .join_multicast_v4(&GROUP, &local.subnet.address)
        .unwrap();
    socket.set_multicast_if_v4(&local.subnet.address).unwrap();
    socket
        .set_read_timeout(Some(Duration::from_millis(100)))
        .unwrap();
    let socket = UdpSocket::from(socket);
    wait_until_heard(&socket, local.port);
    socket
}

// A program run for the first time can be held off the network for a few
// seconds, as on macOS, so the timing starts once a message comes back.
fn wait_until_heard(socket: &UdpSocket, port: u16) {
    let until = Instant::now() + Duration::from_secs(20);
    let mut packet = [0; 9_000];
    while Instant::now() < until {
        let _ = socket.send_to(&[0; 12], SocketAddrV4::new(GROUP, port));
        if socket.recv(&mut packet).is_ok() {
            // Whatever else is on its way of these.
            while socket.recv(&mut packet).is_ok() {}
            return;
        }
    }
    panic!("a message sent to the group didn't come back");
}

/// The questions for `service` heard until `until`, as time since `start`.
fn questions(socket: &UdpSocket, service: &str, start: Instant, until: Duration) -> Vec<Duration> {
    let label = service.split('.').next().unwrap().as_bytes();
    let mut heard = Vec::new();
    let mut packet = [0; 9_000];
    while start.elapsed() < until {
        let Ok(length) = socket.recv(&mut packet) else {
            continue;
        };
        let packet = &packet[..length];
        let is_question = length > 12 && packet[2] & 0x80 == 0;
        if is_question && packet.windows(label.len()).any(|part| part == label) {
            heard.push(start.elapsed());
        }
    }
    heard
}

#[test]
fn asks_at_the_start_and_at_2_and_6_seconds_then_only_listens() {
    let Some(local) = local() else { return };
    let socket = device(&local);
    let finder = start(&local, None, &Lines::default());
    let services = ["_example-ask._tcp"];

    let start = Instant::now();
    finder.answer_within(Duration::ZERO, None, &services);
    let heard = questions(&socket, services[0], start, Duration::from_secs(9));

    let expected = [0.0, 2.0, 6.0];
    assert_eq!(heard.len(), expected.len(), "asked at {heard:?}");
    for (at, expected) in heard.iter().zip(expected) {
        assert!(
            (expected - 0.1..expected + 1.0).contains(&at.as_secs_f64()),
            "asked at {heard:?}"
        );
    }

    // An announcement nobody asked for is still heard.
    let address = local.subnet.address;
    socket
        .send_to(
            &response(services[0], "late", Some(address)),
            SocketAddrV4::new(GROUP, local.port),
        )
        .unwrap();
    wait_for(&finder, &services, Duration::from_secs(3), |found| {
        found.name == "late"
    });
}

fn name(labels: &str) -> Vec<u8> {
    let mut bytes = Vec::new();
    for label in labels.split('.') {
        bytes.push(u8::try_from(label.len()).unwrap());
        bytes.extend_from_slice(label.as_bytes());
    }
    bytes.push(0);
    bytes
}

fn record(owner: &[u8], kind: u16, data: &[u8]) -> Vec<u8> {
    let mut bytes = owner.to_vec();
    bytes.extend_from_slice(&kind.to_be_bytes());
    // Class IN, a TTL of two minutes.
    bytes.extend_from_slice(&[0, 1, 0, 0, 0, 120]);
    bytes.extend_from_slice(&u16::try_from(data.len()).unwrap().to_be_bytes());
    bytes.extend_from_slice(data);
    bytes
}

/// A device's answer: its PTR, SRV and TXT records, and its address if given.
fn response(service: &str, instance: &str, address: Option<Ipv4Addr>) -> Vec<u8> {
    let kind = name(&format!("{service}.local"));
    let mut full = vec![u8::try_from(instance.len()).unwrap()];
    full.extend_from_slice(instance.as_bytes());
    full.extend_from_slice(&kind);
    let host = name("kitchen.local");
    let mut srv = vec![0, 0, 0, 0, 0x1f, 0x90];
    srv.extend_from_slice(&host);
    let mut records = vec![
        record(&kind, 12, &full),
        record(&full, 33, &srv),
        record(&full, 16, b"\x0aid=kitchen"),
    ];
    if let Some(address) = address {
        records.push(record(&host, 1, &address.octets()));
    }
    let mut bytes = vec![0, 0, 0x84, 0, 0, 0];
    bytes.extend_from_slice(&u16::try_from(records.len()).unwrap().to_be_bytes());
    bytes.extend_from_slice(&[0, 0, 0, 0]);
    bytes.extend(records.concat());
    bytes
}

#[test]
fn finds_a_device_through_hostile_answers() {
    let Some(local) = local() else { return };
    const SERVICE: &str = "_example-find._tcp";
    let socket = device(&local);
    let finder = start(&local, None, &Lines::default());
    finder.answer_within(Duration::ZERO, None, &[SERVICE]);
    // Once it has asked.
    std::thread::sleep(Duration::from_millis(200));
    let group = SocketAddrV4::new(GROUP, local.port);
    let send = |bytes: &[u8]| {
        socket.send_to(bytes, group).unwrap();
    };
    let address = local.subnet.address;

    // Cut short, nonsense, a name that points at itself, counts far beyond
    // what follows, and a datagram as big as mDNS allows.
    let good = response(SERVICE, "kitchen", Some(address));
    send(&good[..good.len() / 2]);
    send(&[0xff; 64]);
    send(&[0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0xc0, 12, 0, 12]);
    send(&[0, 0, 0x84, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
    send(&[0x84; 8_900]);
    for each in 0..2_000 {
        send(&response(SERVICE, &format!("made-up-{each}"), None));
    }
    // An answer without its address, then one that has it.
    send(&response(SERVICE, "odd\tname\u{1}", None));
    std::thread::sleep(Duration::from_millis(300));
    let odd = response(SERVICE, "odd\tname\u{1}", Some(address));
    let patience = Duration::from_secs(20);
    let until = Instant::now() + patience;
    let found = loop {
        send(&odd);
        send(&good);
        let answer = finder.answer_within(Duration::ZERO, None, &[SERVICE]);
        let found = ["kitchen", "odd\tname\u{1}"].map(|name| {
            answer
                .found
                .iter()
                .find(|found| found.name == name)
                .cloned()
        });
        if let [Some(kitchen), Some(odd)] = found {
            break [kitchen, odd];
        }
        assert!(Instant::now() < until, "found {:?}", answer.found.len());
        std::thread::sleep(Duration::from_millis(500));
    };

    assert_eq!(found[0].host, "kitchen.local");
    assert_eq!(found[0].port, 8080);
    assert_eq!(found[0].addresses, [address]);
    assert_eq!(text(&found[0]), [("id", "kitchen")]);
    assert_eq!(finder.state(), State::Open);
}

#[test]
fn carries_on_when_a_network_appears_and_goes() {
    let Some(local) = local() else { return };
    const SERVICE: &str = "_sanctum-test._tcp";
    let up = Arc::new(AtomicBool::new(false));
    let start = |announcement| {
        let (name, subnet, up) = (local.name.clone(), local.subnet, up.clone());
        let there = up.clone();
        let config = Config {
            port: local.port,
            physical: Arc::new(move |interface, _| {
                there.load(Ordering::Relaxed) && interface == name
            }),
            networks: Box::new(move || HostNetworks {
                home: up
                    .load(Ordering::Relaxed)
                    .then_some(subnet)
                    .into_iter()
                    .collect(),
                ..HostNetworks::default()
            }),
        };
        let options = Options {
            announcement,
            log: Arc::new(|_| {}),
        };
        HomeNetwork::start_on(config, options).unwrap()
    };
    let host = start(Some(Announcement {
        service: SERVICE.to_string(),
        name: "Sanctum test later".to_string(),
        host_id: "test-host-0003".to_string(),
        home_id: None,
        claimed: false,
        port: 4997,
    }));
    let finder = start(None);
    let first = finder.answer_within(Duration::ZERO, None, &[SERVICE]);
    assert!(first.found.is_empty());
    std::thread::sleep(Duration::from_secs(1));
    assert_eq!(host.state(), State::NoNetwork);

    up.store(true, Ordering::Relaxed);
    wait_for(&finder, &[SERVICE], Duration::from_secs(20), |found| {
        found.port == 4997
    });
    assert_eq!(host.state(), State::Open);
}

#[test]
fn answers_a_waiting_question_when_it_stops() {
    let Some(local) = local() else { return };
    let finder = start(&local, None, &Lines::default());
    let services = ["_example-stop._tcp"];
    let first = finder.answer_within(Duration::ZERO, None, &services);

    let started = Instant::now();
    std::thread::scope(|scope| {
        let waiting = scope.spawn(|| finder.changed_since(Some(&first.after), &services));
        std::thread::sleep(Duration::from_millis(300));
        finder.stop();
        assert!(waiting.join().unwrap().found.is_empty());
    });
    assert!(started.elapsed() < Duration::from_secs(5));
}
