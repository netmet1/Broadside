//! SFTP subsystem client (feature: single-host file browser + transfers).
//!
//! russh itself implements no file transfer, so this layers `russh-sftp` on top
//! of the *same* authenticated connection path as the rest of the app: it reuses
//! [`super::connect_and_auth`], so TOFU host-key verification and password/key
//! auth behave identically to probe (test connection) and exec (broadcast), and
//! the connect result mirrors [`super::ProbeResult`]'s non-success variants so
//! the frontend reuses the existing TOFU / key-mismatch dialogs.
//!
//! Unlike probe/exec (which open, act, disconnect), a file *browser* issues many
//! rapid listings, so a fresh SSH handshake per click would be painfully slow.
//! [`SftpState`] therefore keeps sessions alive between operations, keyed by a
//! frontend-supplied `session_id`, the same registry shape as
//! [`super::pty::PtyState`].

use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, UNIX_EPOCH};

use russh::client::Handle;
use russh_sftp::client::SftpSession;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

use crate::error::{AppError, AppResult};

use super::{connect_and_auth, AuthMethod, ConnectFailure, PresentedKey, TofuHandler};

/// One remote directory entry. `kind` is `"dir" | "file" | "symlink"`.
#[derive(Debug, Clone, Serialize)]
pub struct SftpEntry {
    pub name: String,
    /// Absolute remote path (parent joined with name, POSIX `/`).
    pub path: String,
    pub kind: String,
    pub size: Option<u64>,
    /// Modification time, epoch seconds (None when the server omits it).
    pub mtime: Option<i64>,
    /// Unix permission bits (None when the server omits them).
    pub permissions: Option<u32>,
}

/// File count + total bytes for a directory, returned by the pre-flight scan
/// (to decide whether to warn) and by a recursive transfer (for the toast).
/// `cancelled` is true when a transfer stopped early at the user's request
/// (the counts are then whatever completed before the stop). `files`/`bytes`
/// count files actually transferred; `skipped` counts files left untouched by
/// the clash mode.
#[derive(Debug, Clone, Copy, Default, Serialize)]
pub struct TransferStats {
    pub files: u64,
    pub bytes: u64,
    pub skipped: u64,
    pub cancelled: bool,
}

/// What a transfer does when a file already exists at the destination: a single
/// file, and every file inside a folder, by the same rule.
///
/// It used to reach folder transfers only, and a single file always
/// overwrote. That made "Skip existing" a promise the selector could not keep
/// for the one case most likely to matter: dropping one file, already there, to
/// check it would be left alone. Overwriting truncates the destination the
/// moment it is opened, so a cancel part-way through then leaves neither copy.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransferMode {
    /// Always overwrite (truncate + rewrite). The default.
    OverwriteAll,
    /// Overwrite only when the source file is newer than the destination.
    NewerOnly,
    /// Never overwrite; only copy files missing at the destination.
    SkipExisting,
}

/// Whether an upload may write `remote_path`, given the source file's mtime.
///
/// A destination that can't be read is written to, in every mode: "is it
/// there?" failing is taken as "no", and the write that follows either works
/// or fails with the real reason.
async fn upload_may_write(
    conn: &SftpConn,
    remote_path: &str,
    src_mtime: Option<i64>,
    mode: TransferMode,
) -> bool {
    match mode {
        TransferMode::OverwriteAll => true,
        TransferMode::SkipExisting => !conn
            .sftp
            .try_exists(remote_path.to_string())
            .await
            .unwrap_or(false),
        TransferMode::NewerOnly => match conn.sftp.metadata(remote_path.to_string()).await {
            Ok(attrs) => source_is_newer(src_mtime, attrs.mtime.map(i64::from)),
            Err(_) => true,
        },
    }
}

/// Whether a download may write `local`, given the source file's mtime. The
/// local half of [`upload_may_write`], by the same rules.
fn download_may_write(local: &Path, src_mtime: Option<i64>, mode: TransferMode) -> bool {
    match mode {
        TransferMode::OverwriteAll => true,
        TransferMode::SkipExisting => !local.exists(),
        TransferMode::NewerOnly => match fs::metadata(local) {
            Ok(m) => source_is_newer(src_mtime, mtime_secs(&m)),
            Err(_) => true,
        },
    }
}

/// Newer only's test: strictly newer, and an unknown time on either side
/// overwrites, since a rule that can't be checked is not a reason to keep a
/// file the operator asked to be replaced.
fn source_is_newer(src: Option<i64>, dst: Option<i64>) -> bool {
    match (src, dst) {
        (Some(src), Some(dst)) => src > dst,
        _ => true,
    }
}

/// A local file's mtime as epoch seconds, the unit SFTP reports.
fn mtime_secs(m: &fs::Metadata) -> Option<i64> {
    m.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
}

/// Outcome of opening an SFTP session. `Ok` carries the initial (home) path;
/// the other variants mirror [`super::ProbeResult`] so the same dialogs apply.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum SftpConnectResult {
    Ok {
        session_id: String,
        cwd: String,
    },
    UnknownKey {
        key: PresentedKey,
    },
    KeyMismatch {
        stored_fingerprint: String,
        presented: PresentedKey,
    },
    AuthFailed {
        message: String,
    },
    Unreachable {
        message: String,
    },
    /// Host has no stored credentials; the session was not opened.
    NoCredentials,
}

impl From<ConnectFailure> for SftpConnectResult {
    fn from(f: ConnectFailure) -> Self {
        match f {
            ConnectFailure::UnknownKey { key } => SftpConnectResult::UnknownKey { key },
            ConnectFailure::KeyMismatch {
                stored_fingerprint,
                presented,
            } => SftpConnectResult::KeyMismatch {
                stored_fingerprint,
                presented,
            },
            ConnectFailure::AuthFailed { message } => SftpConnectResult::AuthFailed { message },
            ConnectFailure::Unreachable { message } => SftpConnectResult::Unreachable { message },
        }
    }
}

/// A live SFTP session: the SFTP wrapper plus the russh handle held only to keep
/// the underlying connection open. `SftpSession`'s methods take `&self` and
/// multiplex requests internally, so no per-session mutex is needed.
struct SftpConn {
    _handle: Handle<TofuHandler>,
    sftp: SftpSession,
}

/// Identifies one in-flight transfer: the session it belongs to, and the id the
/// frontend gave it. Both halves are needed, because two sessions choose their
/// transfer ids independently and a disconnect has to find every transfer
/// belonging to the session it is closing.
pub type TransferKey = (String, String);

