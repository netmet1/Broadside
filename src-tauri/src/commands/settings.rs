use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::State;

use super::ssh::with_db;
use crate::db::{history, hosts as host_repo, settings, DbState};
use crate::error::AppResult;
use crate::guard::{self, CoreRuleInfo, UserRule};
use crate::probe::{self, HostLatency, LocalProbe};
use crate::skilllog::{LogDetail, LogWhere};

const KEY_GUARD_RULES: &str = "guard_user_rules";
const KEY_LOCAL_PROBE: &str = "local_probe";
const KEY_MAX_SESSIONS: &str = "max_concurrent_sessions";
const KEY_DEFAULT_TIMEOUT: &str = "default_timeout_secs";
/// Above how many at once a bulk action on the Terminals page asks first.
const KEY_BULK_CONFIRM_OVER: &str = "bulk_confirm_over";
const KEY_HELP_HINTS: &str = "help_hints_enabled";
/// Global sudo password auto-fill toggle (D-065). Default on; off = stored sudo
/// passwords are never injected into interactive terminals. Public so the PTY
/// open path can read the same key when deciding whether to arm injection.
pub const KEY_SUDO_AUTOFILL: &str = "sudo_autofill_enabled";
/// Whether the connect setup line deletes its own entry from a bash history
/// that would otherwise keep it (`crate::omni::HISTORY_SCRUB`). **Off** by
/// default: deleting from a history list is a write to somebody else's machine,
/// and Broadside does not make that one for them.
pub const KEY_HISTORY_SCRUB: &str = "history_scrub_enabled";
const KEY_SHORTCUTS: &str = "shortcut_commands";
const KEY_TERMINAL_FONT_FAMILY: &str = "terminal_font_family";
const KEY_TERMINAL_FONT_SIZE: &str = "terminal_font_size";
const KEY_APP_FONT_SIZE: &str = "app_font_size";
const KEY_TERMINAL_SCROLLBACK: &str = "terminal_scrollback";
/// Where a skill run's record goes, and so whether the host is left recording
/// the skill's commands in its own shell history. Public because the skill run
/// path reads it per run: the setting takes effect on the next host to start,
/// not on the next launch.
pub const KEY_SKILL_LOG_WHERE: &str = "skill_log_where";
/// How much of a run is written down.
pub const KEY_SKILL_LOG_DETAIL: &str = "skill_log_detail";
/// How the skill log is rendered and exported. A display choice only: the file
/// is always JSONL (see [`crate::skilllog`]).
pub const KEY_SKILL_LOG_FORMAT: &str = "skill_log_format";

/// Above how many at once a bulk action on the Terminals page asks for
/// confirmation. Five, because that is about where "a handful" stops being one:
/// four panes are still a thing you meant, and six is usually a typed count that
/// got away.
///
/// One number for every bulk action on that page rather than one each. An
/// operator who has learned where "that's a lot" sits should not have to learn
/// it again per menu item, and thresholds that can drift apart do.
pub const DEFAULT_BULK_CONFIRM_OVER: u16 = 5;
/// The range the setting offers.
///
/// The floor is 1 and not 0 because 0 would mean "ask every time", including for
/// the single session that is most of what anyone does, and a confirmation on
/// every action is a confirmation nobody reads.
///
/// The ceiling is deliberately low. The setting exists to let an operator who
/// routinely opens eight shells stop being asked about it, not to let them turn
/// the guard off: past about a dozen the dialog is the only thing standing
/// between a fat-fingered count and a screen full of connections, and that is
/// exactly the case it was put there for.
pub const MIN_BULK_CONFIRM_OVER: u16 = 1;
pub const MAX_BULK_CONFIRM_OVER: u16 = 11;

/// Menlo is the Mac's; a Windows box has Consolas and never reaches it.
pub const DEFAULT_TERMINAL_FONT_FAMILY: &str = "Consolas, 'Cascadia Mono', Menlo, monospace";
pub const DEFAULT_TERMINAL_FONT_SIZE: u16 = 13;
pub const DEFAULT_APP_FONT_SIZE: u16 = 16;

