//! Skill CRUD, pre-flight and run control.
//!
//! The run itself lives in [`skill_run`](crate::ssh::skill_run); this module is
//! the boundary: it resolves hosts and credentials, enforces the destructive
//! guard **server-side** (D-014), audits the dispatch, and hands each host to
//! an engine over its own live PTY.

use std::collections::HashMap;
use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tokio::sync::Semaphore;

use super::settings::{load_cached_probe, load_max_sessions, load_user_rules};
use super::ssh::{auth_for_host, with_db};
use crate::audit::{AuditEvent, AuditState};
use crate::credentials::CredentialState;
use crate::db::hosts as host_repo;
use crate::db::skills as skill_repo;
use crate::db::{host_keys, DbState};
use crate::error::{AppError, AppResult};
use crate::guard::{self, GuardHit};
use crate::ssh::pty::PtyState;
use crate::ssh::skill_run::{
    self, state::Ctl, state::SkillRunState, Disposition, Engine, HostMeta, SkillDone, SkillEvents,
};

#[tauri::command]
pub fn list_skills(state: State<'_, DbState>) -> AppResult<Vec<skill_repo::Skill>> {
    with_db(&state, skill_repo::list)
}

#[tauri::command]
pub fn get_skill(id: i64, state: State<'_, DbState>) -> AppResult<skill_repo::Skill> {
    with_db(&state, |conn| skill_repo::get(conn, id))
}

#[tauri::command]
pub fn create_skill(
    input: skill_repo::SkillInput,
    state: State<'_, DbState>,
) -> AppResult<skill_repo::Skill> {
    validate_config(&input)?;
    with_db(&state, |conn| skill_repo::create(conn, &input))
}

#[tauri::command]
pub fn update_skill(
    id: i64,
    input: skill_repo::SkillInput,
    state: State<'_, DbState>,
) -> AppResult<skill_repo::Skill> {
    validate_config(&input)?;
    with_db(&state, |conn| skill_repo::update(conn, id, &input))
}

#[tauri::command]
pub fn delete_skill(id: i64, state: State<'_, DbState>) -> AppResult<usize> {
    with_db(&state, |conn| skill_repo::delete(conn, id))
}

/// Rewrites the rail's order. `ids` is every skill, top to bottom.
///
/// Locks the connection directly rather than going through `with_db`: the write
/// is a transaction over several rows, which needs `&mut Connection`.
#[tauri::command]
pub fn reorder_skills(ids: Vec<i64>, state: State<'_, DbState>) -> AppResult<()> {
    let mut conn = state
        .0
        .lock()
        .map_err(|_| AppError::State("db mutex poisoned".into()))?;
    skill_repo::reorder(&mut conn, &ids)
}

/// The on-disk shape for import/export: the definition only, and never a
/// credential. `config` is the parsed config object rather than a stringified
/// blob so the file is readable and hand-editable.
#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct PortableSkill {
    /// File format version, so a future change can be detected rather than
    /// silently mis-parsed. See [`portable_version_for`]: a file is stamped
    /// with the *lowest* version that can express it, so a build only refuses
    /// what it genuinely cannot read.
    broadside_skill: u32,
    name: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    icon: Option<String>,
    kind: String,
    config: serde_json::Value,
}

/// The newest portable-file version this build can read. Files are written at
/// [`portable_version_for`], which is usually lower.
const PORTABLE_VERSION: u32 = 2;

/// The lowest file version that can carry this config honestly.
///
/// Stamping a file with what it actually needs is what makes the version field
/// worth having. An older Broadside reading a version it doesn't know says so
/// in one clear sentence; without this it hits the raw parse error instead
/// ("unknown variant `log`, expected one of `run`, `expect`, `send`, `wait`"),
/// which reads as a corrupt file rather than an out-of-date app, and that is
/// exactly what happened to a v1.2.0 build asked to import a v1.3.0 skill.
///
/// Version 2 covers everything added after v1.2.0. The match is exhaustive on
/// purpose: a new step kind has to decide which side of the line it is on.
fn portable_version_for(kind: &str, config_json: &str) -> u32 {
    use crate::ssh::skill_run::config::{SeqStep, TimeoutAction};
    if kind != skill_repo::KIND_SEQUENCE {
        return 1;
    }
    let Ok(cfg) = skill_run::parse_sequence(config_json) else {
        // Unreadable here means unreadable everywhere; export it as it is and
        // let the importing build be the one to complain.
        return 1;
    };
    // An older build ignores an unknown field, so an uncapped skill would
    // import there as a capped one: silently a different skill. That counts.
    let newer = cfg.unlimited_step_repeats
        || cfg.steps.iter().any(|s| match s {
            SeqStep::Log { .. } => true,
            SeqStep::Run { on_timeout, .. } | SeqStep::Expect { on_timeout, .. } => {
                *on_timeout == TimeoutAction::Goto
            }
            SeqStep::Send { .. } | SeqStep::Wait { .. } => false,
        });
    if newer {
        2
    } else {
        1
    }
}

