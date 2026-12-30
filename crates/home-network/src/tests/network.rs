//! Rounds over mDNS itself.

use std::cell::Cell;
use std::net::{Ipv4Addr, SocketAddrV4};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use mdns_sd::{ServiceDaemon, ServiceEvent};

use super::wire::{
    GROUP, Lines, Local, device, hears, is_answer, listener, local, name, packet_that, questions,
    record, response, says, start, text, wait_for,
};
use crate::addresses::{HostNetworks, Subnet};
use crate::announce::Announcement;
use crate::worker::Config;
use crate::{HomeNetwork, Options, State};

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
    assert_eq!(found.host, "sanctum-testhost.local");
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

    // A report changes the announcement under the name it has now, and leaves
    // no other behind.
    second.report(true, Some("test-home-0002"));
    let mut updated = false;
    let until = Instant::now() + Duration::from_secs(4);
    while let Ok(event) = events.recv_timeout(until.saturating_duration_since(Instant::now())) {
        match event {
            ServiceEvent::ServiceResolved(service) if service.port == 4998 => {
                assert!(
                    service.fullname.starts_with("Sanctum test (2)."),
                    "{}",
                    service.fullname
                );
                updated |= service.get_property_val_str("claimed") == Some("1");
            }
            ServiceEvent::ServiceRemoved(_, name) => panic!("took back {name}"),
            _ => {}
        }
    }
    assert!(updated);
    let now = finder.answer_within(Duration::ZERO, None, &services);
    let mut names: Vec<_> = now.found.iter().map(|found| &found.name[..]).collect();
    names.sort_unstable();
    assert_eq!(names, ["Sanctum test", "Sanctum test (2)"]);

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

#[test]
fn takes_back_an_announcement_it_has_only_just_changed() {
    let Some(local) = local() else { return };
    const SERVICE: &str = "_sanctum-test._tcp";
    let host = start(
        &local,
        Some(Announcement {
            service: SERVICE.to_string(),
            name: "Sanctum test brief".to_string(),
            host_id: "test-host-0004".to_string(),
            home_id: None,
            claimed: false,
            port: 4996,
        }),
        &Lines::default(),
    );
    let (raw, events) = listener(&local, SERVICE);

    host.report(true, None);
    std::thread::sleep(Duration::from_millis(100));
    host.stop();
    assert!(hears(&events, |event| matches!(
        event,
        ServiceEvent::ServiceRemoved(_, name) if name.starts_with("Sanctum test brief.")
    )));
    let _ = raw.shutdown();
}

// The computer's own packets can reach the library seconds late, as they have
// on a busy Mac.
#[test]
fn keeps_its_name_when_its_own_last_announcement_arrives_late() {
    let Some(local) = local() else { return };
    const SERVICE: &str = "_sanctum-test._tcp";
    const NAME: &str = "Sanctum test late";
    let socket = device(&local);
    let lines = Lines::default();
    let host = start(
        &local,
        Some(Announcement {
            service: SERVICE.to_string(),
            name: NAME.to_string(),
            host_id: "test-host-0005".to_string(),
            home_id: None,
            claimed: false,
            port: 4995,
        }),
        &lines,
    );
    let old = packet_that(&socket, |packet| {
        is_answer(packet) && says(packet, NAME) && says(packet, "claimed=0")
    });
    let (raw, events) = listener(&local, SERVICE);

    host.report(true, None);
    std::thread::sleep(Duration::from_millis(100));
    socket
        .send_to(&old, SocketAddrV4::new(GROUP, local.port))
        .unwrap();
    // Long enough to probe for another name, were it taken for another's.
    std::thread::sleep(Duration::from_secs(3));
    assert!(!lines.has("announcing as"), "it took another name");
    host.stop();
    assert!(hears(&events, |event| matches!(
        event,
        ServiceEvent::ServiceRemoved(_, name) if name.starts_with("Sanctum test late.")
    )));
    let _ = raw.shutdown();
}

