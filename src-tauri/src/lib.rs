// Public so the integration test crate (tests/) can drive the ssh + db
// layers directly against docker fixtures.
pub mod admin_lock;
pub mod audit;
pub mod clock;
pub mod commands;
pub mod credentials;
pub mod crypto;
pub mod db;
pub mod errlog;
pub mod error;
pub mod export;
pub mod guard;
pub mod import;
pub mod instances;
mod licensing;
pub mod local;
#[cfg(target_os = "macos")]
mod macos_keys;
#[cfg(target_os = "macos")]
mod macos_menu;
pub mod omni;
pub mod probe;
pub mod serial;
pub mod session;
pub mod skilllog;
pub mod ssh;
pub mod toastlog;

use tauri::webview::PageLoadEvent;
use tauri::Manager;
use tauri_plugin_window_state::{StateFlags, WindowExt};

/// Reveal the main window once the webview has painted (the frontend calls this
/// after first paint). Showing here, rather than in `setup`, means the window
/// only ever appears with content already drawn.
///
/// Maximize is applied *here*, after the window is visible. Maximizing a hidden
/// window makes tao briefly `ShowWindow(SW_MAXIMIZE)` then `SW_HIDE` it, which
/// flashes an empty frame on launch (the reason we skip the window-state
/// plugin's initial restore of the maximized flag). Maximizing a window that is
/// already visible is just a normal maximize, no flash.
#[tauri::command]
fn reveal_main_window(window: tauri::WebviewWindow) {
    let _ = window.show();
    let _ = window.restore_state(StateFlags::MAXIMIZED);
}

/// Keep the (restored) main window visible: if its rectangle does not overlap
/// any connected monitor, center it on the primary screen. Covers the case
/// where the window was last on a monitor that has since been disconnected.
fn ensure_window_on_screen(window: &tauri::WebviewWindow) {
    let (Ok(pos), Ok(size), Ok(monitors)) = (
        window.outer_position(),
        window.outer_size(),
        window.available_monitors(),
    ) else {
        return;
    };
    let (w, h) = (size.width as i32, size.height as i32);
    let overlaps_a_monitor = monitors.iter().any(|m| {
        let mp = m.position();
        let ms = m.size();
        let (mx2, my2) = (mp.x + ms.width as i32, mp.y + ms.height as i32);
        let (wx2, wy2) = (pos.x + w, pos.y + h);
        pos.x < mx2 && wx2 > mp.x && pos.y < my2 && wy2 > mp.y
    });
    if overlaps_a_monitor {
        return;
    }
    if let Ok(Some(primary)) = window.primary_monitor() {
        let mp = primary.position();
        let ms = primary.size();
        let x = mp.x + (ms.width as i32 - w).max(0) / 2;
        let y = mp.y + (ms.height as i32 - h).max(0) / 2;
        let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
    }
}