/// Live SFTP sessions keyed by the frontend-supplied session id. Clone-cheap
/// (shared maps). Dropping the last `Arc` for a session closes its connection.
///
/// `cancels` holds one cancellation flag per *in-flight transfer*: a transfer
/// task keeps its own `Arc<SftpConn>`, so removing the session from `conns` does
/// NOT stop an in-flight walk, the loop instead polls its flag between files and
/// chunks and stops cooperatively when it's set (by an explicit cancel or by
/// disconnect).
///
/// Per transfer rather than per session because the Commander now runs several
/// at once down one session. A per-session flag would be replaced by whichever
/// transfer started last, and removed by whichever finished first, so a cancel
/// would reach one of them and silently miss the rest.
#[derive(Default, Clone)]
pub struct SftpState {
    conns: Arc<Mutex<HashMap<String, Arc<SftpConn>>>>,
    cancels: Arc<Mutex<HashMap<TransferKey, Arc<AtomicBool>>>>,
    /// Serial number for transfers that arrive without an id of their own, so
    /// two of them can never end up sharing a flag.
    next_anon: Arc<AtomicU64>,
}

impl SftpState {
    /// Clones the session's handle out from under the (sync) map lock so the
    /// lock is never held across an `.await`.
    fn get(&self, session_id: &str) -> AppResult<Arc<SftpConn>> {
        self.conns
            .lock()
            .unwrap()
            .get(session_id)
            .cloned()
            .ok_or_else(|| AppError::Ssh(format!("no such sftp session: {session_id}")))
    }

    fn insert(&self, session_id: String, conn: SftpConn) {
        self.conns.lock().unwrap().insert(session_id, Arc::new(conn));
    }

    /// Deregisters a session; dropping its `Arc` tears the connection down. Every
    /// in-flight transfer for the session is signalled to stop first.
    pub fn remove(&self, session_id: &str) {
        self.cancel_session(session_id);
        self.conns.lock().unwrap().remove(session_id);
    }

    /// Begins a cancellation scope for one transfer and returns the key to end it
    /// with plus the flag its loop polls. A transfer with no id of its own gets a
    /// private serial number, so it is still cancellable as part of its session
    /// and still independent of its neighbours.
    pub fn begin_transfer(
        &self,
        session_id: &str,
        transfer_id: Option<&str>,
    ) -> (TransferKey, Arc<AtomicBool>) {
        let id = match transfer_id {
            Some(id) => id.to_string(),
            None => format!("anon:{}", self.next_anon.fetch_add(1, Ordering::Relaxed)),
        };
        let key = (session_id.to_string(), id);
        let flag = Arc::new(AtomicBool::new(false));
        self.cancels.lock().unwrap().insert(key.clone(), flag.clone());
        (key, flag)
    }

    /// Ends a transfer's cancellation scope.
    pub fn end_transfer(&self, key: &TransferKey) {
        self.cancels.lock().unwrap().remove(key);
    }

    /// Signals one transfer to stop at its next chunk. A transfer that has
    /// already finished, or was never started, is silently nothing to do.
    pub fn cancel_transfer(&self, session_id: &str, transfer_id: &str) {
        let key = (session_id.to_string(), transfer_id.to_string());
        if let Some(flag) = self.cancels.lock().unwrap().get(&key) {
            flag.store(true, Ordering::Relaxed);
        }
    }

    /// Signals every in-flight transfer belonging to a session to stop.
    pub fn cancel_session(&self, session_id: &str) {
        for (key, flag) in self.cancels.lock().unwrap().iter() {
            if key.0 == session_id {
                flag.store(true, Ordering::Relaxed);
            }
        }
    }

    /// How many SFTP sessions are open.
    pub fn count(&self) -> usize {
        self.conns.lock().unwrap().len()
    }

    /// Stops every transfer and drops every session, as [`remove`](Self::remove)
    /// does for one, and returns how many sessions there were. For a page
    /// reload, which leaves the new page knowing none of the old ids.
    pub fn close_all(&self) -> usize {
        for flag in self.cancels.lock().unwrap().values() {
            flag.store(true, Ordering::Relaxed);
        }
        let conns: Vec<Arc<SftpConn>> =
            self.conns.lock().unwrap().drain().map(|(_, c)| c).collect();
        conns.len()
    }
}

/// dir → 0, symlink → 1, file → 2, so listings show folders first.
fn kind_rank(kind: &str) -> u8 {
    match kind {
        "dir" => 0,
        "symlink" => 1,
        _ => 2,
    }
}

/// Opens an authenticated SFTP session and registers it under `session_id`.
pub async fn open(
    state: &SftpState,
    session_id: String,
    hostname: &str,
    port: u16,
    username: &str,
    trusted_fingerprints: Vec<String>,
    auth: AuthMethod,
) -> AppResult<SftpConnectResult> {
    let handle =
        match connect_and_auth(hostname, port, username, trusted_fingerprints, auth).await? {
            Ok(h) => h,
            Err(failure) => return Ok(failure.into()),
        };

    let channel = handle
        .channel_open_session()
        .await
        .map_err(|e| AppError::Ssh(format!("sftp channel open: {e}")))?;
    channel
        .request_subsystem(true, "sftp")
        .await
        .map_err(|e| AppError::Ssh(format!("sftp subsystem request: {e}")))?;
    let sftp = SftpSession::new(channel.into_stream())
        .await
        .map_err(|e| AppError::Ssh(format!("sftp init: {e}")))?;

    // Resolve the home directory as the initial listing path.
    let cwd = sftp
        .canonicalize(".")
        .await
        .map_err(|e| AppError::Ssh(format!("sftp canonicalize home: {e}")))?;

    state.insert(session_id.clone(), SftpConn { _handle: handle, sftp });
    Ok(SftpConnectResult::Ok { session_id, cwd })
}

