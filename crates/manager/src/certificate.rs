//! The host's certificate authority. Its key stays in the data folder: never
//! in an answer or a log. It signs only the core's certificates, for a key the
//! core makes in memory, so whatever chains to it is this host's core. Apps
//! pin the key, not the certificate, so it is made once: a file that can't be
//! used stops the manager, rather than being replaced by a CA nobody pinned.

use std::io;
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, SystemTime};

use p256::ecdsa::signature::Verifier;
use p256::ecdsa::{DerSignature, SigningKey, VerifyingKey};
use p256::elliptic_curve::Generate;
use p256::pkcs8::{DecodePrivateKey, DecodePublicKey, EncodePrivateKey, LineEnding};
use sanctum_platform::{clock, host};
use serde::{Deserialize, Serialize};
use x509_cert::Certificate;
use x509_cert::builder::profile::BuilderProfile;
use x509_cert::builder::{self, Builder, CertificateBuilder};
use x509_cert::certificate::TbsCertificate;
use x509_cert::der::asn1::Ia5String;
use x509_cert::der::oid::db::rfc5280::ID_KP_SERVER_AUTH;
use x509_cert::der::{DateTime, DecodePem, Encode, EncodePem};
use x509_cert::ext::pkix::name::GeneralName;
use x509_cert::ext::pkix::{
    AuthorityKeyIdentifier, BasicConstraints, ExtendedKeyUsage, KeyUsage, KeyUsages,
    SubjectAltName, SubjectKeyIdentifier,
};
use x509_cert::ext::{Extension, ToExtension};
use x509_cert::name::Name;
use x509_cert::serial_number::SerialNumber;
use x509_cert::spki::{SubjectPublicKeyInfo, SubjectPublicKeyInfoRef};
use x509_cert::time::{Time, Validity};

use crate::{files, say};

const HOUR: u64 = 60 * 60;
const DAY: u64 = 24 * HOUR;
const CA_YEARS: u16 = 20;
const CORE_DAYS: u64 = 90;
/// The CA's certificate is signed again when it has less left than this.
const CA_LEFT: u64 = 365 * DAY;
/// The longest public key taken, as text. One of P-256 is under 200 bytes.
const KEY_BYTES: usize = 4096;

/// The time, in seconds since 1970, and whether the clock is known to be
/// right.
#[derive(Clone, Copy)]
pub struct Now {
    pub at: u64,
    pub is_right: bool,
}

impl Now {
    pub fn read() -> Self {
        Self {
            at: SystemTime::now()
                .duration_since(SystemTime::UNIX_EPOCH)
                .map_or(0, |since| since.as_secs()),
            is_right: clock::synchronised() == Some(true),
        }
    }
}

/// The CA as it is kept. The key is only ever in here and in `Ca`.
#[derive(Serialize, Deserialize)]
struct Stored {
    certificate: String,
    key: String,
}

/// When a certificate was last signed.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Signing {
    last_signed_at: u64,
}

struct Ca {
    certificate: Certificate,
    /// The certificate as the core gets it.
    pem: String,
    key: SigningKey,
}

/// The core's certificate and the CA's, as text.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Issued {
    pub certificate: String,
    pub ca: String,
    pub not_after: String,
}

/// Why nothing was signed.
#[derive(Debug)]
pub enum Refusal {
    /// What was sent isn't one P-256 public key.
    Key,
    Failed(io::Error),
}

pub struct Authority {
    host_id: String,
    file: PathBuf,
    signing_file: PathBuf,
    state: Mutex<State>,
}

struct State {
    ca: Ca,
    last_signed_at: u64,
    /// Whether the file has that too.
    is_noted: bool,
}

