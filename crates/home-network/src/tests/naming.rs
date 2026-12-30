//! A name that two homes took, and what a home does when it hears so late.

use std::cell::Cell;
use std::net::SocketAddrV4;
use std::time::{Duration, Instant};

use mdns_sd::ServiceEvent;

use super::wire::{
    GROUP, Lines, device, hears, is_answer, listener, local, packet_that, probes, response, says,
    start,
};
use crate::announce::Announcement;

// An answer that takes a PTR or SRV record back: a TTL of nothing.
fn goodbye(packet: &[u8]) -> bool {
    is_answer(packet)
        && packet
            .windows(8)
            .any(|part| matches!(part, [0, 12 | 33, 0 | 0x80, 1, 0, 0, 0, 0]))
}

// As a name is written: its length first, which "(2)" changes.
fn written(name: &str) -> String {
    format!("{}{name}", char::from(u8::try_from(name.len()).unwrap()))
}

// An answer that gives this name this port: an SRV record's priority and
// weight, both nothing, and then its port.
fn answers_for(packet: &[u8], name: &str, port: u16) -> bool {
    let [high, low] = port.to_be_bytes();
    is_answer(packet)
        && says(packet, &written(name))
        && packet
            .windows(6)
            .any(|part| part == [0, 0, 0, 0, high, low])
}

/// Whether a packet asks for the service type, or probes for a name of it.
fn asks(packet: &[u8]) -> bool {
    !is_answer(packet) && says(packet, "_sanctum-test")
}

// Whether or not this home looks for its own service type itself.
#[test]
fn never_claims_a_name_it_has_heard_another_home_under() {
    const SERVICE: &str = "_sanctum-test._tcp";
    for (searched, name, host_id) in [
        (false, "Sanctum test held", "test-host-0014"),
        (true, "Sanctum test wanted", "test-host-0015"),
    ] {
        let Some(local) = local() else { return };
        let renamed = format!("{name} (2)");
        let socket = device(&local);
        let group = SocketAddrV4::new(GROUP, local.port);
        let other = response(SERVICE, name, Some(local.subnet.address));
        let lines = Lines::default();
        let host = start(
            &local,
            Some(Announcement {
                service: SERVICE.to_string(),
                name: name.to_string(),
                host_id: host_id.to_string(),
                home_id: None,
                claimed: false,
                port: 4987,
            }),
            &lines,
        );
        if searched {
            host.answer_within(Duration::ZERO, None, &[SERVICE]);
        }

        // The other home answers whatever is asked. A search asks only once
        // before the home probes, where its own watch asks twice, so with a
        // search one lost answer leaves the name to be probed for. It is never
        // to be answered for.
        packet_that(&socket, |packet| {
            assert!(
                searched || !probes(packet, &written(name)),
                "probed for a taken name"
            );
            assert!(
                !answers_for(packet, name, 4987),
                "answered for a taken name"
            );
            if asks(packet) {
                socket.send_to(&other, group).unwrap();
            }
            answers_for(packet, &renamed, 4987)
        });
        assert!(lines.has(&format!("announcing as \"{renamed}\"")));
        host.stop();
    }
}

// The other home is heard only once this one has claimed the name, as when its
// answer is late.
#[test]
fn takes_the_next_name_itself_when_it_hears_while_probing_that_this_one_is_taken() {
    const SERVICE: &str = "_sanctum-test._tcp";
    const NAME: &str = "Sanctum test claimed";
    let Some(local) = local() else { return };
    let renamed = format!("{NAME} (2)");
    let socket = device(&local);
    let group = SocketAddrV4::new(GROUP, local.port);
    let other = response(SERVICE, NAME, Some(local.subnet.address));
    let lines = Lines::default();
    let host = start(
        &local,
        Some(Announcement {
            service: SERVICE.to_string(),
            name: NAME.to_string(),
            host_id: "test-host-0016".to_string(),
            home_id: None,
            claimed: false,
            port: 4986,
        }),
        &lines,
    );

    // When the name was first probed for, and the next one last.
    let claimed = Cell::new(None);
    let probed = Cell::new(None);
    packet_that(&socket, |packet| {
        assert!(
            !answers_for(packet, NAME, 4986),
            "answered for the taken name"
        );
        if claimed.get().is_none() && probes(packet, &written(NAME)) {
            claimed.set(Some(Instant::now()));
        }
        if claimed.get().is_some() && asks(packet) {
            socket.send_to(&other, group).unwrap();
        }
        if probes(packet, &written(&renamed)) {
            probed.set(Some(Instant::now()));
        }
        answers_for(packet, &renamed, 4986)
    });
    // The library would have the next name announced within a second or so of
    // the claim. A fresh daemon asks who is there for two seconds before it
    // probes. The library may get one probe of its own out first.
    let moved = probed.get().unwrap() - claimed.get().unwrap();
    assert!(moved >= Duration::from_secs(2), "moved on after {moved:?}");
    assert!(lines.has(&format!("announcing as \"{renamed}\"")));
    host.stop();
}

