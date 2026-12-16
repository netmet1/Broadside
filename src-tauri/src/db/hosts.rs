use rusqlite::{ffi, params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

fn map_label_unique(label: &str, e: rusqlite::Error) -> AppError {
    if let rusqlite::Error::SqliteFailure(ref se, Some(ref msg)) = e {
        if se.extended_code == ffi::SQLITE_CONSTRAINT_UNIQUE
            && msg.contains("hosts.label")
        {
            return AppError::InvalidInput(format!(
                r#"A host with label "{}" already exists"#,
                label
            ));
        }
    }
    AppError::Db(e)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Host {
    pub id: i64,
    pub label: String,
    pub hostname: String,
    pub port: u16,
    pub username: String,
    pub color: String,
    pub linux_flavor: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub auth_method: Option<String>,
    pub key_path: Option<String>,
    pub has_sudo_password: bool,
    /// Optional free-text grouping tag (migration 12).
    pub tag: Option<String>,
    /// The login shell last seen on this host (migration 14), e.g. `bash` or
    /// `fish`. Backend-written after a successful connect, so it is absent from
    /// [`HostInput`] exactly like `has_sudo_password`. `None` means not probed.
    pub login_shell: Option<String>,
    /// What Broadside decided it could send this host (migration 19): one of
    /// `full` | `parse_safe` | `unsupported` | `unreadable`, `None` until it has
    /// been probed. Backend-written, like `login_shell`.
    ///
    /// Separate from `login_shell` because that column is held to the shell
    /// alphabet and so cannot hold `rc.initial`, and because both silent cases
    /// leave it `None` while meaning quite different things to the operator.
    pub shell_capability: Option<String>,
    /// The operator's standing override (migration 19): `auto` | `always` |
    /// `never`, `None` meaning auto. The one shell field the *form* writes.
    pub shell_integration: Option<String>,
    /// When the last attempt to reach this host failed (migration 20), RFC3339.
    /// `None` means the last attempt succeeded, or that nobody has tried.
    /// Backend-written from every connect path, like `login_shell`.
    pub connect_failed_at: Option<String>,
    /// How often a closed pane asks this host whether it is back, in seconds
    /// (migration 21). `None` means the default, [`DEFAULT_PROBE_INTERVAL_SECS`];
    /// [`PROBE_INTERVAL_OFF`] means don't ask at all.
    ///
    /// Form-written, like `shell_integration`, and through its own setter for
    /// the same reason: it is not part of what identifies or reaches a host, so
    /// a CSV import that never heard of it should leave it alone rather than
    /// write a value it invented.
    pub probe_interval_secs: Option<u16>,
    /// This host's terminal background (migration 30), `#rrggbb`, or `None` to
    /// follow the app theme. Form-written through its own setter, like
    /// `probe_interval_secs`: a CSV import never heard of it. A stored value
    /// that is not a six-digit hex reads as `None`, so a hand-edited or restored
    /// database can only ever hand the pane a color or nothing.
    pub terminal_bg: Option<String>,
}

/// A terminal background Broadside will paint: `#` and exactly six hex digits.
///
/// Six only, unlike the tab color's three-or-six, because the pane derives its
/// text and palette from the color's lightness and a single strict shape keeps
/// that sum in one form. Shared with `db::shell_profiles`.
pub(crate) fn is_terminal_bg(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s[1..].chars().all(|c| c.is_ascii_hexdigit())
}

/// How often a closed pane asks a host whether it is back, when nobody has said
/// otherwise. Three seconds is fast enough to catch a reboot on the way past
/// without being a poll loop, and it is the number the window length is quoted
/// against: two minutes of history is 40 probes at this interval.
pub const DEFAULT_PROBE_INTERVAL_SECS: u16 = 3;
/// The range the form offers, and the range the setter holds anything to.
pub const MIN_PROBE_INTERVAL_SECS: u16 = 1;
pub const MAX_PROBE_INTERVAL_SECS: u16 = 10;
/// Turned off for this host: no probing, and no pill on its closed panes.
///
/// Zero is the sentinel rather than a fourth column or a nullable pair because
/// zero seconds is not an interval anyone could mean: an interval of nought is a
/// spin loop, so the only sane reading of it is "don't". It sits outside
/// [`MIN_PROBE_INTERVAL_SECS`] deliberately, and every clamp below has to admit
/// it by name rather than by range, which is the point: a value that arrives
/// out of range is still rounded into the range, and only an exact zero is off.
pub const PROBE_INTERVAL_OFF: u16 = 0;

/// Hold a stored interval to something usable: an exact zero is "off" and
/// passes through, anything else is rounded into the offered range.
///
/// Shared by the reader and the writer so a value cannot mean one thing on the
/// way in and another on the way out.
fn clamp_probe_interval(secs: i64) -> u16 {
    if secs == PROBE_INTERVAL_OFF as i64 {
        return PROBE_INTERVAL_OFF;
    }
    secs.clamp(MIN_PROBE_INTERVAL_SECS as i64, MAX_PROBE_INTERVAL_SECS as i64) as u16
}

#[derive(Debug, Clone, Deserialize)]
pub struct HostInput {
    pub label: String,
    pub hostname: String,
    pub port: u16,
    pub username: String,
    pub color: String,
    pub tag: Option<String>,
    pub linux_flavor: Option<String>,
    pub notes: Option<String>,
}

fn from_row(row: &Row) -> rusqlite::Result<Host> {
    Ok(Host {
        id: row.get(0)?,
        label: row.get(1)?,
        hostname: row.get(2)?,
        port: row.get::<_, i64>(3)? as u16,
        username: row.get(4)?,
        color: row.get(5)?,
        linux_flavor: row.get(6)?,
        notes: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
        auth_method: row.get(10)?,
        key_path: row.get(11)?,
        has_sudo_password: row.get::<_, i64>(12)? != 0,
        tag: row.get(13)?,
        login_shell: row.get(14)?,
        shell_capability: row.get(15)?,
        shell_integration: row.get(16)?,
        connect_failed_at: row.get(17)?,
        probe_interval_secs: row.get::<_, Option<i64>>(18)?.map(clamp_probe_interval),
        terminal_bg: row
            .get::<_, Option<String>>(19)?
            .filter(|c| is_terminal_bg(c)),
    })
}

const SELECT_COLS: &str =
    "id, label, hostname, port, username, color, linux_flavor, notes, created_at, updated_at, auth_method, key_path, has_sudo_password, tag, login_shell, shell_capability, shell_integration, connect_failed_at, probe_interval_secs, terminal_bg";

fn validate(input: &HostInput) -> AppResult<()> {
    if input.label.trim().is_empty() {
        return Err(AppError::InvalidInput("label is required".into()));
    }
    if input.hostname.trim().is_empty() {
        return Err(AppError::InvalidInput("hostname is required".into()));
    }
    if input.username.trim().is_empty() {
        return Err(AppError::InvalidInput("username is required".into()));
    }
    if input.port == 0 {
        return Err(AppError::InvalidInput("port must be 1-65535".into()));
    }
    if !is_hex_color(&input.color) {
        return Err(AppError::InvalidInput(
            "color must be a hex string like #aabbcc".into(),
        ));
    }
    Ok(())
}

fn is_hex_color(s: &str) -> bool {
    if !s.starts_with('#') {
        return false;
    }
    let rest = &s[1..];
    matches!(rest.len(), 3 | 6) && rest.chars().all(|c| c.is_ascii_hexdigit())
}

/// In the operator's own order (migration 25), dragged on the Hosts table.
/// The label breaks a tie, which only rows written before that order existed
/// (or by a test) can have.
pub fn list_all(conn: &Connection) -> AppResult<Vec<Host>> {
    let sql = format!(
        "SELECT {SELECT_COLS} FROM hosts ORDER BY sort_order ASC, label COLLATE NOCASE ASC, id ASC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], from_row)?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn get(conn: &Connection, id: i64) -> AppResult<Host> {
    let sql = format!("SELECT {SELECT_COLS} FROM hosts WHERE id = ?1");
    let mut stmt = conn.prepare(&sql)?;
    stmt.query_row(params![id], from_row)
        .optional()?
        .ok_or(AppError::HostNotFound(id))
}

pub fn set_auth_method(
    conn: &Connection,
    id: i64,
    auth_method: Option<&str>,
    key_path: Option<&str>,
) -> AppResult<()> {
    let now = crate::clock::now_rfc3339();
    let affected = conn.execute(
        "UPDATE hosts SET auth_method = ?1, key_path = ?2, updated_at = ?3 WHERE id = ?4",
        params![auth_method, key_path, now, id],
    )?;
    if affected == 0 {
        return Err(AppError::HostNotFound(id));
    }
    Ok(())
}

pub fn set_has_sudo_password(conn: &Connection, id: i64, value: bool) -> AppResult<()> {
    let now = crate::clock::now_rfc3339();
    let affected = conn.execute(
        "UPDATE hosts SET has_sudo_password = ?1, updated_at = ?2 WHERE id = ?3",
        params![value as i64, now, id],
    )?;
    if affected == 0 {
        return Err(AppError::HostNotFound(id));
    }
    Ok(())
}

/// Records the login shell seen on the last successful connect (X4). Not part
/// of `update`, so saving the host form never clobbers a probed value with a
/// stale one. A host that has gone away is not an error here: this is called
/// from connect paths where failing the connect over a bookkeeping write would
/// be the wrong trade.
///
/// `None` clears the column, and callers pass it: the field means "what the
/// last completed connect could read", so a connect that could not read it has
/// to erase the old answer rather than let it stand. Without that a wrong value
/// written once is worn forever, which is what happened to the host that went
/// on naming a line of its own rc file long after the probe that misread it was
/// fixed.
///
/// A name that cannot be a shell's (pfSense's `rc.initial`, the console menu
/// that really is the account's `$SHELL`) is stored as `None` no matter who
/// writes it. Migrations 17 and 18 each cleaned such names out of the column
/// once; holding the setter to the same alphabet is what stops a third one
/// being needed.
/// The capability is written in the same statement, from the same probe, for
/// the reason the two columns exist separately at all: the name is filtered to
/// the shell alphabet and the capability is not, so `rc.initial` stores as
/// `(NULL, 'unsupported')` and an unanswered probe as `(NULL, 'unreadable')`.
/// Writing them apart would let those two drift into agreeing.
///
/// What is stored is what the *probe* determined, before the per-host override.
/// The override lives in its own column and is applied when a session opens and
/// when the row is drawn, so turning it off again reveals the real answer
/// underneath rather than a value overwritten while it was on.
pub fn set_login_shell(
    conn: &Connection,
    id: i64,
    shell: Option<&str>,
    capability: crate::ssh::ShellCapability,
) -> AppResult<()> {
    let shell = shell.filter(|name| crate::ssh::is_shell_name(name));
    let now = crate::clock::now_rfc3339();
    conn.execute(
        "UPDATE hosts SET login_shell = ?1, shell_capability = ?2, updated_at = ?3 WHERE id = ?4",
        params![shell, capability.as_str(), now, id],
    )?;
    Ok(())
}

/// Records whether the last attempt to reach this host failed.
///
/// Called from every path that finds out, and from both directions: a failure
/// marks the host, and the next connection that works anywhere in the app
/// clears it. That is the whole contract -- "red until it answers" -- and it is
/// why this is stored rather than held in the page that drew the button.
///
/// `updated_at` is deliberately left alone. It means the host *record* was
/// edited, and a machine being down is not an edit to it.
///
/// Like `set_login_shell`, a host that has been deleted mid-flight is not an
/// error: bookkeeping must never fail the connection it is describing.
pub fn set_connect_failed(conn: &Connection, id: i64, failed: bool) -> AppResult<()> {
    let at = failed.then(|| crate::clock::now_rfc3339());
    conn.execute(
        "UPDATE hosts SET connect_failed_at = ?1 WHERE id = ?2",
        params![at, id],
    )?;
    Ok(())
}

/// The operator's standing override for this host. Written only from the host
/// form, and kept out of [`update`] so saving the form for any other reason
/// cannot disturb it.
pub fn set_shell_integration(conn: &Connection, id: i64, pref: Option<&str>) -> AppResult<()> {
    // Anything unrecognised is stored as NULL rather than rejected: the column
    // is read through `ShellIntegrationPref::from_stored`, which treats NULL and
    // nonsense alike as `Auto`, and a bad value should not be able to sit in the
    // database looking meaningful.
    let pref = pref.filter(|p| matches!(*p, "auto" | "always" | "never"));
    let now = crate::clock::now_rfc3339();
    conn.execute(
        "UPDATE hosts SET shell_integration = ?1, updated_at = ?2 WHERE id = ?3",
        params![pref, now, id],
    )?;
    Ok(())
}

/// How often a closed pane asks this host whether it is back. Written only from
/// the host form, like [`set_shell_integration`], and kept out of [`update`] for
/// the same reason.
///
/// Three things can be stored: `None` clears the column back to the default, an
/// exact [`PROBE_INTERVAL_OFF`] turns the check off for this host, and anything
/// else is clamped into 1-10 rather than rejected. The form cannot send anything
/// outside that, so the clamp is guarding against a database edited by hand or
/// written by a later build, and in both cases a working probe at a sane
/// interval beats a failed save.
pub fn set_probe_interval(conn: &Connection, id: i64, secs: Option<u16>) -> AppResult<()> {
    let secs = secs.map(|s| clamp_probe_interval(s as i64) as i64);
    let now = crate::clock::now_rfc3339();
    let affected = conn.execute(
        "UPDATE hosts SET probe_interval_secs = ?1, updated_at = ?2 WHERE id = ?3",
        params![secs, now, id],
    )?;
    if affected == 0 {
        return Err(AppError::HostNotFound(id));
    }
    Ok(())
}

/// Set or clear this host's terminal background. `None` (or an empty string)
/// clears it, so the host's panes follow the theme again.
pub fn set_terminal_bg(conn: &Connection, id: i64, color: Option<&str>) -> AppResult<()> {
    let color = color.map(str::trim).filter(|c| !c.is_empty());
    if let Some(c) = color {
        if !is_terminal_bg(c) {
            return Err(AppError::InvalidInput(
                "terminal background must be #rrggbb or empty".into(),
            ));
        }
    }
    let now = crate::clock::now_rfc3339();
    let affected = conn.execute(
        "UPDATE hosts SET terminal_bg = ?1, updated_at = ?2 WHERE id = ?3",
        params![color.map(str::to_ascii_lowercase), now, id],
    )?;
    if affected == 0 {
        return Err(AppError::HostNotFound(id));
    }
    Ok(())
}

/// A new host goes to the end of the list. An import calls this once per row,
/// so a file's hosts arrive in the file's order.
pub fn create(conn: &Connection, input: HostInput) -> AppResult<Host> {
    validate(&input)?;
    let now = crate::clock::now_rfc3339();
    let label = input.label.trim();
    conn.execute(
        "INSERT INTO hosts (label, hostname, port, username, color, linux_flavor, notes, tag, created_at, updated_at, sort_order)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9,
                 (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM hosts))",
        params![
            label,
            input.hostname.trim(),
            input.port as i64,
            input.username.trim(),
            input.color,
            input.linux_flavor,
            input.notes,
            input.tag,
            now,
        ],
    )
    .map_err(|e| map_label_unique(label, e))?;
    let id = conn.last_insert_rowid();
    get(conn, id)
}

pub fn update(conn: &Connection, id: i64, input: HostInput) -> AppResult<Host> {
    validate(&input)?;
    let now = crate::clock::now_rfc3339();
    let label = input.label.trim();
    let affected = conn
        .execute(
            "UPDATE hosts
            SET label = ?1, hostname = ?2, port = ?3, username = ?4, color = ?5,
                linux_flavor = ?6, notes = ?7, tag = ?8, updated_at = ?9
          WHERE id = ?10",
            params![
                label,
                input.hostname.trim(),
                input.port as i64,
                input.username.trim(),
                input.color,
                input.linux_flavor,
                input.notes,
                input.tag,
                now,
                id,
            ],
        )
        .map_err(|e| map_label_unique(label, e))?;
    if affected == 0 {
        return Err(AppError::HostNotFound(id));
    }
    get(conn, id)
}

/// Deletes a host, and re-points the launch profiles that opened it (see
/// [`crate::db::shell_profiles::orphan_deleted_host`]) in the same transaction.
pub fn delete(conn: &Connection, id: i64) -> AppResult<()> {
    let tx = conn.unchecked_transaction()?;
    let label: Option<String> = tx
        .query_row("SELECT label FROM hosts WHERE id = ?1", params![id], |r| {
            r.get(0)
        })
        .optional()?;
    let Some(label) = label else {
        return Err(AppError::HostNotFound(id));
    };
    tx.execute("DELETE FROM hosts WHERE id = ?1", params![id])?;
    crate::db::shell_profiles::orphan_deleted_host(&tx, id, &label)?;
    tx.commit()?;
    Ok(())
}

/// Rewrites the order after a drag: `ids` first, in the order given, then any
/// host the list did not mention, in its existing order. Tolerant of a stale
/// list (a host added or deleted elsewhere in the meantime) rather than refusing
/// the drag the operator just made. Dense integers from 0.
pub fn reorder(conn: &Connection, ids: &[i64]) -> AppResult<()> {
    let tx = conn.unchecked_transaction()?;
    let current: Vec<i64> = list_all(&tx)?.into_iter().map(|h| h.id).collect();
    let mut order: Vec<i64> = Vec::with_capacity(current.len());
    for id in ids {
        if current.contains(id) && !order.contains(id) {
            order.push(*id);
        }
    }
    for id in &current {
        if !order.contains(id) {
            order.push(*id);
        }
    }
    for (i, id) in order.iter().enumerate() {
        tx.execute(
            "UPDATE hosts SET sort_order = ?1 WHERE id = ?2",
            params![i as i64, id],
        )?;
    }
    tx.commit()?;
    Ok(())
}

/// Deletes every host row and returns the number removed. Backs the Settings
/// "Danger Zone" destroy action; stored credentials are cleared separately
/// (and first) by the command layer because keyring keys are derived from the
/// host id. Unlike `delete`, an empty table is not an error; wiping zero hosts
/// is a valid outcome.
pub fn delete_all(conn: &Connection) -> AppResult<usize> {
    let tx = conn.unchecked_transaction()?;
    let n = tx.execute("DELETE FROM hosts", [])?;
    crate::db::shell_profiles::orphan_dangling_ssh(&tx)?;
    tx.commit()?;
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;

    fn sample() -> HostInput {
        HostInput {
            label: "web-01".into(),
            hostname: "web01.example.com".into(),
            port: 22,
            username: "root".into(),
            color: "#3366ff".into(),
            tag: None,
            linux_flavor: Some("ubuntu".into()),
            notes: None,
        }
    }

    #[test]
    fn create_and_list_round_trip() {
        let conn = open_in_memory().unwrap();
        let created = create(&conn, sample()).unwrap();
        assert_eq!(created.label, "web-01");
        assert_eq!(created.port, 22);
        assert!(created.id > 0);

        let all = list_all(&conn).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].id, created.id);
    }

    #[test]
    fn get_returns_host() {
        let conn = open_in_memory().unwrap();
        let created = create(&conn, sample()).unwrap();
        let fetched = get(&conn, created.id).unwrap();
        assert_eq!(fetched.label, created.label);
    }

    #[test]
    fn get_missing_returns_not_found() {
        let conn = open_in_memory().unwrap();
        let err = get(&conn, 9999).unwrap_err();
        assert!(matches!(err, AppError::HostNotFound(9999)));
    }

    #[test]
    fn tag_round_trips_and_updates() {
        let conn = open_in_memory().unwrap();
        let mut input = sample();
        input.tag = Some("prod".into());
        let created = create(&conn, input).unwrap();
        assert_eq!(created.tag.as_deref(), Some("prod"));

        let mut edit = sample();
        edit.tag = Some("staging".into());
        let updated = update(&conn, created.id, edit).unwrap();
        assert_eq!(updated.tag.as_deref(), Some("staging"));

        // Clearing the tag back to None works.
        let mut cleared = sample();
        cleared.tag = None;
        let updated = update(&conn, created.id, cleared).unwrap();
        assert_eq!(updated.tag, None);
    }

    #[test]
    fn update_changes_fields() {
        let conn = open_in_memory().unwrap();
        let created = create(&conn, sample()).unwrap();
        let mut input = sample();
        input.label = "web-01-renamed".into();
        input.port = 2222;
        let updated = update(&conn, created.id, input).unwrap();
        assert_eq!(updated.label, "web-01-renamed");
        assert_eq!(updated.port, 2222);
        assert!(updated.updated_at >= created.created_at);
    }

    #[test]
    fn update_missing_returns_not_found() {
        let conn = open_in_memory().unwrap();
        let err = update(&conn, 9999, sample()).unwrap_err();
        assert!(matches!(err, AppError::HostNotFound(9999)));
    }

    #[test]
    fn delete_removes_row() {
        let conn = open_in_memory().unwrap();
        let created = create(&conn, sample()).unwrap();
        delete(&conn, created.id).unwrap();
        let all = list_all(&conn).unwrap();
        assert!(all.is_empty());
    }

    #[test]
    fn delete_missing_returns_not_found() {
        let conn = open_in_memory().unwrap();
        let err = delete(&conn, 9999).unwrap_err();
        assert!(matches!(err, AppError::HostNotFound(9999)));
    }

    #[test]
    fn delete_all_removes_every_row_and_counts() {
        let conn = open_in_memory().unwrap();
        for label in ["web-01", "web-02", "web-03"] {
            let mut input = sample();
            input.label = label.into();
            create(&conn, input).unwrap();
        }
        let removed = delete_all(&conn).unwrap();
        assert_eq!(removed, 3);
        assert!(list_all(&conn).unwrap().is_empty());
    }

    #[test]
    fn delete_all_on_empty_table_is_ok() {
        let conn = open_in_memory().unwrap();
        assert_eq!(delete_all(&conn).unwrap(), 0);
    }

    #[test]
    fn duplicate_label_rejected_with_friendly_message() {
        let conn = open_in_memory().unwrap();
        create(&conn, sample()).unwrap();
        let err = create(&conn, sample()).unwrap_err();
        match err {
            AppError::InvalidInput(msg) => {
                assert!(msg.contains("already exists"), "got: {msg}");
                assert!(msg.contains("web-01"), "got: {msg}");
            }
            other => panic!("expected InvalidInput, got {other:?}"),
        }
    }

    #[test]
    fn rename_to_existing_label_rejected_with_friendly_message() {
        let conn = open_in_memory().unwrap();
        let a = create(&conn, sample()).unwrap();
        let mut other = sample();
        other.label = "web-02".into();
        let b = create(&conn, other).unwrap();
        let _ = a;
        // Try to rename b to a's label
        let mut conflict = sample();
        conflict.label = "web-01".into();
        let err = update(&conn, b.id, conflict).unwrap_err();
        assert!(matches!(err, AppError::InvalidInput(ref m) if m.contains("web-01")));
    }

    #[test]
    fn empty_label_rejected() {
        let conn = open_in_memory().unwrap();
        let mut input = sample();
        input.label = "   ".into();
        let err = create(&conn, input).unwrap_err();
        assert!(matches!(err, AppError::InvalidInput(_)));
    }

    #[test]
    fn empty_hostname_rejected() {
        let conn = open_in_memory().unwrap();
        let mut input = sample();
        input.hostname = "".into();
        let err = create(&conn, input).unwrap_err();
        assert!(matches!(err, AppError::InvalidInput(_)));
    }

    #[test]
    fn zero_port_rejected() {
        let conn = open_in_memory().unwrap();
        let mut input = sample();
        input.port = 0;
        let err = create(&conn, input).unwrap_err();
        assert!(matches!(err, AppError::InvalidInput(_)));
    }

    #[test]
    fn invalid_color_rejected() {
        let conn = open_in_memory().unwrap();
        let mut input = sample();
        input.color = "not-a-color".into();
        let err = create(&conn, input).unwrap_err();
        assert!(matches!(err, AppError::InvalidInput(_)));
    }

    #[test]
    fn terminal_bg_is_set_cleared_and_held_to_six_digit_hex() {
        let conn = open_in_memory().unwrap();
        let h = create(&conn, sample()).unwrap();
        assert_eq!(h.terminal_bg, None, "a new host follows the theme");

        set_terminal_bg(&conn, h.id, Some(" #1A2B3C ")).unwrap();
        assert_eq!(get(&conn, h.id).unwrap().terminal_bg.as_deref(), Some("#1a2b3c"));

        for bad in ["#abc", "red", "#12345g", "#1234567", "1a2b3c", "#1a2b3c;x"] {
            assert!(set_terminal_bg(&conn, h.id, Some(bad)).is_err(), "{bad}");
        }
        assert_eq!(get(&conn, h.id).unwrap().terminal_bg.as_deref(), Some("#1a2b3c"));

        set_terminal_bg(&conn, h.id, Some("")).unwrap();
        assert_eq!(get(&conn, h.id).unwrap().terminal_bg, None);
        set_terminal_bg(&conn, h.id, Some("#000000")).unwrap();
        set_terminal_bg(&conn, h.id, None).unwrap();
        assert_eq!(get(&conn, h.id).unwrap().terminal_bg, None);

        assert!(matches!(
            set_terminal_bg(&conn, 9999, Some("#000000")),
            Err(AppError::HostNotFound(9999))
        ));
    }

    #[test]
    fn a_stored_terminal_bg_that_is_not_hex_reads_as_none() {
        // A restored or hand-edited database never passed the setter.
        let conn = open_in_memory().unwrap();
        let h = create(&conn, sample()).unwrap();
        conn.execute(
            "UPDATE hosts SET terminal_bg = 'url(x)' WHERE id = ?1",
            params![h.id],
        )
        .unwrap();
        assert_eq!(get(&conn, h.id).unwrap().terminal_bg, None);
    }

    #[test]
    fn short_hex_color_accepted() {
        let conn = open_in_memory().unwrap();
        let mut input = sample();
        input.color = "#abc".into();
        create(&conn, input).unwrap();
    }

    #[test]
    fn a_new_host_goes_to_the_end_and_a_drag_rearranges_the_list() {
        let conn = open_in_memory().unwrap();
        let mut ids = Vec::new();
        for label in ["Zeta", "alpha", "Mu"] {
            let mut h = sample();
            h.label = label.into();
            ids.push(create(&conn, h).unwrap().id);
        }
        let labels = |conn: &Connection| -> Vec<String> {
            list_all(conn).unwrap().into_iter().map(|h| h.label).collect()
        };
        assert_eq!(labels(&conn), ["Zeta", "alpha", "Mu"]);

        // Mu to the top. A stale list that forgets a host and names one that
        // is gone still lands: the missing one keeps its place after the rest.
        reorder(&conn, &[ids[2], 9999, ids[0]]).unwrap();
        assert_eq!(labels(&conn), ["Mu", "Zeta", "alpha"]);

        let mut d = sample();
        d.label = "new".into();
        create(&conn, d).unwrap();
        assert_eq!(labels(&conn), ["Mu", "Zeta", "alpha", "new"]);
    }
}
