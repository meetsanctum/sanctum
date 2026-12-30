use std::sync::atomic::{AtomicU32, Ordering};

use p256::pkcs8::EncodePublicKey;
use x509_cert::der::pem;
use x509_cert::ext::pkix::BasicConstraints as Constraints;

use super::*;

const HOST_ID: &str = "6b0f6f4e-2a52-4f8e-9a51-1d1d1f6e6e73";
/// 28 October 2026, 12:00.
const NOW: u64 = 1_793_188_800;

fn right(at: u64) -> Now {
    Now { at, is_right: true }
}

fn unsure(at: u64) -> Now {
    Now {
        at,
        is_right: false,
    }
}

/// A folder of its own, removed when dropped.
struct Folder(PathBuf);

impl Folder {
    fn new() -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let next = NEXT.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!("sm-ca-{}-{next}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        Self(path)
    }

    fn open(&self, now: Now) -> io::Result<Authority> {
        Authority::open(&self.0, HOST_ID, now)
    }

    fn ca_file(&self) -> PathBuf {
        self.0.join("host-ca.json")
    }

    fn stored(&self) -> Stored {
        files::read(&self.ca_file()).unwrap().unwrap()
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn names() -> Names {
    Names {
        dns: vec!["sanctum-dev.local".into(), "localhost".into()],
        addresses: ["192.168.1.20", "127.0.0.1", "::1"]
            .map(|own| own.parse().unwrap())
            .into(),
    }
}

fn core_key() -> String {
    let key = SigningKey::try_generate().unwrap();
    key.verifying_key()
        .to_public_key_pem(LineEnding::LF)
        .unwrap()
}

/// A key's bytes that name another curve than P-256.
fn on_another_curve(key: &[u8]) -> Vec<u8> {
    const P256: [u8; 8] = [0x2a, 0x86, 0x48, 0xce, 0x3d, 3, 1, 7];
    let mut key = key.to_vec();
    let at = key.windows(8).position(|bytes| bytes == P256).unwrap();
    key[at + 7] = 6;
    key
}

fn parsed(pem: &str) -> Certificate {
    Certificate::from_pem(pem).unwrap()
}

fn dates(pem: &str) -> (u64, u64) {
    let certificate = parsed(pem);
    let validity = certificate.tbs_certificate().validity();
    (
        validity.not_before.to_unix_duration().as_secs(),
        validity.not_after.to_unix_duration().as_secs(),
    )
}

fn public_key(pem: &str) -> x509_cert::spki::SubjectPublicKeyInfoOwned {
    parsed(pem)
        .tbs_certificate()
        .subject_public_key_info()
        .clone()
}

fn issue(ca: &Authority, now: Now) -> Issued {
    ca.sign(&core_key(), &names(), now).unwrap()
}

#[test]
fn the_ca_is_made_once_and_is_the_same_after_a_restart() {
    let folder = Folder::new();
    let pem = folder.open(unsure(NOW)).unwrap().certificate();

    assert_eq!(folder.open(unsure(NOW + DAY)).unwrap().certificate(), pem);
    let certificate = parsed(&pem);
    let own = certificate.tbs_certificate();
    assert_eq!(
        own.subject().to_string(),
        "O=Sanctum,CN=Sanctum Host CA 6b0f6f4e"
    );
    let (critical, constraints) = own.get_extension::<Constraints>().unwrap().unwrap();
    assert!(critical && constraints.ca);
    assert_eq!(constraints.path_len_constraint, Some(0));
    let (from, to) = dates(&pem);
    assert_eq!(from, NOW - DAY);
    // 28 October 2046, 12:00.
    assert_eq!(to, 2_424_340_800);
}

#[test]
fn a_certificate_dated_past_2049_can_be_read() {
    let folder = Folder::new();
    // 1 January 2036.
    let ca = folder.open(unsure(2_082_758_400)).unwrap();

    // 1 January 2056.
    assert_eq!(dates(&ca.certificate()).1, 2_713_910_400);
    folder.open(unsure(NOW)).unwrap();
}

#[test]
fn a_damaged_ca_file_is_said_and_left_as_it_is() {
    let folder = Folder::new();
    let other = Folder::new();
    folder.open(unsure(NOW)).unwrap();
    other.open(unsure(NOW)).unwrap();
    let whole = std::fs::read_to_string(folder.ca_file()).unwrap();
    let (mine, others) = (folder.stored(), other.stored());
    let file = |certificate: &str, key: &str| {
        serde_json::json!({ "certificate": certificate, "key": key }).to_string()
    };
    // The same certificate with another signature.
    let mut forged = parsed(&mine.certificate).to_der().unwrap();
    *forged.last_mut().unwrap() ^= 1;
    let forged = <Certificate as x509_cert::der::Decode>::from_der(&forged)
        .unwrap()
        .to_pem(LineEnding::LF)
        .unwrap();
    let key = SigningKey::from_pkcs8_pem(&mine.key).unwrap();
    let key = on_another_curve(key.to_pkcs8_der().unwrap().as_bytes());
    let other_curve = pem::encode_string("PRIVATE KEY", LineEnding::LF, &key).unwrap();

    for (damaged, why) in [
        (String::new(), "line 1, column 0"),
        (whole[..whole.len() / 2].into(), "is damaged"),
        (serde_json::to_string(&mine.key).unwrap(), "is damaged"),
        ("{}".into(), "is damaged"),
        (file("", &mine.key), "holds no certificate"),
        (file(&mine.certificate, "no key"), "holds no P-256 key"),
        (file(&mine.certificate, &other_curve), "holds no P-256 key"),
        (file(&mine.certificate, &others.key), "does not match"),
        (file(&forged, &mine.key), "isn't signed by its key"),
    ] {
        std::fs::write(folder.ca_file(), &damaged).unwrap();

        let error = folder.open(unsure(NOW)).err().expect(why);

        assert_eq!(error.kind(), io::ErrorKind::InvalidData, "{error}");
        assert!(error.to_string().contains(why), "{why}: {error}");
        assert!(!error.to_string().contains("PRIVATE"), "{error}");
        let left = std::fs::read_to_string(folder.ca_file()).unwrap();
        assert_eq!(left, damaged);
    }
}

#[test]
fn what_a_power_cut_left_half_written_is_no_ca() {
    let folder = Folder::new();
    std::fs::write(folder.0.join("host-ca.json.partial"), "{\"certif").unwrap();

    let ca = folder.open(unsure(NOW)).unwrap();

    assert_eq!(folder.stored().certificate, ca.certificate());
}

#[test]
fn only_this_person_can_read_the_ca_file() {
    let folder = Folder::new();
    // Left by a write that was cut short, and open to others.
    std::fs::write(folder.0.join("host-ca.json.partial"), "").unwrap();
    folder.open(unsure(NOW)).unwrap();

    sanctum_platform::test_support::assert_private_file(folder.ca_file());
}

#[test]
fn the_cores_certificate_is_for_90_days_an_hour_back_and_its_names() {
    let folder = Folder::new();
    let ca = folder.open(unsure(NOW)).unwrap();
    let key = core_key();

    let issued = ca.sign(&key, &names(), unsure(NOW)).unwrap();

    assert_eq!(issued.ca, ca.certificate());
    assert_eq!(issued.not_after, "2027-01-26T12:00:00Z");
    assert_eq!(dates(&issued.certificate), (NOW - HOUR, NOW + 90 * DAY));
    let expected = VerifyingKey::from_public_key_pem(&key).unwrap();
    assert_eq!(
        public_key(&issued.certificate),
        SubjectPublicKeyInfo::from_key(&expected).unwrap()
    );
    let certificate = parsed(&issued.certificate);
    let authority = public_key(&issued.ca).to_der().unwrap();
    let authority = VerifyingKey::from_public_key_der(&authority).unwrap();
    let signature = DerSignature::from_bytes(certificate.signature().raw_bytes()).unwrap();
    authority
        .verify(&certificate.tbs_certificate().to_der().unwrap(), &signature)
        .unwrap();
    let own = certificate.tbs_certificate();
    assert_eq!(own.subject().to_string(), "CN=sanctum-dev.local");
    assert_eq!(own.issuer(), parsed(&issued.ca).tbs_certificate().subject());
    let (critical, constraints) = own.get_extension::<Constraints>().unwrap().unwrap();
    assert!(critical && !constraints.ca);
    let (_, alternatives) = own.get_extension::<SubjectAltName>().unwrap().unwrap();
    assert_eq!(alternatives.0, names().general().unwrap());
}

#[test]
fn anything_but_one_p256_public_key_is_refused() {
    let folder = Folder::new();
    let ca = folder.open(unsure(NOW)).unwrap();
    let key = core_key();
    let private = folder.stored().key;
    let p384 = "-----BEGIN PUBLIC KEY-----\n\
        MHYwEAYHKoZIzj0CAQYFK4EEACIDYgAE0VCzKgI/YfCzL7+iiknY+5axEWtivPH2\n\
        gHPZTTWaUaylwkuiAzv8TJJqqcY+12UT1vCYlqBl3eeEVoHHvJUlt2m3/oCA3IiR\n\
        SfU/sHLb5Hqs6GPcWZJvGO4EqHVh4LL6\n\
        -----END PUBLIC KEY-----\n";
    let mut off_curve = SigningKey::try_generate()
        .unwrap()
        .verifying_key()
        .to_public_key_der()
        .unwrap()
        .into_vec();
    let other_curve = on_another_curve(&off_curve);
    *off_curve.last_mut().unwrap() ^= 1;
    let [off_curve, other_curve] = [off_curve, other_curve]
        .map(|key| pem::encode_string("PUBLIC KEY", LineEnding::LF, &key).unwrap());

    for refused in [
        "",
        "not a key",
        p384,
        &other_curve,
        &off_curve,
        &private,
        &format!("{key}{}", core_key()),
        &format!("{key}{}", " ".repeat(KEY_BYTES)),
    ] {
        let answer = ca.sign(refused, &names(), unsure(NOW));
        assert!(matches!(answer, Err(Refusal::Key)), "{refused:.60}");
    }
    ca.sign(&key, &names(), unsure(NOW)).unwrap();
}

#[test]
fn dates_never_go_back_while_the_clock_may_be_wrong() {
    let folder = Folder::new();
    issue(&folder.open(unsure(NOW)).unwrap(), unsure(NOW));

    // A power cut, and the clock restarts a year behind.
    let behind = unsure(NOW - 365 * DAY);
    let issued = issue(&folder.open(behind).unwrap(), behind);

    assert_eq!(dates(&issued.certificate), (NOW - HOUR, NOW + 90 * DAY));
}

#[test]
fn a_right_clock_is_followed_back_from_a_signing_that_ran_ahead() {
    let folder = Folder::new();
    let ca = folder.open(unsure(NOW)).unwrap();
    issue(&ca, unsure(NOW + 30 * DAY));

    let issued = issue(&ca, right(NOW));

    assert_eq!(dates(&issued.certificate).0, NOW - HOUR);
    // And kept for the next start.
    let again = issue(&folder.open(unsure(0)).unwrap(), unsure(0));
    assert_eq!(dates(&again.certificate).0, NOW - HOUR);
}

#[test]
fn a_damaged_note_of_the_last_signing_stops_nothing() {
    let folder = Folder::new();
    std::fs::write(folder.0.join("signing.json"), "{").unwrap();

    let issued = issue(&folder.open(unsure(NOW)).unwrap(), unsure(NOW));

    assert_eq!(dates(&issued.certificate).0, NOW - HOUR);
}

#[test]
fn a_disk_that_takes_nothing_stops_no_signing() {
    let folder = Folder::new();
    // A clock that ran ahead, so that the CA is to be signed again too.
    let ca = folder.open(unsure(NOW + 365 * DAY)).unwrap();
    let before = ca.certificate();
    // In the way of what is written before it takes a file's place.
    let blocked = ["signing.json.partial", "host-ca.json.partial"].map(|name| {
        let path = folder.0.join(name);
        std::fs::create_dir(&path).unwrap();
        path
    });

    let issued = issue(&ca, right(NOW));

    assert_eq!(dates(&issued.certificate).0, NOW - HOUR);
    assert_ne!(issued.ca, before);
    assert_eq!(public_key(&issued.ca), public_key(&before));
    assert!(!folder.0.join("signing.json").exists());
    // Remembered all the same, by a clock that restarted behind.
    assert_eq!(dates(&issue(&ca, unsure(0)).certificate).0, NOW - HOUR);
    for path in blocked {
        std::fs::remove_dir(path).unwrap();
    }
    // Kept as soon as there is room, and the CA is whole on the disk.
    issue(&ca, unsure(0));
    let restarted = folder.open(unsure(0)).unwrap();
    assert_eq!(restarted.certificate(), before);
    assert_eq!(
        dates(&issue(&restarted, unsure(0)).certificate).0,
        NOW - HOUR
    );
}

#[test]
fn a_ca_that_cannot_be_kept_is_not_made() {
    let folder = Folder::new();
    std::fs::create_dir(folder.0.join("host-ca.json.partial")).unwrap();

    assert!(folder.open(right(NOW)).is_err());
}

#[test]
fn a_right_clock_signs_the_cas_key_again_when_its_dates_were_wrong_or_end() {
    // Made by a clock that ran a year ahead, and one that ends within a year.
    for made in [NOW + 365 * DAY, NOW - 19 * 365 * DAY - 10 * DAY] {
        let folder = Folder::new();
        let ca = folder.open(unsure(made)).unwrap();
        let before = ca.certificate();
        // Not by a clock that may be wrong.
        issue(&ca, unsure(NOW));
        assert_eq!(ca.certificate(), before);

        let issued = issue(&ca, right(NOW));

        assert_ne!(issued.ca, before);
        assert_eq!(dates(&issued.ca).0, NOW - DAY);
        // The same key and name: the pin holds.
        assert_eq!(public_key(&issued.ca), public_key(&before));
        let subject = |pem: &str| parsed(pem).tbs_certificate().subject().clone();
        assert_eq!(subject(&issued.ca), subject(&before));
        assert_eq!(folder.open(right(NOW)).unwrap().certificate(), issued.ca);
        // And no more than once.
        assert_eq!(issue(&ca, right(NOW + DAY)).ca, issued.ca);
    }
}

#[test]
fn the_host_has_its_loopback_names_and_no_link_local_ones() {
    let names = Names::of_host();

    assert_eq!(names.dns.last().unwrap(), "localhost");
    for own in ["127.0.0.1", "::1"] {
        assert!(names.addresses.contains(&own.parse().unwrap()));
    }
    assert!(!names.addresses.iter().any(|own| is_link_local(*own)));
    names.general().unwrap();
}

#[test]
fn a_reset_makes_a_new_ca_that_is_kept() {
    let folder = Folder::new();
    let ca = folder.open(unsure(NOW)).unwrap();
    let before = ca.certificate();

    ca.replace(unsure(NOW)).unwrap();

    assert_ne!(public_key(&ca.certificate()), public_key(&before));
    let restarted = folder.open(unsure(NOW)).unwrap();
    assert_eq!(restarted.certificate(), ca.certificate());

    // One that can't be kept isn't used either.
    let kept = ca.certificate();
    std::fs::create_dir(folder.0.join("host-ca.json.partial")).unwrap();
    assert!(ca.replace(unsure(NOW)).is_err());
    assert_eq!(ca.certificate(), kept);
}
