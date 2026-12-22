#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod daily;
mod drive;
mod export;
mod files;
mod google;
mod instagram;
mod scan;

#[cfg(target_os = "macos")]
fn mac_menu(app: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
    let menu = Menu::default(app)?;
    for item in menu.items()? {
        let Some(submenu) = item.as_submenu() else {
            continue;
        };
        match submenu.text()?.as_str() {
            "File" => submenu.insert_items(
                &[
                    &MenuItem::with_id(app, "open-profile", "Open Profile…", true, Some("Cmd+O"))?,
                    &MenuItem::with_id(app, "save-profile", "Save", true, Some("Cmd+S"))?,
                    &MenuItem::with_id(app, "save-as", "Save As…", true, Some("Cmd+Shift+S"))?,
                    &PredefinedMenuItem::separator(app)?,
                ],
                0,
            )?,
            "Stalkxr" => {
                // Route Quit through the same unsaved-changes guard as Close.
                submenu.remove_at(submenu.items()?.len() - 1)?;
                submenu.append(&MenuItem::with_id(
                    app,
                    "quit-stalkxr",
                    "Quit Stalkxr",
                    true,
                    Some("Cmd+Q"),
                )?)?;
            }
            _ => {}
        }
    }
    Ok(menu)
}

#[cfg(target_os = "macos")]
fn mac_event(app: &tauri::AppHandle, event: tauri::RunEvent) {
    use tauri::{Emitter, Manager, RunEvent};
    match event {
        RunEvent::Opened { urls } if app.state::<files::PendingProfile>().select(&urls) => {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            let _ = app.emit("profile-pending", ());
        }
        RunEvent::MenuEvent(event) => match event.id().as_ref() {
            "quit-stalkxr" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.close();
                }
            }
            action @ ("open-profile" | "save-profile" | "save-as") => {
                let _ = app.emit("profile-menu", action);
            }
            _ => {}
        },
        _ => {}
    }
}

fn main() {
    if std::env::args_os()
        .nth(1)
        .is_some_and(|arg| arg == "--daily")
    {
        std::process::exit(if daily::run().is_ok() { 0 } else { 1 });
    }
    let builder = tauri::Builder::default()
        .manage(files::PendingProfile::from_args())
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
        ]);
    #[cfg(target_os = "macos")]
    let builder = builder.menu(mac_menu);
    let app = builder
        .build(tauri::generate_context!())
        .expect("Stalkxr could not start");
    #[cfg(target_os = "macos")]
    app.run(mac_event);
    #[cfg(not(target_os = "macos"))]
    app.run(|_, _| {});
}
