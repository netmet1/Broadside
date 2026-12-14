//! Timestamps, on the `time` crate.
//!
//! These used to come from chrono, which RustSec marked unmaintained
//! (RUSTSEC-2026-0543). The strings are written into the database and the
//! JSONL logs next to rows chrono wrote, and some columns are sorted as text,
//! so `now_rfc3339` reproduces chrono's `Utc::now().to_rfc3339()` exactly:
//! `+00:00` rather than `Z`, and the fraction of a second with 0, 3, 6 or 9
//! digits, the fewest that hold every non-zero digit.

use time::{OffsetDateTime, UtcOffset};

/// The current time in UTC as RFC 3339, e.g. `2026-12-05T13:45:12.123456700+00:00`.
pub fn now_rfc3339() -> String {
    rfc3339(OffsetDateTime::now_utc())
}

fn rfc3339(t: OffsetDateTime) -> String {
    let t = t.to_offset(UtcOffset::UTC);
    let n = t.nanosecond();
    let frac = if n == 0 {
        String::new()
    } else if n.is_multiple_of(1_000_000) {
        format!(".{:03}", n / 1_000_000)
    } else if n.is_multiple_of(1_000) {
        format!(".{:06}", n / 1_000)
    } else {
        format!(".{n:09}")
    };
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}{frac}+00:00",
        t.year(),
        u8::from(t.month()),
        t.day(),
        t.hour(),
        t.minute(),
        t.second(),
    )
}

/// The current time in UTC as `YYYYMMDD-HHMMSS`, for a file name when the
/// app's own local stamp is not available (see `valid_stamp`).
pub fn utc_stamp() -> String {
    let t = OffsetDateTime::now_utc();
    format!(
        "{:04}{:02}{:02}-{:02}{:02}{:02}",
        t.year(),
        u8::from(t.month()),
        t.day(),
        t.hour(),
        t.minute(),
        t.second(),
    )
}

/// A `YYYYMMDD-HHMMSS` stamp handed in by the frontend, which knows the
/// local time zone on every platform (the `time` crate cannot read the local
/// offset once a process has more than one thread on macOS or Linux). It goes
/// into a file name, so only that exact shape is accepted: 8 digits, a dash,
/// 6 digits.
pub fn valid_stamp(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 15
        && b[8] == b'-'
        && b.iter()
            .enumerate()
            .all(|(i, c)| i == 8 || c.is_ascii_digit())
}

#[cfg(test)]
mod tests {
    use super::*;
    use time::macros::datetime;

    #[test]
    fn rfc3339_is_the_shape_chrono_wrote() {
        // The four fraction widths chrono's to_rfc3339 picks (SecondsFormat::AutoSi).
        assert_eq!(rfc3339(datetime!(2026-12-05 13:45:12 UTC)), "2026-12-05T13:45:12+00:00");
        assert_eq!(
            rfc3339(datetime!(2026-12-05 13:45:12.5 UTC)),
            "2026-12-05T13:45:12.500+00:00"
        );
        assert_eq!(
            rfc3339(datetime!(2026-12-05 13:45:12.000_250 UTC)),
            "2026-12-05T13:45:12.000250+00:00"
        );
        assert_eq!(
            rfc3339(datetime!(2026-01-02 03:04:05.123_456_7 UTC)),
            "2026-01-02T03:04:05.123456700+00:00"
        );
        // A time in another offset is written as UTC.
        assert_eq!(
            rfc3339(datetime!(2026-12-05 01:00:00 +02:00)),
            "2026-12-04T23:00:00+00:00"
        );
    }

    #[test]
    fn now_parses_back_as_rfc3339() {
        let s = now_rfc3339();
        assert!(s.ends_with("+00:00"), "{s}");
        assert!(
            OffsetDateTime::parse(&s, &time::format_description::well_known::Rfc3339).is_ok(),
            "{s}"
        );
    }

    #[test]
    fn only_a_plain_stamp_goes_into_a_file_name() {
        assert!(valid_stamp("20261205-134512"));
        assert!(valid_stamp(&utc_stamp()));
        for bad in [
            "",
            "2026125-134512",
            "20261205134512",
            "20261205-13451a",
            "20261205-134512x",
            "../../etc-passwd",
            "20261205/134512",
        ] {
            assert!(!valid_stamp(bad), "{bad}");
        }
    }
}
