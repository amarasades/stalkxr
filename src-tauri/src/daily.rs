use crate::{files, instagram::username, scan};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::BTreeSet,
    fs,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

const SCHEDULER: &str = include_str!("schedule.ps1");
const TOAST: &str = include_str!("toast.ps1");
const INVALID: &str = "Open a saved Stalkxr profile with a complete baseline.";
const OS_ERROR: &str =
    "Windows could not access Task Scheduler. Check the current user's permissions.";

pub fn root() -> Result<PathBuf, String> {
    std::env::var_os("LOCALAPPDATA")
        .map(|p| PathBuf::from(p).join("com.amarasades.stalkxr"))
        .ok_or_else(|| "Windows local app data is unavailable.".to_owned())
}

#[cfg(windows)]
fn powershell(script: &str, action: &str, values: &[(&str, &str)]) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    let exe = PathBuf::from(std::env::var_os("SystemRoot").ok_or(OS_ERROR)?)
        .join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    // All user-controlled parameters are data, never interpolated into a command.
    let output = std::process::Command::new(exe)
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .env("STALKXR_ACTION", action)
        .env(
            "STALKXR_EXE",
            std::env::current_exe().map_err(|_| OS_ERROR)?,
        )
        .envs(values.iter().copied())
        .output()
        .map_err(|_| OS_ERROR)?;
    if !output.status.success() {
        return Err(if action == "notify" {
            "Windows could not show the unfollow alert. Check notification settings."
        } else {
            OS_ERROR
        }
        .into());
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

#[cfg(not(windows))]
fn powershell(_: &str, _: &str, _: &[(&str, &str)]) -> Result<String, String> {
    Err("Daily sync requires Windows.".into())
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Schedule {
    path: String,
    handle: String,
    time: String,
    notify: bool,
    #[serde(default)]
    folder: Option<String>,
}

#[derive(Serialize, Deserialize)]
pub struct Settings {
    schedule: Option<Schedule>,
    today: u64,
    #[serde(default)]
    status: Option<Value>,
}

fn read() -> Result<Settings, String> {
    let s = powershell(SCHEDULER, "read", &[])?;
    serde_json::from_str(&s).map_err(|_| OS_ERROR.into())
}

#[tauri::command]
pub async fn daily_settings() -> Result<Settings, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut settings = read()?;
        if let Some(config) = &settings.schedule {
            settings.status = fs::read(root()?.join("daily-status.json"))
                .ok()
                .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
                .filter(|s| s["path"] == config.path && s["folder"] == json!(config.folder));
        }
        Ok(settings)
    })
    .await
    .map_err(|_| OS_ERROR)?
}

fn valid_time(t: &str) -> bool {
    t.len() == 5
        && t.as_bytes()[2] == b':'
        && t.bytes()
            .enumerate()
            .all(|(i, c)| i == 2 || c.is_ascii_digit())
        && &t[..2] < "24"
        && &t[3..] < "60"
}

#[tauri::command]
pub async fn set_daily(schedule: Option<Schedule>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(s) = schedule {
            if !valid_time(&s.time) || !std::path::Path::new(&s.path).is_absolute() {
                return Err("Choose a local time and a saved profile.".into());
            }
            load(&s)?;
            if let Some(folder) = &s.folder {
                if folder == crate::google::SOURCE {
                    if !crate::google::google_connected() {
                        return Err("Connect Google Drive first.".into());
                    }
                } else {
                    crate::drive::validate(folder)?;
                }
                fs::create_dir_all(root()?).map_err(|_| "Cannot save Drive reports.")?;
            } else if !root()?.join("Stalkxr Capture/pair.js").is_file() {
                return Err("Complete Browser setup first.".into());
            }
            let config = serde_json::to_string(&s).map_err(|_| INVALID)?;
            powershell(SCHEDULER, "enable", &[("STALKXR_CONFIG", &config)])?;
        } else {
            powershell(SCHEDULER, "disable", &[])?;
        }
        Ok(())
    })
    .await
    .map_err(|_| OS_ERROR)?
}

struct History {
    doc: Value,
    revision: String,
    previous: BTreeSet<String>,
    last: u64,
}

