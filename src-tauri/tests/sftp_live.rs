//! Integration tests for SFTP (the Commander, Broadcast GET/PUT) against a
//! real OpenSSH server in docker. Ignored by default, local pre-merge gate
//! (D-035). Run with:
//!
//!     cargo test --test sftp_live -- --ignored --test-threads=1
//!
//! Written when russh-sftp moved from 2 to 4 (its paths became byte strings),
//! so the library swap is checked end to end: names, sizes, transfer modes,
//! cancel clean-up and the download path-traversal guard.

mod common;

use std::path::Path;
use std::sync::atomic::AtomicBool;

use broadside_lib::ssh::sftp::{self, SftpConnectResult, SftpState, TransferMode};
use broadside_lib::ssh::{probe, AuthMethod, ProbeResult};
use common::{Fixture, PASSWORD, USER};

fn password_auth() -> AuthMethod {
    AuthMethod::Password(PASSWORD.to_string())
}

/// TOFU-accepts the fixture's key, opens SFTP and returns the home folder.
async fn connect(fx: &Fixture, state: &SftpState) -> String {
    let fp = match probe("127.0.0.1", fx.port, USER, vec![], password_auth())
        .await
        .unwrap()
    {
        ProbeResult::UnknownKey { key } => key.fingerprint_sha256,
        other => panic!("expected UnknownKey on first contact, got {other:?}"),
    };
    match sftp::open(
        state,
        "s1".into(),
        "127.0.0.1",
        fx.port,
        USER,
        vec![fp],
        password_auth(),
    )
    .await
    .unwrap()
    {
        SftpConnectResult::Ok { cwd, .. } => cwd,
        other => panic!("expected Ok, got {other:?}"),
    }
}

/// Bytes that are not all the same, so a reordered or truncated copy shows.
fn payload(len: usize) -> Vec<u8> {
    (0..len).map(|i| (i * 31 % 251) as u8).collect()
}

fn names(entries: &[sftp::SftpEntry]) -> Vec<String> {
    entries.iter().map(|e| e.name.clone()).collect()
}

