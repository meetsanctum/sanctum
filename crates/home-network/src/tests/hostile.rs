//! Mutated packets thrown at the library, which parses whatever any device on
//! the network sends: cut, flipped, with long names, pointers that loop,
//! lengths that are wrong and every type of record. The same seed gives the
//! same packets. `HOSTILE_SECONDS` runs it for longer than the suite does.

use std::io::Write;
use std::net::{SocketAddr, SocketAddrV4, UdpSocket};
use std::time::{Duration, Instant};

use socket2::{Domain, Protocol, Socket, Type};

use super::wire::{
    GROUP, Lines, Local, device, local, name, record, response, response_from, start,
};
use crate::announce::Announcement;

const ANNOUNCED: &str = "_sanctum-test._tcp";
const SOUGHT: &str = "_example-hostile._tcp";
const SEED: u64 = 0x5a9c_7e31_0b2d_4f16;
// Few enough that none is dropped before it is read.
const BATCH: usize = 20;
// NS, CNAME, SOA, PTR, HINFO, MX, TXT, AAAA, SRV, NAPTR, OPT, DS, RRSIG,
// NSEC, DNSKEY, SVCB, HTTPS, TKEY, TSIG, IXFR, AXFR, ANY, A and none at all.
const TYPES: [u16; 24] = [
    2, 5, 6, 12, 13, 15, 16, 28, 33, 35, 41, 43, 46, 47, 48, 64, 65, 249, 250, 251, 252, 255, 1, 0,
];

/// xorshift64*.
struct Random(u64);

impl Random {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_f491_4f6c_dd1d)
    }

    fn below(&mut self, end: usize) -> usize {
        usize::try_from(self.next() % u64::try_from(end.max(1)).unwrap()).unwrap()
    }

    fn byte(&mut self) -> u8 {
        u8::try_from(self.next() >> 56).unwrap()
    }

    fn bytes(&mut self, most: usize) -> Vec<u8> {
        (0..self.below(most + 1)).map(|_| self.byte()).collect()
    }

    fn pick<'a, T>(&mut self, from: &'a [T]) -> &'a T {
        &from[self.below(from.len())]
    }
}

fn message(flags: u16, counts: [u16; 4], body: &[u8]) -> Vec<u8> {
    let mut bytes = vec![0, 0];
    bytes.extend_from_slice(&flags.to_be_bytes());
    counts
        .iter()
        .for_each(|count| bytes.extend_from_slice(&count.to_be_bytes()));
    bytes.extend_from_slice(body);
    bytes
}

/// What packets a library of the same kind sends as it announces, looks and
/// takes back.
fn heard_from_another(local: &Local, socket: &UdpSocket) -> Vec<Vec<u8>> {
    let other = start(
        local,
        Some(Announcement {
            service: SOUGHT.to_string(),
            name: "Another".to_string(),
            host_id: "test-host-0005".to_string(),
            home_id: Some("test-home-0005".to_string()),
            claimed: true,
            port: 4993,
        }),
        &Lines::default(),
    );
    other.answer_within(Duration::ZERO, None, &[SOUGHT, ANNOUNCED]);
    let mut heard = Vec::new();
    let mut packet = [0; 9_000];
    let mut listen = |until: Instant| {
        while Instant::now() < until {
            if let Ok(length) = socket.recv(&mut packet)
                && length > 12
            {
                heard.push(packet[..length].to_vec());
            }
        }
    };
    listen(Instant::now() + Duration::from_millis(2_500));
    other.stop();
    listen(Instant::now() + Duration::from_millis(400));
    heard
}