// The other home took the name while this one couldn't hear it, as when both
// started while the network was slow to deliver. Whether or not this home
// looks for its own service type itself.
#[test]
fn asks_for_its_name_again_when_it_hears_of_another_home_under_it() {
    const SERVICE: &str = "_sanctum-test._tcp";
    for (searched, name, host_id) in [
        (false, "Sanctum test shared", "test-host-0012"),
        (true, "Sanctum test sought", "test-host-0013"),
    ] {
        let Some(local) = local() else { return };
        let renamed = format!("{name} (2)");
        let socket = device(&local);
        let group = SocketAddrV4::new(GROUP, local.port);
        let lines = Lines::default();
        let host = start(
            &local,
            Some(Announcement {
                service: SERVICE.to_string(),
                name: name.to_string(),
                host_id: host_id.to_string(),
                home_id: None,
                claimed: false,
                port: 4988,
            }),
            &lines,
        );
        if searched {
            host.answer_within(Duration::ZERO, None, &[SERVICE]);
        }
        let (raw, events) = listener(&local, SERVICE);

        // The other home says once that it has the name, and answers whatever
        // is asked from then on.
        let other = response(SERVICE, name, Some(local.subnet.address));
        socket.send_to(&other, group).unwrap();
        packet_that(&socket, |packet| {
            assert!(!goodbye(packet), "a goodbye for the shared name");
            if asks(packet) {
                socket.send_to(&other, group).unwrap();
            }
            is_answer(packet) && says(packet, &renamed)
        });
        assert!(lines.has("another home is announced as"));
        assert!(lines.has(&format!("announcing as \"{renamed}\"")));
        assert!(hears(&events, |event| matches!(
            event,
            ServiceEvent::ServiceResolved(service) if service.port == 4988
                && service.fullname.starts_with(&format!("{renamed}."))
        )));

        // Not again within a minute, however soon the next name is claimed.
        std::thread::sleep(Duration::from_secs(2));
        while socket.recv(&mut [0; 9_000]).is_ok() {}
        socket
            .send_to(
                &response(SERVICE, &renamed, Some(local.subnet.address)),
                group,
            )
            .unwrap();
        let until = Instant::now() + Duration::from_secs(5);
        let mut packet = [0; 9_000];
        while Instant::now() < until {
            if let Ok(length) = socket.recv(&mut packet) {
                assert!(
                    !probes(&packet[..length], &renamed),
                    "asked for the next name at once"
                );
            }
        }
        host.stop();
        assert!(hears(&events, |event| matches!(
            event,
            ServiceEvent::ServiceRemoved(_, full) if full.starts_with(&format!("{renamed}."))
        )));
        let _ = raw.shutdown();
    }
}

#[test]
fn reclaims_its_name_when_another_home_does_not_answer_for_it_again() {
    const SERVICE: &str = "_sanctum-test._tcp";
    for (searched, name, host_id) in [
        (false, "Sanctum test reclaimed", "test-host-0017"),
        (true, "Sanctum test retained", "test-host-0018"),
    ] {
        let Some(local) = local() else { return };
        let socket = device(&local);
        let group = SocketAddrV4::new(GROUP, local.port);
        let lines = Lines::default();
        let host = start(
            &local,
            Some(Announcement {
                service: SERVICE.to_string(),
                name: name.to_string(),
                host_id: host_id.to_string(),
                home_id: None,
                claimed: false,
                port: 4985,
            }),
            &lines,
        );
        if searched {
            host.answer_within(Duration::ZERO, None, &[SERVICE]);
        }
        let (raw, _) = listener(&local, SERVICE);
        while socket.recv(&mut [0; 9_000]).is_ok() {}

        // The other home speaks only once. The fresh daemon hears no answer
        // to its questions, so it can claim the original name again.
        socket
            .send_to(&response(SERVICE, name, Some(local.subnet.address)), group)
            .unwrap();
        let probed = Cell::new(false);
        packet_that(&socket, |packet| {
            assert!(!goodbye(packet), "a goodbye for the shared name");
            if probes(packet, &written(name)) {
                probed.set(true);
            }
            probed.get() && is_answer(packet) && says(packet, &written(name))
        });
        assert!(lines.has("another home is announced as"));
        assert!(!lines.has("announcing as"));
        host.stop();
        let _ = raw.shutdown();
    }
}