/// How many lines a terminal pane keeps above the top of the screen.
///
/// xterm's own default is 1000, which is what every pane ran on until this
/// setting existed, and it is low enough that an ordinary `seq 1 70000` throws
/// away all but the last thousand lines before anyone can scroll up. 5000 is
/// the middle ground the common terminals sit around and costs roughly 12MB a
/// pane at 200 columns, because xterm holds a cell as three 32-bit words.
pub const DEFAULT_TERMINAL_SCROLLBACK: u32 = 5_000;

/// The ceiling on that. Not xterm's limit, which is far higher: it is the point
/// where a pane's buffer stops being a convenience and starts being the reason
/// the machine is out of memory. 50k lines at 200 columns is about 120MB, and
/// an operator with twenty panes open has asked for 2.4GB without being told.
pub const MAX_TERMINAL_SCROLLBACK: u32 = 50_000;

/// Where a shortcut command can run. `Ssh` covers remote SSH hosts and local
/// WSL tabs (both run Linux), and on macOS the local zsh/bash tabs, which speak
/// the same Unix language; `Local` covers local Command Prompt and PowerShell
/// tabs (on macOS, only a PowerShell custom terminal); `Both` runs in either
/// (e.g. `whoami`). Defaults to `Ssh` so shortcuts saved before scopes existed
/// (any JSON missing the field) keep their original SSH behavior.
///
/// `Serial` is a console cable, and it stands on its own: `Both` deliberately
/// does NOT reach it. "Both" has always meant both *shell languages*, Linux and
/// Windows, and the far end of a console cable speaks neither. Offering
/// `whoami` down a wire to a switch would be offering a command that cannot
/// work, and doing it under a label that says it works everywhere. There are no
/// built-in serial shortcuts for the same reason: a console port might be IOS,
/// might be a BIOS menu, might be a bootloader, and nothing sensible is common
/// to all of them. The commands worth having there are the operator's own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ShortcutScope {
    #[default]
    Ssh,
    Local,
    Both,
    Serial,
}

/// Built-in SSH/Linux shortcut commands (D-054). Also offered on WSL tabs, which
/// run Linux. Like guard core rules these live in code and cannot be removed.
pub const CORE_SHORTCUTS_SSH: [&str; 6] = [
    "ls -la",
    "uptime",
    "sudo apt update",
    "sudo apt -y upgrade",
    "sudo apt update && sudo apt -y upgrade",
    "htop",
];

/// Built-in shortcuts that work on BOTH Linux (SSH/WSL) and Windows (cmd +
/// PowerShell), so they appear in every terminal's dropdown.
pub const CORE_SHORTCUTS_BOTH: [&str; 2] = ["whoami", "hostname"];

/// Built-in Command Prompt / PowerShell shortcut commands. Every entry is valid
/// in BOTH cmd.exe and PowerShell so it runs whichever Windows shell the tab is.
#[cfg(not(target_os = "macos"))]
pub const CORE_SHORTCUTS_LOCAL: [&str; 4] = ["dir", "ipconfig", "tasklist", "cls"];

/// The same four jobs for PowerShell on macOS, the only shell the `Local` scope
/// reaches there. `ipconfig` and `tasklist` are Windows programs; `ifconfig`
/// and `ps` are the Mac's, and PowerShell on Unix runs them rather than aliasing
/// them. `dir` and `cls` are PowerShell's own on every platform.
#[cfg(target_os = "macos")]
pub const CORE_SHORTCUTS_LOCAL: [&str; 4] = ["dir", "ifconfig", "ps", "cls"];

/// A built-in shortcut with its scope, sent to the Settings page.
#[derive(Debug, Clone, Serialize)]
pub struct CoreShortcut {
    pub command: String,
    pub scope: ShortcutScope,
}

/// A user-defined shortcut command (Settings CRUD, D-054).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShortcutCommand {
    pub id: String,
    pub command: String,
    #[serde(default)]
    pub scope: ShortcutScope,
    /// Optional friendly name for the dropdown/list. `serde(default)` keeps
    /// shortcuts saved before labels existed (missing field) deserializing as
    /// `None`; they just show their command.
    #[serde(default)]
    pub label: Option<String>,
    /// The picker shows only the label, not the command beside it. Ignored
    /// without a label. `serde(default)` = false, so shortcuts saved before
    /// this existed keep showing both.
    #[serde(default)]
    pub hide_command: bool,
}