/// A home announced under `name`, on a computer that joins a second network
/// once the flag is set.
fn joining(local: &Local, name: &str, host_id: &str) -> (HomeNetwork, Arc<AtomicBool>) {
    let joined = Arc::new(AtomicBool::new(false));
    let config = {
        let (interface, subnet, joined) = (local.name.clone(), local.subnet, joined.clone());
        let other = Subnet {
            address: Ipv4Addr::new(192, 0, 2, 1),
            netmask: Ipv4Addr::new(255, 255, 255, 0),
        };
        Config {
            port: local.port,
            physical: Arc::new(move |found, _| found == interface),
            networks: Box::new(move || HostNetworks {
                home: std::iter::once(subnet)
                    .chain(joined.load(Ordering::Relaxed).then_some(other))
                    .collect(),
                ..HostNetworks::default()
            }),
        }
    };
    let options = Options {
        announcement: Some(Announcement {
            service: "_sanctum-test._tcp".to_string(),
            name: name.to_string(),
            host_id: host_id.to_string(),
            home_id: None,
            claimed: false,
            port: 4994,
        }),
        log: Arc::new(|_| {}),
    };
    (HomeNetwork::start_on(config, options).unwrap(), joined)
}

/// Whether a packet probes for `name`: a question with records to claim.
fn probes(packet: &[u8], name: &str) -> bool {
    !is_answer(packet) && packet.len() > 12 && packet[8..10] != [0, 0] && says(packet, name)
}

// A network that is joined may have another home of the same name on it.
#[test]
fn announces_from_the_start_on_a_network_it_joins() {
    let Some(local) = local() else { return };
    const SERVICE: &str = "_sanctum-test._tcp";
    const NAME: &str = "Sanctum test joined";
    let socket = device(&local);
    let (host, joined) = joining(&local, NAME, "test-host-0006");
    let (raw, events) = listener(&local, SERVICE);
    host.report(true, None);
    packet_that(&socket, |packet| {
        is_answer(packet) && says(packet, "claimed=1")
    });

    joined.store(true, Ordering::Relaxed);
    let probed = packet_that(&socket, |packet| probes(packet, NAME));
    assert!(says(&probed, "claimed=1"));
    packet_that(&socket, |packet| {
        is_answer(packet) && says(packet, "claimed=1")
    });
    host.stop();
    assert!(hears(&events, |event| matches!(
        event,
        ServiceEvent::ServiceRemoved(_, name) if name.starts_with("Sanctum test joined.")
    )));
    let _ = raw.shutdown();
}

fn waiting(name: &str, host_id: &str) -> Announcement {
    Announcement {
        service: "_sanctum-test._tcp".to_string(),
        name: name.to_string(),
        host_id: host_id.to_string(),
        home_id: None,
        claimed: false,
        port: 4989,
    }
}

// A socket just opened may hear nothing for a while.
#[test]
fn waits_before_it_probes_for_a_name_and_asks_meanwhile() {
    let Some(local) = local() else { return };
    const NAME: &str = "Sanctum test waits";
    let socket = device(&local);
    let started = Instant::now();
    let host = start(
        &local,
        Some(waiting(NAME, "test-host-0010")),
        &Lines::default(),
    );
    host.report(true, None);
    host.answer_within(Duration::ZERO, None, &["_sanctum-test._tcp"]);
    packet_that(&socket, |packet| {
        !is_answer(packet) && says(packet, "_sanctum-test") && !says(packet, NAME)
    });
    assert!(started.elapsed() < Duration::from_millis(1_500));
    let probed = packet_that(&socket, |packet| probes(packet, NAME));
    assert!(started.elapsed() >= Duration::from_millis(1_900));
    // What was reported meanwhile is in the first announcement.
    assert!(says(&probed, "claimed=1"));
    host.stop();
}

#[test]
fn stops_at_once_and_says_nothing_of_a_name_it_has_yet_to_probe_for() {
    let Some(local) = local() else { return };
    const NAME: &str = "Sanctum test stopped early";
    let socket = device(&local);
    let host = start(
        &local,
        Some(waiting(NAME, "test-host-0011")),
        &Lines::default(),
    );
    std::thread::sleep(Duration::from_millis(300));
    let stopping = Instant::now();
    host.stop();
    assert!(stopping.elapsed() < Duration::from_secs(1));
    // No probe, no announcement and no goodbye.
    let until = Instant::now() + Duration::from_millis(2_500);
    let mut packet = [0; 9_000];
    while Instant::now() < until {
        if let Ok(length) = socket.recv(&mut packet) {
            assert!(!says(&packet[..length], NAME));
        }
    }
}

