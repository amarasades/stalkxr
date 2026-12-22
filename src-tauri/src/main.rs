#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod export;
mod files;
mod instagram;
mod scan;

fn main() {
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
            files::write_profile,
        ])
        .run(tauri::generate_context!())
        .expect("Stalkxr could not start");
}
