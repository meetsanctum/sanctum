//! What differs between systems here: which of the computer's network
//! interfaces are physical. Virtual ones, such as a container's or a VPN's,
//! are left out, so the home never advertises an address only they can reach.

use std::net::IpAddr;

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

// Linux says where each interface's device is: the virtual ones are under
// /virtual/. It lists interfaces that are down too, so Wi-Fi that connects
// later is still covered. Elsewhere, such as on macOS, the name tells.
#[cfg(not(windows))]
pub(crate) fn is_physical(name: &str, _index: u32) -> bool {
    const DEVICES: &str = "/sys/class/net";
    if std::fs::metadata(DEVICES).is_err() {
        return !is_virtual_name(name);
    }
    std::fs::canonicalize(format!("{DEVICES}/{name}"))
        .is_ok_and(|path| !path.to_string_lossy().contains("/virtual/"))
}

#[cfg_attr(windows, allow(dead_code))]
pub(crate) fn is_virtual_name(name: &str) -> bool {
    const VIRTUAL: [&str; 18] = [
        "lo",
        "docker",
        "br-",
        "veth",
        "virbr",
        "cni",
        "flannel",
        "tailscale",
        "wg",
        "tun",
        "tap",
        "utun",
        "awdl",
        "llw",
        "bridge",
        "anpi",
        "gif",
        "stf",
    ];
    VIRTUAL.iter().any(|prefix| name.starts_with(prefix))
}

// Windows names adapters as people do, "Ethernet" or "Wi-Fi", so the adapter's
// own flags and hardware address tell. Listing them is not free, and each
// address is asked about, so the list is kept for a moment.
#[cfg(windows)]
pub(crate) fn is_physical(_name: &str, index: u32) -> bool {
    use std::sync::Mutex;
    use std::time::{Duration, Instant};

    static LISTED: Mutex<Option<(Instant, Vec<u32>)>> = Mutex::new(None);
    let mut listed = LISTED
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if listed
        .as_ref()
        .is_none_or(|(at, _)| at.elapsed() > Duration::from_secs(2))
    {
        let physical = netdev::get_interfaces()
            .iter()
            .filter(|interface| interface.is_physical())
            .map(|interface| interface.index)
            .collect();
        *listed = Some((Instant::now(), physical));
    }
    listed
        .as_ref()
        .is_some_and(|(_, physical)| physical.contains(&index))
}