impl Authority {
    /// The CA kept in `folder`, made if there is none yet.
    pub fn open(folder: &Path, host_id: &str, now: Now) -> io::Result<Self> {
        let file = folder.join("host-ca.json");
        let signing_file = folder.join("signing.json");
        let ca = match files::read::<Stored>(&file)? {
            Some(stored) => Ca::load(&stored).map_err(|why| files::damaged(&file, why))?,
            None => Ca::create(&file, host_id, now.at)?,
        };
        // Without it only a clock that restarted behind is missed.
        let last = files::read::<Signing>(&signing_file).unwrap_or_else(|error| {
            say!("{error}; certificates are dated by the clock alone");
            None
        });
        Ok(Self {
            host_id: host_id.into(),
            file,
            signing_file,
            state: Mutex::new(State {
                ca,
                last_signed_at: last.map_or(0, |last| last.last_signed_at),
                is_noted: true,
            }),
        })
    }

    /// The CA's certificate, whose key apps pin.
    pub fn certificate(&self) -> String {
        self.lock().ca.pem.clone()
    }

    /// Signs the core's public key for the names given.
    pub fn sign(&self, public_key: &str, names: &Names, now: Now) -> Result<Issued, Refusal> {
        if public_key.len() > KEY_BYTES {
            return Err(Refusal::Key);
        }
        let key = VerifyingKey::from_public_key_pem(public_key).map_err(|_| Refusal::Key)?;
        self.issue(&key, names, now).map_err(Refusal::Failed)
    }

    fn issue(&self, key: &VerifyingKey, names: &Names, now: Now) -> io::Result<Issued> {
        let mut state = self.lock();
        // A clock not known to be right may have restarted behind, as after a
        // power cut without internet, so it never goes back from the last
        // signing. One that is right does, should that have run ahead.
        let at = if now.is_right {
            now.at
        } else {
            now.at.max(state.last_signed_at)
        };
        if at != state.last_signed_at || !state.is_noted {
            state.last_signed_at = at;
            // The home goes without HTTPS otherwise, as on a full disk, and
            // this only helps a clock that restarts behind.
            let noted = files::write(&self.signing_file, &Signing { last_signed_at: at });
            state.is_noted = noted.is_ok();
            if let Err(error) = noted {
                say!("couldn't keep when a certificate was last signed: {error}");
            }
        }
        if now.is_right && state.ca.needs_signing(at) {
            state.ca = state.ca.signed_again(&self.file, at)?;
            say!("signed the host CA's certificate again, by the corrected clock");
        }
        let ends = at + CORE_DAYS * DAY;
        let certificate = state.ca.issue(key, names, at.saturating_sub(HOUR), ends)?;
        let not_after = time(ends)?.to_date_time().to_string();
        say!("signed the core's certificate until {not_after}");
        Ok(Issued {
            certificate,
            ca: state.ca.pem.clone(),
            not_after,
        })
    }

