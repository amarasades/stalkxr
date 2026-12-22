use super::{Schedule, Settings};
use block2::RcBlock;
use chrono::{Local, TimeZone};
use objc2::{rc::autoreleasepool, runtime::Bool};
use objc2_foundation::{NSBundle, NSError, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotificationRequest,
    UNUserNotificationCenter,
};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    process::Command,
    sync::mpsc,
    time::Duration,
};

const ID: &str = "com.amarasades.stalkxr";
const LABEL: &str = "com.amarasades.stalkxr.daily";
pub(super) const OS_ERROR: &str =
    "Couldn’t update the macOS schedule. Check Login Items in System Settings and try again.";
const ALERT: &str = "Allow Stalkxr in System Settings → Notifications or turn off unfollow alerts.";

pub fn root() -> Result<PathBuf, String> {
    dirs::data_local_dir()
        .map(|p| p.join(ID))
        .ok_or_else(|| "Couldn’t locate your Library/Application Support folder.".into())
}

fn agent_file() -> Result<PathBuf, String> {
    Ok(dirs::home_dir()
        .ok_or(OS_ERROR)?
        .join("Library/LaunchAgents")
        .join(format!("{LABEL}.plist")))
}

// Keep the job and its settings in one user-only plist. No profile contents,
// OAuth credentials or browser pairing keys belong in the launch environment.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Agent {
    label: String,
    associated_bundle_identifiers: Vec<String>,
    program_arguments: Vec<String>,
    start_calendar_interval: Calendar,
    environment_variables: Variables,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Calendar {
    hour: u8,
    minute: u8,
}

#[derive(Serialize, Deserialize)]
struct Variables {
    #[serde(rename = "STALKXR_CONFIG")]
    config: String,
}

fn encode(exe: &Path, schedule: &Schedule) -> Result<Vec<u8>, String> {
    if !super::valid_time(&schedule.time) || !exe.is_absolute() {
        return Err(OS_ERROR.into());
    }
    let agent = Agent {
        label: LABEL.into(),
        associated_bundle_identifiers: vec![ID.into()],
        program_arguments: vec![exe.to_str().ok_or(OS_ERROR)?.into(), "--daily".into()],
        start_calendar_interval: Calendar {
            hour: schedule.time[..2].parse().map_err(|_| OS_ERROR)?,
            minute: schedule.time[3..].parse().map_err(|_| OS_ERROR)?,
        },
        environment_variables: Variables {
            config: serde_json::to_string(schedule).map_err(|_| OS_ERROR)?,
        },
    };
    let mut xml = Vec::new();
    plist::to_writer_xml(&mut xml, &agent).map_err(|_| OS_ERROR)?;
    Ok(xml)
}

fn decode(bytes: &[u8]) -> Result<Schedule, String> {
    let agent: Agent = plist::from_bytes(bytes).map_err(|_| OS_ERROR)?;
    if agent.label != LABEL || agent.program_arguments.get(1).map(String::as_str) != Some("--daily")
    {
        return Err(OS_ERROR.into());
    }
    serde_json::from_str(&agent.environment_variables.config).map_err(|_| OS_ERROR.into())
}

fn saved(path: &Path) -> Result<Option<Vec<u8>>, String> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(_) => Err(OS_ERROR.into()),
    }
}

pub(super) fn read() -> Result<Settings, String> {
    let schedule = saved(&agent_file()?)?.as_deref().map(decode).transpose()?;
    let date = Local::now().date_naive();
    // On some DST transitions local midnight does not exist.
    let today = (0..24)
        .find_map(|h| {
            Local
                .from_local_datetime(&date.and_hms_opt(h, 0, 0)?)
                .earliest()
        })
        .ok_or(OS_ERROR)?
        .timestamp_millis() as u64;
    Ok(Settings {
        schedule,
        today,
        status: None,
    })
}

fn write_agent(path: &Path, data: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or(OS_ERROR)?;
    fs::create_dir_all(dir).map_err(|_| OS_ERROR)?;
    let mut file = tempfile::NamedTempFile::new_in(dir).map_err(|_| OS_ERROR)?;
    file.write_all(data)
        .and_then(|_| file.as_file().sync_all())
        .map_err(|_| OS_ERROR)?;
    file.persist(path).map_err(|_| OS_ERROR)?;
    Ok(())
}

fn launchctl(action: &str, target: &str, path: Option<&Path>) -> Result<bool, String> {
    Command::new("/bin/launchctl")
        .args([action, target])
        .args(path)
        .output()
        .map(|output| output.status.success())
        .map_err(|_| OS_ERROR.into())
}