/// Closes every session the backend holds, when the main window's page starts
/// loading. After the first load that is a reload (Restore from backup and
/// Reset everything in Settings both do one). The new page starts with no tabs
/// and knows none of the old session ids, so without this its SSH connections,
/// local shells, serial ports, SFTP sessions and skill runs would carry on
/// unseen until the app quit. On the first load nothing is open yet.
///
/// `try_state`, because the first page may start loading before `setup` has
/// managed the state.
fn close_every_session<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(runs) = app.try_state::<ssh::skill_run::state::SkillRunState>() {
        runs.cancel_all();
    }
    if let Some(ptys) = app.try_state::<ssh::pty::PtyState>() {
        ptys.close_all();
    }
    if let Some(sftp) = app.try_state::<ssh::sftp::SftpState>() {
        sftp.close_all();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _tier = licensing::entitlement();

    // Held keys repeat in the terminal instead of opening the accent picker.
    #[cfg(target_os = "macos")]
    macos_keys::disable_press_and_hold();

    let builder = tauri::Builder::default();
    // The menu bar (and with it ⌘C/⌘V in text fields, and a ⌘Q that the exit
    // guard sees), plus the native clipboard the terminal's right-click
    // paste and copy use there. See macos_menu.rs and Cargo.toml.
    #[cfg(target_os = "macos")]
    let builder = builder
        .plugin(tauri_plugin_clipboard_manager::init())
        .menu(macos_menu::build)
        .on_menu_event(macos_menu::on_event);

    builder
        .on_page_load(|webview, payload| {
            if webview.label() == "main" && payload.event() == PageLoadEvent::Started {
                close_every_session(webview.app_handle());
            }
        })
        .plugin(tauri_plugin_dialog::init())
        // Remember the window size, position and maximized state across restarts
        // (saved on exit, restored on launch). The recenter check in setup below
        // handles a saved monitor that is no longer connected.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED,
                )
                // Save all three flags on exit, but skip the automatic restore at
                // window creation, it maximizes the still-hidden window, which
                // flashes an empty frame. We restore geometry (no flash) in
                // `setup` and maximize after the window is shown instead.
                .skip_initial_state("main")
                .build(),
        )
        .setup(|app| {
            let handle = app.handle();
            let db_state = db::init(&handle)?;

            let app_data_dir = handle
                .path()
                .app_data_dir()
                .map_err(|e| format!("app_data_dir: {e}"))?;

            // Copies already running on this data folder, for the startup
            // warning. Registers this one too, so the next launch counts it.
            app.manage(instances::InstanceState::register(&app_data_dir));

            // Rolling audit log (D-011): on by default, persisted toggle.
            let audit_enabled = {
                let conn = db_state.0.lock().expect("fresh db mutex");
                db::settings::get_bool(&conn, "audit_enabled", true)?
            };
            app.manage(audit::AuditState::new(app_data_dir.clone(), audit_enabled));

            // Rolling error log (D-055): always-on, separate from audit.
            app.manage(errlog::ErrLogState::new(app_data_dir.clone()));

            // Every toast shown, so one that went by too fast can be read
            // again from Logs. A file, so a restore does not wipe it.
            app.manage(toastlog::ToastLogState::new(app_data_dir.clone()));

            // What a skill run leaves behind, in Broadside rather than in the
            // host's shell history. Written only when the operator's Skills
            // setting says so; the state is always here because the choice is
            // read per run, not at launch.
            app.manage(skilllog::SkillLogState::new(app_data_dir.clone()));

            app.manage(db_state);

            let cred_state = credentials::CredentialState::new(
                app_data_dir,
                &app.config().identifier,
            );
            app.manage(cred_state);

            app.manage(ssh::pty::PtyState::default());

            // Batches terminal output on its way to the UI. Idle sessions are
            // unaffected (the first chunk after a quiet moment goes straight
            // out); it exists so a session dumping a large file doesn't cost
            // one WebView2 script compile per read.
            app.manage(ssh::pty::DataPump::default());

            // In-flight skill runs. Empty on launch: a run is attended and
            // lives only as long as the app does (v1 keeps transcripts in
            // frontend memory; a skill_run_history table is the follow-up).
            app.manage(ssh::skill_run::state::SkillRunState::default());

            // Live SFTP browser sessions (kept open between operations).
            app.manage(ssh::sftp::SftpState::default());

            // Admin lock unlock state, fresh (locked) on every launch.
            app.manage(admin_lock::AdminLockState::default());

            // Detect local shells now, in the background, so the first page
            // that asks (Terminals launcher, Settings) gets an instant cache
            // hit instead of paying the wsl.exe spawn (seconds when cold).
            local::prewarm_shells();

            // Restore size + position now (while the window is still hidden, so
            // there is no flash), but NOT the maximized flag, that is applied
            // after the window is shown in `reveal_main_window`. If the restored
            // geometry is off every connected monitor (e.g. the monitor it was
            // on was unplugged), recenter on the primary screen.
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.restore_state(StateFlags::SIZE | StateFlags::POSITION);
                ensure_window_on_screen(&window);
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            reveal_main_window,
            instances::other_instance_count,
            commands::hosts::list_hosts,
            commands::hosts::get_host,
            commands::hosts::create_host,
            commands::hosts::update_host,
            commands::hosts::reorder_hosts,
            commands::hosts::set_host_shell_integration,
            commands::hosts::set_host_probe_interval,
            commands::hosts::set_host_terminal_bg,
            commands::hosts::probe_host_reachable,
            commands::hosts::delete_host,
            commands::hosts::export_hosts,
            commands::hosts::path_is_file,
            commands::hosts::check_private_key,
            commands::about::open_donate_page,
            commands::help::help_pdf_available,
            commands::help::export_help_pdf,
            commands::credentials::set_host_credentials,
            commands::credentials::clear_host_credentials,
            commands::credentials::is_credentials_unlocked,
            commands::credentials::requires_master_password,
            commands::credentials::unlock_credentials,
            commands::ssh::test_connection,
            commands::ssh::trust_host_key,
            commands::ssh::remove_host_key,
            ssh::set_ssh_keepalive,
            commands::credentials::set_sudo_password,
            commands::credentials::set_sudo_same_as_login,
            commands::broadcast::check_destructive,
            commands::broadcast::broadcast_command,
            commands::broadcast::broadcast_history_list,
            commands::broadcast::broadcast_history_clear,
            commands::pty::pty_open,
            commands::pty::pty_open_local,
            commands::pty::list_local_shells,
            commands::pty::list_serial_ports,
            commands::pty::powershell_installed,
            commands::pty::list_custom_terminals,
            commands::pty::create_custom_terminal,
            commands::pty::update_custom_terminal,
            commands::pty::delete_custom_terminal,
            commands::shell_profiles::list_shell_profiles,
            commands::shell_profiles::create_shell_profile,
            commands::shell_profiles::update_shell_profile,
            commands::shell_profiles::delete_shell_profile,
            commands::shell_profiles::reorder_shell_profiles,
            commands::shell_profiles::import_legacy_shell_profiles,
            commands::shell_profiles::export_shell_profiles,
            commands::shell_profiles::read_shell_profile_file,
            commands::shell_profiles::import_shell_profiles,
            commands::pty::pty_write,
            commands::pty::pty_write_bytes,
            commands::pty::pty_resize,
            commands::pty::pty_close,
            commands::pty::open_session_count,
            commands::pty::pty_history_add,
            commands::pty::pty_history_list,
            commands::pty::pty_history_clear,
            commands::pty::rail_log_command,
            commands::pty::omni_log_command,
            commands::pty::omni_blocks_add,
            commands::pty::omni_blocks_list,
            commands::pty::omni_blocks_clear,
            commands::pty::omni_blocks_delete,
            commands::sftp::sftp_connect,
            commands::sftp::sftp_list,
            commands::sftp::sftp_mkdir,
            commands::sftp::sftp_ensure_remote_dir,
            commands::sftp::sftp_delete,
            commands::sftp::sftp_rename,
            commands::sftp::sftp_upload,
            commands::sftp::sftp_download,
            commands::sftp::sftp_scan_dir,
            commands::sftp::sftp_upload_dir,
            commands::sftp::sftp_download_dir,
            commands::sftp::sftp_cancel_transfer,
            commands::sftp::sftp_disconnect,
            commands::localfs::local_home_dir,
            commands::localfs::local_list_dir,
            commands::localfs::local_list_drives,
            commands::localfs::local_mkdir,
            commands::localfs::local_new_folder,
            commands::localfs::local_delete,
            commands::localfs::local_rename,
            commands::localfs::local_scan_dir,
            commands::session::save_session,
            commands::session::session_is_encrypted,
            commands::session::load_session,
            commands::audit::audit_info,
            commands::audit::audit_tail,
            commands::audit::set_audit_enabled,
            commands::audit::export_audit_log,
            commands::errlog::error_log_tail,
            commands::errlog::clear_error_log,
            commands::errlog::export_error_log,
            commands::errlog::read_log_lines,
            commands::toastlog::toast_log_append,
            commands::toastlog::toast_log_tail,
            commands::toastlog::clear_toast_log,
            commands::toastlog::export_toast_log,
            commands::skilllog::skill_log_tail,
            commands::skilllog::clear_skill_log,
            commands::skilllog::export_skill_log,
            commands::backup::backup_app_data,
            commands::backup::restore_app_data,
            commands::settings::get_app_settings,
            commands::settings::set_app_settings,
            commands::settings::reset_app_settings,
            commands::settings::destroy_all_hosts,
            commands::settings::set_help_hints_enabled,
            commands::settings::set_sudo_autofill_enabled,
            commands::settings::set_history_scrub_enabled,
            commands::settings::set_skill_log_prefs,
            commands::security::admin_lock_status,
            commands::security::set_admin_passcode,
            commands::security::verify_admin_passcode,
            commands::security::reset_admin_passcode,
            commands::security::remove_admin_lock,
            commands::settings::set_ui_settings,
            commands::settings::save_shortcuts,
            commands::settings::save_guard_rules,
            commands::settings::recalibrate_probe,
            commands::settings::network_probe,
            commands::settings::command_history,
            commands::settings::clear_command_history,
            commands::import::preview_import,
            commands::import::import_hosts,
            commands::skills::list_skills,
            commands::skills::get_skill,
            commands::skills::create_skill,
            commands::skills::update_skill,
            commands::skills::delete_skill,
            commands::skills::reorder_skills,
            commands::skills::export_skill,
            commands::skills::read_skill_file,
            commands::skills::skill_preflight,
            commands::skills::run_skill,
            commands::skills::skill_cancel,
            commands::skills::skill_resume,
            commands::skills::skill_skip_step,
            commands::skills::skill_take_over,
            commands::skills::skill_abort,
            commands::skills::skill_send_input,
            commands::skills::skill_detach,
            commands::skills::skill_close_run,
            commands::templates::list_templates,
            commands::templates::get_template,
            commands::templates::startup_template,
            commands::templates::create_template,
            commands::templates::reorder_templates,
            commands::templates::update_template,
            commands::templates::delete_template,
            commands::templates::export_template,
            commands::templates::read_template_file,
            commands::snapshots::list_snapshots,
            commands::snapshots::create_snapshot,
            commands::snapshots::update_snapshot,
            commands::snapshots::edit_snapshot,
            commands::snapshots::delete_snapshot,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            // A click on the Dock icon brings the window back, minimized or not
            // yet shown, as it does for every Mac app; the Windows taskbar does
            // this on its own.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