/// Lists a remote directory, folders first then files, each alphabetical.
pub async fn list(state: &SftpState, session_id: &str, path: &str) -> AppResult<Vec<SftpEntry>> {
    let conn = state.get(session_id)?;
    let read_dir = conn
        .sftp
        .read_dir(path.to_string())
        .await
        .map_err(|e| AppError::Ssh(format!("sftp read_dir {path}: {e}")))?;

    let mut entries: Vec<SftpEntry> = read_dir
        .map(|entry| {
            let md = entry.metadata();
            let kind = if md.is_dir() {
                "dir"
            } else if md.is_symlink() {
                "symlink"
            } else {
                "file"
            };
            SftpEntry {
                name: entry.file_name(),
                path: entry.path(),
                kind: kind.to_string(),
                size: md.size,
                mtime: md.mtime.map(|m| m as i64),
                permissions: md.permissions,
            }
        })
        .collect();

    entries.sort_by(|a, b| {
        kind_rank(&a.kind)
            .cmp(&kind_rank(&b.kind))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

/// Creates a remote directory.
pub async fn mkdir(state: &SftpState, session_id: &str, path: &str) -> AppResult<()> {
    let conn = state.get(session_id)?;
    conn.sftp
        .create_dir(path.to_string())
        .await
        .map_err(|e| AppError::Ssh(format!("sftp mkdir {path}: {e}")))
}

/// Removes a remote file (or empty directory when `is_dir`).
pub async fn remove(
    state: &SftpState,
    session_id: &str,
    path: &str,
    is_dir: bool,
) -> AppResult<()> {
    let conn = state.get(session_id)?;
    if is_dir {
        // Check emptiness ourselves so a non-empty folder gets a clear message
        // instead of the server's generic "failure".
        let mut listing = conn
            .sftp
            .read_dir(path.to_string())
            .await
            .map_err(|e| AppError::Ssh(format!("sftp delete {path}: {e}")))?;
        if listing.next().is_some() {
            return Err(AppError::Ssh(format!("{path}: folder not empty")));
        }
        conn.sftp
            .remove_dir(path.to_string())
            .await
            .map_err(|e| AppError::Ssh(format!("sftp delete {path}: {e}")))
    } else {
        conn.sftp
            .remove_file(path.to_string())
            .await
            .map_err(|e| AppError::Ssh(format!("sftp delete {path}: {e}")))
    }
}

/// Renames a remote file or folder where it stands and returns its new path.
///
/// As with the local rename, `new_name` is a bare name, so a rename can only
/// change the name and never moves anything to another folder. An existing
/// entry of that name is refused rather than replaced: servers differ on
/// whether an SFTP rename overwrites, and a rename should never be the thing
/// that throws a file away.
pub async fn rename(
    state: &SftpState,
    session_id: &str,
    path: &str,
    new_name: &str,
) -> AppResult<String> {
    let target = remote_rename_target(path, new_name)?;
    if target == path {
        return Ok(target);
    }
    let conn = state.get(session_id)?;
    if conn.sftp.symlink_metadata(target.clone()).await.is_ok() {
        return Err(AppError::Ssh(format!("{new_name} already exists here")));
    }
    conn.sftp
        .rename(path.to_string(), target.clone())
        .await
        .map_err(|e| AppError::Ssh(format!("sftp rename {path}: {e}")))?;
    Ok(target)
}

/// Where a remote rename of `path` to `new_name` lands: the same folder, the
/// new name. Refuses a name that is a path (a `/`), a `.` or `..`, or one with
/// a NUL in it, and refuses to rename the root.
fn remote_rename_target(path: &str, new_name: &str) -> AppResult<String> {
    let bad_name = new_name.is_empty()
        || new_name == "."
        || new_name == ".."
        || new_name.contains('/')
        || new_name.contains('\0');
    if bad_name {
        return Err(AppError::InvalidInput(format!(
            "{new_name:?} can't be used as a name"
        )));
    }
    let trimmed = path.trim_end_matches('/');
    match trimmed.rsplit_once('/') {
        Some((parent, old)) if !old.is_empty() => {
            let parent = if parent.is_empty() { "/" } else { parent };
            Ok(if parent.ends_with('/') {
                format!("{parent}{new_name}")
            } else {
                format!("{parent}/{new_name}")
            })
        }
        _ => Err(AppError::InvalidInput(format!("{path} can't be renamed"))),
    }
}

/// Chunk size for streamed transfers. Streaming (rather than buffering the whole
/// file in RAM) keeps memory flat however many transfers are in flight, and lets
/// us report byte progress as we go.
const TRANSFER_CHUNK: usize = 64 * 1024;

/// Copies a stream in [`TRANSFER_CHUNK`] pieces, polling `cancel` between them
/// and reporting the running byte count no more often than [`PROGRESS_INTERVAL`].
/// Returns the bytes copied and whether it stopped early because it was
/// cancelled.
///
/// One place for the chunk loop, because there are four of them: a single file
/// each way, and each file inside a recursive folder walk. The folder walk used
/// to read whole files into memory instead, which was survivable while one
/// transfer ran at a time and is not now that several do.
async fn copy_stream<R, W>(
    src: &mut R,
    dst: &mut W,
    cancel: &AtomicBool,
    mut on_bytes: impl FnMut(u64),
) -> std::io::Result<(u64, bool)>
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    let mut buf = vec![0u8; TRANSFER_CHUNK];
    let mut total: u64 = 0;
    let mut last_tick = Instant::now();
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Ok((total, true));
        }
        let n = src.read(&mut buf).await?;
        if n == 0 {
            return Ok((total, false));
        }
        dst.write_all(&buf[..n]).await?;
        total += n as u64;
        if last_tick.elapsed() >= PROGRESS_INTERVAL {
            on_bytes(total);
            last_tick = Instant::now();
        }
    }
}

/// Throws away a local destination a transfer did not finish writing.
///
/// A part-written file carrying the name of the file the operator asked for is
/// worse than nothing there at all: it looks like the file, nothing about it
/// says it is short, and the next thing to read it gets a truncated answer with
/// no error. So a transfer that stops early takes its destination with it, and
/// only whole files are ever left behind. There is no resume, so there is
/// nothing the stump could have been kept for.
///
/// The handle is taken by value and flushed before it is dropped, because
/// tokio's file writes finish on a background task and Windows will not unlink a
/// file that is still open.
///
/// Note the one thing this cannot give back. A destination that already existed
/// was truncated the moment it was opened for writing, so the old contents were
/// gone before the first byte of the new ones arrived. Removing the stump is the
/// best that is left, not a way of putting the old file back.
async fn discard_local(mut file: tokio::fs::File, path: &Path) {
    let _ = file.flush().await;
    drop(file);
    let _ = tokio::fs::remove_file(path).await;
}

/// The remote half of [`discard_local`]: closes the handle, then unlinks.
async fn discard_remote(conn: &SftpConn, mut file: russh_sftp::client::fs::File, path: &str) {
    let _ = file.shutdown().await;
    drop(file);
    let _ = conn.sftp.remove_file(path.to_string()).await;
}

/// What a single-file transfer did.
///
/// `cancelled` means it was stopped part-way, and therefore that the destination
/// has been removed: the bytes it reports crossed the wire but none of them were
/// kept. Callers show that rather than a byte count, because a count of bytes
/// that no longer exist anywhere reads like a partial success.
///
/// `skipped` means the clash mode left the destination as it was, so nothing
/// was sent or written and `bytes` is 0.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct FileTransfer {
    pub bytes: u64,
    pub cancelled: bool,
    pub skipped: bool,
}

impl FileTransfer {
    const SKIPPED: FileTransfer = FileTransfer {
        bytes: 0,
        cancelled: false,
        skipped: true,
    };
}