/// Writes a skill to `path` as a portable JSON file (definition only).
#[tauri::command]
pub fn export_skill(id: i64, path: String, state: State<'_, DbState>) -> AppResult<()> {
    let skill = with_db(&state, |conn| skill_repo::get(conn, id))?;
    let config: serde_json::Value =
        serde_json::from_str(&skill.config_json).unwrap_or_else(|_| serde_json::json!({}));
    let portable = PortableSkill {
        broadside_skill: portable_version_for(&skill.kind, &skill.config_json),
        name: skill.name,
        description: skill.description,
        icon: skill.icon,
        kind: skill.kind,
        config,
    };
    std::fs::write(&path, serde_json::to_string_pretty(&portable)?)?;
    Ok(())
}

/// Reads a portable skill file and returns it as a [`SkillInput`], validated the
/// same way a save is, so the frontend can preview it before creating it. Does
/// NOT save: import is a create through the normal path, so the guard and the
/// typed-CONFIRM gate still apply to every later run.
#[tauri::command]
pub fn read_skill_file(path: String) -> AppResult<skill_repo::SkillInput> {
    let text = std::fs::read_to_string(&path)
        .map_err(|e| AppError::InvalidInput(format!("could not read the file: {e}")))?;
    let portable: PortableSkill = serde_json::from_str(&text)
        .map_err(|_| AppError::InvalidInput("this isn't a Broadside skill file".into()))?;
    // Older files are still ours to read; only a newer one is genuinely beyond
    // this build, and it says which way the update has to go.
    if portable.broadside_skill > PORTABLE_VERSION {
        return Err(AppError::InvalidInput(format!(
            "this skill file is version {}, and this build reads up to version {PORTABLE_VERSION}: it was made by a newer Broadside, so update this one to import it",
            portable.broadside_skill
        )));
    }
    let input = skill_repo::SkillInput {
        name: portable.name,
        description: portable.description,
        icon: portable.icon,
        kind: portable.kind,
        config_json: serde_json::to_string(&portable.config)?,
    };
    // Same gate as Save: a file with a broken graph or unknown kind is refused
    // here, not at run time.
    validate_config(&input)?;
    Ok(input)
}

/// Rejects a broken step graph at save time, so the operator hears about a
/// dangling branch or an uncompilable pattern then, not halfway through an
/// upgrade on twelve hosts.
fn validate_config(input: &skill_repo::SkillInput) -> AppResult<()> {
    if input.kind != skill_repo::KIND_SEQUENCE {
        return Ok(());
    }
    let cfg = skill_run::parse_sequence(&input.config_json)?;
    skill_run::config::validate_sequence(&cfg)?;
    // An input the shell's reading of the command can't be quoted for is
    // refused here, where the author can still move it.
    skill_run::config::validate_placeholders(&cfg)
}

/// What the operator should know before a run starts: which steps trip the
/// destructive guard, and which hosts will fail their sudo steps for want of a
/// stored password.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillPreflight {
    pub matched_rules: Vec<GuardHit>,
    pub uses_sudo: bool,
    pub hosts_missing_sudo: Vec<String>,
}

/// One live terminal the run is about to drive. Returned the moment the run is
/// dispatched so the panes can mount and the operator can watch from the first
/// byte.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillPane {
    pub host_id: i64,
    pub label: String,
    pub color: String,
    pub session_id: String,
}

fn session_id_for(run_id: &str, host_id: i64) -> String {
    format!("skill-{run_id}-{host_id}")
}

/// Loads a skill and applies the user's parameters, ready to run.
fn prepared(
    state: &State<'_, DbState>,
    skill_id: i64,
    params: &HashMap<String, String>,
) -> AppResult<(skill_repo::Skill, skill_run::config::SequenceConfig)> {
    let skill = with_db(state, |conn| skill_repo::get(conn, skill_id))?;
    if skill.kind != skill_repo::KIND_SEQUENCE {
        // Phase 2 lands the AI engine on this same substrate.
        return Err(AppError::InvalidInput(
            "AI skills aren't runnable yet: this build ships sequence skills only".into(),
        ));
    }
    let cfg = skill_run::parse_sequence(&skill.config_json)?;
    // Substitution happens here, backend-side: everything downstream (the
    // guard, the audit log, the host) sees the real command text.
    let prepared = skill_run::prepare(&cfg, params)?;
    Ok((skill, prepared))
}

