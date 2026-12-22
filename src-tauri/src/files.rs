use serde::Serialize;
use std::{
    fs,
    io::{Read, Write},
    path::Path,
    time::UNIX_EPOCH,
};

const LIMIT: u64 = 128 * 1024 * 1024;
const INVALID: &str = "Choose a .stalkxr profile.";
const LARGE: &str =
    "This profile exceeds 128 MB. Start a new profile to keep the current file intact.";
const WRITE_ERROR: &str =
    "Couldn’t save the profile. Check free space and folder permissions, or use Save as.";

fn is_profile(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("stalkxr"))
}

pub fn revision(path: &Path) -> Result<String, String> {
    let modified = fs::metadata(path)
        .and_then(|m| m.modified())
        .map_err(|_| "Couldn’t check the profile file.")?;
    Ok(modified
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
        .to_string())
}

#[derive(Serialize)]
pub struct FileData {
    pub data: String,
    pub revision: String,
}

#[tauri::command]
pub fn profile_revision(path: String) -> Result<String, String> {
    let path = Path::new(&path);
    if !is_profile(path) {
        return Err(INVALID.into());
    }
    revision(path)
}

// Finder can send its open event before the webview is listening. Keep the
// most recent selection until the single-profile window is ready for it.
pub struct PendingProfile(std::sync::Mutex<Option<String>>);

impl PendingProfile {
    pub fn from_args() -> Self {
        let path = std::env::args_os()
            .nth(1)
            .map(std::path::PathBuf::from)
            .filter(|p| is_profile(p))
            .and_then(|p| p.into_os_string().into_string().ok());
        Self(std::sync::Mutex::new(path))
    }

    #[cfg(any(target_os = "macos", test))]
    pub fn select(&self, urls: &[tauri::Url]) -> bool {
        let Some(path) = urls
            .iter()
            .filter_map(|u| u.to_file_path().ok())
            .find(|p| is_profile(p))
            .and_then(|p| p.into_os_string().into_string().ok())
        else {
            return false;
        };
        *self.0.lock().unwrap() = Some(path);
        true
    }

    fn take(&self) -> Option<String> {
        self.0.lock().unwrap().take()
    }
}

#[tauri::command]
pub fn startup_profile(pending: tauri::State<PendingProfile>) -> Option<String> {
    pending.take()
}

#[tauri::command]
pub fn read_profile(path: String) -> Result<FileData, String> {
    let path = Path::new(&path);
    if !is_profile(path) {
        return Err(INVALID.into());
    }
    let revision = revision(path)?;
    let mut data = String::new();
    fs::File::open(path)
        .and_then(|f| f.take(LIMIT + 1).read_to_string(&mut data))
        .map_err(|_| "Couldn’t open the profile. Check the file and try again.")?;
    if data.len() as u64 > LIMIT {
        return Err(LARGE.into());
    }
    Ok(FileData { data, revision })
}

#[tauri::command]
pub fn write_profile(
    path: String,
    data: String,
    expected: Option<String>,
) -> Result<String, String> {
    let path = Path::new(&path);
    if !is_profile(path) {
        return Err(INVALID.into());
    }
    if data.len() as u64 > LIMIT {
        return Err(LARGE.into());
    }
    let mut file =
        tempfile::NamedTempFile::new_in(path.parent().ok_or(INVALID)?).map_err(|_| WRITE_ERROR)?;
    file.write_all(data.as_bytes())
        .and_then(|_| file.as_file().sync_all())
        .map_err(|_| WRITE_ERROR)?;
    if let Some(expected) = expected
        && revision(path).ok().as_ref() != Some(&expected)
    {
        return Err(
            "The profile changed on disk. Use Save as to keep your version in a separate file."
                .into(),
        );
    }
    file.persist(path).map_err(|_| WRITE_ERROR)?;
    revision(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finder_open_is_local_and_consumed_once() {
        let pending = PendingProfile(std::sync::Mutex::new(None));
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("two words & café.STALKXR");
        let remote = tauri::Url::parse("https://example.org/a.stalkxr").unwrap();
        let unrelated = tauri::Url::from_file_path(dir.path().join("not.json")).unwrap();
        assert!(!pending.select(&[remote, unrelated]));
        assert!(pending.select(&[tauri::Url::from_file_path(&file).unwrap()]));
        assert_eq!(pending.take().as_deref(), file.to_str());
        assert!(pending.take().is_none());
    }

    #[test]
    fn save_reopen_and_conflict() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sample.stalkxr").display().to_string();
        let first = write_profile(path.clone(), "a".into(), None).unwrap();
        let opened = read_profile(path.clone()).unwrap();
        assert_eq!(opened.revision, first);
        assert_eq!(opened.data, "a");
        write_profile(path.clone(), "b".into(), Some(first)).unwrap();
        assert!(write_profile(path.clone(), "lost".into(), Some("old".into())).is_err());
        assert_eq!(read_profile(path).unwrap().data, "b");
        assert!(write_profile("sample.txt".into(), String::new(), None).is_err());
    }
}
