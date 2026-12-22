//! macOS LaunchAgent format. Keep it independent of the host OS so Windows
//! can run the exact same serialization tests without registering a job.
use super::Schedule;
use serde::{Deserialize, Serialize};
use std::path::Path;

pub(super) const ID: &str = "com.amarasades.stalkxr";
pub(super) const LABEL: &str = "com.amarasades.stalkxr.daily";
pub(super) const OS_ERROR: &str =
    "Couldn’t update the macOS schedule. Check Login Items in System Settings and try again.";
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

pub(super) fn encode(exe: &Path, schedule: &Schedule) -> Result<Vec<u8>, String> {
    let exe = exe
        .to_str()
        .filter(|s| s.starts_with('/'))
        .ok_or(OS_ERROR)?;
    if !super::valid_time(&schedule.time) {
        return Err(OS_ERROR.into());
    }
    let agent = Agent {
        label: LABEL.into(),
        associated_bundle_identifiers: vec![ID.into()],
        program_arguments: vec![exe.into(), "--daily".into()],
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

pub(super) fn decode(bytes: &[u8]) -> Result<Schedule, String> {
    let agent: Agent = plist::from_bytes(bytes).map_err(|_| OS_ERROR)?;
    if agent.label != LABEL || agent.program_arguments.get(1).map(String::as_str) != Some("--daily")
    {
        return Err(OS_ERROR.into());
    }
    serde_json::from_str(&agent.environment_variables.config).map_err(|_| OS_ERROR.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn mac_calendar_and_arguments_are_valid_for_each_sync_method() {
        let exe = "/Applications/Stalkxr Test.app/Contents/MacOS/stalkxr";
        let mut job = Schedule {
            path: "/Users/Test & Co/über <new>.stalkxr".into(),
            handle: "sample".into(),
            time: "00:00".into(),
            notify: false,
            folder: None,
        };
        for (time, hour, minute, folder) in [
            ("00:00", 0, 0, None),
            ("04:09", 4, 9, Some("/Users/Test & Co/drive exports")),
            ("23:59", 23, 59, Some(crate::google::SOURCE)),
        ] {
            job.time = time.into();
            job.folder = folder.map(str::to_owned);
            job.notify = folder.is_none();
            let xml = encode(Path::new(exe), &job).unwrap();
            assert_eq!(decode(&xml).unwrap(), job);
            // Inspect launchd's dictionary keys rather than only testing our own parser.
            let doc: serde_json::Value = plist::from_bytes(&xml).unwrap();
            assert_eq!(doc["Label"], "com.amarasades.stalkxr.daily");
            assert_eq!(
                doc["AssociatedBundleIdentifiers"],
                json!(["com.amarasades.stalkxr"])
            );
            assert_eq!(doc["ProgramArguments"], json!([exe, "--daily"]));
            assert_eq!(
                doc["StartCalendarInterval"],
                json!({"Hour":hour,"Minute":minute})
            );
            assert_eq!(
                doc["EnvironmentVariables"],
                json!({"STALKXR_CONFIG":serde_json::to_string(&job).unwrap()})
            );
            assert!(doc.get("RunAtLoad").is_none());
        }
        assert!(encode(Path::new("relative/app"), &job).is_err());
        job.time = "24:00".into();
        assert!(encode(Path::new(exe), &job).is_err());
        assert!(decode(b"bad plist").is_err());
    }
}
