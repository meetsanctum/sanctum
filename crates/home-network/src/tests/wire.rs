//! What the rounds over mDNS share: an interface and a port of the test's own,
//! so that nothing else on the network hears them, and a pretend device.

use std::io::Write;
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, UdpSocket};
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use flume::Receiver;
use mdns_sd::{ServiceDaemon, ServiceEvent};
use socket2::{Domain, Protocol, Socket, Type};

use crate::addresses::{HostNetworks, Subnet};
use crate::announce::Announcement;
use crate::sighting::Sighting;
use crate::worker::Config;
use crate::{HomeNetwork, Options};

pub(super) const GROUP: Ipv4Addr = Ipv4Addr::new(224, 0, 0, 251);

pub(super) struct Local {
    pub name: String,
    pub subnet: Subnet,
    pub port: u16,
}

/// A physical interface with an address, else any but loopback. Says so when
/// there is none, past the capture of a test's output.
pub(super) fn local() -> Option<Local> {
    static NEXT: AtomicU16 = AtomicU16::new(0);
    let base = 20_000 + u16::try_from(std::process::id() % 20_000).unwrap();
    let port = base + NEXT.fetch_add(1, Ordering::Relaxed);
    let usable = if_addrs::get_if_addrs()
        .unwrap()
        .into_iter()
        .filter(|interface| interface.is_oper_up() && !interface.is_loopback())
        .filter_map(|interface| match interface.addr {
            if_addrs::IfAddr::V4(v4) if !v4.ip.is_link_local() => {
                let physical =
                    sanctum_platform::network::is_physical(&interface.name, interface.index?);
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
        // A run on CI that tested nothing must not pass.
        assert!(
            std::env::var_os("CI").is_none(),
            "no network interface for a round over mDNS"
        );
        let _ = writeln!(
            std::io::stderr(),
            "NOT TESTED: no network interface for a round over mDNS"
        );
    }
    found.map(|(_, name, subnet)| Local { name, subnet, port })
}

#[derive(Default, Clone)]
pub(super) struct Lines(Arc<Mutex<Vec<String>>>);

impl Lines {
    pub fn push(&self, line: &str) {
        self.0.lock().unwrap().push(line.to_string());
    }

    pub fn has(&self, part: &str) -> bool {
        self.0
            .lock()
            .unwrap()
            .iter()
            .any(|line| line.contains(part))
    }
}

/// A home network on the one interface, whose own address counts as a
/// device's, as the other end of the test runs on this computer.
pub(super) fn start(
    local: &Local,
    announcement: Option<Announcement>,
    lines: &Lines,
) -> HomeNetwork {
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
        log: Arc::new(move |line| lines.push(line)),
    };
    HomeNetwork::start_on(config, options).unwrap()
}

/// Asks until a sighting passes, for as long as `patience`.
pub(super) fn wait_for(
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

pub(super) fn text(sighting: &Sighting) -> Vec<(&str, &str)> {
    sighting
        .txt
        .0
        .iter()
        .map(|(key, value)| (key.as_str(), value.as_str()))
        .collect()
}

/// A socket that hears and speaks mDNS as a device would.
pub(super) fn device(local: &Local) -> UdpSocket {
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
    // What a test makes up stays on this computer.
    socket.set_multicast_ttl_v4(0).unwrap();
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
    let until = Instant::now() + HELD_OFF;
    let mut packet = [0; 9_000];
    let mut refusal = None;
    while Instant::now() < until {
        if let Err(error) = socket.send_to(&[0; 12], SocketAddrV4::new(GROUP, port)) {
            refusal = Some(error);
        }
        if socket.recv(&mut packet).is_ok() {
            // Whatever else is on its way of these.
            while socket.recv(&mut packet).is_ok() {}
            return;
        }
    }
    panic!("a message sent to the group didn't come back; the last send error: {refusal:?}");
}

/// The next packet heard that passes.
pub(super) fn packet_that(socket: &UdpSocket, pass: impl Fn(&[u8]) -> bool) -> Vec<u8> {
    let until = Instant::now() + Duration::from_secs(20);
    let mut packet = [0; 9_000];
    while Instant::now() < until {
        if let Ok(length) = socket.recv(&mut packet)
            && pass(&packet[..length])
        {
            return packet[..length].to_vec();
        }
    }
    panic!("no such packet was heard");
}

/// Whether a packet is an answer, and whether it says `text`.
pub(super) fn is_answer(packet: &[u8]) -> bool {
    packet.len() > 12 && packet[2] & 0x80 != 0
}

/// Whether a packet probes for `name`: a question with records to claim.
pub(super) fn probes(packet: &[u8], name: &str) -> bool {
    !is_answer(packet) && packet.len() > 12 && packet[8..10] != [0, 0] && says(packet, name)
}

pub(super) fn says(packet: &[u8], text: &str) -> bool {
    packet
        .windows(text.len())
        .any(|part| part == text.as_bytes())
}

// macOS holds a new program's sockets off the network for a while, the longer
// the busier the computer is: more than 20 seconds has been seen.
const HELD_OFF: Duration = Duration::from_secs(60);

/// A listener for `service`, that has resolved what answers it already.
pub(super) fn listener(local: &Local, service: &str) -> (ServiceDaemon, Receiver<ServiceEvent>) {
    let daemon = ServiceDaemon::new_with_port(local.port).unwrap();
    let events = daemon.browse(&format!("{service}.local.")).unwrap();
    assert!(hears_within(HELD_OFF, &events, |event| matches!(
        event,
        ServiceEvent::ServiceResolved(_)
    )));
    (daemon, events)
}

/// Whether an event that passes is heard within 20 seconds.
pub(super) fn hears(events: &Receiver<ServiceEvent>, pass: impl Fn(&ServiceEvent) -> bool) -> bool {
    hears_within(Duration::from_secs(20), events, pass)
}

fn hears_within(
    patience: Duration,
    events: &Receiver<ServiceEvent>,
    pass: impl Fn(&ServiceEvent) -> bool,
) -> bool {
    let until = Instant::now() + patience;
    while let Ok(event) = events.recv_timeout(until.saturating_duration_since(Instant::now())) {
        if pass(&event) {
            return true;
        }
    }
    false
}

/// The questions for `service` heard until `until`, as time since `start`.
pub(super) fn questions(
    socket: &UdpSocket,
    service: &str,
    start: Instant,
    until: Duration,
) -> Vec<Duration> {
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

pub(super) fn name(labels: &str) -> Vec<u8> {
    let mut bytes = Vec::new();
    for label in labels.split('.') {
        bytes.push(u8::try_from(label.len()).unwrap());
        bytes.extend_from_slice(label.as_bytes());
    }
    bytes.push(0);
    bytes
}

pub(super) fn record(owner: &[u8], kind: u16, data: &[u8]) -> Vec<u8> {
    let mut bytes = owner.to_vec();
    bytes.extend_from_slice(&kind.to_be_bytes());
    // Class IN, a TTL of two minutes.
    bytes.extend_from_slice(&[0, 1, 0, 0, 0, 120]);
    bytes.extend_from_slice(&u16::try_from(data.len()).unwrap().to_be_bytes());
    bytes.extend_from_slice(data);
    bytes
}

/// A device's answer: its PTR, SRV and TXT records, and its address if given.
pub(super) fn response(service: &str, instance: &str, address: Option<Ipv4Addr>) -> Vec<u8> {
    response_from("kitchen.local", service, instance, address)
}

pub(super) fn response_from(
    host: &str,
    service: &str,
    instance: &str,
    address: Option<Ipv4Addr>,
) -> Vec<u8> {
    let kind = name(&format!("{service}.local"));
    let mut full = vec![u8::try_from(instance.len()).unwrap()];
    full.extend_from_slice(instance.as_bytes());
    full.extend_from_slice(&kind);
    let host = name(host);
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