/// The frontend's pre-run check, driving the CONFIRM dialog and the warnings.
/// `run_skill` re-runs the same guard check; this one is UX, that one is the
/// gate.
#[tauri::command]
pub fn skill_preflight(
    skill_id: i64,
    host_ids: Vec<i64>,
    params: HashMap<String, String>,
    state: State<'_, DbState>,
) -> AppResult<SkillPreflight> {
    let (_, cfg) = prepared(&state, skill_id, &params)?;
    let user_rules = with_db(&state, load_user_rules)?;
    let mut matched_rules: Vec<GuardHit> = Vec::new();
    for text in cfg.dispatched_text() {
        for hit in guard::check_with_user(&text, &user_rules) {
            if !matched_rules.iter().any(|h| h.rule_id == hit.rule_id) {
                matched_rules.push(hit);
            }
        }
    }
    let uses_sudo = skill_run::needs_sudo_password(&cfg);
    let mut hosts_missing_sudo = Vec::new();
    if uses_sudo {
        for host_id in &host_ids {
            let host = with_db(&state, |conn| host_repo::get(conn, *host_id))?;
            // root has no sudo prompt to answer, so it needs nothing stored.
            if !host.has_sudo_password && !host.username.eq_ignore_ascii_case("root") {
                hosts_missing_sudo.push(host.label);
            }
        }
    }
    Ok(SkillPreflight {
        matched_rules,
        uses_sudo,
        hosts_missing_sudo,
    })
}