#[tokio::test]
#[ignore]
async fn files_and_folders_round_trip() {
    let fx = Fixture::start();
    let state = SftpState::default();
    let home = connect(&fx, &state).await;
    assert!(home.starts_with('/'), "home: {home}");
    let never = AtomicBool::new(false);

    let root = format!("{home}/bs-test");
    sftp::mkdir(&state, "s1", &root).await.unwrap();
    let listed = sftp::list(&state, "s1", &home).await.unwrap();
    let dir = listed.iter().find(|e| e.name == "bs-test").expect("new folder listed");
    assert_eq!(dir.kind, "dir");
    assert_eq!(dir.path, root);

    // A file up and back down, byte for byte.
    let local = tempfile::tempdir().unwrap();
    let data = payload(300_000);
    let src = local.path().join("a.bin");
    std::fs::write(&src, &data).unwrap();
    let remote_a = format!("{root}/a.bin");
    let up = sftp::upload(
        &state,
        "s1",
        src.to_str().unwrap(),
        &remote_a,
        TransferMode::OverwriteAll,
        &never,
        |_| {},
    )
    .await
    .unwrap();
    assert_eq!(up.bytes, data.len() as u64);
    assert!(!up.cancelled && !up.skipped);
    let entry = sftp::list(&state, "s1", &root)
        .await
        .unwrap()
        .into_iter()
        .find(|e| e.name == "a.bin")
        .expect("uploaded file listed");
    assert_eq!(entry.size, Some(data.len() as u64));
    assert!(entry.mtime.is_some());

    let back = local.path().join("back.bin");
    sftp::download(
        &state,
        "s1",
        &remote_a,
        back.to_str().unwrap(),
        TransferMode::OverwriteAll,
        &never,
        |_| {},
    )
    .await
    .unwrap();
    assert_eq!(std::fs::read(&back).unwrap(), data);

    // A name with a space and non-ASCII letters comes back exactly.
    let odd = "naïve résumé 02.txt";
    let odd_src = local.path().join("odd.txt");
    std::fs::write(&odd_src, b"odd").unwrap();
    sftp::upload(
        &state,
        "s1",
        odd_src.to_str().unwrap(),
        &format!("{root}/{odd}"),
        TransferMode::OverwriteAll,
        &never,
        |_| {},
    )
    .await
    .unwrap();
    assert!(names(&sftp::list(&state, "s1", &root).await.unwrap()).contains(&odd.to_string()));

    // Skip existing leaves the remote copy alone.
    std::fs::write(&src, b"changed").unwrap();
    let skipped = sftp::upload(
        &state,
        "s1",
        src.to_str().unwrap(),
        &remote_a,
        TransferMode::SkipExisting,
        &never,
        |_| {},
    )
    .await
    .unwrap();
    assert!(skipped.skipped);
    let size = sftp::list(&state, "s1", &root)
        .await
        .unwrap()
        .into_iter()
        .find(|e| e.name == "a.bin")
        .and_then(|e| e.size);
    assert_eq!(size, Some(data.len() as u64));

    // Rename, and a clash is refused.
    let renamed = sftp::rename(&state, "s1", &remote_a, "c.bin").await.unwrap();
    assert_eq!(renamed, format!("{root}/c.bin"));
    assert!(sftp::rename(&state, "s1", &renamed, odd).await.is_err());

    // A folder up, counted, and down.
    let tree = local.path().join("tree");
    std::fs::create_dir_all(tree.join("sub")).unwrap();
    std::fs::write(tree.join("x.txt"), b"xx").unwrap();
    std::fs::write(tree.join("sub").join("y.txt"), b"yyy").unwrap();
    let remote_tree = format!("{root}/tree");
    let stats = sftp::upload_dir(
        &state,
        "s1",
        tree.to_str().unwrap(),
        &remote_tree,
        TransferMode::OverwriteAll,
        &never,
        |_, _| {},
    )
    .await
    .unwrap();
    assert_eq!((stats.files, stats.bytes), (2, 5));
    let scan = sftp::scan_remote_dir(&state, "s1", &remote_tree, &never).await.unwrap();
    assert_eq!((scan.files, scan.bytes), (2, 5));
    let down = local.path().join("down");
    let stats = sftp::download_dir(
        &state,
        "s1",
        &remote_tree,
        down.to_str().unwrap(),
        TransferMode::OverwriteAll,
        &never,
        |_, _| {},
    )
    .await
    .unwrap();
    assert_eq!(stats.files, 2);
    assert_eq!(std::fs::read(down.join("sub").join("y.txt")).unwrap(), b"yyy");

    // A cancelled upload leaves nothing behind.
    let stop = AtomicBool::new(true);
    let cancelled = sftp::upload(
        &state,
        "s1",
        back.to_str().unwrap(),
        &format!("{root}/cancelled.bin"),
        TransferMode::OverwriteAll,
        &stop,
        |_| {},
    )
    .await
    .unwrap();
    assert!(cancelled.cancelled);
    assert!(!names(&sftp::list(&state, "s1", &root).await.unwrap())
        .contains(&"cancelled.bin".to_string()));

    // A folder with something in it is not removed; emptied, it is.
    assert!(sftp::remove(&state, "s1", &remote_tree, true).await.is_err());
    sftp::remove(&state, "s1", &format!("{remote_tree}/sub/y.txt"), false)
        .await
        .unwrap();
    sftp::remove(&state, "s1", &format!("{remote_tree}/sub"), true)
        .await
        .unwrap();
    sftp::remove(&state, "s1", &format!("{remote_tree}/x.txt"), false)
        .await
        .unwrap();
    sftp::remove(&state, "s1", &remote_tree, true).await.unwrap();
    assert!(!names(&sftp::list(&state, "s1", &root).await.unwrap()).contains(&"tree".to_string()));
}

/// SECURITY: a host can name a file `..\evil`, a plain name on Linux and a
/// climb out of the folder on Windows. Downloading the folder holding it is
/// refused, and nothing lands outside the folder asked for.
#[tokio::test]
#[ignore]
async fn a_hostile_name_in_a_folder_download_is_refused() {
    let fx = Fixture::start();
    let state = SftpState::default();
    let home = connect(&fx, &state).await;
    let never = AtomicBool::new(false);

    let remote_dir = format!("{home}/hostile");
    sftp::mkdir(&state, "s1", &remote_dir).await.unwrap();
    let local = tempfile::tempdir().unwrap();
    let src = local.path().join("evil.txt");
    std::fs::write(&src, b"evil").unwrap();
    sftp::upload(
        &state,
        "s1",
        src.to_str().unwrap(),
        &format!("{remote_dir}/..\\evil.txt"),
        TransferMode::OverwriteAll,
        &never,
        |_| {},
    )
    .await
    .unwrap();

    let target = local.path().join("inside").join("hostile");
    let result = sftp::download_dir(
        &state,
        "s1",
        &remote_dir,
        target.to_str().unwrap(),
        TransferMode::OverwriteAll,
        &never,
        |_, _| {},
    )
    .await;
    assert!(result.is_err(), "download of a hostile name was not refused");
    assert!(!local.path().join("inside").join("evil.txt").exists());
    assert!(!Path::new(&target).join("..\\evil.txt").exists());
    // Only the source file is left in the temp folder's top level.
    let top: Vec<_> = std::fs::read_dir(local.path())
        .unwrap()
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n != "inside")
        .collect();
    assert_eq!(top, vec!["evil.txt".to_string()]);
}