/// All built-in shortcuts (SSH set, then the cross-shell set, then the local
/// set), each tagged with its scope.
fn core_shortcuts() -> Vec<CoreShortcut> {
    let tag = |cmds: &[&str], scope: ShortcutScope| {
        cmds.iter()
            .map(move |c| CoreShortcut {
                command: c.to_string(),
                scope,
            })
            .collect::<Vec<_>>()
    };
    [
        tag(&CORE_SHORTCUTS_SSH, ShortcutScope::Ssh),
        tag(&CORE_SHORTCUTS_BOTH, ShortcutScope::Both),
        tag(&CORE_SHORTCUTS_LOCAL, ShortcutScope::Local),
    ]
    .concat()
}

/// Everything the Settings page needs in one fetch.
#[derive(Serialize)]
pub struct AppSettings {
    pub local_probe: Option<LocalProbe>,
    /// None = follow the probe suggestion.
    pub max_concurrent_sessions: Option<usize>,
    pub default_timeout_secs: u64,
    /// Above how many at once a bulk action on the Terminals page asks first.
    pub bulk_confirm_over: u16,
    pub help_hints_enabled: bool,
    pub sudo_autofill_enabled: bool,
    pub history_scrub_enabled: bool,
    pub core_rules: Vec<CoreRuleInfo>,
    pub user_rules: Vec<UserRule>,
    pub core_shortcuts: Vec<CoreShortcut>,
    pub user_shortcuts: Vec<ShortcutCommand>,
    pub terminal_font_family: String,
    pub terminal_font_size: u16,
    pub app_font_size: u16,
    pub terminal_scrollback: u32,
    pub skill_log: SkillLogPrefs,
}

/// The Skills section of Settings, in one piece because the three answers are
/// read together every time and none of them means much alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SkillLogPrefs {
    #[serde(rename = "where")]
    pub log_where: LogWhere,
    pub detail: LogDetail,
    /// `text` or `json`.
    pub format: LogFormat,
}

impl Default for SkillLogPrefs {
    fn default() -> Self {
        Self {
            log_where: LogWhere::default(),
            detail: LogDetail::default(),
            format: LogFormat::default(),
        }
    }
}

/// How the skill log reads on screen and on the way out to a file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LogFormat {
    /// Prose: the shape the examples in the Help tab are written in.
    #[default]
    Text,
    /// The stored line itself, for anything that is going to be parsed.
    Json,
}

impl LogFormat {
    fn from_stored(value: Option<&str>) -> Self {
        match value {
            Some("json") => Self::Json,
            _ => Self::Text,
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Self::Text => "text",
            Self::Json => "json",
        }
    }
}

/// Reads the Skills preferences. Used by the skill run path on every run, which
/// is what makes the dropdowns take effect immediately rather than at the next
/// launch.
pub fn skill_log_prefs(conn: &rusqlite::Connection) -> AppResult<SkillLogPrefs> {
    Ok(SkillLogPrefs {
        log_where: LogWhere::from_stored(settings::get(conn, KEY_SKILL_LOG_WHERE)?.as_deref()),
        detail: LogDetail::from_stored(settings::get(conn, KEY_SKILL_LOG_DETAIL)?.as_deref()),
        format: LogFormat::from_stored(settings::get(conn, KEY_SKILL_LOG_FORMAT)?.as_deref()),
    })
}

#[derive(Deserialize)]
pub struct AppSettingsInput {
    pub max_concurrent_sessions: Option<usize>,
    pub default_timeout_secs: u64,
    pub bulk_confirm_over: u16,
}

pub(crate) fn load_user_rules(conn: &rusqlite::Connection) -> AppResult<Vec<UserRule>> {
    match settings::get(conn, KEY_GUARD_RULES)? {
        Some(json) => Ok(serde_json::from_str(&json)?),
        None => Ok(Vec::new()),
    }
}

pub(crate) fn load_max_sessions(conn: &rusqlite::Connection) -> AppResult<Option<usize>> {
    Ok(settings::get(conn, KEY_MAX_SESSIONS)?.and_then(|v| v.parse().ok()))
}