/// Dispatches a skill against every selected host.
///
/// Returns as soon as the runs are launched, handing back the panes to mount.
/// a skill run is watched, not awaited, and can last as long as an `apt
/// upgrade`. Everything after this point arrives as `skill:progress` /
/// `skill:paused` / `skill:done`.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn run_skill(
    run_id: String,
    host_ids: Vec<i64>,
    skill_id: i64,
    params: HashMap<String, String>,
    confirmed: Option<bool>,
    cols: u32,
    rows: u32,
    app: AppHandle,
    state: State<'_, DbState>,
    cred_state: State<'_, CredentialState>,
    audit: State<'_, AuditState>,
    run_state: State<'_, SkillRunState>,
) -> AppResult<Vec<SkillPane>> {
    if host_ids.is_empty() {
        return Err(AppError::InvalidInput("no hosts selected".into()));
    }
    if run_state.is_active(&run_id) {
        return Err(AppError::InvalidInput("that run is already going".into()));
    }
    let (skill, cfg) = prepared(&state, skill_id, &params)?;

    // Defense in depth (D-014): the frontend modal is the UX, this is the gate.
    // A destructive step without the confirmed flag is refused whatever the IPC
    // caller claims, and it is checked against the *substituted* text, so a
    // parameter can't smuggle one past.
    let user_rules = with_db(&state, load_user_rules)?;
    let mut hits: Vec<GuardHit> = Vec::new();
    for text in cfg.dispatched_text() {
        for hit in guard::check_with_user(&text, &user_rules) {
            if !hits.iter().any(|h| h.rule_id == hit.rule_id) {
                hits.push(hit);
            }
        }
    }
    if !hits.is_empty() && confirmed != Some(true) {
        let rules: Vec<&str> = hits.iter().map(|h| h.rule_id.as_str()).collect();
        return Err(AppError::DestructiveBlocked(rules.join(", ")));
    }

    // Gather every per-host input synchronously, so no db or credential lock is
    // held across an await.
    struct Job {
        host: host_repo::Host,
        fingerprints: Vec<String>,
        auth: Option<crate::ssh::AuthMethod>,
        sudo_password: Option<String>,
    }
    let sudo_autofill = with_db(&state, |conn| {
        crate::db::settings::get_bool(conn, crate::commands::settings::KEY_SUDO_AUTOFILL, true)
    })?;
    // A skill run is sent the same setup line as a terminal tab, so it answers
    // the same setting. Read once for the dispatch, like the log preferences
    // below: what it changes is what gets typed, and that is decided per host
    // before the shell opens.
    let scrub_history = with_db(&state, |conn| {
        crate::db::settings::get_bool(conn, crate::commands::settings::KEY_HISTORY_SCRUB, false)
    })?;
    let mut jobs = Vec::with_capacity(host_ids.len());
    for host_id in &host_ids {
        let (host, keys) = with_db(&state, |conn| {
            let host = host_repo::get(conn, *host_id)?;
            let keys = host_keys::list_for_endpoint(conn, &host.hostname, host.port)?;
            Ok((host, keys))
        })?;
        // Same gate as a terminal tab (D-065): the injector answers the prompt
        // the engine's `sudo` step provokes, exactly as it would for a human.
        let sudo_password = if sudo_autofill
            && host.has_sudo_password
            && !host.username.eq_ignore_ascii_case("root")
        {
            cred_state.get_sudo_password(host.id).ok().flatten()
        } else {
            None
        };
        jobs.push(Job {
            fingerprints: keys.iter().map(|k| k.fingerprint_sha256.clone()).collect(),
            auth: auth_for_host(&host, &cred_state)?,
            sudo_password,
            host,
        });
    }

    // Audit the dispatch (D-011), enriched with guard info (D-014). Never
    // blocks the run.
    let _ = audit.append(&AuditEvent::SkillRun {
        skill_name: skill.name.clone(),
        skill_kind: skill.kind.clone(),
        host_labels: jobs.iter().map(|j| j.host.label.clone()).collect(),
        matched_rules: hits.iter().map(|h| h.rule_id.clone()).collect(),
        confirmed: confirmed == Some(true),
    });

    let max_sessions = with_db(&state, |conn| {
        Ok(match load_max_sessions(conn)? {
            Some(n) => n,
            None => load_cached_probe(conn)?
                .map(|p| p.suggested_max_sessions)
                .unwrap_or(512),
        })
    })?
    .max(1);
    let semaphore = Arc::new(Semaphore::new(max_sessions));

    let panes: Vec<SkillPane> = jobs
        .iter()
        .map(|j| SkillPane {
            host_id: j.host.id,
            label: j.host.label.clone(),
            color: j.host.color.clone(),
            session_id: session_id_for(&run_id, j.host.id),
        })
        .collect();

    // The Skills page's own settings, read once for this dispatch. Two separate
    // consequences: whether the record is kept here, decided at the end of each
    // host so a mid-run change counts, and whether the host is left recording
    // the commands in its own shell history, which has to be decided now
    // because it changes what the engine types.
    let skill_log = with_db(&state, crate::commands::settings::skill_log_prefs)?;
    let skilllog = app.state::<crate::skilllog::SkillLogState>();

    let cfg = Arc::new(cfg);
    let events = Arc::new(app.clone());
    for job in jobs {
        let session_id = session_id_for(&run_id, job.host.id);
        skilllog.begin(&run_id, job.host.id, &job.host.label, &skill.name);
        let ctl_rx = run_state.register_host(&run_id, job.host.id, &session_id);
        let meta = HostMeta {
            run_id: run_id.clone(),
            host_id: job.host.id,
            label: job.host.label.clone(),
            session_id: session_id.clone(),
        };
        let app = app.clone();
        let cfg = cfg.clone();
        let events = events.clone();
        let semaphore = semaphore.clone();
        let run_state = run_state.inner().clone();
        let pty_state = app.state::<PtyState>().inner().clone();
        tauri::async_runtime::spawn(async move {
            let _permit = semaphore.acquire().await;
            // Whatever happens below, this host reports an outcome, gives up its
            // registry entry and closes its shell. Cleanup by Drop rather than by
            // falling off the end, because Drop also runs while a panic unwinds:
            // a panicking engine task used to take the run to the grave with it,
            // leaving the pane frozen on its last state, the registry holding a
            // dead entry (so every control answered "already ended"), and a live
            // root shell on the host. Only restarting the app cleared it.
            let mut guard = HostGuard {
                events: events.clone(),
                run_state: run_state.clone(),
                pty_state: pty_state.clone(),
                meta: meta.clone(),
                reported: false,
                // Safe default: an unwinding panic never sets this, and
                // `Aborted` is the disposition that closes the shell.
                disposition: Disposition::Aborted,
                is_root: None,
                allow_transfer: cfg.allow_transfer,
            };
            match job.auth {
                None => {
                    crate::commands::ssh::note_connect(
                        &app.state::<crate::db::DbState>(),
                        job.host.id,
                        true,
                    );
                    guard.report(false, "no credentials stored".into());
                }
                Some(auth) => {
                    // The tap forwards every byte to the live pane *and* to the
                    // engine: pty.rs is untouched, and what the engine matches
                    // is what the operator is watching.
                    let (link, tap) = skill_run::tap(app.clone(), session_id.clone());
                    let opened = crate::ssh::pty::open(
                        tap,
                        &pty_state,
                        session_id.clone(),
                        &job.host.label,
                        &job.host.hostname,
                        job.host.port,
                        &job.host.username,
                        job.fingerprints,
                        auth,
                        job.sudo_password,
                        crate::ssh::ShellIntegrationPref::from_stored(
                            job.host.shell_integration.as_deref(),
                        ),
                        scrub_history,
                        // Raw, and it has to stay raw. The engine reads this
                        // stream through the tap above and, on a shell with no
                        // prompt marks, decides the login is over by the stream
                        // going quiet. Holding the first screen back would look
                        // exactly like quiet and it would start typing at a host
                        // still printing its banner.
                        crate::ssh::connect_curtain::FirstScreen::Raw,
                        cols.clamp(2, 1000),
                        rows.clamp(2, 1000),
                    )
                    .await;
                    // Whether this host answered, for the Hosts tab's Test
                    // button. A skill run is a connection like any other, and
                    // one that fails on a host is exactly when the operator
                    // wants that host marked.
                    let db = app.state::<crate::db::DbState>();
                    crate::commands::ssh::note_connect(
                        &db,
                        job.host.id,
                        !matches!(opened, Ok(crate::ssh::pty::PtyOpenResult::Opened { .. })),
                    );
                    match opened {
                        Ok(crate::ssh::pty::PtyOpenResult::Opened {
                            login_shell,
                            // Deliberately the probe's own answer, not the
                            // override: the override decides what is written to
                            // a login shell, and a skill drives the shell
                            // itself. A console menu cannot run one however
                            // firmly it is told it is bash.
                            capability,
                            integration,
                        }) => {
                            // Hand the connect-time shell name to the engine so a
                            // refusal can name it (X4): the in-shell `$0` probe
                            // can't answer on fish, so it would say "unknown".
                            //
                            // The capability goes with it so a shell we already
                            // know cannot run a skill is refused now, rather than
                            // after the in-shell `$0` probe times out. That probe
                            // is how fish gets caught, and catching it costs
                            // SHELL_DETECT_SECS of a pane sitting on "starting…"
                            // for an answer that was on the host row all along.
                            //
                            // The resolved answer goes with it too, because that
                            // is the one that says whether the shell integration
                            // was actually written to this session, and so
                            // whether the engine can let the shell report its own
                            // completions instead of appending a marker the
                            // operator has to read.
                            let engine = Engine::new(link, ctl_rx, events.clone(), meta.clone())
                                .with_known_shell(login_shell)
                                .with_known_capability(capability)
                                .with_integration_sent(
                                    integration.resolve(capability).with_integration(),
                                )
                                // "Skill Log Only" means the record lives here,
                                // so the host's history is left as the operator
                                // had it.
                                .with_quiet_history(
                                    !skill_log.log_where.keeps_remote_history(),
                                );
                            let outcome = skill_run::run_host(engine, &cfg).await;
                            guard.disposition = outcome.disposition;
                            guard.is_root = outcome.is_root;
                            guard.report(outcome.ok, outcome.message);
                        }
                        Ok(other) => guard.report(false, open_failure_message(&other)),
                        Err(e) => guard.report(false, format!("could not open a shell: {e}")),
                    }
                }
            }
            drop(guard);
        });
    }
    Ok(panes)
}

