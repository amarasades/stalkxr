use super::{INVALID, Schedule, Settings};
use std::path::PathBuf;

const SCHEDULER: &str = include_str!("../schedule.ps1");
const TOAST: &str = include_str!("../toast.ps1");

pub(super) const OS_ERROR: &str =
    "Windows could not access Task Scheduler. Check the current user's permissions.";

pub fn root() -> Result<PathBuf, String> {
    std::env::var_os("LOCALAPPDATA")
        .map(|p| PathBuf::from(p).join("com.amarasades.stalkxr"))
        .ok_or_else(|| "Windows local app data is unavailable.".to_owned())
}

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

pub(super) fn read() -> Result<Settings, String> {
    let s = powershell(SCHEDULER, "read", &[])?;
    serde_json::from_str(&s).map_err(|_| OS_ERROR.into())
}

pub(super) fn update(schedule: Option<&Schedule>) -> Result<(), String> {
    if let Some(s) = schedule {
        let config = serde_json::to_string(s).map_err(|_| INVALID)?;
        powershell(SCHEDULER, "enable", &[("STALKXR_CONFIG", &config)])?;
    } else {
        powershell(SCHEDULER, "disable", &[])?;
    }
    Ok(())
}

pub(super) fn notify(title: &str, body: &str) -> Result<(), String> {
    powershell(
        TOAST,
        "notify",
        &[("STALKXR_TITLE", title), ("STALKXR_BODY", body)],
    )
    .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::super::tests::config;
    use super::*;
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