pub(crate) fn load_cached_probe(conn: &rusqlite::Connection) -> AppResult<Option<LocalProbe>> {
    Ok(settings::get(conn, KEY_LOCAL_PROBE)?
        .and_then(|json| serde_json::from_str(&json).ok()))
}

pub(crate) fn load_user_shortcuts(
    conn: &rusqlite::Connection,
) -> AppResult<Vec<ShortcutCommand>> {
    match settings::get(conn, KEY_SHORTCUTS)? {
        Some(json) => Ok(serde_json::from_str(&json)?),
        None => Ok(Vec::new()),
    }
}

#[tauri::command]
pub fn get_app_settings(state: State<'_, DbState>) -> AppResult<AppSettings> {
    with_db(&state, |conn| {
        Ok(AppSettings {
            local_probe: load_cached_probe(conn)?,
            max_concurrent_sessions: load_max_sessions(conn)?,
            default_timeout_secs: settings::get(conn, KEY_DEFAULT_TIMEOUT)?
                .and_then(|v| v.parse().ok())
                .unwrap_or(30),
            // Clamped on the way out as well as on the way in, so a value put
            // there by hand or by a build with a wider range still lands
            // somewhere the dialog behaves sensibly.
            bulk_confirm_over: settings::get(conn, KEY_BULK_CONFIRM_OVER)?
                .and_then(|v| v.parse::<u16>().ok())
                .map(|n| n.clamp(MIN_BULK_CONFIRM_OVER, MAX_BULK_CONFIRM_OVER))
                .unwrap_or(DEFAULT_BULK_CONFIRM_OVER),
            help_hints_enabled: settings::get_bool(conn, KEY_HELP_HINTS, true)?,
            sudo_autofill_enabled: settings::get_bool(conn, KEY_SUDO_AUTOFILL, true)?,
            history_scrub_enabled: settings::get_bool(conn, KEY_HISTORY_SCRUB, false)?,
            core_rules: guard::core_rule_infos(),
            user_rules: load_user_rules(conn)?,
            core_shortcuts: core_shortcuts(),
            user_shortcuts: load_user_shortcuts(conn)?,
            terminal_font_family: settings::get(conn, KEY_TERMINAL_FONT_FAMILY)?
                .unwrap_or_else(|| DEFAULT_TERMINAL_FONT_FAMILY.to_string()),
            terminal_font_size: settings::get(conn, KEY_TERMINAL_FONT_SIZE)?
                .and_then(|v| v.parse().ok())
                .unwrap_or(DEFAULT_TERMINAL_FONT_SIZE),
            app_font_size: settings::get(conn, KEY_APP_FONT_SIZE)?
                .and_then(|v| v.parse().ok())
                .unwrap_or(DEFAULT_APP_FONT_SIZE),
            terminal_scrollback: settings::get(conn, KEY_TERMINAL_SCROLLBACK)?
                .and_then(|v| v.parse().ok())
                .unwrap_or(DEFAULT_TERMINAL_SCROLLBACK),
            skill_log: skill_log_prefs(conn)?,
        })
    })
}

/// The Skills section, saved the moment a dropdown changes (the same pattern as
/// the audit and help-hint toggles). No validation to do: three closed sets,
/// each of which falls back to its recommended value if the string is not one
/// the build knows, so a database written by a newer build downgrades safely.
#[tauri::command]
pub fn set_skill_log_prefs(
    prefs: SkillLogPrefs,
    state: State<'_, DbState>,
) -> AppResult<()> {
    with_db(&state, |conn| {
        settings::set(conn, KEY_SKILL_LOG_WHERE, prefs.log_where.as_str())?;
        settings::set(conn, KEY_SKILL_LOG_DETAIL, prefs.detail.as_str())?;
        settings::set(conn, KEY_SKILL_LOG_FORMAT, prefs.format.as_str())
    })
}

#[derive(Deserialize)]
pub struct UiSettingsInput {
    pub terminal_font_family: String,
    pub terminal_font_size: u16,
    pub app_font_size: u16,
    pub terminal_scrollback: u32,
}