/// Guarantees one host of a run always reports an outcome, releases its
/// registry entry and closes its shell, on every exit path including a panic.
///
/// The cleanup lives in `Drop` rather than at the end of the task on purpose.
/// Drop runs while a panic unwinds; code at the end of the task does not. A
/// panicking engine task previously left the operator with a pane frozen on its
/// last state, a registry entry whose receiver was dead (so resume, skip and
/// stop all answered "already ended"), and a live root shell on the host, with
/// no way out short of restarting the app.
struct HostGuard {
    events: Arc<AppHandle>,
    run_state: SkillRunState,
    pty_state: PtyState,
    meta: HostMeta,
    reported: bool,
    /// How this host ended, deciding whether its shell is closed, kept open, or
    /// handed off. `Aborted` by default so an unwinding panic still closes.
    disposition: Disposition,
    /// The shell's effective uid == 0 at the end, forwarded to the panel.
    is_root: Option<bool>,
    /// The skill permits keeping the shell open on a natural finish. When false,
    /// a finished shell is closed exactly as it always was.
    allow_transfer: bool,
}

impl HostGuard {
    /// Reports this host's outcome, once. Later calls are ignored so the Drop
    /// fallback can't overwrite a real result.
    fn report(&mut self, ok: bool, message: String) {
        if self.reported {
            return;
        }
        self.reported = true;
        self.events.done(SkillDone {
            run_id: self.meta.run_id.clone(),
            host_id: self.meta.host_id,
            label: self.meta.label.clone(),
            session_id: self.meta.session_id.clone(),
            ok,
            message,
            is_root: self.is_root,
            // Mirrors exactly what Drop is about to do with the shell below.
            // Only a natural finish under a transfer-enabled skill leaves one
            // standing; an abort, a panic, and every failure to connect close
            // it or never opened one.
            shell_open: self.allow_transfer
                && matches!(self.disposition, Disposition::Finished),
        });
    }
}

