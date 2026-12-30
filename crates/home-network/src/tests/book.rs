use std::time::Duration;

use super::addresses::{address, networks};
use crate::addresses::HostNetworks;
use crate::book::{Answer, Book};
use crate::sighting::{Heard, Lost, Txt, is_service_type, txt_within_limits};

const SERVICE: &str = "_example._tcp";

fn minutes(minutes: u64) -> Duration {
    Duration::from_secs(minutes * 60)
}

fn txt(entries: &[(&str, &str)]) -> Vec<(String, String)> {
    entries
        .iter()
        .map(|(key, value)| (key.to_string(), value.to_string()))
        .collect()
}

fn kitchen() -> Heard {
    Heard {
        host: "kitchen-sensor.local".to_string(),
        port: 8080,
        addresses: ["192.168.1.40", "172.17.0.5"].map(address).to_vec(),
        // Not in the order of their keys: the record's own order is what is sent on.
        txt: txt_within_limits(txt(&[("ready", ""), ("mac", "aabbccddeeff")])),
    }
}

/// A book with a pretend network and clock, looking for one service.
struct Pretend {
    book: Book,
    networks: HostNetworks,
    now: Duration,
    after: String,
}

impl Pretend {
    fn new() -> Self {
        let mut book = Book::new();
        book.want(&[SERVICE]);
        let after = book.answer(None).after;
        Self {
            book,
            networks: networks(),
            now: Duration::ZERO,
            after,
        }
    }

    fn hear(&mut self, name: &str, heard: Heard) {
        self.book.hear(SERVICE, name, heard, self.now);
    }

    /// Asks afresh, hears the instances given, and takes them in.
    fn round(&mut self, heard: &[(&str, Heard)]) {
        self.book.forget(SERVICE);
        for (name, heard) in heard {
            self.hear(name, heard.clone());
        }
        self.book.take(self.now, &self.networks);
    }

    fn news(&mut self) -> Answer {
        let from = self.book.position(Some(&self.after));
        let answer = self.book.answer(from);
        self.after.clone_from(&answer.after);
        answer
    }
}

fn names(answer: &Answer) -> Vec<&str> {
    answer
        .found
        .iter()
        .map(|found| found.name.as_str())
        .collect()
}

fn lost(name: &str) -> Lost {
    Lost {
        service: SERVICE.to_string(),
        name: name.to_string(),
    }
}

#[test]
fn keeps_a_device_with_only_its_home_address_in_the_json_the_core_reads() {
    let mut pretend = Pretend::new();
    pretend.round(&[("kitchen-sensor", kitchen())]);
    let answer = pretend.news();

    assert_eq!(
        answer.to_json(),
        format!(
            concat!(
                r#"{{"after":"{}","full":false,"found":[{{"service":"_example._tcp","#,
                r#""name":"kitchen-sensor","host":"kitchen-sensor.local","#,
                r#""addresses":["192.168.1.40"],"port":8080,"#,
                r#""txt":{{"ready":"","mac":"aabbccddeeff"}}}}],"lost":[]}}"#
            ),
            answer.after
        )
    );
    // Another run's place, or none, is answered with everything.
    for after in [None, Some("another:3"), Some("nonsense")] {
        assert_eq!(pretend.book.position(after), None);
    }
    let afresh = pretend.book.answer(None);
    assert!(afresh.full);
    assert_eq!(names(&afresh), ["kitchen-sensor"]);
}

#[test]
fn hands_on_no_device_without_an_address_an_app_may_reach() {
    let mut pretend = Pretend::new();
    let unreachable = Heard {
        addresses: ["192.168.1.10", "172.17.0.5"].map(address).to_vec(),
        ..kitchen()
    };
    pretend.round(&[("kitchen-sensor", unreachable)]);

    let answer = pretend.news();
    assert!(answer.found.is_empty() && answer.lost.is_empty());
}

#[test]
fn loses_a_device_not_seen_for_10_minutes() {
    let mut pretend = Pretend::new();
    pretend.round(&[("kitchen-sensor", kitchen())]);
    pretend.news();

    pretend.now = minutes(9);
    pretend.round(&[]);
    assert!(pretend.news().lost.is_empty());

    pretend.now = minutes(10);
    pretend.round(&[]);
    assert_eq!(pretend.news().lost, [lost("kitchen-sensor")]);
}

#[test]
fn does_not_count_what_it_still_knows_as_another_answer() {
    let mut pretend = Pretend::new();
    pretend.round(&[("kitchen-sensor", kitchen())]);
    pretend.news();

    pretend.now = minutes(9);
    pretend.book.take(pretend.now, &pretend.networks);
    pretend.now = minutes(10);
    pretend.book.take(pretend.now, &pretend.networks);

    assert_eq!(pretend.news().lost, [lost("kitchen-sensor")]);
}