/// Uploads a local file to `remote_path`, streaming in chunks. `on_progress` is
/// called periodically + at the end; `cancel` is polled between chunks so the
/// transfer stops cooperatively, and a stopped or failed upload removes the
/// part-written remote file. A file `mode` says to leave alone is not opened
/// for writing at all.
pub async fn upload(
    state: &SftpState,
    session_id: &str,
    local_path: &str,
    remote_path: &str,
    mode: TransferMode,
    cancel: &AtomicBool,
    on_progress: impl Fn(u64),
) -> AppResult<FileTransfer> {
    let conn = state.get(session_id)?;
    // Opened before the clash check, so a source that has gone is an error
    // rather than a quiet "skipped".
    let mut src = tokio::fs::File::open(local_path).await?;
    if mode != TransferMode::OverwriteAll {
        let src_mtime = src
            .metadata()
            .await
            .ok()
            .and_then(|m| mtime_secs(&m));
        if !upload_may_write(&conn, remote_path, src_mtime, mode).await {
            return Ok(FileTransfer::SKIPPED);
        }
    }
    let mut dst = conn
        .sftp
        .create(remote_path.to_string())
        .await
        .map_err(|e| AppError::Ssh(format!("sftp create {remote_path}: {e}")))?;

    match copy_stream(&mut src, &mut dst, cancel, &on_progress).await {
        Ok((bytes, false)) => {
            // Flush + close the remote file so the write is durable before we
            // return.
            dst.shutdown()
                .await
                .map_err(|e| AppError::Ssh(format!("sftp finalize {remote_path}: {e}")))?;
            on_progress(bytes);
            Ok(FileTransfer {
                bytes,
                cancelled: false,
                skipped: false,
            })
        }
        Ok((bytes, true)) => {
            discard_remote(&conn, dst, remote_path).await;
            Ok(FileTransfer {
                bytes,
                cancelled: true,
                skipped: false,
            })
        }
        Err(e) => {
            discard_remote(&conn, dst, remote_path).await;
            Err(AppError::Ssh(format!("sftp upload {remote_path}: {e}")))
        }
    }
}

/// Downloads `remote_path` to a local file, streaming in chunks. `on_progress`
/// is called periodically + at the end; `cancel` is polled between chunks so the
/// transfer stops cooperatively, and a stopped or failed download removes the
/// part-written local file. A file `mode` says to leave alone is not opened for
/// writing at all.
pub async fn download(
    state: &SftpState,
    session_id: &str,
    remote_path: &str,
    local_path: &str,
    mode: TransferMode,
    cancel: &AtomicBool,
    on_progress: impl Fn(u64),
) -> AppResult<FileTransfer> {
    // Before the session is touched, because a destination we will not write to
    // is not worth opening the remote file for.
    let dest = safe_local_destination(local_path)?;
    let conn = state.get(session_id)?;
    // Opened before the clash check, so a source that has gone is an error
    // rather than a quiet "skipped".
    let mut src = conn
        .sftp
        .open(remote_path.to_string())
        .await
        .map_err(|e| AppError::Ssh(format!("sftp open {remote_path}: {e}")))?;
    if mode != TransferMode::OverwriteAll {
        // Only Newer only needs the time, and it costs a round trip.
        let src_mtime = if mode == TransferMode::NewerOnly {
            src.metadata().await.ok().and_then(|a| a.mtime).map(i64::from)
        } else {
            None
        };
        if !download_may_write(dest, src_mtime, mode) {
            let _ = src.shutdown().await;
            return Ok(FileTransfer::SKIPPED);
        }
    }
    let mut dst = tokio::fs::File::create(dest).await?;

    match copy_stream(&mut src, &mut dst, cancel, &on_progress).await {
        Ok((bytes, false)) => {
            dst.flush().await?;
            on_progress(bytes);
            Ok(FileTransfer {
                bytes,
                cancelled: false,
                skipped: false,
            })
        }
        Ok((bytes, true)) => {
            discard_local(dst, dest).await;
            Ok(FileTransfer {
                bytes,
                cancelled: true,
                skipped: false,
            })
        }
        Err(e) => {
            discard_local(dst, dest).await;
            Err(AppError::Ssh(format!("sftp download {remote_path}: {e}")))
        }
    }
}

/// Creates `path` and any missing ancestors on the remote (like `mkdir -p`).
/// Each component is created in turn, ignoring "already exists"; the final path
/// is then verified to be a directory. Backs the "create path if doesn't exist"
/// toggle for single-file puts to a not-yet-existing remote directory.
pub async fn ensure_dir(state: &SftpState, session_id: &str, path: &str) -> AppResult<()> {
    let conn = state.get(session_id)?;
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() {
        return Ok(());
    }
    let absolute = trimmed.starts_with('/');
    let mut acc = String::new();
    for (i, comp) in trimmed.split('/').filter(|c| !c.is_empty()).enumerate() {
        if i == 0 {
            if absolute {
                acc.push('/');
            }
        } else {
            acc.push('/');
        }
        acc.push_str(comp);
        let _ = conn.sftp.create_dir(acc.clone()).await; // ignore "already exists"
    }
    match conn.sftp.metadata(trimmed.to_string()).await {
        Ok(md) if md.is_dir() => Ok(()),
        Ok(_) => Err(AppError::Ssh(format!(
            "{trimmed}: exists but is not a directory"
        ))),
        Err(e) => Err(AppError::Ssh(format!("sftp ensure_dir {trimmed}: {e}"))),
    }
}

// --- Recursive directory transfers -----------------------------------------
//
// Symlinks are skipped throughout (avoids loops and dangling links); only real
// files and directories are counted/transferred.

/// One entry from a local directory walk, in pre-order (a directory is always
/// listed before its contents so remote dirs get created before their files).
struct LocalWalkEntry {
    /// Path relative to the walk root, POSIX-separated (for the remote side).
    rel: String,
    is_dir: bool,
    abs: PathBuf,
    /// File size (0 for dirs) and mtime, used for the clash mode + progress.
    size: u64,
    mtime: Option<i64>,
}

fn walk_local(root: &Path) -> std::io::Result<Vec<LocalWalkEntry>> {
    let mut out = Vec::new();
    walk_local_inner(root, "", &mut out)?;
    Ok(out)
}

fn walk_local_inner(dir: &Path, rel: &str, out: &mut Vec<LocalWalkEntry>) -> std::io::Result<()> {
    let mut entries: Vec<_> = fs::read_dir(dir)?.filter_map(Result::ok).collect();
    entries.sort_by_key(|e| e.file_name());
    for e in entries {
        let ft = match e.file_type() {
            Ok(f) => f,
            Err(_) => continue,
        };
        if ft.is_symlink() {
            continue;
        }
        let name = e.file_name().to_string_lossy().to_string();
        let child_rel = if rel.is_empty() {
            name
        } else {
            format!("{rel}/{name}")
        };
        if ft.is_dir() {
            out.push(LocalWalkEntry {
                rel: child_rel.clone(),
                is_dir: true,
                abs: e.path(),
                size: 0,
                mtime: None,
            });
            walk_local_inner(&e.path(), &child_rel, out)?;
        } else {
            let meta = e.metadata().ok();
            let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
            let mtime = meta.as_ref().and_then(mtime_secs);
            out.push(LocalWalkEntry {
                rel: child_rel,
                is_dir: false,
                abs: e.path(),
                size,
                mtime,
            });
        }
    }
    Ok(())
}