impl Drop for HostGuard {
    fn drop(&mut self) {
        // Nothing reported means we are unwinding out of a panic. Say so rather
        // than leaving the pane waiting for an event that will never come.
        self.report(
            false,
            "the run stopped unexpectedly on this host; see the error log".into(),
        );
        match self.disposition {
            // Handed to a terminal tab: drop it from the run's tracking without
            // closing. The terminal owns the shell (and its close) now.
            Disposition::Detached => {
                self.run_state
                    .adopt_host(&self.meta.run_id, self.meta.host_id);
            }
            // A natural end. A transfer-enabled skill keeps the shell open and
            // lingering so the operator can send it to a terminal; otherwise it
            // closes exactly as it always did.
            Disposition::Finished if self.allow_transfer => {
                self.run_state
                    .linger_host(&self.meta.run_id, self.meta.host_id);
            }
            // Operator abort, a panic, or a non-transfer finish: close the shell
            // so it can't strand, and a root shell at that.
            Disposition::Finished | Disposition::Aborted => {
                self.run_state
                    .finish_host(&self.meta.run_id, self.meta.host_id);
                let _ = self.pty_state.close(&self.meta.session_id);
            }
        }
    }
}

fn open_failure_message(result: &crate::ssh::pty::PtyOpenResult) -> String {
    use crate::ssh::pty::PtyOpenResult as R;
    match result {
        R::AuthFailed { message } => format!("authentication failed: {message}"),
        R::Unreachable { message } => format!("unreachable: {message}"),
        R::KeyMismatch { .. } => "host key mismatch: connection refused".into(),
        R::UnknownKey { .. } => {
            "this host's key isn't trusted yet. Open a terminal to it once to review the key".into()
        }
        R::NoCredentials => "no credentials stored".into(),
        R::Opened { .. } => "opened".into(),
    }
}

/// Emergency stop: kills the sequence on **every** host at once by closing each
/// PTY. Irreversible and abrupt by design: it can leave a host mid-`apt`. The
/// graceful controls are per-host (`skill_abort`).
#[tauri::command]
pub fn skill_cancel(
    run_id: String,
    run_state: State<'_, SkillRunState>,
    pty_state: State<'_, PtyState>,
) -> AppResult<()> {
    // Dropping the run's entry closes every control channel, which each engine
    // (waiting or parked) reads as an abort.
    for session_id in run_state.cancel(&run_id) {
        let _ = pty_state.close(&session_id);
    }
    Ok(())
}

/// Wait for the current step's pattern again, with a fresh timeout. Does not
/// re-send a command that is still running. The engine keeps what the host
/// printed while parked unless the operator typed (see [`Ctl::Resume`]), so a
/// value that arrived during the pause satisfies the retried wait at once.
#[tauri::command]
pub fn skill_resume(
    run_id: String,
    host_id: i64,
    run_state: State<'_, SkillRunState>,
) -> AppResult<()> {
    run_state.resume(&run_id, host_id)
}

/// Treat the paused step as satisfied and take its success branch.
#[tauri::command]
pub fn skill_skip_step(
    run_id: String,
    host_id: i64,
    run_state: State<'_, SkillRunState>,
) -> AppResult<()> {
    run_state.send(&run_id, host_id, Ctl::SkipStep)
}

