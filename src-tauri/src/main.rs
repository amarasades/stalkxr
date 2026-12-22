#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod daily;
mod drive;
mod export;
mod files;
mod google;
mod instagram;
mod scan;

fn main() {
    if std::env::args_os()
        .nth(1)
        .is_some_and(|arg| arg == "--daily")
    {
        std::process::exit(if daily::run().is_ok() { 0 } else { 1 });
    }
    tauri::Builder::default()
        .manage(scan::Control::default())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            instagram::check_public,
            scan::prepare_browser,
            scan::scan_browser,
            scan::cancel_scan,
            export::read_export,
            files::startup_profile,
            files::read_profile,
            files::profile_revision,
            google::google_connected,
            google::first_google,
            google::google_configured,
            google::connect_google,
            google::forget_google,
            drive::preview_drive,
            daily::daily_settings,
            daily::set_daily,
            files::write_profile,
        ])
        .run(tauri::generate_context!())
        .expect("Stalkxr could not start");
}
