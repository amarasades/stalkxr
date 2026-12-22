use crate::instagram::username;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::fs;
use std::io::Read;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tiny_http::{Method, Response, Server};
use uuid::Uuid;

const SETUP: &str = "Open Browser setup and load Stalkxr Capture in your default browser.";
const INCOMPLETE: &str = "Couldn’t verify all follower rows. The timeline is unchanged.";
const IO: &str = "Couldn’t prepare the local browser connection.";

#[derive(Default)]
pub struct Control {
    cancel: AtomicBool,
    running: AtomicBool,
}

fn folder(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|_| IO)?
        .join("Stalkxr Capture"))
}

fn pairing(dir: &Path) -> Result<String, String> {
    let source = fs::read_to_string(dir.join("pair.js")).map_err(|_| SETUP)?;
    let id = source
        .trim()
        .strip_prefix("const STALKXR_PAIR = \"")
        .and_then(|s| s.strip_suffix("\";"))
        .ok_or(SETUP)?;
    Uuid::parse_str(id)
        .map(|key| key.simple().to_string())
        .map_err(|_| SETUP.into())
}

#[tauri::command]
pub fn prepare_browser(app: AppHandle) -> Result<String, String> {
    let dir = folder(&app)?;
    fs::create_dir_all(&dir).map_err(|_| IO)?;
    if pairing(&dir).is_err() {
        let pair = Uuid::new_v4().simple();
        fs::write(
            dir.join("pair.js"),
            format!("const STALKXR_PAIR = \"{pair}\";"),
        )
        .map_err(|_| IO)?;
    }
    for (name, data) in [
        (
            "manifest.json",
            include_str!("../../extension/manifest.json"),
        ),
        ("launch.js", include_str!("../../extension/launch.js")),
        ("worker.js", include_str!("../../extension/worker.js")),
        ("collector.js", include_str!("../../extension/collector.js")),
        ("run.js", include_str!("../../extension/run.js")),
    ] {
        fs::write(dir.join(name), data).map_err(|_| IO)?;
    }
    fs::write(dir.join("icon.png"), include_bytes!("../icons/32x32.png")).map_err(|_| IO)?;
    Ok(dir.display().to_string())
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum Update {
    Ready,
    Progress {
        count: usize,
    },
    Error {
        message: String,
    },
    Done {
        handle: String,
        followers: Vec<String>,
        count: usize,
        confirmed: usize,
    },
}

#[derive(Serialize, Debug)]
pub struct Scan {
    pub count: usize,
    pub followers: Vec<String>,
}

fn checked(
    owner: &str,
    handle: &str,
    followers: Vec<String>,
    count: usize,
    confirmed: usize,
) -> Result<Scan, String> {
    let n = followers.len();
    if handle != owner || n == 0 || n < count || (n > count && confirmed != n) {
        return Err(INCOMPLETE.into());
    }
    let names = followers
        .iter()
        .map(|s| username(s))
        .collect::<Option<BTreeSet<String>>>()
        .ok_or(INCOMPLETE)?;
    if names.len() != n || names.contains(owner) {
        return Err(INCOMPLETE.into());
    }
    Ok(Scan {
        count,
        followers: names.into_iter().collect(),
    })
}

#[tauri::command]
pub fn cancel_scan(state: tauri::State<Control>) {
    state.cancel.store(true, Ordering::Release);
}

#[tauri::command]
pub async fn scan_browser(app: AppHandle, handle: String) -> Result<Scan, String> {
    let name = username(&handle).ok_or(INCOMPLETE)?;
    let pair = pairing(&folder(&app)?)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Control>();
        if state.running.swap(true, Ordering::AcqRel) {
            return Err("A scan is already running.".into());
        }
        state.cancel.store(false, Ordering::Release);
        let result = run(Some(&app), &name, &pair, &state);
        state.running.store(false, Ordering::Release);
        result
    })
    .await
    .map_err(|_| IO)?
}

// One local listener for one explicit click. No external address, static port,
// cookies, access to arbitrary URLs or follower names in the launch URL.
pub fn background(name: &str) -> Result<Scan, String> {
    let pair = pairing(&crate::daily::root()?.join("Stalkxr Capture"))?;
    run(None, name, &pair, &Control::default())
}