/// Ask for the keyboard on one host that is still running.
///
/// Does not take effect at once, and that is the design rather than a
/// limitation: the engine finishes the step it is on and parks in the gap
/// before the next one. A `run` step has a command executing that the engine is
/// still matching output against, and cutting in there would put two typists on
/// one shell. Once parked, the host is in exactly the state a timed-out step
/// leaves it in, with the same Resume, Stop host and (where the skill allows it)
/// To terminal exits.
#[tauri::command]
pub fn skill_take_over(
    run_id: String,
    host_id: i64,
    run_state: State<'_, SkillRunState>,
) -> AppResult<()> {
    run_state.send(&run_id, host_id, Ctl::TakeOver)
}

/// Stop one host gracefully, leaving the others running.
#[tauri::command]
pub fn skill_abort(
    run_id: String,
    host_id: i64,
    run_state: State<'_, SkillRunState>,
) -> AppResult<()> {
    run_state.send(&run_id, host_id, Ctl::Abort)
}

/// Send one host's live shell to a terminal tab. If the host is still being
/// driven this stops its engine without closing the PTY; if it already finished
/// (a transfer-enabled skill leaves it open) it just releases the run's claim on
/// it. Either way the frontend adopts the existing session by its id. Only
/// offered for skills with `allowTransfer` set, but the backend does not need
/// to re-check: the session lifecycle is the same regardless.
#[tauri::command]
pub fn skill_detach(
    run_id: String,
    host_id: i64,
    run_state: State<'_, SkillRunState>,
) -> AppResult<()> {
    run_state.detach(&run_id, host_id)
}

/// Close a finished run, closing every shell it still owns (lingering ones a
/// transfer-enabled skill left open). Shells already handed off to a terminal
/// tab were released from the run and are untouched. Distinct from the emergency
/// stop only in intent: this runs when the operator dismisses a completed run.
#[tauri::command]
pub fn skill_close_run(
    run_id: String,
    run_state: State<'_, SkillRunState>,
    pty_state: State<'_, PtyState>,
) -> AppResult<()> {
    for session_id in run_state.close_run(&run_id) {
        let _ = pty_state.close(&session_id);
    }
    Ok(())
}