#[test]
fn keeps_its_new_name_and_says_no_goodbye_on_a_network_it_joins() {
    let Some(local) = local() else { return };
    const SERVICE: &str = "_sanctum-test._tcp";
    const NAME: &str = "Sanctum test moved";
    const RENAMED: &str = "Sanctum test moved (2)";
    // As the first name is written: its length first, which "(2)" changes.
    let first_name = format!("{}{NAME}", char::from(u8::try_from(NAME.len()).unwrap()));
    // An answer that takes a PTR or SRV record back: a TTL of nothing.
    let goodbye = |packet: &[u8]| {
        is_answer(packet)
            && packet
                .windows(8)
                .any(|part| matches!(part, [0, 12 | 33, 0 | 0x80, 1, 0, 0, 0, 0]))
    };
    let socket = device(&local);
    let (host, joined) = joining(&local, NAME, "test-host-0009");

    // A device that claims the name while it is probed for.
    let claim = response(SERVICE, NAME, None);
    packet_that(&socket, |packet| {
        if probes(packet, &first_name) {
            socket
                .send_to(&claim, SocketAddrV4::new(GROUP, local.port))
                .unwrap();
        }
        is_answer(packet) && says(packet, RENAMED)
    });
    // A fresh daemon takes the new name over. Its word of a report says that
    // it has announced, so that what comes next is the joining.
    host.report(true, None);
    packet_that(&socket, |packet| {
        is_answer(packet) && says(packet, RENAMED) && says(packet, "claimed=1")
    });
    while socket.recv(&mut [0; 9_000]).is_ok() {}

    joined.store(true, Ordering::Relaxed);
    let probed = Cell::new(false);
    packet_that(&socket, |packet| {
        assert!(!goodbye(packet), "a goodbye on joining");
        assert!(!says(packet, &first_name), "the first name again");
        probed.set(probed.get() || probes(packet, RENAMED));
        probed.get() && is_answer(packet) && says(packet, RENAMED)
    });

    // Stopping does say it, under the new name.
    host.stop();
    packet_that(&socket, |packet| goodbye(packet) && says(packet, RENAMED));
}