#[test]
fn keeps_a_device_that_answers_each_round() {
    let mut pretend = Pretend::new();
    for round in 0..80 {
        pretend.now = minutes(round);
        pretend.round(&[("kitchen-sensor", kitchen())]);
    }
    assert_eq!(pretend.book.seq(), 1);
}

#[test]
fn takes_new_addresses_when_nothing_else_changed() {
    let mut pretend = Pretend::new();
    pretend.round(&[("kitchen-sensor", kitchen())]);
    pretend.news();

    let moved = Heard {
        addresses: vec![address("192.168.1.41")],
        ..kitchen()
    };
    pretend.round(&[("kitchen-sensor", moved)]);
    assert_eq!(pretend.news().found[0].addresses, [address("192.168.1.41")]);
}

#[test]
fn loses_a_sighting_as_soon_as_its_address_is_the_hosts_own() {
    let mut pretend = Pretend::new();
    pretend.round(&[("kitchen-sensor", kitchen())]);
    pretend.news();

    let taken = Heard {
        addresses: vec![address("192.168.1.10")],
        ..kitchen()
    };
    pretend.round(&[("kitchen-sensor", taken)]);
    assert_eq!(pretend.news().lost, [lost("kitchen-sensor")]);
}

#[test]
fn drops_known_addresses_when_the_hosts_networks_change() {
    let mut pretend = Pretend::new();
    pretend.round(&[("kitchen-sensor", kitchen())]);
    pretend.news();

    pretend.networks.own.push(address("192.168.1.40"));
    pretend.round(&[]);
    assert_eq!(pretend.news().lost, [lost("kitchen-sensor")]);
}

#[test]
fn keeps_addresses_an_answer_that_changes_a_device_leaves_out() {
    let mut pretend = Pretend::new();
    pretend.round(&[("kitchen-sensor", kitchen())]);
    pretend.news();

    let bare = Heard {
        port: 8081,
        addresses: Vec::new(),
        ..kitchen()
    };
    pretend.round(&[("kitchen-sensor", bare)]);

    let found = &pretend.news().found[0];
    assert_eq!(
        (found.port, &found.addresses),
        (8081, &vec![address("192.168.1.40")])
    );
}

#[test]
fn keeps_a_device_as_it_was_when_it_moves_to_another_host_without_addresses() {
    let mut pretend = Pretend::new();
    pretend.round(&[("kitchen-sensor", kitchen())]);
    pretend.news();

    let bare = Heard {
        host: "new.local".to_string(),
        addresses: Vec::new(),
        ..kitchen()
    };
    pretend.round(&[("kitchen-sensor", bare.clone())]);
    let unchanged = pretend.news();
    assert!(unchanged.found.is_empty() && unchanged.lost.is_empty());

    let settled = Heard {
        addresses: vec![address("192.168.1.50")],
        ..bare
    };
    pretend.round(&[("kitchen-sensor", settled)]);
    let found = &pretend.news().found[0];
    assert_eq!(found.host, "new.local");
    assert_eq!(found.addresses, [address("192.168.1.50")]);
}

#[test]
fn answers_everything_afresh_after_more_changes_than_it_keeps() {
    let mut pretend = Pretend::new();
    for each in 0..1_001 {
        pretend.hear(&format!("sensor-{each}"), kitchen());
    }
    let from = pretend.book.position(Some(&pretend.after)).unwrap();
    pretend.book.take(pretend.now, &pretend.networks);

    assert!(pretend.book.overran(from));
    let answer = pretend.news();
    assert!(answer.full);
    assert_eq!(answer.found.len(), 1_001);
}

#[test]
fn hands_on_only_the_last_change_of_each_sighting() {
    let mut pretend = Pretend::new();
    pretend.round(&[("a", kitchen()), ("b", kitchen())]);
    pretend.book.want(&[]);
    pretend.book.want(&[SERVICE]);
    pretend.round(&[("b", kitchen())]);

    let answer = pretend.news();
    assert_eq!(names(&answer), ["b"]);
    assert_eq!(answer.lost, [lost("a")]);
}

#[test]
fn loses_what_it_found_of_a_service_no_longer_asked_for() {
    let mut pretend = Pretend::new();
    pretend.round(&[("kitchen-sensor", kitchen())]);
    pretend.news();

    let wanted = pretend.book.want(&["_other._udp"]);

    assert_eq!(wanted.removed, [SERVICE]);
    assert_eq!(wanted.added, ["_other._udp"]);
    assert_eq!(pretend.news().lost, [lost("kitchen-sensor")]);
}

