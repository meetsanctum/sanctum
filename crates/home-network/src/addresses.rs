//! Which addresses an app may be handed: those of devices on the home's own
//! networks.
//!
//! IPv4 addresses only, never the host's own or those of a virtual network
//! of the host's, such as a virtual machine's or a container's. On the host's
//! own subnets, an address must be usable on at least one: neither that
//! subnet's own address nor its broadcast. Beyond those subnets, any address
//! in the private ranges is kept, as the host does not know the routed
//! subnets' masks. Many homes keep their devices on a network apart from the
//! host's and forward mDNS between the two, and a device that moves between
//! them keeps its place in the home. Whether it answers there is the router's
//! to decide.

use std::net::Ipv4Addr;

/// A subnet, as an interface's address and mask.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Subnet {
    pub address: Ipv4Addr,
    pub netmask: Ipv4Addr,
}

impl Subnet {
    fn contains(&self, address: Ipv4Addr) -> bool {
        let mask = u32::from(self.netmask);
        u32::from(address) & mask == u32::from(self.address) & mask
    }
}

/// What the host's own interfaces say of the networks it is on.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct HostNetworks {
    /// Its physical interfaces' subnets, where the home's devices are.
    pub home: Vec<Subnet>,
    /// Every address of its own.
    pub own: Vec<Ipv4Addr>,
    /// Its virtual interfaces' subnets.
    pub virtual_subnets: Vec<Subnet>,
}

/// Whether an app may be handed an address.
pub(crate) fn is_home_address(address: Ipv4Addr, networks: &HostNetworks) -> bool {
    let first = address.octets()[0];
    // 0.0.0.0/8, loopback, link-local, multicast and reserved addresses, the
    // limited broadcast among them.
    if first == 0 || first >= 224 || address.is_loopback() || address.is_link_local() {
        return false;
    }
    if networks.own.contains(&address)
        || networks
            .virtual_subnets
            .iter()
            .any(|subnet| subnet.contains(address))
    {
        return false;
    }
    let mut on_link = networks
        .home
        .iter()
        .filter(|subnet| subnet.contains(address))
        .peekable();
    if on_link.peek().is_some() {
        return on_link.any(|subnet| {
            let mask = u32::from(subnet.netmask);
            let number = u32::from(address);
            // Neither the subnet's own address nor its broadcast.
            number & !mask != 0 && number | mask != u32::MAX
        });
    }
    // Another of the home's networks, which the host reaches through its
    // router.
    address.is_private()
}