/// Packets as devices send them, and ones of the announced name's: a question
/// for it and a claim to it.
fn corpus(local: &Local, socket: &UdpSocket) -> Vec<Vec<u8>> {
    let mut corpus = heard_from_another(local, socket);
    assert!(corpus.len() >= 6, "heard {}", corpus.len());
    let address = local.subnet.address;
    corpus.push(response(SOUGHT, "kitchen", Some(address)));
    corpus.push(response(ANNOUNCED, "Sanctum hostile", Some(address)));
    let ours = name(&format!("Sanctum hostile.{ANNOUNCED}.local"));
    let mut question = ours.clone();
    question.extend_from_slice(&[0, 255, 0x80, 1]);
    corpus.push(message(0, [1, 0, 0, 0], &question));
    // One record of each type, the names after the first pointing back at it.
    let mut body = name(&format!("{SOUGHT}.local"));
    body.extend_from_slice(&[0, 12, 0, 1, 0, 0, 0, 120, 0, 2, 0xc0, 12]);
    for kind in TYPES {
        let data: &[u8] = match kind {
            1 => &[192, 168, 1, 7],
            28 => &[0xfe, 0x80, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
            13 => b"\x03ARM\x05Linux",
            16 => b"\x0aid=kitchen\x01k",
            33 => &[0, 0, 0, 0, 0x1f, 0x90, 0xc0, 12],
            47 => &[0xc0, 12, 0, 4, 0x40, 0, 0, 8],
            41 => &[0, 4, 0, 8, 0, 0, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff],
            _ => &[0xc0, 12, 0, 1, 2, 3],
        };
        body.extend(record(&[0xc0, 12], kind, data));
    }
    let records = u16::try_from(TYPES.len() + 1).unwrap();
    corpus.push(message(0x8400, [0, records, 0, 0], &body));
    corpus
}

/// A name no sender should write.
fn odd_name(random: &mut Random, at: usize) -> Vec<u8> {
    match random.below(5) {
        // Longer than a name may be.
        0 => std::iter::repeat_n([63].into_iter().chain([b'a'; 63]), 2 + random.below(12))
            .flatten()
            .chain([0])
            .collect(),
        // Very many short labels.
        1 => [1, b'x'].repeat(40 + random.below(600)),
        // Pointers at itself, back, forward and past the end.
        2 => {
            let to = match random.below(4) {
                0 => at,
                1 => at.saturating_sub(random.below(20)),
                2 => at + 2,
                _ => 0x3fff,
            };
            vec![
                0xc0 | u8::try_from(to >> 8 & 0x3f).unwrap(),
                to.to_le_bytes()[0],
            ]
        }
        // Two that point at each other.
        3 => {
            let low = |to: usize| {
                [
                    0xc0 | u8::try_from(to >> 8 & 0x3f).unwrap(),
                    to.to_le_bytes()[0],
                ]
            };
            [low(at + 2), low(at)].concat()
        }
        // A label that runs past the end, or of a kind that isn't one.
        _ => vec![random.byte(), random.byte()],
    }
}

/// Records of any type, with lengths and counts that may be wrong.
fn soup(random: &mut Random) -> Vec<u8> {
    let mut body = Vec::new();
    let records = 1 + random.below(12);
    for _ in 0..records {
        let at = 12 + body.len();
        let owner = match random.below(4) {
            0 => odd_name(random, at),
            1 => name(&format!("{SOUGHT}.local")),
            2 => name(&format!("Sanctum hostile.{ANNOUNCED}.local")),
            _ => vec![0xc0, 12],
        };
        let kind = if random.below(8) == 0 {
            u16::from_be_bytes([random.byte(), random.byte()])
        } else {
            *random.pick(&TYPES)
        };
        let mut data = if random.below(2) == 0 {
            random.bytes(40)
        } else {
            [random.bytes(8), odd_name(random, at + owner.len() + 16)].concat()
        };
        data.truncate(2_000);
        let mut entry = record(&owner, kind, &data);
        if random.below(3) == 0 {
            let length = owner.len() + 8;
            let wrong = u16::from_be_bytes([random.byte(), random.byte()]);
            entry[length..length + 2].copy_from_slice(&wrong.to_be_bytes());
        }
        body.extend(entry);
    }
    let mut counts = [0, u16::try_from(records).unwrap(), 0, 0];
    if random.below(3) == 0 {
        counts = [(); 4].map(|()| u16::from(random.byte()) * u16::from(random.byte() % 3));
    }
    let flags = *random.pick(&[0x8400, 0x0000, 0x8000, 0x0200, 0xffff]);
    message(flags, counts, &body)
}

fn mutated(random: &mut Random, corpus: &[Vec<u8>]) -> Vec<u8> {
    let mut packet = random.pick(corpus).clone();
    if random.below(5) == 0 {
        packet = soup(random);
    }
    for _ in 0..1 + random.below(4) {
        let at = random.below(packet.len());
        match random.below(8) {
            0 => packet.truncate(at),
            1 => {
                if let Some(byte) = packet.get_mut(at) {
                    *byte ^= 1 << random.below(8);
                }
            }
            2 => {
                if let Some(byte) = packet.get_mut(at) {
                    *byte = *random.pick(&[0, 1, 0x3f, 0x40, 0x80, 0xc0, 0xff]);
                }
            }
            3 => {
                let odd = odd_name(random, at);
                packet.splice(at..at, odd);
            }
            4 => {
                let odd = odd_name(random, at);
                let end = (at + odd.len()).min(packet.len());
                packet.splice(at..end, odd);
            }
            5 => {
                let other = random.pick(corpus);
                let from = random.below(other.len());
                packet.truncate(at);
                packet.extend_from_slice(&other[from..]);
            }
            6 => {
                let end = (at + random.below(40)).min(packet.len());
                packet.drain(at..end);
            }
            // A count or a length that doesn't fit.
            _ => {
                let at = if random.below(2) == 0 {
                    4 + 2 * random.below(4)
                } else {
                    at
                };
                if let Some(pair) = packet.get_mut(at..at + 2) {
                    pair.copy_from_slice(&[random.byte() % 4 * 0x55, random.byte()]);
                }
            }
        }
    }
    packet.truncate(8_900);
    packet
}

/// A socket that asks as a one-off asker does, from a port of its own, which
/// is answered directly and at once.
fn asker(local: &Local) -> UdpSocket {
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP)).unwrap();
    let address = local.subnet.address;
    socket.bind(&SocketAddr::from((address, 0)).into()).unwrap();
    socket.set_multicast_if_v4(&address).unwrap();
    socket.set_multicast_ttl_v4(0).unwrap();
    socket
        .set_read_timeout(Some(Duration::from_millis(200)))
        .unwrap();
    socket.into()
}

