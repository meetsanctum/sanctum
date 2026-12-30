//! The addresses and subnets of the computer's network interfaces.

use std::net::{IpAddr, Ipv4Addr};

use sanctum_platform::network::is_physical;

use crate::addresses::{HostNetworks, Subnet};

/// One IPv4 address of a network interface.
pub(crate) struct Interface {
    pub address: Ipv4Addr,
    pub netmask: Ipv4Addr,
    pub loopback: bool,
    pub up: bool,
    pub physical: bool,
}

/// The networks the computer is on now.
pub(crate) fn host_networks() -> HostNetworks {
    let interfaces = if_addrs::get_if_addrs().unwrap_or_default();
    networks_of(interfaces.into_iter().filter_map(|interface| {
        let if_addrs::IfAddr::V4(ref v4) = interface.addr else {
            return None;
        };
        Some(Interface {
            address: v4.ip,
            netmask: v4.netmask,
            loopback: interface.is_loopback(),
            up: interface.is_oper_up(),
            physical: is_physical(&interface.name, interface.index.unwrap_or(0)),
        })
    }))
}

pub(crate) fn networks_of(interfaces: impl IntoIterator<Item = Interface>) -> HostNetworks {
    let mut networks = HostNetworks::default();
    for interface in interfaces {
        // An interface that is down keeps its address, as a container bridge
        // with nothing on it does: it is the host's, and no device's.
        networks.own.push(interface.address);
        if interface.loopback {
            continue;
        }
        let subnet = Subnet {
            address: interface.address,
            netmask: interface.netmask,
        };
        if !interface.physical {
            networks.virtual_subnets.push(subnet);
        } else if interface.up {
            networks.home.push(subnet);
        }
    }
    // The system lists them in no fixed order, and a change is looked for.
    networks.own.sort();
    let by_address = |subnet: &Subnet| (IpAddr::V4(subnet.address), IpAddr::V4(subnet.netmask));
    networks.home.sort_by_key(by_address);
    networks.virtual_subnets.sort_by_key(by_address);
    networks
}