    /// A new CA in place of this one, for a host that was reset: every app that
    /// pinned the old one checks the host again.
    pub fn replace(&self, now: Now) -> io::Result<()> {
        let mut state = self.lock();
        state.ca = Ca::create(&self.file, &self.host_id, now.at)?;
        Ok(())
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        // Whole after every step: a panic in between left the CA as it was.
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Ca {
    fn create(file: &Path, host_id: &str, at: u64) -> io::Result<Self> {
        let key = SigningKey::try_generate().map_err(io::Error::other)?;
        // Made before anyone names the home, so it carries no home's name.
        let short: String = host_id.chars().take(8).collect();
        let name = format!("O=Sanctum,CN=Sanctum Host CA {short}");
        let name = Name::from_str(&name).map_err(io::Error::other)?;
        let ca = Self::sign_own(key, name, at)?;
        ca.keep(file)?;
        say!("made a new host CA");
        Ok(ca)
    }

    /// The same key and name with new dates, which keeps the pin.
    fn signed_again(&self, file: &Path, at: u64) -> io::Result<Self> {
        let name = self.certificate.tbs_certificate().subject().clone();
        let ca = Self::sign_own(self.key.clone(), name, at)?;
        // It serves all the same: the file has the key, and the next start
        // signs it again.
        if let Err(error) = ca.keep(file) {
            say!("couldn't keep the host CA's new certificate: {error}");
        }
        Ok(ca)
    }

    fn sign_own(key: SigningKey, name: Name, at: u64) -> io::Result<Self> {
        let validity = Validity::new(time(at.saturating_sub(DAY))?, years_after(at, CA_YEARS)?);
        let public = *key.verifying_key();
        let certificate =
            build(&key, Profile::Ca(name), &public, validity).map_err(io::Error::other)?;
        Ok(Self {
            pem: certificate
                .to_pem(LineEnding::LF)
                .map_err(io::Error::other)?,
            certificate,
            key,
        })
    }

    fn keep(&self, file: &Path) -> io::Result<()> {
        let key = self
            .key
            .to_pkcs8_pem(LineEnding::LF)
            .map_err(io::Error::other)?;
        let stored = Stored {
            certificate: self.pem.clone(),
            key: key.to_string(),
        };
        files::write(file, &stored)
    }

    fn load(stored: &Stored) -> Result<Self, &'static str> {
        let certificate = Certificate::from_pem(&stored.certificate)
            .map_err(|_| "it holds no certificate of the host CA")?;
        let key = SigningKey::from_pkcs8_pem(&stored.key)
            .map_err(|_| "it holds no P-256 key of the host CA")?;
        let public = SubjectPublicKeyInfo::from_key(key.verifying_key())
            .map_err(|_| "its key can't be read")?;
        if *certificate.tbs_certificate().subject_public_key_info() != public {
            return Err("the host CA's key does not match its certificate");
        }
        let signed = certificate.tbs_certificate().to_der().ok();
        let signature = DerSignature::from_bytes(certificate.signature().raw_bytes()).ok();
        if !signed.zip(signature).is_some_and(|(signed, signature)| {
            key.verifying_key().verify(&signed, &signature).is_ok()
        }) {
            return Err("the host CA's certificate isn't signed by its key");
        }
        Ok(Self {
            pem: certificate
                .to_pem(LineEnding::LF)
                .map_err(|_| "its certificate can't be written")?,
            certificate,
            key,
        })
    }

    /// Whether the certificate hasn't started yet or ends within a year.
    fn needs_signing(&self, at: u64) -> bool {
        let validity = self.certificate.tbs_certificate().validity();
        let seconds = |time: Time| time.to_unix_duration().as_secs();
        at < seconds(validity.not_before) || seconds(validity.not_after) < at + CA_LEFT
    }

    fn issue(&self, key: &VerifyingKey, names: &Names, from: u64, to: u64) -> io::Result<String> {
        let validity = Validity::new(time(from)?, time(to)?);
        let profile = Profile::Core {
            issuer: self.certificate.tbs_certificate().subject().clone(),
            subject: Name::from_str(&format!("CN={}", names.dns[0])).map_err(io::Error::other)?,
            names: names.general().map_err(io::Error::other)?,
        };
        build(&self.key, profile, key, validity)
            .map_err(io::Error::other)?
            .to_pem(LineEnding::LF)
            .map_err(io::Error::other)
    }
}

/// `at` as a certificate dates it.
fn time(at: u64) -> io::Result<Time> {
    DateTime::from_unix_duration(Duration::from_secs(at))
        .map(Time::from)
        .map_err(io::Error::other)
}

/// The same day and time `years` after `at`.
fn years_after(at: u64, years: u16) -> io::Result<Time> {
    let from = time(at)?.to_date_time();
    // The last of February for a leap day, should the year have none.
    let day = |day| {
        let year = from.year().saturating_add(years);
        let (hour, minute, second) = (from.hour(), from.minutes(), from.seconds());
        DateTime::new(year, from.month(), day, hour, minute, second)
    };
    day(from.day())
        .or_else(|_| day(28))
        .map(Time::from)
        .map_err(io::Error::other)
}

/// The names the core's certificate carries, for tools and browsers. Apps
/// check the CA's pin, never names.
pub struct Names {
    /// Never empty: the first is the certificate's subject.
    pub dns: Vec<String>,
    pub addresses: Vec<IpAddr>,
}

impl Names {
    /// This computer's name on the network and its addresses as they are now,
    /// with the names it has for itself.
    pub fn of_host() -> Self {
        let name = host::name().unwrap_or_default();
        let name = name.split('.').next().unwrap_or_default();
        // As a name on the network is written, and short enough for a subject,
        // which holds 64 characters.
        let is_usable = (1..=58).contains(&name.len())
            && name
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-');
        let mut dns = vec!["localhost".to_owned()];
        if is_usable {
            dns.insert(0, format!("{name}.local"));
        }
        let mut addresses = Vec::new();
        for interface in if_addrs::get_if_addrs().unwrap_or_default() {
            let address = interface.ip();
            if !address.is_loopback() && !is_link_local(address) && !addresses.contains(&address) {
                addresses.push(address);
            }
        }
        addresses
            .extend(["127.0.0.1", "::1"].map(|own| IpAddr::from_str(own).expect("an address")));
        Self { dns, addresses }
    }

