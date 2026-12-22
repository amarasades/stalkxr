use crate::{export, files};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
};

const MISSING: &str = "Choose a local, synced Google Drive folder dedicated to this profile.";
pub fn validate(folder: &str) -> Result<(), String> {
    let p = Path::new(folder);
    if !p.is_absolute() || p.parent().is_none() || !p.is_dir() {
        return Err(MISSING.into());
    }
    Ok(())
}

#[derive(serde::Serialize)]
pub struct Report {
    pub names: Vec<String>,
    additional: Vec<String>,
    batches: usize,
    pub baseline: usize,
    pub modified: Option<String>,
    pub created: Option<String>,
    pub delivery: Option<String>,
}

// A scheduled export may only contain additions. Never turn absence into a removal.
pub fn report(folder: &str, baseline: &BTreeSet<String>) -> Result<Report, String> {
    validate(folder)?;
    let mut pending = vec![(PathBuf::from(folder), 0)];
    let mut groups: BTreeMap<PathBuf, Vec<String>> = BTreeMap::new();
    let mut entries = 0;
    while let Some((dir, depth)) = pending.pop() {
        for entry in fs::read_dir(&dir).map_err(|_| MISSING)? {
            entries += 1;
            if entries > 10000 || depth > 10 {
                return Err("Choose a smaller folder containing only follower exports.".into());
            }
            let entry = entry.map_err(|_| MISSING)?;
            let kind = entry.file_type().map_err(|_| MISSING)?;
            let path = entry.path();
            if kind.is_dir() {
                #[cfg(windows)]
                {
                    use std::os::windows::fs::MetadataExt;
                    if entry.metadata().map_err(|_| MISSING)?.file_attributes() & 0x400 != 0 {
                        continue;
                    }
                }
                pending.push((path, depth + 1));
            } else if kind.is_file() {
                let key = if export::part(&path).is_some() {
                    dir.clone()
                } else if path
                    .extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case("zip"))
                {
                    path.clone()
                } else {
                    continue;
                };
                groups
                    .entry(key)
                    .or_default()
                    .push(path.to_str().ok_or(MISSING)?.to_string());
            }
        }
    }
    if groups.is_empty() {
        return Err("No follower exports found yet. Check that Drive has synced the ZIP or followers JSON files.".into());
    }
    let mut names = BTreeSet::new();
    for paths in groups.values() {
        names.extend(export::load(paths)?);
    }
    let additional = names.difference(baseline).cloned().collect();
    Ok(Report {
        names: names.into_iter().collect(),
        additional,
        batches: groups.len(),
        baseline: baseline.len(),
        modified: None,
        created: None,
        delivery: None,
    })
}

#[tauri::command]
pub async fn preview_drive(folder: String, path: String) -> Result<Report, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = files::read_profile(path)?;
        let doc: serde_json::Value =
            serde_json::from_str(&file.data).map_err(|_| "Invalid profile.")?;
        let baseline = doc["snapshots"]
            .as_array()
            .and_then(|a| a.last())
            .and_then(|s| s["followers"].as_array())
            .ok_or("Save a baseline first.")?
            .iter()
            .filter_map(|s| s.as_str().map(String::from))
            .collect();
        if folder == crate::google::SOURCE {
            return crate::google::report(doc["handle"].as_str().ok_or(MISSING)?, &baseline);
        }
        report(&folder, &baseline)
    })
    .await
    .map_err(|_| MISSING)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires a local Instagram export and profile"]
    fn check_local_delivery() {
        let dir = tempfile::tempdir().unwrap();
        fs::copy(
            std::env::var("STALKXR_TEST_EXPORT").unwrap(),
            dir.path().join("followers_1.json"),
        )
        .unwrap();
        let data = fs::read(std::env::var("STALKXR_TEST_PROFILE").unwrap()).unwrap();
        let profile: serde_json::Value = serde_json::from_slice(&data).unwrap();
        let baseline: BTreeSet<String> = serde_json::from_value(
            profile["snapshots"].as_array().unwrap().last().unwrap()["followers"].clone(),
        )
        .unwrap();
        let found = report(dir.path().to_str().unwrap(), &baseline).unwrap();
        assert!(!found.names.is_empty());
        println!(
            "baseline {} export {} additional {} overlap {}",
            baseline.len(),
            found.names.len(),
            found.additional.len(),
            found.names.len() - found.additional.len()
        );
    }
    #[test]
    fn separate_batches_are_additive_only() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().to_str().unwrap();
        let baseline = BTreeSet::from(["old".to_string(), "missing".to_string()]);
        assert!(report(folder, &baseline).is_err());
        for (day, name) in [("one", "old"), ("two", "new"), ("three", "new")] {
            let d = dir.path().join(day);
            fs::create_dir(&d).unwrap();
            fs::write(
                d.join("followers_1.json"),
                serde_json::json!([{"string_list_data":[{"value":name}]}]).to_string(),
            )
            .unwrap();
            fs::write(d.join("following.json"), "unrelated").unwrap();
        }
        let r = report(folder, &baseline).unwrap();
        assert_eq!(r.names, ["new", "old"]);
        assert_eq!(r.additional, ["new"]);
        assert_eq!(r.batches, 3);
        fs::write(dir.path().join("followers_2.json"), "[]").unwrap();
        assert!(report(folder, &baseline).is_err());
    }
}
