//! A device as the core hears of it, and the limits one is held to. The core
//! checks each again, as it does all the manager says.

use std::net::Ipv4Addr;
use std::time::Duration;

use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};

use crate::addresses::{HostNetworks, is_home_address};

/// One instance of a service on the home's network.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Sighting {
    /// The service type it was found under, such as `_example._tcp`.
    pub service: String,
    /// Its instance name.
    pub name: String,
    /// The host name it gives, such as `kitchen.local`.
    pub host: String,
    /// Where an app may reach it, sorted as text.
    pub addresses: Vec<Ipv4Addr>,
    /// The service's port.
    pub port: u16,
    /// Its TXT record.
    pub txt: Txt,
}

/// A sighting that is gone.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Lost {
    /// The service type it was found under.
    pub service: String,
    /// Its instance name.
    pub name: String,
}

/// A TXT record's keys and values as text, in the record's order. A key
/// without a value is empty.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Txt(pub Vec<(String, String)>);

impl Serialize for Txt {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(self.0.len()))?;
        for (key, value) in &self.0 {
            map.serialize_entry(key, value)?;
        }
        map.end()
    }
}

/// What mDNS last said of one instance.
#[derive(Clone, Debug)]
pub(crate) struct Heard {
    pub host: String,
    pub port: u16,
    pub addresses: Vec<Ipv4Addr>,
    /// None for a record over the limits, which hides the instance.
    pub txt: Option<Txt>,
}

const MAX_NAME: usize = 255;
const MAX_ADDRESSES: usize = 8;
const MAX_TXT_KEYS: usize = 64;
const MAX_TXT_KEY: usize = 64;
const MAX_TXT_VALUE: usize = 255;

// The core counts a text's length in UTF-16 code units.
fn length(text: &str) -> usize {
    text.encode_utf16().count()
}

pub(crate) fn is_name(text: &str) -> bool {
    (1..=MAX_NAME).contains(&length(text))
}

/// A TXT record within the limits, or none.
pub(crate) fn txt_within_limits(entries: Vec<(String, String)>) -> Option<Txt> {
    let within = entries.len() <= MAX_TXT_KEYS
        && entries.iter().all(|(key, value)| {
            (1..=MAX_TXT_KEY).contains(&length(key)) && length(value) <= MAX_TXT_VALUE
        });
    within.then_some(Txt(entries))
}

/// A sighting an app may be handed, or none for one with no address it may
/// reach, or over a limit.
pub(crate) fn sighting_of(
    service: &str,
    name: &str,
    heard: &Heard,
    networks: &HostNetworks,
) -> Option<Sighting> {
    let mut addresses: Vec<Ipv4Addr> = heard
        .addresses
        .iter()
        .copied()
        .filter(|address| is_home_address(*address, networks))
        .collect();
    addresses.sort_by_cached_key(Ipv4Addr::to_string);
    addresses.dedup();
    let within = is_name(name)
        && is_name(&heard.host)
        && heard.port != 0
        && (1..=MAX_ADDRESSES).contains(&addresses.len());
    let txt = heard.txt.clone().filter(|_| within)?;
    Some(Sighting {
        service: service.to_string(),
        name: name.to_string(),
        host: heard.host.clone(),
        addresses,
        port: heard.port,
        txt,
    })
}

/// Whether text is an mDNS service type, such as `_example._tcp`.
pub fn is_service_type(text: &str) -> bool {
    let Some(label) = text
        .strip_suffix("._tcp")
        .or_else(|| text.strip_suffix("._udp"))
        .and_then(|rest| rest.strip_prefix('_'))
    else {
        return false;
    };
    let plain = |byte: u8| byte.is_ascii_lowercase() || byte.is_ascii_digit();
    let bytes = label.as_bytes();
    (1..=63).contains(&bytes.len())
        && plain(bytes[0])
        && plain(bytes[bytes.len() - 1])
        && bytes.iter().all(|&byte| plain(byte) || byte == b'-')
}

/// How long a sighting goes unseen before it is lost.
pub(crate) const STALE: Duration = Duration::from_secs(10 * 60);