fn run(app: Option<&AppHandle>, name: &str, pair: &str, control: &Control) -> Result<Scan, String> {
    let dir = crate::daily::root()?;
    let guard = fs::File::options()
        .create(true)
        .write(true)
        .truncate(false)
        .open(dir.join("capture.lock"))
        .map_err(|_| IO)?;
    guard
        .try_lock()
        .map_err(|_| "Another Stalkxr scan is running.")?;
    let server = Server::http("127.0.0.1:0").map_err(|_| IO)?;
    let route = format!("/stalkxr/{}", Uuid::new_v4().simple());
    let host = server.server_addr().to_string();
    let url = format!("http://{host}{route}");
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|_| IO)?;
    let start = Instant::now();
    let mut last = start;
    let mut launched = false;
    let mut served = false;
    loop {
        if control.cancel.load(Ordering::Acquire) {
            return Err("Sync cancelled. Your timeline is unchanged.".into());
        }
        if !launched && start.elapsed().as_secs() > 15 {
            return Err(SETUP.into());
        }
        if last.elapsed().as_secs() > 50 || start.elapsed().as_secs() > 600 {
            return Err("The browser stopped responding. No sync was saved.".into());
        }
        let Some(mut req) = server
            .recv_timeout(Duration::from_millis(250))
            .map_err(|_| IO)?
        else {
            continue;
        };
        let local = req
            .headers()
            .iter()
            .any(|h| h.field.equiv("Host") && h.value.as_str() == host);
        if !local || req.url() != route {
            let _ = req.respond(Response::empty(404));
            continue;
        }
        if req.method() == &Method::Get && !served {
            served = true;
            let body = format!(
                r#"<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer">
              <title>Stalkxr Capture</title><style>body{{margin:12vh auto;padding:24px;max-width:520px;font:16px/1.5 system-ui;background:#f4f3f1;color:#161616}}</style>
              <main id="stalkxr-job" data-handle="{name}" data-pair="{pair}"><h2>Connecting to Stalkxr Capture…</h2>
              <p>This tab closes automatically when the extension connects. If it stays open, close it and follow Browser setup in Stalkxr.</p></main>"#
            );
            let _ = req.respond(
                Response::from_string(body)
                    .with_header(
                        "Content-Type: text/html; charset=utf-8"
                            .parse::<tiny_http::Header>()
                            .unwrap(),
                    )
                    .with_header(
                        "Cache-Control: no-store"
                            .parse::<tiny_http::Header>()
                            .unwrap(),
                    ),
            );
            continue;
        }
        if req.method() != &Method::Post
            || !served
            || !req
                .headers()
                .iter()
                .any(|h| h.field.equiv("Content-Type") && h.value.as_str() == "application/json")
            || !matches!(req.body_length(), Some(1..=8_388_608))
        {
            let _ = req.respond(Response::empty(400));
            continue;
        }
        let mut bytes = Vec::new();
        req.as_reader()
            .take(8_388_608)
            .read_to_end(&mut bytes)
            .map_err(|_| IO)?;
        let Ok(update) = serde_json::from_slice::<Update>(&bytes) else {
            let _ = req.respond(Response::empty(400));
            continue;
        };
        if launched == matches!(update, Update::Ready) {
            let _ = req.respond(Response::empty(409));
            continue;
        }
        let _ = req.respond(Response::empty(200));
        last = Instant::now();
        match update {
            Update::Ready => launched = true,
            Update::Progress { count } => {
                if let Some(app) = app {
                    let _ = app.emit("scan-progress", count);
                }
            }
            Update::Error { message } => return Err(message.chars().take(250).collect()),
            Update::Done {
                handle,
                followers,
                count,
                confirmed,
            } => return checked(name, &handle, followers, count, confirmed),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mismatch_needs_independent_row_evidence() {
        let list = || vec!["a".into(), "b".into()];
        assert!(checked("me", "me", list(), 2, 0).is_ok());
        assert!(checked("me", "me", list(), 1, 2).is_ok());
        assert!(checked("me", "me", list(), 1, 0).is_err());
        assert!(checked("me", "me", list(), 3, 2).is_err());
        assert!(checked("me", "other", list(), 2, 2).is_err());
        assert!(checked("me", "me", vec!["A".into(), "a".into()], 2, 2).is_err());
    }
}
