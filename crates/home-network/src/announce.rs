//! The home announces itself on the network as `_sanctum._tcp`, so apps list
//! it and nobody types an address. The service points at the core, which is
//! what clients talk to.

use mdns_sd::ServiceInfo;

/// The service type a home is announced as.
pub const SERVICE: &str = "_sanctum._tcp";

/// What is announced.
#[derive(Clone, Debug)]
pub struct Announcement {
    /// The service type, `SERVICE` for a home.
    pub service: String,
    /// The instance name, renamed when another has it.
    pub name: String,
    /// The host's id.
    pub host_id: String,
    /// The home the core serves; none until the core reports it.
    pub home_id: Option<String>,
    /// Whether someone has claimed the host.
    pub claimed: bool,
    /// The core's port.
    pub port: u16,
}

impl Announcement {
    // `id` is the host's, and `home` the home's: apps follow a home by its id
    // onto another host.
    pub(crate) fn txt_record(&self) -> Vec<(&str, &str)> {
        let mut txt = vec![("id", self.host_id.as_str())];
        if let Some(home) = self.home_id.as_deref().filter(|home| !home.is_empty()) {
            txt.push(("home", home));
        }
        txt.push(("claimed", if self.claimed { "1" } else { "0" }));
        txt
    }

    // A host name of the home's own, told apart by part of the host's id.
    // Its instance name's would be `Sanctum.local`, which is the computer's
    // where it is named Sanctum: its own system answers for that name, and a
    // second answer could rename the computer.
    fn host_name(&self) -> String {
        let id: String = self
            .host_id
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .take(8)
            .collect();
        format!("sanctum-{}.local.", id.to_ascii_lowercase())
    }

    /// The service as the mDNS library takes it, on the addresses of
    /// whichever interfaces it uses.
    pub(crate) fn info(&self) -> mdns_sd::Result<ServiceInfo> {
        let host = self.host_name();
        let info = ServiceInfo::new(
            &format!("{}.local.", self.service),
            &self.name,
            &host,
            "",
            self.port,
            &self.txt_record()[..],
        )?;
        Ok(info.enable_addr_auto())
    }
}
