//! The time zones' rules, which come with this program: every system answers
//! alike, also one whose own rules are old or missing.

use std::sync::LazyLock;

use jiff::Timestamp;
use jiff::tz::TimeZoneDatabase;

static ZONES: LazyLock<TimeZoneDatabase> = LazyLock::new(TimeZoneDatabase::bundled);

/// The calendar repeats every 400 years, and the rules' last changes with it.
const REPEATS_MS: i64 = 146_097 * 86_400_000;

/// The seconds east of UTC in a zone at a moment in ms, or none for a zone the
/// rules don't name.
pub fn offset(zone: &[u8], ms: f64) -> Option<i32> {
    let zone = std::str::from_utf8(zone).ok()?;
    // Its stand-in for a system without a zone, which nobody lives in.
    if zone.eq_ignore_ascii_case("Factory") {
        return None;
    }
    let zone = ZONES.get(zone).ok()?;
    // The years the rules can be asked about end at 9999, and begin before any.
    let last = Timestamp::MAX.as_millisecond();
    let ms = ms.floor() as i64;
    let over = ms.saturating_sub(last).max(0) as u64;
    let ms = ms - over.div_ceil(REPEATS_MS as u64) as i64 * REPEATS_MS;
    let at = Timestamp::from_millisecond(ms).unwrap_or(Timestamp::MIN);
    Some(zone.to_offset(at).seconds())
}

#[cfg(test)]
mod tests {
    use super::offset;

    #[test]
    fn a_zones_clocks_change_on_the_second() {
        // 26 October 2025, 01:00 UTC.
        let change = 1_761_440_400_000.0;
        assert_eq!(offset(b"Europe/Zurich", change - 0.5), Some(7200));
        assert_eq!(offset(b"Europe/Zurich", change), Some(3600));
        // Far from any rule, and long before there were any.
        assert_eq!(offset(b"UTC", f64::INFINITY), Some(0));
        assert_eq!(offset(b"Europe/Zurich", 8.64e15), Some(7200));
        assert_eq!(offset(b"Europe/Zurich", -8.64e15), Some(2048));
        assert_eq!(offset(b"europe/zurich", f64::NAN), Some(3600));
    }

    #[test]
    fn only_a_zones_name_is_one() {
        for name in [
            "",
            "Mars/Base",
            "Factory",
            "../../etc/passwd",
            "Europe/Zurich ",
            "+01:00",
            "CET-1",
        ] {
            assert_eq!(offset(name.as_bytes(), 0.0), None, "{name}");
        }
        assert_eq!(offset(&[0xff], 0.0), None);
    }
}