/// Appearance settings: terminal font + size, application font size, scrollback.
#[tauri::command]
pub fn set_ui_settings(input: UiSettingsInput, state: State<'_, DbState>) -> AppResult<()> {
    let family = input.terminal_font_family.trim();
    let family = if family.is_empty() {
        DEFAULT_TERMINAL_FONT_FAMILY
    } else {
        family
    };
    with_db(&state, |conn| {
        settings::set(conn, KEY_TERMINAL_FONT_FAMILY, family)?;
        settings::set(
            conn,
            KEY_TERMINAL_FONT_SIZE,
            &input.terminal_font_size.clamp(8, 32).to_string(),
        )?;
        settings::set(
            conn,
            KEY_APP_FONT_SIZE,
            &input.app_font_size.clamp(12, 20).to_string(),
        )?;
        // Zero is a legal answer and is left alone: it means keep nothing above
        // the screen, which is a reasonable thing to ask of a terminal someone
        // else can see. xterm throws on a negative, which a u32 cannot be.
        settings::set(
            conn,
            KEY_TERMINAL_SCROLLBACK,
            &input
                .terminal_scrollback
                .min(MAX_TERMINAL_SCROLLBACK)
                .to_string(),
        )
    })
}

/// Wholesale replace of the user shortcut list (mirrors save_guard_rules).
#[tauri::command]
pub fn save_shortcuts(
    shortcuts: Vec<ShortcutCommand>,
    state: State<'_, DbState>,
) -> AppResult<()> {
    let mut seen = std::collections::HashSet::new();
    for s in &shortcuts {
        if s.id.trim().is_empty() {
            return Err(crate::error::AppError::InvalidInput(
                "shortcut id is required".into(),
            ));
        }
        if s.command.trim().is_empty() {
            return Err(crate::error::AppError::InvalidInput(
                "shortcut command cannot be empty".into(),
            ));
        }
        if !seen.insert(s.id.clone()) {
            return Err(crate::error::AppError::InvalidInput(format!(
                "duplicate shortcut id: {}",
                s.id
            )));
        }
    }
    let json = serde_json::to_string(&shortcuts)?;
    with_db(&state, |conn| settings::set(conn, KEY_SHORTCUTS, &json))
}

#[tauri::command]
pub fn set_app_settings(
    input: AppSettingsInput,
    state: State<'_, DbState>,
) -> AppResult<()> {
    with_db(&state, |conn| {
        match input.max_concurrent_sessions {
            Some(n) => settings::set(conn, KEY_MAX_SESSIONS, &n.clamp(1, 2048).to_string())?,
            None => {
                let _ = conn.execute(
                    "DELETE FROM settings WHERE key = ?1",
                    rusqlite::params![KEY_MAX_SESSIONS],
                );
            }
        }
        settings::set(
            conn,
            KEY_DEFAULT_TIMEOUT,
            &input.default_timeout_secs.clamp(1, 3600).to_string(),
        )?;
        settings::set(
            conn,
            KEY_BULK_CONFIRM_OVER,
            &input
                .bulk_confirm_over
                .clamp(MIN_BULK_CONFIRM_OVER, MAX_BULK_CONFIRM_OVER)
                .to_string(),
        )
    })
}

/// Resets app *preferences* to their built-in defaults (the "reset everything"
/// action). Deletes the config keys so the getters fall back to defaults:
/// max sessions, default timeout, help hints, and the font settings. It does
/// NOT touch user content: hosts, credentials, guard rules, shortcuts, command
/// history and the audit log are all left intact. The frontend clears its own
/// UI prefs (theme, layout, sort) from localStorage alongside this.
#[tauri::command]
pub fn reset_app_settings(
    state: State<'_, DbState>,
    lock_state: State<'_, crate::admin_lock::AdminLockState>,
) -> AppResult<()> {
    with_db(&state, |conn| {
        crate::admin_lock::ensure_unlocked(conn, &lock_state)?;
        for key in [
            KEY_MAX_SESSIONS,
            KEY_DEFAULT_TIMEOUT,
            // Back to 5, which is stricter than anything the operator can have
            // set it to bar the first four values: a preferences reset should
            // land on more confirmation than it found, never less.
            KEY_BULK_CONFIRM_OVER,
            KEY_HELP_HINTS,
            KEY_TERMINAL_FONT_FAMILY,
            KEY_TERMINAL_FONT_SIZE,
            KEY_APP_FONT_SIZE,
            KEY_TERMINAL_SCROLLBACK,
            // Back to Skill Log Only, which is the choice that leaves a host
            // cleanest: a preferences reset may never quietly start writing a
            // skill's commands into somebody's shell history.
            KEY_SKILL_LOG_WHERE,
            KEY_SKILL_LOG_DETAIL,
            KEY_SKILL_LOG_FORMAT,
            // Back to off, for the same reason as the skill log above: a
            // preferences reset lands on the answer that writes least to
            // somebody else's machine. This key was once left out of this list
            // on the reasoning that a reset must not silently re-enable a
            // `history -d`. That reasoning was right and the fix was in the
            // wrong place: the default is now off, so clearing the key *is*
            // the quiet answer, and the exception can go.
            KEY_HISTORY_SCRUB,
        ] {
            conn.execute("DELETE FROM settings WHERE key = ?1", rusqlite::params![key])?;
        }
        Ok(())
    })
}