/// Whether the library answers, which it does only after reading what was
/// sent before the question.
fn answers(asker: &UdpSocket, port: u16, id: u16) -> bool {
    let mut question = name("_services._dns-sd._udp.local");
    question.extend_from_slice(&[0, 12, 0, 1]);
    let mut question = message(0, [1, 0, 0, 0], &question);
    question[..2].copy_from_slice(&id.to_be_bytes());
    let until = Instant::now() + Duration::from_secs(20);
    let mut packet = [0; 9_000];
    while Instant::now() < until {
        asker
            .send_to(&question, SocketAddrV4::new(GROUP, port))
            .unwrap();
        while let Ok(length) = asker.recv(&mut packet) {
            if length > 12 && packet[..2] == id.to_be_bytes() {
                return true;
            }
        }
    }
    false
}

fn hex(packets: &[Vec<u8>]) -> String {
    let line = |packet: &Vec<u8>| packet.iter().map(|byte| format!("{byte:02x}")).collect();
    packets.iter().map(line).collect::<Vec<String>>().join("\n")
}

#[test]
fn keeps_going_through_mutated_packets() {
    let Some(local) = local() else { return };
    let long = std::env::var("HOSTILE_SECONDS").ok();
    let long = long.and_then(|seconds| seconds.parse().ok());
    let socket = device(&local);
    let corpus = corpus(&local, &socket);
    let lines = Lines::default();
    let network = start(
        &local,
        Some(Announcement {
            service: ANNOUNCED.to_string(),
            name: "Sanctum hostile".to_string(),
            host_id: "test-host-0006".to_string(),
            home_id: None,
            claimed: false,
            port: 4992,
        }),
        &lines,
    );
    let services = [SOUGHT, ANNOUNCED];
    network.answer_within(Duration::ZERO, None, &services);
    let asker = asker(&local);
    let group = SocketAddrV4::new(GROUP, local.port);
    assert!(answers(&asker, local.port, 1), "no answer to begin with");

    let mut random = Random(SEED);
    let until = Instant::now() + Duration::from_secs(long.unwrap_or(3));
    let (mut sent, mut batch_number) = (0_u64, 1_u16);
    while Instant::now() < until {
        let batch: Vec<Vec<u8>> = (0..BATCH).map(|_| mutated(&mut random, &corpus)).collect();
        for packet in &batch {
            // The system refuses some, as too long.
            sent += u64::from(socket.send_to(packet, group).is_ok());
        }
        batch_number = batch_number.wrapping_add(1);
        let answered = answers(&asker, local.port, batch_number);
        assert!(
            answered && !lines.has("starting again"),
            "after {sent} packets, the last of them:\n{}",
            hex(&batch)
        );
        if batch_number.is_multiple_of(50) {
            let answer = network.answer_within(Duration::ZERO, None, &services);
            serde_json::from_str::<serde_json::Value>(&answer.to_json()).unwrap();
        }
    }
    if long.is_some() {
        let _ = writeln!(
            std::io::stderr(),
            "{sent} mutated packets, from a corpus of {}",
            corpus.len()
        );
    }
    // And still finds a device: one of a service and a host that no mutated
    // packet names, as they may have given the others' hosts more addresses
    // than a device may have.
    const AFTER: &str = "_example-after._tcp";
    let services = [SOUGHT, ANNOUNCED, AFTER];
    let good = response_from(
        "untouched.local",
        AFTER,
        "after",
        Some(local.subnet.address),
    );
    let until = Instant::now() + Duration::from_secs(20);
    loop {
        let answer = network.answer_within(Duration::ZERO, None, &services);
        if answer.found.iter().any(|found| found.name == "after") {
            break;
        }
        assert!(Instant::now() < until, "no longer finds a device");
        socket.send_to(&good, group).unwrap();
        std::thread::sleep(Duration::from_millis(200));
    }
}