pub(super) fn update(schedule: Option<&Schedule>) -> Result<(), String> {
    let path = agent_file()?;
    let previous = saved(&path)?;
    let next = if let Some(s) = schedule {
        let exe = std::env::current_exe().map_err(|_| OS_ERROR)?;
        if exe.starts_with("/Volumes") || exe.to_string_lossy().contains("/AppTranslocation/") {
            return Err(
                "Move Stalkxr to Applications and reopen it before enabling auto-sync.".into(),
            );
        }
        if s.notify && s.folder.is_none() {
            authorize()?;
        }
        Some(encode(&exe, s)?)
    } else {
        None
    };

    // SAFETY: getuid has no arguments or preconditions.
    let domain = format!("gui/{}", unsafe { libc::getuid() });
    let target = format!("{domain}/{LABEL}");
    let loaded = launchctl("print", &target, None)?;
    if loaded && !launchctl("bootout", &target, None)? {
        return Err(OS_ERROR.into());
    }
    let result = if let Some(bytes) = next {
        write_agent(&path, &bytes).and_then(|_| {
            if launchctl("bootstrap", &domain, Some(&path))? {
                Ok(())
            } else {
                Err(OS_ERROR.into())
            }
        })
    } else if previous.is_some() {
        fs::remove_file(&path).map_err(|_| OS_ERROR.to_owned())
    } else {
        Ok(())
    };
    if result.is_err() {
        // A failed replacement must not leave the new schedule active on next login.
        if let Some(old) = previous {
            write_agent(&path, &old)?;
            if loaded {
                let _ = launchctl("bootstrap", &domain, Some(&path));
            }
        } else if path.exists() {
            fs::remove_file(path).map_err(|_| OS_ERROR)?;
        }
    }
    result
}

fn check_bundle() -> Result<(), String> {
    if NSBundle::mainBundle().bundleIdentifier().is_none() {
        return Err("Open Stalkxr.app from Applications to use notifications.".into());
    }
    Ok(())
}

// Request permission from the foreground app only when alerts are selected.
fn authorize() -> Result<(), String> {
    autoreleasepool(|_| {
        check_bundle()?;
        let (tx, rx) = mpsc::channel();
        let done = RcBlock::new(move |granted: Bool, error: *mut NSError| {
            let _ = tx.send(granted.as_bool() && error.is_null());
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .requestAuthorizationWithOptions_completionHandler(
                UNAuthorizationOptions::Alert,
                &done,
            );
        match rx.recv_timeout(Duration::from_secs(90)) {
            Ok(true) => Ok(()),
            _ => Err(ALERT.into()),
        }
    })
}

pub(super) fn notify(title: &str, body: &str) -> Result<(), String> {
    autoreleasepool(|_| {
        check_bundle()?;
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(title));
        content.setBody(&NSString::from_str(body));
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &NSString::from_str(&uuid::Uuid::new_v4().to_string()),
            &content,
            None,
        );
        let (tx, rx) = mpsc::channel();
        let done = RcBlock::new(move |error: *mut NSError| {
            let _ = tx.send(error.is_null());
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .addNotificationRequest_withCompletionHandler(&request, Some(&done));
        // The headless --daily process exits immediately after writing status.
        match rx.recv_timeout(Duration::from_secs(10)) {
            Ok(true) => Ok(()),
            _ => Err(ALERT.into()),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn launch_agent_round_trip_without_registering() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.plist");
        let mut schedule = super::super::tests::config(dir.path());
        schedule.path = "/Users/Test & Co/über <new>.stalkxr".into();
        schedule.folder = Some("/Users/Test & Co/drive exports".into());
        let exe = Path::new("/Applications/Stalkxr Test.app/Contents/MacOS/stalkxr");
        for time in ["00:00", "04:09", "23:59"] {
            schedule.time = time.into();
            let bytes = encode(exe, &schedule).unwrap();
            write_agent(&path, &bytes).unwrap();
            assert_eq!(fs::metadata(&path).unwrap().permissions().mode() & 0o077, 0);
            assert_eq!(decode(&saved(&path).unwrap().unwrap()).unwrap(), schedule);
            let agent: Agent = plist::from_file(&path).unwrap();
            assert_eq!(agent.program_arguments, [exe.to_str().unwrap(), "--daily"]);
            let cal = agent.start_calendar_interval;
            assert_eq!(format!("{:02}:{:02}", cal.hour, cal.minute), time);
            assert!(
                Command::new("/usr/bin/plutil")
                    .arg("-lint")
                    .arg(&path)
                    .status()
                    .unwrap()
                    .success()
            );
        }
        schedule.time = "25:10".into();
        assert!(encode(exe, &schedule).is_err());
        assert!(decode(b"bad plist").is_err());
    }
}