/// Destroys ALL hosts and their stored credentials, the Settings "Danger Zone"
/// wipe. Admin-lock gated like the other destructive settings actions. Removes
/// each host's credential entries (password / passphrase / sudo) *before*
/// deleting the rows, because the keyring keys are derived from the host id;
/// dropping the rows first would orphan the secrets in Windows Credential
/// Manager. Credential clearing is best-effort per host (a missing secret, or a
/// locked file backend, must never block the wipe). Scope is hosts + their
/// credentials only: preferences, guard rules, shortcuts, command history,
/// trusted host keys and the admin lock are all left intact. Returns the number
/// of hosts deleted.
#[tauri::command]
pub fn destroy_all_hosts(
    cred_state: State<'_, crate::credentials::CredentialState>,
    state: State<'_, DbState>,
    lock_state: State<'_, crate::admin_lock::AdminLockState>,
) -> AppResult<usize> {
    // Collect ids under the db lock (also enforces the admin gate), then release
    // it before touching the keyring, a separate mutex, to keep lock scopes
    // small.
    let ids: Vec<i64> = with_db(&state, |conn| {
        crate::admin_lock::ensure_unlocked(conn, &lock_state)?;
        Ok(host_repo::list_all(conn)?.into_iter().map(|h| h.id).collect())
    })?;

    // Clear secrets first so none are orphaned once the rows are gone. Keyring
    // deletes already swallow "no entry"; we additionally ignore any per-host
    // error so a single bad entry can't abort the wipe mid-way.
    for id in &ids {
        let _ = cred_state.clear_host(*id);
    }

    with_db(&state, host_repo::delete_all)
}

/// Toggle for the bottom-bar help hints; saved immediately on change (same
/// pattern as the audit toggle).
#[tauri::command]
pub fn set_help_hints_enabled(enabled: bool, state: State<'_, DbState>) -> AppResult<()> {
    with_db(&state, |conn| {
        settings::set(conn, KEY_HELP_HINTS, if enabled { "true" } else { "false" })
    })
}

/// Global sudo password auto-fill toggle (D-065). Off = stored sudo passwords
/// are never injected into interactive terminals. Saved immediately. The PTY
/// open path reads the same key, so disabling it takes effect on the next
/// terminal opened. Intentionally NOT cleared by `reset_app_settings`, a
/// preferences reset must never silently re-enable sudo auto-fill.
#[tauri::command]
pub fn set_sudo_autofill_enabled(
    enabled: bool,
    state: State<'_, DbState>,
    lock_state: State<'_, crate::admin_lock::AdminLockState>,
) -> AppResult<()> {
    with_db(&state, |conn| {
        crate::admin_lock::ensure_unlocked(conn, &lock_state)?;
        settings::set(conn, KEY_SUDO_AUTOFILL, if enabled { "true" } else { "false" })
    })
}

/// Whether the connect setup line takes itself back out of the host's bash
/// history. **Off** by default, so out of the box the leading space is the
/// whole mechanism and Broadside deletes nothing anywhere; on is the operator
/// asking for the entry to go too. Saved immediately, read by the PTY open
/// path, so it applies to the next terminal opened.
///
/// Not admin-lock gated: neither answer exposes anything, and neither grants
/// access. Unlike sudo auto-fill, it **is** cleared by `reset_app_settings`,
/// because with the default off, clearing it is Broadside going back to
/// touching nothing. That is what a reset is supposed to mean, and it is only
/// true because the default is the quiet one.
#[tauri::command]
pub fn set_history_scrub_enabled(enabled: bool, state: State<'_, DbState>) -> AppResult<()> {
    with_db(&state, |conn| {
        settings::set(conn, KEY_HISTORY_SCRUB, if enabled { "true" } else { "false" })
    })
}