fn load(s: &Schedule) -> Result<History, String> {
    let file = files::read_profile(s.path.clone())?;
    let doc: Value = serde_json::from_str(&file.data).map_err(|_| INVALID)?;
    if doc["format"] != "stalkxr"
        || doc["version"] != 1
        || doc["handle"] != s.handle
        || username(&s.handle).as_deref() != Some(s.handle.as_str())
    {
        return Err(INVALID.into());
    }
    let items = doc["snapshots"]
        .as_array()
        .filter(|v| !v.is_empty())
        .ok_or(INVALID)?;
    let mut last = 0;
    let mut previous = BTreeSet::new();
    for item in items {
        let at = item["at"].as_u64().ok_or(INVALID)?;
        if at <= last
            || !matches!(
                item["source"].as_str(),
                Some("public" | "export" | "paste" | "capture" | "daily")
            )
        {
            return Err(INVALID.into());
        }
        last = at;
        previous.clear();
        for v in item["followers"].as_array().ok_or(INVALID)? {
            let handle = v.as_str().and_then(username).ok_or(INVALID)?;
            if !previous.insert(handle) {
                return Err(INVALID.into());
            }
        }
    }
    Ok(History {
        doc,
        revision: file.revision,
        previous,
        last,
    })
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn summary(lost: &[&String]) -> String {
    let mut message = lost
        .iter()
        .take(4)
        .map(|s| format!("@{s}"))
        .collect::<Vec<_>>()
        .join(", ");
    if lost.len() > 4 {
        message.push_str(&format!(" and {} more", lost.len() - 4));
    }
    message
}

fn process(
    s: &Schedule,
    today: u64,
    capture: impl FnOnce(&str) -> Result<scan::Scan, String>,
    notify: impl FnOnce(&str, &str) -> Result<(), String>,
) -> Result<String, String> {
    let mut history = load(s)?;
    if history.last >= now() {
        return Err("Check the time of your most recent sync.".into());
    }
    if history.doc["snapshots"]
        .as_array()
        .unwrap()
        .iter()
        .any(|i| i["source"] == "daily" && i["at"].as_u64().unwrap_or(0) >= today)
    {
        return Ok("Already synced today.".into());
    }
    let result = capture(&s.handle)?;
    let next: BTreeSet<_> = result.followers.iter().cloned().collect();
    if next.len() != result.followers.len() || next.is_empty() || next.len() < result.count {
        return Err("Incomplete list. History was left unchanged.".into());
    }
    let lost: Vec<_> = history.previous.difference(&next).collect();
    let at = now();
    if at <= history.last {
        return Err("Check the system clock.".into());
    }
    history.doc["countLabel"] = json!(result.count.to_string());
    history.doc["snapshots"]
        .as_array_mut()
        .unwrap()
        .push(json!({
            "at":at,"source":"daily","followers":result.followers
        }));
    files::write_profile(
        s.path.clone(),
        history.doc.to_string(),
        Some(history.revision),
    )?;
    if s.notify && !lost.is_empty() {
        let title = format!(
            "@{} · {} unfollow{}",
            s.handle,
            lost.len(),
            if lost.len() == 1 { "" } else { "s" }
        );
        notify(&title, &summary(&lost)).map_err(|e| format!("Sync saved. {e}"))?;
    }
    Ok(format!(
        "{} usernames saved · {} unfollowed",
        next.len(),
        lost.len()
    ))
}

pub fn run() -> Result<(), String> {
    let settings = read()?;
    let s = settings.schedule.ok_or("Daily sync is off.")?;
    if let Some(folder) = &s.folder {
        let baseline = load(&s)?.previous;
        let result = if folder == crate::google::SOURCE {
            crate::google::report(&s.handle, &baseline)
        } else {
            crate::drive::report(folder, &baseline)
        };
        if read()?.schedule.as_ref() != Some(&s) {
            return Err("Schedule changed.".into());
        }
        let mut status = json!({"at": now(), "path":s.path,"folder":folder,"ok":result.is_ok()});
        match &result {
            Ok(report) => {
                status["message"] = json!(format!(
                    "{} distinct usernames in the Drive report",
                    report.names.len()
                ));
                status["report"] = json!(report);
            }
            Err(message) => status["message"] = json!(message),
        }
        fs::write(root()?.join("daily-status.json"), status.to_string())
            .map_err(|_| "Could not save Drive report.")?;
        return result.map(|_| ());
    }
    let result = process(
        &s,
        settings.today,
        |handle| {
            let result = scan::background(handle)?;
            if read()?.schedule.as_ref() != Some(&s) {
                return Err("Schedule changed during the scan. No sync was saved.".into());
            }
            Ok(result)
        },
        |title, body| {
            powershell(
                TOAST,
                "notify",
                &[("STALKXR_TITLE", title), ("STALKXR_BODY", body)],
            )
            .map(|_| ())
        },
    );
    let message = match &result {
        Ok(m) | Err(m) => m,
    };
    let status = json!({"at":now(),"path":s.path,"message":message,"ok":result.is_ok()});
    fs::write(root()?.join("daily-status.json"), status.to_string())
        .map_err(|_| "Could not save daily status.")?;
    result.map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn config(dir: &std::path::Path) -> Schedule {
        let path = dir.join("sample.stalkxr");
        let p = json!({"format":"stalkxr","version":1,"handle":"sample","snapshots":[
            {"at":1,"source":"capture","followers":["before"]},
            {"at":2,"source":"capture","followers":["keep","gone"]}]});
        fs::write(&path, p.to_string()).unwrap();
        Schedule {
            path: path.display().to_string(),
            handle: "sample".into(),
            time: "12:00".into(),
            notify: true,
            folder: None,
        }
    }
    fn capture(_: &str) -> Result<scan::Scan, String> {
        Ok(scan::Scan {
            count: 2,
            followers: vec!["keep".into(), "new".into()],
        })
    }
    #[test]
    fn alerts_once_after_save_using_latest_list() {
        let dir = tempfile::tempdir().unwrap();
        let s = config(dir.path());
        let mut alerts = 0;
        process(&s, 3, capture, |title, body| {
            alerts += 1;
            assert_eq!(title, "@sample · 1 unfollow");
            assert_eq!(body, "@gone");
            assert_eq!(load(&s).unwrap().doc["snapshots"][2]["source"], "daily");
            Ok(())
        })
        .unwrap();
        assert_eq!(alerts, 1);
        process(
            &s,
            3,
            |_| panic!("duplicate scan"),
            |_, _| panic!("duplicate alert"),
        )
        .unwrap();
        let tomorrow = load(&s).unwrap().last + 1;
        std::thread::sleep(Duration::from_millis(5));
        process(&s, tomorrow, capture, |_, _| panic!("unchanged list")).unwrap();
    }
    use std::time::Duration;
    #[test]
    fn failures_are_quiet_and_do_not_mutate_history() {
        let dir = tempfile::tempdir().unwrap();
        let mut s = config(dir.path());
        let before = fs::read(&s.path).unwrap();
        assert!(process(&s, 3, |_| Err("offline".into()), |_, _| panic!()).is_err());
        assert!(
            process(
                &s,
                3,
                |_| Ok(scan::Scan {
                    count: 2,
                    followers: vec!["keep".into()]
                }),
                |_, _| panic!()
            )
            .is_err()
        );
        assert_eq!(fs::read(&s.path).unwrap(), before);
        s.notify = false;
        process(&s, 3, capture, |_, _| panic!("disabled")).unwrap();
        assert!(valid_time("00:00") && valid_time("23:59"));
        assert!(!valid_time("24:00") && !valid_time("10:60"));
    }
    #[cfg(windows)]
    #[test]
    fn windows_validates_only_without_registration_or_delivery() {
        let dir = tempfile::tempdir().unwrap();
        let config = serde_json::to_string(&config(dir.path())).unwrap();
        let xml = powershell(SCHEDULER, "validate", &[("STALKXR_CONFIG", &config)]).unwrap();
        assert!(xml.contains("--daily") && xml.contains("<DaysInterval>1</DaysInterval>"));
        let xml = powershell(
            TOAST,
            "validate",
            &[("STALKXR_TITLE", "Preview"), ("STALKXR_BODY", "@sample")],
        )
        .unwrap();
        assert!(xml.contains("@sample"));
        read().unwrap();
    }
}