/// Throttle between progress callbacks so a folder of many tiny files doesn't
/// flood the UI with events.
const PROGRESS_INTERVAL: Duration = Duration::from_millis(120);

/// Recursively uploads a local directory to `remote_root` (created if missing).
/// `on_progress(files_done, bytes_done)` is called periodically + at the end.
///
/// A folder transfer that is cancelled or fails keeps the whole files it
/// delivered, but not the empty folders it made on the way to files it never
/// got to: those are removed on the way out (see [`prune_remote_dirs`]).
pub async fn upload_dir(
    state: &SftpState,
    session_id: &str,
    local_root: &str,
    remote_root: &str,
    mode: TransferMode,
    cancel: &AtomicBool,
    on_progress: impl Fn(u64, u64),
) -> AppResult<TransferStats> {
    let conn = state.get(session_id)?;
    let mut created: Vec<String> = Vec::new();
    let result = upload_dir_walk(
        &conn,
        local_root,
        remote_root,
        mode,
        cancel,
        on_progress,
        &mut created,
    )
    .await;
    if !matches!(&result, Ok(stats) if !stats.cancelled) {
        prune_remote_dirs(&conn, &created).await;
    }
    result
}

async fn upload_dir_walk(
    conn: &SftpConn,
    local_root: &str,
    remote_root: &str,
    mode: TransferMode,
    cancel: &AtomicBool,
    on_progress: impl Fn(u64, u64),
    created: &mut Vec<String>,
) -> AppResult<TransferStats> {
    // Create the destination root; "already exists" is fine, and is the one
    // case that is not ours to remove afterwards.
    if conn.sftp.create_dir(remote_root.to_string()).await.is_ok() {
        created.push(remote_root.to_string());
    }
    let base = remote_root.trim_end_matches('/');

    let walk = walk_local(Path::new(local_root))?;
    let mut stats = TransferStats::default();
    // Progress is over every file we process (transferred + skipped) so the bar
    // still reaches 100% when some files are skipped by the clash mode.
    let mut done_files: u64 = 0;
    let mut done_bytes: u64 = 0;
    let mut last_tick = Instant::now();
    for item in walk {
        if cancel.load(Ordering::Relaxed) {
            stats.cancelled = true;
            break;
        }
        let remote_path = format!("{base}/{}", item.rel);
        if item.is_dir {
            // An error here is almost always "already exists", which is fine.
            if conn.sftp.create_dir(remote_path.clone()).await.is_ok() {
                created.push(remote_path);
            }
            continue;
        }

        let write = upload_may_write(conn, &remote_path, item.mtime, mode).await;

        done_files += 1;
        if write {
            let mut src = tokio::fs::File::open(&item.abs).await?;
            let mut file = conn
                .sftp
                .create(remote_path.clone())
                .await
                .map_err(|e| AppError::Ssh(format!("sftp create {remote_path}: {e}")))?;
            // Bytes are counted as they go rather than added in one jump when the
            // file lands, so the bar moves during a single large file instead of
            // sitting still and then leaping. `base`/`files_now` are copies, so
            // the closure isn't borrowing counters the loop is about to change.
            let base = done_bytes;
            let files_now = done_files;
            let copied = copy_stream(&mut src, &mut file, cancel, |n| {
                on_progress(files_now, base + n)
            })
            .await;
            match copied {
                Ok((n, false)) => {
                    file.shutdown().await.map_err(|e| {
                        AppError::Ssh(format!("sftp finalize {remote_path}: {e}"))
                    })?;
                    done_bytes = base + n;
                    stats.files += 1;
                    stats.bytes += n;
                }
                // Stopped part-way through this one. It is a stump, so it is
                // removed, and it counts as neither transferred nor skipped: the
                // files reported are the whole ones that were left behind.
                Ok((_, true)) => {
                    discard_remote(conn, file, &remote_path).await;
                    done_files -= 1;
                    stats.cancelled = true;
                    break;
                }
                Err(e) => {
                    discard_remote(conn, file, &remote_path).await;
                    return Err(AppError::Ssh(format!(
                        "sftp upload {remote_path}: {e}"
                    )));
                }
            }
        } else {
            done_bytes += item.size;
            stats.skipped += 1;
        }
        if last_tick.elapsed() >= PROGRESS_INTERVAL {
            on_progress(done_files, done_bytes);
            last_tick = Instant::now();
        }
    }
    on_progress(done_files, done_bytes);
    Ok(stats)
}

/// Joins a server-supplied directory-entry name onto the local destination dir,
/// rejecting anything that isn't a single, ordinary path component.
///
/// SECURITY: `entry.file_name()` on a remote listing is controlled by the remote
/// host, not us. A malicious or compromised SFTP server can return an entry named
/// `..`, `..\..\evil`, `/etc/...`, `C:foo` etc.; `Path::join` honours `..` and
/// resets on an absolute/drive component, so joining it unchecked would let a
/// directory GET write *outside* the folder the user picked (path traversal →
/// arbitrary local file write). Any such name aborts the transfer for that host.
fn safe_local_child(ldir: &Path, name: &str) -> AppResult<PathBuf> {
    let unsafe_name = name.is_empty()
        || name == "."
        || name == ".."
        || name.contains('/')
        || name.contains('\\')
        || name.contains(':') // Windows drive / alternate-data-stream separator
        || name.contains('\0');
    if unsafe_name {
        return Err(AppError::Ssh(format!(
            "refusing unsafe remote entry name {name:?} (possible path traversal)"
        )));
    }
    if cfg!(windows) {
        if let Some(why) = windows_name_problem(name) {
            return Err(AppError::Ssh(format!(
                "refusing remote entry name {name:?}: Windows cannot hold it ({why})"
            )));
        }
    }
    Ok(ldir.join(name))
}

/// What makes `name` a name Windows cannot keep as an ordinary file, or `None`
/// when it can. Applied to remote names on Windows only (see
/// [`safe_local_child`]); every one of these is a plain file name on a Linux
/// server, and on a Mac.
///
/// SECURITY: none of these climbs out of the folder, but each one lands
/// somewhere other than the file it names. Windows drops a trailing dot or
/// space, so `report.txt.` overwrites the folder's `report.txt`; a reserved
/// device name (`CON`, `NUL`, `COM1`, also with an extension, `nul.txt`) is a
/// device rather than a file, so the download writes to a port or to nothing.
/// The remaining characters cannot be in a Windows name at all, and are named
/// here rather than left to fail as an unexplained create error.
fn windows_name_problem(name: &str) -> Option<&'static str> {
    if name.ends_with('.') || name.ends_with(' ') {
        return Some("it ends in a dot or a space, which Windows drops");
    }
    if name
        .chars()
        .any(|c| (c as u32) < 0x20 || matches!(c, '<' | '>' | '"' | '|' | '?' | '*'))
    {
        return Some("it holds a character Windows does not allow in a name");
    }
    // The device names count with any extension and with spaces before the
    // first dot: `NUL.txt` and `NUL .txt` are both the NUL device.
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    const DEVICES: &[&str] = &["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"];
    const PORT_DIGITS: &[&str] = &[
        "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "\u{b9}", "\u{b2}", "\u{b3}",
    ];
    let port = ["COM", "LPT"]
        .iter()
        .any(|p| stem.strip_prefix(p).is_some_and(|n| PORT_DIGITS.contains(&n)));
    if port || DEVICES.contains(&stem.as_str()) {
        return Some("it is a reserved device name");
    }
    None
}

