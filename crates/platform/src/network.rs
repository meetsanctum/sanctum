//! Physical network interfaces, leaving out loopback, containers and VPNs.

// Linux says where each interface's device is: the virtual ones are under
// /virtual/. It lists interfaces that are down too, so Wi-Fi that connects
// later is still covered. Elsewhere, such as on macOS, the name tells.
/// Whether the named and indexed interface reaches a physical network.
#[cfg(not(windows))]
pub fn is_physical(name: &str, _index: u32) -> bool {
    const DEVICES: &str = "/sys/class/net";
    if std::fs::metadata(DEVICES).is_err() {
        return !is_virtual_name(name);
    }
    std::fs::canonicalize(format!("{DEVICES}/{name}"))
        .is_ok_and(|path| !path.to_string_lossy().contains("/virtual/"))
}

#[cfg_attr(windows, allow(dead_code))]
fn is_virtual_name(name: &str) -> bool {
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
/// Whether the named and indexed interface reaches a physical network.
#[cfg(windows)]
pub fn is_physical(_name: &str, index: u32) -> bool {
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

#[cfg(test)]
mod tests {
    use super::is_virtual_name;

    #[test]
    fn leaves_loopback_vpns_and_containers_out_by_name() {
        for name in [
            "lo0",
            "docker0",
            "br-1a2b",
            "veth12",
            "utun3",
            "awdl0",
            "bridge100",
            "tailscale0",
            "wg0",
        ] {
            assert!(is_virtual_name(name), "{name}");
        }
        for name in ["en0", "en7", "eth0", "enp3s0", "wlan0", "wlp2s0"] {
            assert!(!is_virtual_name(name), "{name}");
        }
    }
}
