//! The addresses and subnets of the computer's network interfaces.

use std::net::IpAddr;

use sanctum_platform::network::is_physical;

use crate::addresses::{HostNetworks, Subnet};

/// The networks the computer is on now.
pub(crate) fn host_networks() -> HostNetworks {
    let mut networks = HostNetworks::default();
    for interface in if_addrs::get_if_addrs().unwrap_or_default() {
        let if_addrs::IfAddr::V4(ref v4) = interface.addr else {
            continue;
        };
        if !interface.is_oper_up() {
            continue;
        }
        networks.own.push(v4.ip);
        if interface.is_loopback() {
            continue;
        }
        let subnet = Subnet {
            address: v4.ip,
            netmask: v4.netmask,
        };
        if is_physical(&interface.name, interface.index.unwrap_or(0)) {
            networks.home.push(subnet);
        } else {
            networks.virtual_subnets.push(subnet);
        }
    }
    // The system lists them in no fixed order, and a change is looked for.
    networks.own.sort();
    let by_address = |subnet: &Subnet| (IpAddr::V4(subnet.address), IpAddr::V4(subnet.netmask));
    networks.home.sort_by_key(by_address);
    networks.virtual_subnets.sort_by_key(by_address);
    networks
}
