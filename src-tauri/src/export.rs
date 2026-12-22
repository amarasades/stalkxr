use crate::instagram::{profile_link, username};
use scraper::{Html, Selector};
use serde_json::Value;
use std::{collections::BTreeSet, fs::File, io::Read, path::Path};
use zip::ZipArchive;

const MAX_IMPORT: u64 = 64 * 1024 * 1024;
const TOO_LARGE: &str = "The follower files exceed 64 MB. Download a followers-only export.";
const NO_FILES: &str = "Choose an Instagram ZIP or all the followers_1, followers_2… JSON or HTML files from one export.";
const INCOMPLETE: &str = "Some follower parts are missing or repeated. Choose one complete export, starting with followers_1.";
const INVALID: &str =
    "Couldn’t read every follower. Choose an intact followers export for All time.";
const BAD_ZIP: &str =
    "Couldn’t read this ZIP. Try extracting it and selecting all the followers files.";

pub(crate) fn part(path: &Path) -> Option<(usize, bool)> {
    let html = match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "json" => false,
        "html" | "htm" => true,
        _ => return None,
    };
    let stem = path.file_stem()?.to_str()?.to_ascii_lowercase();
    let number = if stem == "followers" {
        1
    } else {
        stem.strip_prefix("followers_")?.parse().ok()?
    };
    Some((number, html))
}

fn read_json(text: &str) -> Result<Vec<String>, String> {
    let doc: Value = serde_json::from_str(text).map_err(|_| INVALID)?;
    let rows = doc
        .as_array()
        .or_else(|| doc["relationships_followers"].as_array())
        .ok_or(INVALID)?;
    let mut names = Vec::with_capacity(rows.len());
    for row in rows {
        let data = row["string_list_data"]
            .as_array()
            .filter(|a| !a.is_empty())
            .ok_or(INVALID)?;
        for item in data {
            let from_link = item["href"].as_str().and_then(profile_link);
            let name = item["value"]
                .as_str()
                .and_then(username)
                .or(from_link)
                .ok_or(INVALID)?;
            names.push(name);
        }
    }
    Ok(names)
}

fn read_html(text: &str) -> Result<Vec<String>, String> {
    let doc = Html::parse_document(text);
    let links = Selector::parse("a[href]").unwrap();
    let mut names = Vec::new();
    for a in doc.select(&links) {
        let href = a.value().attr("href").unwrap();
        if let Some(name) = profile_link(href) {
            names.push(name);
        } else if href.contains("instagram.com/") {
            return Err(INVALID.into());
        }
    }
    if names.is_empty() {
        return Err(INVALID.into());
    }
    Ok(names)
}

#[derive(Default)]
struct Export {
    names: BTreeSet<String>,
    parts: BTreeSet<usize>,
    format: Option<bool>,
    bytes: u64,
}

impl Export {
    fn append(&mut self, (number, html): (usize, bool), reader: impl Read) -> Result<(), String> {
        if self.format.is_some_and(|format| format != html) || !self.parts.insert(number) {
            return Err(INCOMPLETE.into());
        }
        self.format = Some(html);
        let mut text = String::new();
        self.bytes += reader
            .take(MAX_IMPORT - self.bytes + 1)
            .read_to_string(&mut text)
            .map_err(|_| INVALID)? as u64;
        if self.bytes > MAX_IMPORT {
            return Err(TOO_LARGE.into());
        }
        let text = text.trim_start_matches('\u{feff}');
        self.names.extend(if html {
            read_html(text)?
        } else {
            read_json(text)?
        });
        Ok(())
    }

    fn finish(self) -> Result<Vec<String>, String> {
        if self.parts.is_empty() {
            return Err(NO_FILES.into());
        }
        if self.parts.iter().copied().ne(1..=self.parts.len()) {
            return Err(INCOMPLETE.into());
        }
        Ok(self.names.into_iter().collect())
    }
}

pub(crate) fn load(paths: &[String]) -> Result<Vec<String>, String> {
    let mut export = Export::default();
    for file in paths {
        let path = Path::new(file);
        let open = || File::open(path).map_err(|_| "Couldn’t open the selected export.");
        if path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"))
        {
            if paths.len() != 1 {
                return Err(NO_FILES.into());
            }
            let mut zip = ZipArchive::new(open()?).map_err(|_| BAD_ZIP)?;
            // Read only matching files in memory. Never unpack paths to disk.
            let parts: Vec<_> = zip
                .file_names()
                .collect::<Result<Vec<_>, _>>()
                .map_err(|_| BAD_ZIP)?
                .into_iter()
                .filter(|s| !s.starts_with("__MACOSX/"))
                .filter_map(|s| part(Path::new(s.as_ref())).map(|info| (s.into_owned(), info)))
                .collect();
            for (name, info) in parts {
                let reader = zip.by_name(&name).map_err(|_| BAD_ZIP)?;
                export.append(info, reader)?;
            }
        } else {
            export.append(part(path).ok_or(NO_FILES)?, open()?)?;
        }
    }
    export.finish()
}

#[tauri::command]
pub async fn read_export(paths: Vec<String>) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || load(&paths))
        .await
        .map_err(|_| INVALID.to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, io::Write};
    use zip::write::SimpleFileOptions;

    const ONE: &str = r#"[{"string_list_data":[{"value":"Pixel","timestamp":1}]}]"#;
    const TWO: &str = r#"{"relationships_followers":[{"string_list_data":[{"href":"https://instagram.com/_u/movie/"}]}]}"#;

    #[test]
    fn zip_only_reads_followers_and_joins_parts() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("export.zip");
        let mut zip = zip::ZipWriter::new(File::create(&path).unwrap());
        for (name, data) in [
            ("followers_2.json", TWO),
            ("following.json", "bad"),
            ("followers_1.json", ONE),
        ] {
            zip.start_file(
                format!("connections/followers_and_following/{name}"),
                SimpleFileOptions::default(),
            )
            .unwrap();
            zip.write_all(data.as_bytes()).unwrap();
        }
        zip.finish().unwrap();
        assert_eq!(
            load(&[path.display().to_string()]).unwrap(),
            ["movie", "pixel"]
        );
    }

    #[test]
    fn loose_files_must_belong_to_one_complete_set() {
        let dir = tempfile::tempdir().unwrap();
        let file = |name: &str| {
            let path = dir.path().join(name);
            fs::write(&path, ONE).unwrap();
            path.display().to_string()
        };
        assert!(load(&[file("followers_2.json")]).is_err());
        assert!(load(&[file("following.json")]).is_err());
        assert!(load(&[file("followers.json"), file("followers_1.json")]).is_err());
        assert_eq!(
            load(&[file("followers_1.json"), file("followers_2.json")]).unwrap(),
            ["pixel"]
        );
        assert!(read_json(r#"[{"string_list_data":[]}]"#).is_err());
        assert!(read_json(r#"{"relationships_following":[]}"#).is_err());
        assert!(read_json("[]").unwrap().is_empty());
    }

    #[test]
    fn reads_profile_links_from_html() {
        let html = r#"<a href="https://www.instagram.com/_u/photo.1">Photo.1</a><a href="https://instagram.com/frame/">frame</a>"#;
        assert_eq!(read_html(html).unwrap(), ["photo.1", "frame"]);
        assert!(read_html("<h1>Instagram</h1>").is_err());
    }
}