/// Checks the local path a download is about to write to, before anything is
/// created.
///
/// SECURITY: [`safe_local_child`] guards the names `download_dir` invents for
/// itself as it recurses, and [`download_destination`] the name that *starts* a
/// transfer, which the IPC commands take apart from the folder for that reason.
/// This is the second line behind it: the path is built from the folder
/// the operator is looking at plus a name the **remote host chose**: an entry
/// name from a listing in the Commander, or a glob match on the Broadcast tab.
/// Joining a name of `..\..\evil.exe` gives a path that climbs out of the folder
/// the operator picked and lands wherever the host wanted, so a GET from a
/// hostile or compromised server is an arbitrary local file write. Dropping a
/// file in the Startup folder makes that code execution at next logon. The
/// guarantee therefore has to be made on this side of the IPC boundary, where it
/// covers every caller including the ones written later.
///
/// The rule is that a download destination may not climb. A parent-directory
/// component is **refused, not normalised away**: normalising is precisely what
/// the attack wants, since `…\Downloads\..\..\evil.exe` normalises to a
/// perfectly well-formed path that is simply somewhere else. Nothing legitimate
/// is being refused, because the Commander's local pane navigates by trimming
/// components rather than by appending `..`, and its entries are built from a
/// directory it has just listed.
fn safe_local_destination(local_path: &str) -> AppResult<&Path> {
    let path = Path::new(local_path);
    let unsafe_dest = local_path.is_empty()
        || local_path.contains('\0')
        // Relative would resolve against whatever the process's working
        // directory happens to be, which is not a place the operator chose.
        || !path.is_absolute()
        || path.components().any(|c| matches!(c, Component::ParentDir))
        // A bare root or drive prefix is not a file to write, and for a
        // directory transfer it is the whole volume.
        || path.file_name().is_none();
    if unsafe_dest {
        return Err(AppError::Ssh(format!(
            "refusing unsafe local destination {local_path:?} (possible path traversal)"
        )));
    }
    Ok(path)
}

/// The local path a GET writes to: `name` in the folder `local_dir`.
///
/// SECURITY: `name` is the remote entry's own name, so the host chose it, and it
/// arrives apart from the folder so it can be checked as a name. Joined by the
/// caller, a name with separators in it but no `..` (`Library/LaunchAgents`,
/// or on Windows `AppData\Roaming\...\Startup\x.bat`, an ordinary file name on
/// a Linux server) makes a path [`safe_local_destination`] has no reason to
/// refuse, and that lands wherever the host wanted.
pub fn download_destination(local_dir: &str, name: &str) -> AppResult<String> {
    let path = safe_local_child(Path::new(local_dir), name)?
        .to_string_lossy()
        .into_owned();
    safe_local_destination(&path)?;
    Ok(path)
}

/// Removes the folders a stopped folder download made, if they are still empty,
/// deepest first so a parent empties as its children go. `remove_dir` refuses a
/// folder with anything in it, so a folder holding a whole file, or one that
/// was there before and was only ever written into, is never touched.
async fn prune_local_dirs(created: &[PathBuf]) {
    for dir in created.iter().rev() {
        let _ = tokio::fs::remove_dir(dir).await;
    }
}

/// The remote half of [`prune_local_dirs`]. The server refuses to remove a
/// folder that is not empty, which is the same guarantee.
async fn prune_remote_dirs(conn: &SftpConn, created: &[String]) {
    for dir in created.iter().rev() {
        let _ = conn.sftp.remove_dir(dir.clone()).await;
    }
}

/// Recursively downloads a remote directory to `local_root` (which is created).
/// `on_progress(files_done, bytes_done)` is called periodically + at the end.
///
/// As with [`upload_dir`], a stopped or failed download keeps its whole files
/// and removes the empty folders it made (see [`prune_local_dirs`]).
pub async fn download_dir(
    state: &SftpState,
    session_id: &str,
    remote_root: &str,
    local_root: &str,
    mode: TransferMode,
    cancel: &AtomicBool,
    on_progress: impl Fn(u64, u64),
) -> AppResult<TransferStats> {
    // The root of a folder GET is named by the host too (it is the remote
    // directory's own name, joined onto the local folder by the caller), so it
    // gets the same check as a single file. Every name below it is
    // `safe_local_child`'s job.
    safe_local_destination(local_root)?;
    let conn = state.get(session_id)?;
    let mut created: Vec<PathBuf> = Vec::new();
    let result = download_dir_walk(
        &conn,
        remote_root,
        local_root,
        mode,
        cancel,
        on_progress,
        &mut created,
    )
    .await;
    if !matches!(&result, Ok(stats) if !stats.cancelled) {
        prune_local_dirs(&created).await;
    }
    result
}