/// Wholesale replace of the user rule list (frontend owns add/toggle/delete).
/// Core rules are not stored; they live in code and cannot be removed
/// (D-014 v0.1a).
#[tauri::command]
pub fn save_guard_rules(rules: Vec<UserRule>, state: State<'_, DbState>) -> AppResult<()> {
    let mut seen = std::collections::HashSet::new();
    for rule in &rules {
        guard::validate_user_rule(rule)?;
        if !seen.insert(rule.id.clone()) {
            return Err(crate::error::AppError::InvalidInput(format!(
                "duplicate rule id: {}",
                rule.id
            )));
        }
    }
    let json = serde_json::to_string(&rules)?;
    with_db(&state, |conn| settings::set(conn, KEY_GUARD_RULES, &json))
}

/// Re-runs the local resource probe and caches the result (Recalibrate).
#[tauri::command]
pub fn recalibrate_probe(state: State<'_, DbState>) -> AppResult<LocalProbe> {
    let result = probe::local_probe();
    let json = serde_json::to_string(&result)?;
    with_db(&state, |conn| settings::set(conn, KEY_LOCAL_PROBE, &json))?;
    Ok(result)
}

/// On-demand network probe: TCP connect timing for every configured host.
#[tauri::command]
pub async fn network_probe(state: State<'_, DbState>) -> AppResult<Vec<HostLatency>> {
    let hosts = with_db(&state, host_repo::list_all)?;
    let mut handles = Vec::with_capacity(hosts.len());
    for host in hosts {
        handles.push(tauri::async_runtime::spawn(async move {
            let connect_ms =
                probe::tcp_connect_ms(&host.hostname, host.port, Duration::from_secs(5)).await;
            HostLatency {
                host_id: host.id,
                label: host.label,
                connect_ms,
            }
        }));
    }
    let mut out = Vec::with_capacity(handles.len());
    for h in handles {
        if let Ok(latency) = h.await {
            out.push(latency);
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn command_history(
    limit: usize,
    state: State<'_, DbState>,
) -> AppResult<Vec<history::HistoryEntry>> {
    with_db(&state, |conn| history::recent(conn, limit.clamp(1, 5000)))
}

#[tauri::command]
pub fn clear_command_history(state: State<'_, DbState>) -> AppResult<usize> {
    with_db(&state, history::clear)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shortcut_without_scope_defaults_to_ssh() {
        // Shortcuts saved before scopes existed have no `scope` field; they must
        // deserialize as Ssh so they keep working on SSH/WSL tabs.
        let legacy = r#"{"id":"shortcut-1","command":"ls -la"}"#;
        let parsed: ShortcutCommand = serde_json::from_str(legacy).unwrap();
        assert_eq!(parsed.scope, ShortcutScope::Ssh);
    }

    #[test]
    fn scope_round_trips_as_lowercase() {
        let s = ShortcutCommand {
            id: "x".into(),
            command: "dir".into(),
            scope: ShortcutScope::Local,
            label: None,
            hide_command: false,
        };
        let json = serde_json::to_string(&s).unwrap();
        assert!(json.contains("\"scope\":\"local\""), "got {json}");
        let back: ShortcutCommand = serde_json::from_str(&json).unwrap();
        assert_eq!(back.scope, ShortcutScope::Local);
    }

    #[test]
    fn label_defaults_to_none_for_old_json_and_round_trips() {
        // Shortcuts saved before labels existed have no `label` field.
        let old = r#"{"id":"x","command":"df -h","scope":"ssh"}"#;
        let parsed: ShortcutCommand = serde_json::from_str(old).unwrap();
        assert_eq!(parsed.label, None);

        let with_label = ShortcutCommand {
            id: "y".into(),
            command: "df -h".into(),
            scope: ShortcutScope::Ssh,
            label: Some("Disk free".into()),
            hide_command: true,
        };
        let json = serde_json::to_string(&with_label).unwrap();
        let back: ShortcutCommand = serde_json::from_str(&json).unwrap();
        assert_eq!(back.label.as_deref(), Some("Disk free"));
        assert!(back.hide_command);
        assert!(!parsed.hide_command);
    }

    #[test]
    fn core_shortcuts_cover_all_three_scopes() {
        let cores = core_shortcuts();
        assert_eq!(cores.len(), 12);
        // 6 SSH, then 2 cross-shell (both), then 4 local.
        assert!(cores[..6].iter().all(|c| c.scope == ShortcutScope::Ssh));
        assert!(cores[6..8].iter().all(|c| c.scope == ShortcutScope::Both));
        assert!(cores[8..].iter().all(|c| c.scope == ShortcutScope::Local));
        assert_eq!(cores[0].command, "ls -la");
        assert_eq!(cores[6].command, "whoami");
        assert_eq!(cores[8].command, "dir");
    }

    #[test]
    fn serial_scope_round_trips_and_has_no_core_commands() {
        let json = serde_json::to_string(&ShortcutCommand {
            id: "x".into(),
            command: "show version".into(),
            scope: ShortcutScope::Serial,
            label: None,
            hide_command: false,
        })
        .unwrap();
        assert!(json.contains("\"scope\":\"serial\""), "got {json}");
        let back: ShortcutCommand = serde_json::from_str(&json).unwrap();
        assert_eq!(back.scope, ShortcutScope::Serial);

        // A console port might be IOS, a BIOS menu or a bootloader; nothing is
        // common to all of them, so the built-in list must stay empty and the
        // bar must grey out until the operator adds their own.
        assert!(core_shortcuts()
            .iter()
            .all(|c| c.scope != ShortcutScope::Serial));
    }

    #[test]
    fn the_bulk_guard_threshold_cannot_be_set_outside_its_range() {
        // Both directions matter, and for different reasons. The ceiling is the
        // safety one: this setting must never be the way somebody turns the
        // confirmation off, so a request for 500 has to come back as 11 rather
        // than be stored and honoured. The floor stops a 0 meaning "ask about
        // every single session", which would train the operator to click
        // through the dialog without reading it.
        for (asked, want) in [(0u16, 1u16), (1, 1), (5, 5), (11, 11), (12, 11), (500, 11)] {
            assert_eq!(
                asked.clamp(MIN_BULK_CONFIRM_OVER, MAX_BULK_CONFIRM_OVER),
                want,
                "asking for {asked} should store {want}"
            );
        }
        // And the value an untouched database reads as is inside that range,
        // which is what makes a fresh install behave like a configured one.
        assert!(
            (MIN_BULK_CONFIRM_OVER..=MAX_BULK_CONFIRM_OVER)
                .contains(&DEFAULT_BULK_CONFIRM_OVER)
        );
    }

    #[test]
    fn skill_log_prefs_are_the_shape_the_dropdowns_send() {
        // The frontend writes `where`, which is a Rust keyword, so the rename is
        // load-bearing: get it wrong and every dropdown silently saves the
        // default. Nothing else in the app would notice.
        let json = r#"{"where":"both","detail":"debug","format":"json"}"#;
        let parsed: SkillLogPrefs = serde_json::from_str(json).unwrap();
        assert_eq!(parsed.log_where, LogWhere::Both);
        assert_eq!(parsed.detail, LogDetail::Debug);
        assert_eq!(parsed.format, LogFormat::Json);

        // And back the same way, because the Settings page reads what it wrote.
        let out = serde_json::to_string(&SkillLogPrefs::default()).unwrap();
        assert_eq!(
            out, r#"{"where":"skill","detail":"summary","format":"text"}"#,
            "the recommended defaults are what an unset database reads as"
        );
    }

    #[test]
    fn both_scope_serializes_lowercase() {
        let json = serde_json::to_string(&ShortcutCommand {
            id: "x".into(),
            command: "whoami".into(),
            scope: ShortcutScope::Both,
            label: None,
            hide_command: false,
        })
        .unwrap();
        assert!(json.contains("\"scope\":\"both\""), "got {json}");
    }
}