/// Manual takeover: routes the operator's keystrokes to the host's PTY through
/// the same `SessionCmd::Write` channel the engine uses. Safe against races
/// because a paused engine sends nothing until the operator resumes it.
///
/// The keystrokes are read on the way past, not just forwarded: whether they end
/// in an Enter is what decides how the eventual resume treats the match buffer.
/// See [`SkillRunState::session_id_for_input`].
#[tauri::command]
pub fn skill_send_input(
    run_id: String,
    host_id: i64,
    data: String,
    run_state: State<'_, SkillRunState>,
    pty_state: State<'_, PtyState>,
) -> AppResult<()> {
    let bytes = data.as_bytes();
    let session_id = run_state.session_id_for_input(&run_id, host_id, bytes)?;
    pty_state.write(&session_id, bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_ids_are_unique_per_host_and_run() {
        assert_eq!(session_id_for("run1", 7), "skill-run1-7");
        assert_ne!(session_id_for("run1", 7), session_id_for("run1", 8));
        assert_ne!(session_id_for("run1", 7), session_id_for("run2", 7));
    }

    #[test]
    fn a_broken_graph_is_refused_at_save_time() {
        let input = skill_repo::SkillInput {
            name: "broken".into(),
            description: String::new(),
            icon: None,
            kind: skill_repo::KIND_SEQUENCE.into(),
            config_json: r#"{"startStepId":"a","steps":[
                {"kind":"send","id":"a","input":"x","next":"ghost"}]}"#
                .into(),
        };
        let err = validate_config(&input).unwrap_err().to_string();
        assert!(err.contains("ghost"), "got: {err}");
    }

    #[test]
    fn a_portable_file_round_trips_through_read_skill_file() {
        // Write the portable shape to a temp file and read it back as a
        // SkillInput, the way export then import would.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("skill.json");
        let portable = super::PortableSkill {
            broadside_skill: super::PORTABLE_VERSION,
            name: "Restart nginx".into(),
            description: "does a thing".into(),
            icon: Some("wrench".into()),
            kind: skill_repo::KIND_SEQUENCE.into(),
            config: serde_json::json!({
                "params": [],
                "startStepId": "s1",
                "steps": [{"kind":"send","id":"s1","input":"q","next":"stop"}],
            }),
        };
        std::fs::write(&path, serde_json::to_string_pretty(&portable).unwrap()).unwrap();

        let input = super::read_skill_file(path.to_string_lossy().into_owned()).unwrap();
        assert_eq!(input.name, "Restart nginx");
        assert_eq!(input.kind, skill_repo::KIND_SEQUENCE);
        assert!(input.config_json.contains("\"startStepId\":\"s1\""));
    }

    /// A plain skill stays version 1, so a build that predates all of this can
    /// still import it. Nothing in it is beyond such a build's reading.
    #[test]
    fn an_ordinary_skill_is_still_written_at_version_one() {
        let config = r#"{"startStepId":"s1","steps":[
            {"kind":"run","id":"s1","command":"uptime","onSuccess":"stop","onFailure":"stop"}]}"#;
        assert_eq!(
            super::portable_version_for(skill_repo::KIND_SEQUENCE, config),
            1
        );
    }

    /// The three things a v1.2.0 build cannot read (or would read as a
    /// different skill) each move the file to version 2, so that build says
    /// "made by a newer Broadside" instead of spitting a serde error.
    #[test]
    fn anything_newer_than_v1_2_0_moves_the_file_to_version_two() {
        let log_step = r#"{"startStepId":"s1","steps":[
            {"kind":"log","id":"s1","level":"error","message":"no","next":"stop"}]}"#;
        let timeout_goto = r#"{"startStepId":"s1","steps":[
            {"kind":"run","id":"s1","command":"x","onSuccess":"stop","onFailure":"stop",
             "onTimeout":"goto","onTimeoutTarget":"stop"}]}"#;
        let uncapped = r#"{"startStepId":"s1","unlimitedStepRepeats":true,"steps":[
            {"kind":"run","id":"s1","command":"x","onSuccess":"s1","onFailure":"stop"}]}"#;
        for config in [log_step, timeout_goto, uncapped] {
            assert_eq!(
                super::portable_version_for(skill_repo::KIND_SEQUENCE, config),
                2,
                "should need version 2: {config}"
            );
        }
    }

    #[test]
    fn a_version_one_file_still_imports() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("old.json");
        let portable = super::PortableSkill {
            broadside_skill: 1,
            name: "older".into(),
            description: String::new(),
            icon: None,
            kind: skill_repo::KIND_SEQUENCE.into(),
            config: serde_json::json!({
                "startStepId": "s1",
                "steps": [{"kind":"send","id":"s1","input":"q","next":"stop"}],
            }),
        };
        std::fs::write(&path, serde_json::to_string(&portable).unwrap()).unwrap();
        assert!(super::read_skill_file(path.to_string_lossy().into_owned()).is_ok());
    }

    #[test]
    fn a_file_from_a_newer_build_says_so() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("future.json");
        let portable = super::PortableSkill {
            broadside_skill: super::PORTABLE_VERSION + 1,
            name: "from the future".into(),
            description: String::new(),
            icon: None,
            kind: skill_repo::KIND_SEQUENCE.into(),
            config: serde_json::json!({
                "startStepId": "s1",
                "steps": [{"kind":"send","id":"s1","input":"q","next":"stop"}],
            }),
        };
        std::fs::write(&path, serde_json::to_string(&portable).unwrap()).unwrap();
        let err = super::read_skill_file(path.to_string_lossy().into_owned())
            .unwrap_err()
            .to_string();
        assert!(err.contains("newer Broadside"), "got: {err}");
    }

    #[test]
    fn read_skill_file_rejects_a_non_skill_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("junk.json");
        std::fs::write(&path, "{\"hello\":true}").unwrap();
        assert!(super::read_skill_file(path.to_string_lossy().into_owned()).is_err());
    }

    #[test]
    fn read_skill_file_rejects_a_broken_graph() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("broken.json");
        let portable = super::PortableSkill {
            broadside_skill: super::PORTABLE_VERSION,
            name: "broken".into(),
            description: String::new(),
            icon: None,
            kind: skill_repo::KIND_SEQUENCE.into(),
            config: serde_json::json!({
                "startStepId": "a",
                "steps": [{"kind":"send","id":"a","input":"x","next":"ghost"}],
            }),
        };
        std::fs::write(&path, serde_json::to_string(&portable).unwrap()).unwrap();
        let err = super::read_skill_file(path.to_string_lossy().into_owned())
            .unwrap_err()
            .to_string();
        assert!(err.contains("ghost"), "got: {err}");
    }

    #[test]
    fn a_well_formed_graph_saves() {
        let input = skill_repo::SkillInput {
            name: "fine".into(),
            description: String::new(),
            icon: None,
            kind: skill_repo::KIND_SEQUENCE.into(),
            config_json: r#"{"startStepId":"a","steps":[
                {"kind":"send","id":"a","input":"x","next":"stop"}]}"#
                .into(),
        };
        assert!(validate_config(&input).is_ok());
    }
}
