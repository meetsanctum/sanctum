//! What an app may reach on the home's network, and what is never a device.

use std::net::{Ipv4Addr, SocketAddrV4};

use if_addrs::IfAddr;
use serde::Deserialize;

/// Whether an address can be a device's.
pub type IsDevice = fn(Ipv4Addr) -> bool;

/// What one app may reach: these addresses, on these ports.
#[derive(Debug, Deserialize)]
pub struct Reach {
    /// Rises with each change.
    pub count: u64,
    // The standard library reads an address only as four decimal numbers
    // without leading zeros.
    addresses: Vec<Ipv4Addr>,
    ports: Vec<Ports>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum Ports {
    One(u16),
    /// Both ends included.
    Range(u16, u16),
}

impl Reach {
    pub fn allows(&self, to: SocketAddrV4) -> bool {
        self.addresses.contains(to.ip())
            && self.ports.iter().any(|ports| match *ports {
                Ports::One(port) => port == to.port(),
                Ports::Range(from, last) => (from..=last).contains(&to.port()),
            })
    }
}

/// Where an app asks to connect to, or none for anything not written as an
/// address always is, and for a port that isn't one.
pub fn destination(address: &[u8], port: f64) -> Option<SocketAddrV4> {
    let address: Ipv4Addr = std::str::from_utf8(address).ok()?.parse().ok()?;
    let whole = port as u16;
    (whole != 0 && f64::from(whole) == port).then(|| SocketAddrV4::new(address, whole))
}

/// Whether an address can be a device's, whatever an order says: not one that
/// names no single device, nor this computer, as it is on its networks now.
pub fn is_device(address: Ipv4Addr) -> bool {
    // Unknown networks could hold the address.
    let Ok(interfaces) = if_addrs::get_if_addrs() else {
        return false;
    };
    is_device_on(
        address,
        interfaces.into_iter().map(|interface| interface.addr),
    )
}

fn is_device_on(address: Ipv4Addr, interfaces: impl IntoIterator<Item = IfAddr>) -> bool {
    names_a_device(address)
        && interfaces.into_iter().all(|interface| match interface {
            IfAddr::V4(own) => !is_taken(address, own.ip, own.netmask),
            IfAddr::V6(_) => true,
        })
}

fn names_a_device(address: Ipv4Addr) -> bool {
    let first = address.octets()[0];
    // "This network", loopback, the addresses computers give themselves,
    // multicast and what is reserved, the broadcast address among it.
    first != 0 && first < 224 && !address.is_loopback() && !address.is_link_local()
}

/// Whether an address is this computer's own on one of its networks, or that
/// network's own or its broadcast.
fn is_taken(address: Ipv4Addr, own: Ipv4Addr, netmask: Ipv4Addr) -> bool {
    let (address, own, mask) = (address.to_bits(), own.to_bits(), netmask.to_bits());
    if address == own {
        return true;
    }
    let on_it = address & mask == own & mask;
    // Networks of one or two addresses have neither.
    on_it && mask.count_zeros() > 1 && (address & !mask == 0 || address | mask == u32::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn address(text: &str) -> Ipv4Addr {
        text.parse().unwrap()
    }

    #[test]
    fn an_address_and_a_port_are_written_one_way() {
        let to = destination(b"192.168.1.20", 80.0).unwrap();
        assert_eq!(to.to_string(), "192.168.1.20:80");
        for odd in [
            "",
            " ",
            "192.168.1.20 ",
            " 192.168.1.20",
            "192.168.1.20.",
            "192.168.1",
            "192.168.276",
            "3232235796",
            "0xc0a80114",
            "0xc0.0xa8.1.20",
            "0300.0250.1.20",
            "192.168.01.20",
            "192.168.1.020",
            "192.168.1.256",
            "192.168.1.20:80",
            "192.168.1.20/32",
            "192.168.1.20\0",
            "::ffff:192.168.1.20",
            "[::ffff:192.168.1.20]",
            "::1",
            "localhost",
            "device.local",
            "１92.168.1.20",
            "192。168。1。20",
            "+192.168.1.20",
            "192.168.1.-20",
            "192.168..20",
        ] {
            assert_eq!(destination(odd.as_bytes(), 80.0), None, "{odd:?}");
        }
        assert_eq!(destination(b"192.168.1.\xff", 80.0), None);
        for odd in [
            0.0,
            -0.0,
            -80.0,
            80.5,
            65_536.0,
            65_616.0,
            4_294_967_376.0,
            1e300,
            f64::NAN,
            f64::INFINITY,
            f64::NEG_INFINITY,
        ] {
            assert_eq!(destination(b"192.168.1.20", odd), None, "{odd}");
        }
    }

    #[test]
    fn a_reach_allows_its_addresses_on_its_ports_only() {
        let reach: Reach = serde_json::from_str(
            r#"{"count":1,"addresses":["192.168.1.20"],"ports":[80,[50000,50002]]}"#,
        )
        .unwrap();
        for (to, allowed) in [
            ("192.168.1.20:80", true),
            ("192.168.1.20:50000", true),
            ("192.168.1.20:50002", true),
            ("192.168.1.20:81", false),
            ("192.168.1.20:49999", false),
            ("192.168.1.20:50003", false),
            ("192.168.1.21:80", false),
        ] {
            assert_eq!(reach.allows(to.parse().unwrap()), allowed, "{to}");
        }
    }

    #[test]
    fn an_order_writes_them_one_way_too() {
        for odd in [
            r#"{"count":1,"addresses":["010.0.0.1"],"ports":[80]}"#,
            r#"{"count":1,"addresses":["::ffff:10.0.0.1"],"ports":[80]}"#,
            r#"{"count":1,"addresses":[167772161],"ports":[80]}"#,
            r#"{"count":1,"addresses":["10.0.0.1"],"ports":[80.5]}"#,
            r#"{"count":1,"addresses":["10.0.0.1"],"ports":["80"]}"#,
            r#"{"count":1,"addresses":["10.0.0.1"],"ports":[65536]}"#,
            r#"{"count":1,"addresses":["10.0.0.1"],"ports":[[1,2,3]]}"#,
            r#"{"count":-1,"addresses":["10.0.0.1"],"ports":[80]}"#,
            r#"{"addresses":["10.0.0.1"],"ports":[80]}"#,
            r#"{"count":1,"ports":[80]}"#,
            r#"{"count":1,"addresses":["10.0.0.1"]}"#,
        ] {
            assert!(serde_json::from_str::<Reach>(odd).is_err(), "{odd}");
        }
    }

    #[test]
    fn some_addresses_are_never_a_device() {
        for never in [
            "0.0.0.0",
            "0.1.2.3",
            "127.0.0.1",
            "127.255.255.254",
            "169.254.1.1",
            "169.254.169.254",
            "224.0.0.251",
            "239.255.255.250",
            "240.0.0.1",
            "255.255.255.255",
        ] {
            assert!(!is_device(address(never)), "{never}");
        }
        for interface in if_addrs::get_if_addrs().unwrap() {
            if let IfAddr::V4(own) = interface.addr {
                assert!(!is_device(own.ip), "{}", own.ip);
            }
        }
    }

    #[test]
    fn devices_on_and_beyond_this_computers_network_are_allowed() {
        let own = IfAddr::V4(if_addrs::Ifv4Addr {
            ip: address("192.168.1.5"),
            netmask: address("255.255.255.0"),
            prefixlen: 24,
            broadcast: Some(address("192.168.1.255")),
        });
        for allowed in ["192.168.1.20", "192.168.2.20", "192.168.2.255"] {
            assert!(is_device_on(address(allowed), [own.clone()]), "{allowed}");
        }
        for denied in ["192.168.1.5", "192.168.1.0", "192.168.1.255", "127.0.0.1"] {
            assert!(!is_device_on(address(denied), [own.clone()]), "{denied}");
        }
    }

    #[test]
    fn a_networks_own_addresses_are_taken() {
        let on = |address_of: &str, own: &str, mask: &str| {
            is_taken(address(address_of), address(own), address(mask))
        };
        let mask = "255.255.255.0";
        assert!(on("192.168.1.5", "192.168.1.5", mask));
        assert!(on("192.168.1.0", "192.168.1.5", mask));
        assert!(on("192.168.1.255", "192.168.1.5", mask));
        assert!(!on("192.168.1.6", "192.168.1.5", mask));
        assert!(!on("192.168.3.255", "192.168.1.5", mask));
        assert!(!on("192.168.1.255", "192.168.0.5", "255.255.252.0"));
        assert!(on("192.168.3.255", "192.168.0.5", "255.255.252.0"));
        // A link of two, as to a router or a VPN.
        assert!(!on("10.0.0.0", "10.0.0.1", "255.255.255.254"));
        assert!(!on("10.0.0.2", "10.0.0.1", "255.255.255.255"));
        assert!(on("10.0.0.1", "10.0.0.1", "255.255.255.255"));
    }
}