    fn general(&self) -> x509_cert::der::Result<Vec<GeneralName>> {
        let names = self
            .dns
            .iter()
            .map(|name| Ia5String::new(name).map(GeneralName::DnsName));
        let addresses = self.addresses.iter().map(|address| Ok((*address).into()));
        names.chain(addresses).collect()
    }
}

/// Whether an address means nothing beyond the cable it is on.
fn is_link_local(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(address) => address.is_link_local(),
        IpAddr::V6(address) => address.is_unicast_link_local(),
    }
}

/// What the two kinds of certificate say.
enum Profile {
    Ca(Name),
    Core {
        issuer: Name,
        subject: Name,
        names: Vec<GeneralName>,
    },
}

impl BuilderProfile for Profile {
    fn get_issuer(&self, subject: &Name) -> Name {
        match self {
            Self::Ca(_) => subject.clone(),
            Self::Core { issuer, .. } => issuer.clone(),
        }
    }

    fn get_subject(&self) -> Name {
        let (Self::Ca(subject) | Self::Core { subject, .. }) = self;
        subject.clone()
    }

    fn build_extensions(
        &self,
        key: SubjectPublicKeyInfoRef<'_>,
        issuer_key: SubjectPublicKeyInfoRef<'_>,
        certificate: &TbsCertificate,
    ) -> builder::Result<Vec<Extension>> {
        let subject = certificate.subject();
        let is_ca = matches!(self, Self::Ca(_));
        let constraints = BasicConstraints {
            ca: is_ca,
            // It signs no other CA.
            path_len_constraint: is_ca.then_some(0),
        };
        let usage = KeyUsage(match self {
            Self::Ca(_) => KeyUsages::KeyCertSign | KeyUsages::CRLSign,
            Self::Core { .. } => KeyUsages::DigitalSignature.into(),
        });
        let mut extensions = vec![
            constraints.to_extension(subject, &[])?,
            usage.to_extension(subject, &[])?,
        ];
        if let Self::Core { names, .. } = self {
            let server = ExtendedKeyUsage(vec![ID_KP_SERVER_AUTH]);
            let issuer = AuthorityKeyIdentifier {
                key_identifier: Some(SubjectKeyIdentifier::try_from(issuer_key)?.0),
                ..Default::default()
            };
            extensions.push(server.to_extension(subject, &[])?);
            extensions.push(SubjectAltName(names.clone()).to_extension(subject, &[])?);
            extensions.push(issuer.to_extension(subject, &[])?);
        }
        extensions.push(SubjectKeyIdentifier::try_from(key)?.to_extension(subject, &[])?);
        Ok(extensions)
    }
}

fn build(
    signer: &SigningKey,
    profile: Profile,
    key: &VerifyingKey,
    validity: Validity,
) -> builder::Result<Certificate> {
    let mut serial = [0; 16];
    getrandom::fill(&mut serial)
        .map_err(|_| builder::Error::Signature(p256::ecdsa::signature::Error::new()))?;
    // Positive, and written with no zero in front.
    serial[0] = serial[0] & 0x7f | 0x40;
    CertificateBuilder::new(
        profile,
        SerialNumber::new(&serial)?,
        validity,
        SubjectPublicKeyInfo::from_key(key)?,
    )?
    .build::<_, DerSignature>(signer)
}

#[cfg(test)]
mod tests;
