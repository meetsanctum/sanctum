use std::net::Ipv4Addr;

use crate::addresses::{HostNetworks, Subnet, is_home_address};
use crate::announce::{Announcement, SERVICE};
use crate::interfaces::{Interface, host_networks, networks_of};

pub(crate) fn address(text: &str) -> Ipv4Addr {
    text.parse().unwrap()
}

pub(crate) fn subnet(at: &str, netmask: &str) -> Subnet {
    Subnet {
        address: address(at),
        netmask: address(netmask),
    }
}

/// A host on 192.168.1.0/24 with a container network.
pub(crate) fn networks() -> HostNetworks {
    HostNetworks {
        home: vec![subnet("192.168.1.10", "255.255.255.0")],
        own: ["192.168.1.10", "172.17.0.1", "127.0.0.1"]
            .map(address)
            .to_vec(),
        virtual_subnets: vec![subnet("172.17.0.1", "255.255.0.0")],
    }
}

// A Linux container bridge with nothing on it is down, and keeps its address.
#[test]
fn keeps_the_hosts_own_addresses_on_interfaces_that_are_down() {
    let interface = |at: &str, up, physical| Interface {
        address: address(at),
        netmask: address("255.255.255.0"),
        loopback: false,
        up,
        physical,
    };
    let networks = networks_of([
        interface("172.17.0.1", false, false),
        interface("192.168.1.10", true, true),
        interface("192.168.2.10", false, true),
    ]);

    assert_eq!(
        networks.own,
        ["172.17.0.1", "192.168.1.10", "192.168.2.10"].map(address)
    );
    assert_eq!(
        networks.virtual_subnets,
        [subnet("172.17.0.1", "255.255.255.0")]
    );
    assert_eq!(networks.home, [subnet("192.168.1.10", "255.255.255.0")]);
    assert!(!is_home_address(address("172.17.0.1"), &networks));
}

#[test]
fn hands_an_app_only_addresses_of_the_homes_networks() {
    for (what, at, home) in [
        ("a device on the home's network", "192.168.1.40", true),
        ("the host itself", "192.168.1.10", false),
        ("the subnet's own address", "192.168.1.0", false),
        ("the subnet's broadcast", "192.168.1.255", false),
        ("another of the home's networks", "192.168.2.40", true),
        ("a home network numbered from 10", "10.0.20.15", true),
        ("a home network numbered from 172.16", "172.20.4.8", true),
        ("the first address in 10/8", "10.0.0.0", true),
        ("the last address in 10/8", "10.255.255.255", true),
        ("the address before 10/8", "9.255.255.255", false),
        ("the address after 10/8", "11.0.0.0", false),
        ("the first address in 172.16/12", "172.16.0.0", true),
        ("the last address in 172.16/12", "172.31.255.255", true),
        ("the address before 172.16/12", "172.15.255.255", false),
        ("the address after 172.16/12", "172.32.0.0", false),
        ("the first address in 192.168/16", "192.168.0.0", true),
        ("the last address in 192.168/16", "192.168.255.255", true),
        ("the address before 192.168/16", "192.167.255.255", false),
        ("the address after 192.168/16", "192.169.0.0", false),
        ("a container", "172.17.0.5", false),
        ("a public address", "203.0.113.7", false),
        ("a carrier's shared address", "100.64.0.9", false),
        ("loopback", "127.0.0.1", false),
        ("link-local", "169.254.1.1", false),
        ("multicast", "224.0.0.251", false),
        ("the limited broadcast", "255.255.255.255", false),
        ("unspecified", "0.0.0.0", false),
    ] {
        assert_eq!(
            is_home_address(address(at), &networks()),
            home,
            "{what}: {at}"
        );
    }
}

#[test]
fn accepts_an_address_usable_on_any_overlapping_subnet() {
    let mut home = vec![
        subnet("192.168.3.10", "255.255.255.0"),
        subnet("192.168.0.10", "255.255.0.0"),
    ];
    for _ in 0..2 {
        let overlapping = HostNetworks {
            home: home.clone(),
            ..networks()
        };
        for (at, usable) in [
            ("192.168.3.0", true),
            ("192.168.3.255", true),
            ("192.168.0.0", false),
            ("192.168.255.255", false),
        ] {
            assert_eq!(is_home_address(address(at), &overlapping), usable, "{at}");
        }
        home.reverse();
    }
}

#[test]
fn announces_the_host_whether_it_is_claimed_and_the_home() {
    let mut announcement = Announcement {
        service: SERVICE.to_string(),
        name: "Sanctum".to_string(),
        host_id: "b0x".to_string(),
        home_id: None,
        claimed: false,
        port: 4100,
    };
    assert_eq!(announcement.txt_record(), [("id", "b0x"), ("claimed", "0")]);
    announcement.claimed = true;
    announcement.home_id = Some("h0me".to_string());
    assert_eq!(
        announcement.txt_record(),
        [("id", "b0x"), ("home", "h0me"), ("claimed", "1")]
    );
}

#[test]
fn announces_a_host_name_of_its_own() {
    let announcement = Announcement {
        service: SERVICE.to_string(),
        name: "Sanctum".to_string(),
        host_id: "1F2E3D4C-5b6a-4788".to_string(),
        home_id: None,
        claimed: false,
        port: 4100,
    };
    let info = announcement.info().unwrap();
    assert_eq!(info.get_hostname(), "sanctum-1f2e3d4c.local.");
}

#[test]
fn finds_a_physical_network_on_a_ci_machine() {
    let networks = host_networks();
    // Each system decides which interfaces are physical its own way, and CI's
    // machines, on each, have one.
    if std::env::var_os("CI").is_some() {
        assert!(!networks.home.is_empty(), "no physical network found");
    }
    assert!(
        networks
            .home
            .iter()
            .all(|subnet| !subnet.address.is_loopback() && networks.own.contains(&subnet.address))
    );
}