async fn download_dir_walk(
    conn: &SftpConn,
    remote_root: &str,
    local_root: &str,
    mode: TransferMode,
    cancel: &AtomicBool,
    on_progress: impl Fn(u64, u64),
    created: &mut Vec<PathBuf>,
) -> AppResult<TransferStats> {
    let mut stats = TransferStats::default();
    // Progress covers processed (transferred + skipped) files, so the bar still
    // completes when the clash mode skips some.
    let mut done_files: u64 = 0;
    let mut done_bytes: u64 = 0;
    let mut last_tick = Instant::now();
    // (remote dir, matching local dir) worklist.
    let mut stack: Vec<(String, PathBuf)> = vec![(remote_root.to_string(), PathBuf::from(local_root))];
    'walk: while let Some((rpath, ldir)) = stack.pop() {
        // Its parent is either the folder the user dropped into or one this
        // walk made, so only `ldir` itself can be new.
        if !ldir.exists() {
            tokio::fs::create_dir_all(&ldir).await?;
            created.push(ldir.clone());
        }
        let read_dir = conn
            .sftp
            .read_dir(rpath.clone())
            .await
            .map_err(|e| AppError::Ssh(format!("sftp read_dir {rpath}: {e}")))?;
        for entry in read_dir {
            if cancel.load(Ordering::Relaxed) {
                stats.cancelled = true;
                break 'walk;
            }
            let md = entry.metadata();
            if md.is_symlink() {
                continue;
            }
            let child_local = safe_local_child(&ldir, &entry.file_name())?;
            if md.is_dir() {
                stack.push((entry.path(), child_local));
                continue;
            }

            let write = download_may_write(&child_local, md.mtime.map(i64::from), mode);

            done_files += 1;
            if write {
                let rp = entry.path();
                let mut file = conn
                    .sftp
                    .open(rp.clone())
                    .await
                    .map_err(|e| AppError::Ssh(format!("sftp open {rp}: {e}")))?;
                let mut dst = tokio::fs::File::create(&child_local).await?;
                // Counted as it streams, so the bar moves during one large file
                // rather than jumping when it lands. `base`/`files_now` are
                // copies, so the closure isn't borrowing counters the loop is
                // about to change.
                let base = done_bytes;
                let files_now = done_files;
                let copied = copy_stream(&mut file, &mut dst, cancel, |b| {
                    on_progress(files_now, base + b)
                })
                .await;
                match copied {
                    Ok((n, false)) => {
                        dst.flush().await?;
                        done_bytes = base + n;
                        stats.files += 1;
                        stats.bytes += n;
                    }
                    // Stopped part-way through this one. It is a stump, so it is
                    // removed, and it counts as neither transferred nor skipped:
                    // the files reported are the whole ones left behind.
                    Ok((_, true)) => {
                        discard_local(dst, &child_local).await;
                        done_files -= 1;
                        stats.cancelled = true;
                        break 'walk;
                    }
                    Err(e) => {
                        discard_local(dst, &child_local).await;
                        return Err(AppError::Ssh(format!("sftp download {rp}: {e}")));
                    }
                }
            } else {
                done_bytes += md.size.unwrap_or(0);
                stats.skipped += 1;
            }
            if last_tick.elapsed() >= PROGRESS_INTERVAL {
                on_progress(done_files, done_bytes);
                last_tick = Instant::now();
            }
        }
    }
    on_progress(done_files, done_bytes);
    Ok(stats)
}