#[test]
fn answers_only_the_first_home_under_its_name() {
    let Some(local) = local() else { return };
    const SERVICE: &str = "_sanctum-test._tcp";
    const NAME: &str = "Sanctum test twin";
    // A host name is made of the id's first 8, so each home gets its own.
    let home = |host_id: &str, port| Announcement {
        service: SERVICE.to_string(),
        name: NAME.to_string(),
        host_id: host_id.to_string(),
        home_id: None,
        claimed: false,
        port,
    };
    let first = start(&local, Some(home("first-home", 4991)), &Lines::default());
    let (raw, events) = listener(&local, SERVICE);
    let lines = Lines::default();
    let second = start(&local, Some(home("other-home", 4992)), &lines);
    let renamed = |event: &ServiceEvent| {
        matches!(event, ServiceEvent::ServiceResolved(service) if service.port == 4992
            && service.fullname.starts_with("Sanctum test twin (2)."))
    };
    assert!(hears(&events, renamed));
    assert!(lines.has("announcing as \"Sanctum test twin (2)\""));

    // Questions for the first name alone, of each kind that names a home.
    let socket = device(&local);
    // As a name is written: its length first, which "(2)" would change.
    let first_name = format!("{}{NAME}", char::from(u8::try_from(NAME.len()).unwrap()));
    for kind in [33u16, 16, 255] {
        // An answer just multicast isn't sent again for a second.
        std::thread::sleep(Duration::from_millis(1_500));
        while socket.recv(&mut [0; 9_000]).is_ok() {}
        let mut question = vec![0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
        question.extend(name(&format!("{NAME}.{SERVICE}.local")));
        question.extend_from_slice(&kind.to_be_bytes());
        question.extend_from_slice(&[0, 1]);
        socket
            .send_to(&question, SocketAddrV4::new(GROUP, local.port))
            .unwrap();
        let until = Instant::now() + Duration::from_secs(2);
        let mut answered = false;
        let mut packet = [0; 9_000];
        while Instant::now() < until {
            let Ok(length) = socket.recv(&mut packet) else {
                continue;
            };
            let packet = &packet[..length];
            if is_answer(packet) && says(packet, &first_name) {
                assert!(!says(packet, "other-home"), "type {kind}: the other's id");
                assert!(
                    !says(packet, "sanctum-otherhom"),
                    "type {kind}: the other's host"
                );
                answered = true;
            }
        }
        assert!(answered, "type {kind}: the first home didn't answer");
    }

    second.stop();
    assert!(hears(&events, |event| matches!(
        event,
        ServiceEvent::ServiceRemoved(_, name) if name.starts_with("Sanctum test twin (2).")
    )));
    std::thread::sleep(Duration::from_secs(2));
    assert!(
        !events.try_iter().any(|event| matches!(
            event,
            ServiceEvent::ServiceRemoved(_, name) if name.starts_with("Sanctum test twin.")
        )),
        "the first home was taken off the network"
    );
    first.stop();
    let _ = raw.shutdown();
}

// The library keeps the address of any host an answer names.
#[test]
fn starts_a_fresh_daemon_before_made_up_records_fill_it() {
    let Some(local) = local() else { return };
    const SERVICE: &str = "_sanctum-test._tcp";
    const NAME: &str = "Sanctum test flooded";
    let socket = device(&local);
    let lines = Lines::default();
    let host = start(
        &local,
        Some(Announcement {
            service: SERVICE.to_string(),
            name: NAME.to_string(),
            host_id: "test-host-0007".to_string(),
            home_id: None,
            claimed: false,
            port: 4993,
        }),
        &lines,
    );
    let (raw, events) = listener(&local, SERVICE);

    // 40,000 hosts, twice what the library may keep.
    for packet in 0..1_000u32 {
        let mut answer = vec![0, 0, 0x84, 0, 0, 0, 0, 40, 0, 0, 0, 0];
        for each in 0..40 {
            let owner = name(&format!("made-up-{}.local", packet * 40 + each));
            answer.extend(record(&owner, 1, &[192, 0, 2, 1]));
        }
        socket
            .send_to(&answer, SocketAddrV4::new(GROUP, local.port))
            .unwrap();
        if packet % 10 == 9 {
            std::thread::sleep(Duration::from_millis(5));
        }
    }
    let until = Instant::now() + Duration::from_secs(20);
    while !lines.has("more records than") {
        assert!(Instant::now() < until, "the daemon was kept");
        std::thread::sleep(Duration::from_millis(100));
    }

    // It goes without a goodbye, and the next one announces the home.
    std::thread::sleep(Duration::from_secs(3));
    assert!(
        !events
            .try_iter()
            .any(|event| matches!(event, ServiceEvent::ServiceRemoved(..))),
        "the home was taken off the network"
    );
    let (again, _) = listener(&local, SERVICE);
    host.stop();
    assert!(hears(&events, |event| matches!(
        event,
        ServiceEvent::ServiceRemoved(_, name) if name.starts_with("Sanctum test flooded.")
    )));
    let _ = again.shutdown();
    let _ = raw.shutdown();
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
fn answers_a_waiting_question_when_a_device_is_found() {
    let Some(local) = local() else { return };
    let socket = device(&local);
    let finder = start(&local, None, &Lines::default());
    let services = ["_example-wake._tcp"];
    let first = finder.answer_within(Duration::ZERO, None, &services);
    assert!(!questions(&socket, services[0], Instant::now(), Duration::from_secs(1)).is_empty());

    let (done, answer) = flume::bounded(1);
    std::thread::scope(|scope| {
        let waiting = scope.spawn(|| {
            done.send(finder.changed_since(Some(&first.after), &services))
                .unwrap();
        });
        let before = answer.recv_timeout(Duration::from_millis(300));
        socket
            .send_to(
                &response(services[0], "kitchen", Some(local.subnet.address)),
                SocketAddrV4::new(GROUP, local.port),
            )
            .unwrap();
        let found = answer.recv_timeout(Duration::from_secs(5));
        finder.stop();
        waiting.join().unwrap();

        assert!(matches!(before, Err(flume::RecvTimeoutError::Timeout)));
        let found = found.expect("a sighting wakes the waiting question");
        assert!(!found.full);
        assert_eq!(found.found.len(), 1);
        assert_eq!(found.found[0].name, "kitchen");
        assert_ne!(found.after, first.after);
    });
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