#[test]
fn keeps_to_the_limits() {
    let fits = |heard: Heard, name: &str| {
        let mut pretend = Pretend::new();
        pretend.round(&[(name, heard)]);
        !pretend.news().found.is_empty()
    };
    let long = |length| "x".repeat(length);
    assert!(fits(kitchen(), &long(255)));
    assert!(!fits(kitchen(), &long(256)));
    assert!(!fits(kitchen(), ""));
    // Counted as the core counts them, in UTF-16.
    assert!(!fits(kitchen(), &"\u{1f600}".repeat(128)));

    for (host, fit) in [
        (String::new(), false),
        (long(255), true),
        (long(256), false),
    ] {
        assert_eq!(fits(Heard { host, ..kitchen() }, "a"), fit);
    }
    assert!(!fits(
        Heard {
            port: 0,
            ..kitchen()
        },
        "a"
    ));
    for (count, fit) in [(8, true), (9, false)] {
        let addresses = (0..count).map(|n| address(&format!("192.168.1.{}", 20 + n)));
        let heard = Heard {
            addresses: addresses.collect(),
            ..kitchen()
        };
        assert_eq!(fits(heard, "a"), fit, "{count} addresses");
    }

    let keys = |count: usize| {
        (0..count)
            .map(|n| (format!("k{n}"), String::new()))
            .collect()
    };
    assert!(txt_within_limits(keys(64)).is_some());
    assert!(txt_within_limits(keys(65)).is_none());
    assert!(txt_within_limits(txt(&[(&long(64), &long(255))])).is_some());
    assert!(txt_within_limits(txt(&[(&long(65), "")])).is_none());
    assert!(txt_within_limits(txt(&[("", "")])).is_none());
    assert!(txt_within_limits(txt(&[("k", &long(256))])).is_none());
    assert!(!fits(
        Heard {
            txt: None,
            ..kitchen()
        },
        "a"
    ));
}

#[test]
fn loses_a_device_whose_addresses_grow_past_the_limit() {
    let mut pretend = Pretend::new();
    pretend.round(&[("kitchen-sensor", kitchen())]);
    pretend.news();

    let too_many = Heard {
        addresses: (20..29)
            .map(|n| address(&format!("192.168.1.{n}")))
            .collect(),
        ..kitchen()
    };
    pretend.round(&[("kitchen-sensor", too_many)]);
    assert_eq!(pretend.news().lost, [lost("kitchen-sensor")]);
}

#[test]
fn takes_only_so_many_of_thousands_of_names() {
    let mut pretend = Pretend::new();
    for each in 0..10_000 {
        pretend.hear(&format!("sensor-{each}"), kitchen());
    }
    pretend.book.take(pretend.now, &pretend.networks);
    assert_eq!(pretend.book.answer(None).found.len(), 2_048);
}

#[test]
fn keeps_one_services_names_from_crowding_out_anothers() {
    let mut pretend = Pretend::new();
    pretend.book.want(&[SERVICE, "_other._udp"]);
    for each in 0..2_048 {
        pretend.hear(&format!("sensor-{each}"), kitchen());
    }
    pretend.book.take(pretend.now, &pretend.networks);
    pretend
        .book
        .hear("_other._udp", "lamp", kitchen(), pretend.now);
    pretend.book.take(pretend.now, &pretend.networks);
    let found = pretend.book.answer(None).found;
    assert!(found.iter().any(|sighting| sighting.name == "lamp"));
}

#[test]
fn keeps_no_more_in_all_than_the_core_takes() {
    let mut pretend = Pretend::new();
    let services: Vec<String> = (0..11).map(|n| format!("_kind{n}._tcp")).collect();
    let services: Vec<&str> = services.iter().map(String::as_str).collect();
    pretend.book.want(&services);
    for service in &services {
        for each in 0..1_000 {
            let name = format!("sensor-{each}");
            pretend.book.hear(service, &name, kitchen(), pretend.now);
        }
    }
    pretend.book.take(pretend.now, &pretend.networks);
    assert_eq!(pretend.book.answer(None).found.len(), 8_192);
}

#[test]
fn writes_control_characters_in_names_as_javascript_does() {
    let mut pretend = Pretend::new();
    let heard = Heard {
        txt: Some(Txt(txt(&[("note", "\u{0}\u{1f}")]))),
        ..kitchen()
    };
    pretend.round(&[("a\u{1}\u{8}\t\n\u{c}\r\"\\\u{e9}\u{2028}\u{7f}", heard)]);
    let json = pretend.news().to_json();

    assert!(json.contains("\"name\":\"a\\u0001\\b\\t\\n\\f\\r\\\"\\\\\u{e9}\u{2028}\u{7f}\""));
    assert!(json.contains(r#""txt":{"note":"\u0000\u001f"}"#));
}

#[test]
fn knows_a_service_type() {
    for service in ["_example._tcp", "_a._udp", "_companion-link._tcp"] {
        assert!(is_service_type(service), "{service}");
    }
    let long = format!("_{}._tcp", "a".repeat(64));
    for text in [
        "example",
        "_Example._tcp",
        "_-a._tcp",
        "_a-._tcp",
        "_._tcp",
        "_a._sctp",
        "_a._tcp.local.",
        long.as_str(),
    ] {
        assert!(!is_service_type(text), "{text}");
    }
}