/// Recursively counts files + total bytes under a remote directory (pre-flight
/// for the large-folder warning).
///
/// `cancel` is polled before each directory is read, so a scan of a huge tree
/// can be stopped, and a disconnect stops it too. A stopped scan comes back
/// with `cancelled` set and counts that mean nothing.
pub async fn scan_remote_dir(
    state: &SftpState,
    session_id: &str,
    path: &str,
    cancel: &AtomicBool,
) -> AppResult<TransferStats> {
    let conn = state.get(session_id)?;
    let mut stats = TransferStats::default();
    let mut stack = vec![path.to_string()];
    while let Some(p) = stack.pop() {
        if cancel.load(Ordering::Relaxed) {
            stats.cancelled = true;
            break;
        }
        let read_dir = conn
            .sftp
            .read_dir(p.clone())
            .await
            .map_err(|e| AppError::Ssh(format!("sftp read_dir {p}: {e}")))?;
        for entry in read_dir {
            let md = entry.metadata();
            if md.is_symlink() {
                continue;
            }
            if md.is_dir() {
                stack.push(entry.path());
            } else {
                stats.files += 1;
                stats.bytes += md.size.unwrap_or(0);
            }
        }
    }
    Ok(stats)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A stopped folder download takes away the folders it made and left empty,
    /// and nothing else: not one holding a whole file, and not the folder the
    /// user dropped into.
    #[tokio::test]
    async fn prune_local_dirs_removes_only_empty_folders_it_made() {
        let base = std::env::temp_dir().join(format!(
            "broadside-prune-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let root = base.join("root");
        let kept = root.join("kept");
        let empty = root.join("empty");
        let nested = empty.join("deeper");
        fs::create_dir_all(&kept).unwrap();
        fs::create_dir_all(&nested).unwrap();
        fs::write(kept.join("whole.txt"), b"done").unwrap();

        prune_local_dirs(&[root.clone(), kept.clone(), empty.clone(), nested.clone()]).await;

        assert!(!nested.exists() && !empty.exists());
        assert!(kept.join("whole.txt").exists());
        assert!(root.exists(), "root still holds a folder with a file in it");
        assert!(base.exists(), "the drop folder was never ours to remove");
        fs::remove_dir_all(&base).unwrap();
    }

    /// The clash rule a download applies, to a single file and to each file
    /// in a folder alike. A file that is there is left alone by Skip existing,
    /// and by Newer only unless the source is strictly newer.
    #[test]
    fn download_clash_rule_follows_the_mode() {
        let dir = std::env::temp_dir().join(format!(
            "broadside-clash-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        let there = dir.join("there.bin");
        let missing = dir.join("missing.bin");
        fs::write(&there, b"old").unwrap();
        let dst = mtime_secs(&fs::metadata(&there).unwrap()).unwrap();

        use TransferMode::*;
        for mode in [OverwriteAll, NewerOnly, SkipExisting] {
            assert!(download_may_write(&missing, Some(dst), mode), "{mode:?} writes a missing file");
        }
        assert!(download_may_write(&there, Some(dst), OverwriteAll));
        assert!(!download_may_write(&there, Some(dst + 3600), SkipExisting));
        assert!(!download_may_write(&there, Some(dst), NewerOnly), "same age is not newer");
        assert!(!download_may_write(&there, Some(dst - 3600), NewerOnly));
        assert!(download_may_write(&there, Some(dst + 1), NewerOnly));
        assert!(download_may_write(&there, None, NewerOnly), "an unknown time overwrites");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_remote_rename_stays_in_its_folder() {
        assert_eq!(
            remote_rename_target("/home/me/old.txt", "new.txt").unwrap(),
            "/home/me/new.txt"
        );
        assert_eq!(remote_rename_target("/top", "renamed").unwrap(), "/renamed");
        assert_eq!(
            remote_rename_target("/home/me/dir/", "d2").unwrap(),
            "/home/me/d2"
        );
        // Backslashes are ordinary characters in a POSIX name.
        assert_eq!(
            remote_rename_target("/srv/a", r"back\slash").unwrap(),
            r"/srv/back\slash"
        );
    }

    #[test]
    fn a_remote_rename_refuses_paths_and_the_root() {
        for bad in ["", ".", "..", "../evil", "sub/evil", "/etc/passwd", "nul\0"] {
            assert!(
                remote_rename_target("/home/me/old.txt", bad).is_err(),
                "{bad:?} should be refused"
            );
        }
        assert!(remote_rename_target("/", "x").is_err());
    }

    #[test]
    fn safe_local_child_accepts_ordinary_names() {
        let dir = Path::new("/downloads/host-a");
        for name in ["file.txt", "a b.log", "archive.tar.gz", ".hidden", "..foo"] {
            let got = safe_local_child(dir, name).expect("ordinary name should be accepted");
            assert_eq!(got, dir.join(name));
        }
    }

    #[test]
    fn safe_local_child_rejects_traversal_and_separators() {
        let dir = Path::new("/downloads/host-a");
        // `..`, dot, empty, separators, drive/ADS colon and NUL are all refused so
        // a hostile server can't escape the chosen destination folder.
        for bad in [
            "",
            ".",
            "..",
            "../evil",
            "..\\evil",
            "sub/evil",
            "sub\\evil",
            "/etc/passwd",
            "C:evil",
            "C:\\Windows\\System32",
            "name\0.txt",
        ] {
            assert!(
                safe_local_child(dir, bad).is_err(),
                "expected rejection for {bad:?}",
            );
        }
    }

    #[test]
    fn windows_name_problem_names_what_windows_cannot_hold() {
        for bad in [
            "report.txt.",
            "notes ",
            "CON",
            "con",
            "nul.txt",
            "NUL .txt",
            "Aux.tar.gz",
            "PRN",
            "COM1",
            "com9.log",
            "LPT0",
            "COM\u{b9}",
            "LPT\u{b3}.txt",
            "CONIN$",
            "conout$.txt",
            "what?.txt",
            "a*b",
            "x<y>z",
            "say\"hi\"",
            "pipe|name",
            "tab\tname",
        ] {
            assert!(windows_name_problem(bad).is_some(), "{bad:?} should be named");
        }
        for good in [
            "report.txt",
            "CONFIG.sys",
            "console.log",
            "nullable.rs",
            "COM10",
            "LPT",
            "auxiliary",
            "COM1x",
            ".hidden",
            "..foo",
            "a b.log",
            "archive.tar.gz",
        ] {
            assert_eq!(windows_name_problem(good), None, "{good:?} should be fine");
        }
    }

    // The Windows-only names are refused on Windows and kept elsewhere, where
    // they are ordinary file names.
    #[test]
    fn safe_local_child_refuses_windows_only_names_only_on_windows() {
        let dir = Path::new("/downloads/host-a");
        for name in ["report.txt.", "CON", "nul.txt", "COM1", "what?.txt"] {
            assert_eq!(safe_local_child(dir, name).is_err(), cfg!(windows), "{name:?}");
        }
    }

    // Windows path semantics: `C:\…` is only an absolute path on the platform
    // this app ships for, and these two are about exactly that shape.
    #[test]
    #[cfg(windows)]
    fn safe_local_destination_accepts_what_the_commander_builds() {
        // What the local pane actually produces: an absolute Windows path made of
        // a folder it has listed plus an entry name. The forward-slash and
        // trailing-name cases are here because the pane normalises neither.
        for good in [
            "C:\\Users\\ops\\Downloads\\report.csv",
            "C:\\Users\\ops\\Downloads\\a b.log",
            "C:/Users/ops/Downloads/report.csv",
            "D:\\backups\\host-a",
            "\\\\fileserver\\share\\report.csv",
        ] {
            assert!(
                safe_local_destination(good).is_ok(),
                "expected acceptance for {good:?}",
            );
        }
    }

    #[test]
    #[cfg(windows)]
    fn safe_local_destination_refuses_a_path_that_climbs() {
        // The attack: a remote entry named `..\..\…` joined onto the folder the
        // operator picked. Refused whichever separator the name used, and refused
        // even though the result is a well-formed path, because being well-formed
        // is exactly the problem. The relative cases are refused for a different
        // reason: they would resolve against the process's working directory,
        // which is nowhere the operator chose.
        for bad in [
            "",
            "C:\\Users\\ops\\Downloads\\..\\..\\evil.exe",
            "C:/Users/ops/Downloads/../../evil.exe",
            "C:\\Users\\ops\\Downloads\\..\\..\\..\\Windows\\System32\\drivers\\etc\\hosts",
            "C:\\Users\\ops\\Downloads\\sub\\..\\..\\evil.exe",
            "..\\evil.exe",
            "evil.exe",
            "Downloads\\evil.exe",
            "C:\\",
            "C:\\Users\\ops\\Downloads\\name\0.txt",
        ] {
            assert!(
                safe_local_destination(bad).is_err(),
                "expected rejection for {bad:?}",
            );
        }
    }

    // The same two rules in macOS's path shape, which is what the local pane
    // builds there.
    #[test]
    #[cfg(unix)]
    fn safe_local_destination_accepts_what_the_commander_builds_on_macos() {
        for good in [
            "/Users/ops/Downloads/report.csv",
            "/Users/ops/Downloads/a b.log",
            "/Volumes/USB/backups/host-a",
        ] {
            assert!(
                safe_local_destination(good).is_ok(),
                "expected acceptance for {good:?}",
            );
        }
    }

    #[test]
    #[cfg(unix)]
    fn safe_local_destination_refuses_a_path_that_climbs_on_macos() {
        for bad in [
            "",
            "/Users/ops/Downloads/../../evil",
            "/Users/ops/Downloads/../../../etc/hosts",
            "/Users/ops/Downloads/sub/../../evil",
            "../evil",
            "evil",
            "Downloads/evil",
            "/",
            "/Users/ops/Downloads/name\0.txt",
        ] {
            assert!(
                safe_local_destination(bad).is_err(),
                "expected rejection for {bad:?}",
            );
        }
    }

    // A GET's name is the host's. One with separators in it but no `..` joins
    // into a path that looks ordinary, so it is refused as a name, before the
    // join, on every platform.
    #[test]
    #[cfg(windows)]
    fn a_download_name_with_separators_is_refused() {
        let dir = r"C:\Users\ops";
        assert_eq!(
            download_destination(dir, "report.csv").unwrap(),
            r"C:\Users\ops\report.csv"
        );
        for bad in [
            r"AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup\x.bat",
            "Documents/evil.txt",
            "report.txt:hidden",
            "..",
            ".",
            "",
        ] {
            assert!(download_destination(dir, bad).is_err(), "{bad:?} should be refused");
        }
        assert!(download_destination("", "report.csv").is_err());
    }

    #[test]
    #[cfg(unix)]
    fn a_download_name_with_separators_is_refused_on_macos() {
        let dir = "/Users/ops";
        assert_eq!(
            download_destination(dir, "report.csv").unwrap(),
            "/Users/ops/report.csv"
        );
        for bad in ["Library/LaunchAgents", r"a\b", "..", ".", ""] {
            assert!(download_destination(dir, bad).is_err(), "{bad:?} should be refused");
        }
        assert!(download_destination("", "report.csv").is_err());
    }

    /// A reload stops every transfer, whichever session it belongs to.
    #[test]
    fn close_all_stops_every_transfer() {
        let state = SftpState::default();
        let (_, one) = state.begin_transfer("s1", Some("t1"));
        let (_, two) = state.begin_transfer("s2", None);
        assert_eq!(state.close_all(), 0);
        assert!(one.load(Ordering::Relaxed));
        assert!(two.load(Ordering::Relaxed));
        assert_eq!(state.count(), 0);
    }
}
