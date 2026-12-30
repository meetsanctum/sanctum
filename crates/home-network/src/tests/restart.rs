//! Carrying on after a failure: of the mDNS library's thread, and of the
//! library's own. Each panic is made through what a test hands in.

use std::net::SocketAddrV4;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use mdns_sd::{ServiceDaemon, ServiceEvent};

use super::wire::{GROUP, Lines, Local, device, local, questions, response, wait_for};
use crate::addresses::HostNetworks;
use crate::announce::Announcement;
use crate::worker::Config;
use crate::{HomeNetwork, Options, State};

const ANNOUNCED: &str = "_sanctum-test._tcp";

/// Set, the next call of what carries it panics.
#[derive(Clone, Default)]
struct Fault(Arc<AtomicBool>);

impl Fault {
    fn set(&self) {
        self.0.store(true, Ordering::Relaxed);
    }

    fn strike(&self) {
        assert!(!self.0.swap(false, Ordering::Relaxed), "on purpose");
    }
}

/// A home that announces itself, with a fault in the library's thread, which
/// asks which interfaces to use, or in ours, which looks at the networks.
fn start(local: &Local, port: u16, library: &Fault, ours: &Fault, lines: &Lines) -> HomeNetwork {
    let (name, subnet) = (local.name.clone(), local.subnet);
    let (library, ours, lines) = (library.clone(), ours.clone(), lines.clone());
    let config = Config {
        port: local.port,
        physical: Arc::new(move |interface, _| {
            library.strike();
            interface == name
        }),
        networks: Box::new(move || {
            ours.strike();
            HostNetworks {
                home: vec![subnet],
                ..HostNetworks::default()
            }
        }),
    };
    let options = Options {
        announcement: Some(Announcement {
            service: ANNOUNCED.to_string(),
            name: format!("Sanctum test {port}"),
            host_id: format!("test-host-{port}"),
            home_id: None,
            claimed: false,
            port,
        }),
        log: Arc::new(move |line| lines.push(line)),
    };
    HomeNetwork::start_on(config, options).unwrap()
}

fn wait_for_line(lines: &Lines, part: &str) {
    let until = Instant::now() + Duration::from_secs(20);
    while !lines.has(part) {
        assert!(Instant::now() < until, "never logged {part:?}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Whether the browser hears what is wanted within 20 s.
fn hears(events: &mdns_sd::Receiver<ServiceEvent>, wanted: impl Fn(&ServiceEvent) -> bool) -> bool {
    let until = Instant::now() + Duration::from_secs(20);
    while let Ok(event) = events.recv_timeout(until.saturating_duration_since(Instant::now())) {
        if wanted(&event) {
            return true;
        }
    }
    false
}

#[test]
fn starts_a_fresh_daemon_when_the_librarys_thread_fails() {
    let Some(local) = local() else { return };
    const SERVICE: &str = "_example-again._tcp";
    let socket = device(&local);
    let (fault, lines) = (Fault::default(), Lines::default());
    let network = start(&local, 4995, &fault, &Fault::default(), &lines);
    network.answer_within(Duration::ZERO, None, &[SERVICE]);
    std::thread::sleep(Duration::from_millis(500));

    fault.set();
    wait_for_line(&lines, "the library stopped; starting again in 1 s");
    // The library's thread is gone, so what is heard from here is its
    // successor's: every service is asked for again.
    let asked = questions(&socket, SERVICE, Instant::now(), Duration::from_secs(4));
    assert!(!asked.is_empty());
    let address = local.subnet.address;
    socket
        .send_to(
            &response(SERVICE, "after", Some(address)),
            SocketAddrV4::new(GROUP, local.port),
        )
        .unwrap();
    wait_for(&network, &[SERVICE], Duration::from_secs(10), |found| {
        found.name == "after"
    });

    // And the home is announced again.
    let raw = ServiceDaemon::new_with_port(local.port).unwrap();
    let events = raw.browse(&format!("{ANNOUNCED}.local.")).unwrap();
    assert!(hears(&events, |event| matches!(
        event,
        ServiceEvent::ServiceResolved(service) if service.port == 4995
    )));
    assert_eq!(network.state(), State::Open);
    let _ = raw.shutdown();
}

#[test]
fn starts_again_when_its_own_thread_fails() {
    let Some(local) = local() else { return };
    const SERVICE: &str = "_example-own._tcp";
    let socket = device(&local);
    let (fault, lines) = (Fault::default(), Lines::default());
    let network = start(&local, 4994, &Fault::default(), &fault, &lines);
    let raw = ServiceDaemon::new_with_port(local.port).unwrap();
    let events = raw.browse(&format!("{ANNOUNCED}.local.")).unwrap();
    let announced = |event: &ServiceEvent| {
        matches!(
            event,
            ServiceEvent::ServiceResolved(service)
                if service.fullname.starts_with("Sanctum test 4994.")
        )
    };
    assert!(hears(&events, announced));

    network.answer_within(Duration::ZERO, None, &[SERVICE]);
    let answers = |name: &str| {
        socket
            .send_to(
                &response(SERVICE, name, Some(local.subnet.address)),
                SocketAddrV4::new(GROUP, local.port),
            )
            .unwrap();
    };
    std::thread::sleep(Duration::from_millis(200));
    answers("before");
    wait_for(&network, &[SERVICE], Duration::from_secs(10), |found| {
        found.name == "before"
    });
    let before = network
        .answer_within(Duration::ZERO, None, &[SERVICE])
        .after;

    // As if it failed while it held what was found.
    std::thread::scope(|scope| {
        let holder = scope.spawn(|| {
            let _held = network.shared.lock();
            panic!("on purpose");
        });
        assert!(holder.join().is_err());
    });
    fault.set();
    wait_for_line(&lines, "failed; starting again in 1 s");

    // The daemon it had is ended, so the announcement is taken back and made
    // anew under the same name.
    assert!(hears(&events, |event| matches!(
        event,
        ServiceEvent::ServiceRemoved(_, name) if name.starts_with("Sanctum test 4994.")
    )));
    assert!(hears(&events, announced));
    // What may be half changed is dropped: a new run, answered afresh.
    let after = network.answer_within(Duration::ZERO, Some(&before), &[SERVICE]);
    assert!(after.full);
    assert_ne!(after.after.split(':').next(), before.split(':').next());
    std::thread::sleep(Duration::from_secs(2));
    answers("later");
    wait_for(&network, &[SERVICE], Duration::from_secs(10), |found| {
        found.name == "later"
    });
    let _ = raw.shutdown();
}
