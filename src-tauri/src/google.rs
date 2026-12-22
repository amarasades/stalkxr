use crate::{drive, instagram::username};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use reqwest::{Url, blocking::Client};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs,
    io::Read,
    time::{Duration, Instant},
};
use uuid::Uuid;

const AUTH: &str =
    "Connect Google Drive again. Check your Desktop OAuth client and Drive permission.";
const IO: &str = "Couldn’t access your Google connection. Check storage and app permissions.";
const API: &str = "Google Drive request failed. Check your connection, Drive API and read access.";
const FILES: &str = "https://www.googleapis.com/drive/v3/files";
const SCOPE: &str = "https://www.googleapis.com/auth/drive.readonly";
const FOLDER: &str = "application/vnd.google-apps.folder";
pub const SOURCE: &str = "google://exports";

#[cfg(windows)]
mod credentials {
    use super::{AUTH, IO, fs};
    use crate::daily;
    use std::io::Write;

    fn protect(mut bytes: Vec<u8>, save: bool) -> Result<Vec<u8>, String> {
        use std::ptr::{null, null_mut};
        use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
        let input = CRYPT_INTEGER_BLOB {
            cbData: bytes.len().try_into().map_err(|_| IO)?,
            pbData: bytes.as_mut_ptr(),
        };
        let mut output = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: null_mut(),
        };
        // DPAPI allocates the result with LocalAlloc. Only this Windows user can unseal it.
        unsafe {
            let ok = if save {
                CryptProtectData(
                    &input,
                    null(),
                    null(),
                    null(),
                    null(),
                    CRYPTPROTECT_UI_FORBIDDEN,
                    &mut output,
                )
            } else {
                CryptUnprotectData(
                    &input,
                    null_mut(),
                    null(),
                    null(),
                    null(),
                    CRYPTPROTECT_UI_FORBIDDEN,
                    &mut output,
                )
            };
            if ok == 0 {
                return Err(IO.into());
            }
            let result = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
            LocalFree(output.pbData.cast());
            Ok(result)
        }
    }
    fn saved() -> Result<std::path::PathBuf, String> {
        Ok(daily::root()?.join("drive.dpapi"))
    }
    pub fn connected() -> bool {
        saved().is_ok_and(|p| p.is_file())
    }
    pub fn forget() -> Result<(), String> {
        fs::remove_file(saved()?).map_err(|_| IO.into())
    }
    pub fn load() -> Result<Vec<u8>, String> {
        protect(fs::read(saved()?).map_err(|_| AUTH)?, false)
    }
    pub fn store(bytes: Vec<u8>) -> Result<(), String> {
        let root = daily::root()?;
        fs::create_dir_all(&root).map_err(|_| IO)?;
        let mut f = tempfile::NamedTempFile::new_in(root).map_err(|_| IO)?;
        f.write_all(&protect(bytes, true)?).map_err(|_| IO)?;
        f.persist(saved()?).map_err(|_| IO)?;
        Ok(())
    }
    #[test]
    fn credentials_round_trip() {
        let bytes = b"test-only".to_vec();
        let hidden = protect(bytes.clone(), true).unwrap();
        assert_ne!(bytes, hidden);
        assert_eq!(protect(hidden, false).unwrap(), bytes);
    }
}

#[cfg(target_os = "macos")]
mod credentials {
    use security_framework::{
        item::{ItemClass, ItemSearchOptions},
        passwords,
    };

    const SERVICE: &str = "com.amarasades.stalkxr";
    const ACCOUNT: &str = "Google Drive";
    const KEYCHAIN: &str =
        "Unlock your login keychain and allow Stalkxr to access its Google Drive connection.";

    // The UI polls this on focus and after commands. Only read the secret for a Drive request.
    fn exists(account: &str) -> bool {
        ItemSearchOptions::new()
            .class(ItemClass::generic_password())
            .service(SERVICE)
            .account(account)
            .load_attributes(true)
            .search()
            .is_ok_and(|items| !items.is_empty())
    }

    pub fn connected() -> bool {
        exists(ACCOUNT)
    }
    pub fn forget() -> Result<(), String> {
        passwords::delete_generic_password(SERVICE, ACCOUNT).map_err(|_| KEYCHAIN.into())
    }
    pub fn load() -> Result<Vec<u8>, String> {
        passwords::get_generic_password(SERVICE, ACCOUNT).map_err(|_| KEYCHAIN.into())
    }
    pub fn store(bytes: Vec<u8>) -> Result<(), String> {
        passwords::set_generic_password(SERVICE, ACCOUNT, &bytes).map_err(|_| KEYCHAIN.into())
    }

    #[test]
    #[ignore = "requires an unlocked disposable macOS keychain"]
    fn mac_keychain_round_trip() {
        let account = uuid::Uuid::new_v4().to_string();
        assert!(!exists(&account));
        passwords::set_generic_password(SERVICE, &account, b"test-only").unwrap();
        let found = exists(&account);
        let value = passwords::get_generic_password(SERVICE, &account);
        passwords::delete_generic_password(SERVICE, &account).unwrap();
        assert!(found && !exists(&account));
        assert_eq!(value.unwrap(), b"test-only");
    }
}

#[tauri::command]
pub fn google_connected() -> bool {
    credentials::connected()
}
#[tauri::command]
pub fn forget_google() -> Result<(), String> {
    credentials::forget()
}
fn client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| API.into())
}
fn exchange(c: &Client, params: &[(&str, &str)]) -> Result<Value, String> {
    c.post("https://oauth2.googleapis.com/token")
        .form(params)
        .send()
        .and_then(|r| r.error_for_status())
        .and_then(|r| r.json())
        .map_err(|_| AUTH.into())
}
fn field<'a>(v: &'a Value, k: &str) -> Result<&'a str, String> {
    v[k].as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AUTH.into())
}

fn connect(path: Option<String>) -> Result<(), String> {
    let doc: Value = if let Some(path) = path {
        let file = fs::File::open(path).map_err(|_| AUTH)?;
        serde_json::from_reader(file.take(32768)).map_err(|_| AUTH)?
    } else {
        serde_json::from_str(option_env!("STALKXR_DESKTOP_OAUTH").ok_or("This build needs the publisher's Google client. Use a configured build or import a file.")?).map_err(|_|AUTH)?
    };
    let app = &doc["installed"];
    let id = field(app, "client_id")?;
    let secret = field(app, "client_secret")?;
    if !id.ends_with(".apps.googleusercontent.com") {
        return Err(AUTH.into());
    }
    let server = tiny_http::Server::http("127.0.0.1:0").map_err(|_| IO)?;
    let redirect = format!("http://{}/", server.server_addr());
    let state = Uuid::new_v4().to_string();
    let verifier = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let url = Url::parse_with_params(
        "https://accounts.google.com/o/oauth2/v2/auth",
        [
            ("client_id", id),
            ("redirect_uri", &redirect),
            ("response_type", "code"),
            ("scope", SCOPE),
            ("access_type", "offline"),
            ("prompt", "select_account consent"),
            ("state", &state),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
        ],
    )
    .map_err(|_| AUTH)?;
    tauri_plugin_opener::open_url(url.as_str(), None::<&str>).map_err(|_| AUTH)?;
    let end = Instant::now() + Duration::from_secs(180);
    while Instant::now() < end {
        let Some(req) = server
            .recv_timeout(Duration::from_secs(1))
            .map_err(|_| IO)?
        else {
            continue;
        };
        let Ok(url) = Url::parse(&format!("http://localhost{}", req.url())) else {
            continue;
        };
        let get = |key: &str| {
            url.query_pairs()
                .find(|(k, _)| k == key)
                .map(|(_, v)| v.into_owned())
        };
        if req.method() != &tiny_http::Method::Get
            || url.path() != "/"
            || get("state").as_ref() != Some(&state)
        {
            let _ = req.respond(tiny_http::Response::empty(400));
            continue;
        }
        let _ = req.respond(tiny_http::Response::from_string(
            "Return to Stalkxr to check the connection. You can close this tab.",
        ));
        let code = get("code").ok_or(AUTH)?;
        let c = client()?;
        let tokens = exchange(
            &c,
            &[
                ("client_id", id),
                ("client_secret", secret),
                ("code", &code),
                ("code_verifier", &verifier),
                ("redirect_uri", &redirect),
                ("grant_type", "authorization_code"),
            ],
        )?;
        let refresh = field(&tokens, "refresh_token")?;
        if !field(&tokens, "scope")?
            .split_whitespace()
            .any(|s| s == SCOPE)
        {
            return Err(AUTH.into());
        }
        let data = json!({"id":id,"secret":secret,"refresh":refresh}).to_string();
        return credentials::store(data.into_bytes());
    }
    Err("Google sign-in expired. Try again.".into())
}
#[tauri::command]
pub async fn connect_google(path: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || connect(path))
        .await
        .map_err(|_| AUTH)?
}

#[derive(Deserialize)]
struct Entry {
    id: String,
    name: String,
    #[serde(rename = "mimeType")]
    mime: String,
    #[serde(rename = "createdTime")]
    created: String,
    #[serde(rename = "modifiedTime")]
    modified: String,
}
struct Drive {
    c: Client,
    token: String,
}
impl Drive {
    fn list(&self, q: &str) -> Result<Vec<Entry>, String> {
        let mut page = String::new();
        let mut found = vec![];
        for _ in 0..10 {
            let mut r = self.c.get(FILES).bearer_auth(&self.token).query(&[
                ("q", q),
                (
                    "fields",
                    "nextPageToken,incompleteSearch,files(id,name,mimeType,createdTime,modifiedTime)",
                ),
                ("orderBy", "createdTime desc"),
                ("pageSize", "100"),
            ]);
            if !page.is_empty() {
                r = r.query(&[("pageToken", &page)])
            }
            let mut data: Value = r
                .send()
                .and_then(|r| r.error_for_status())
                .and_then(|r| r.json())
                .map_err(|_| API)?;
            if data["incompleteSearch"] == true {
                return Err(API.into());
            }
            found.extend(
                serde_json::from_value::<Vec<Entry>>(data["files"].take()).map_err(|_| API)?,
            );
            let Some(next) = data["nextPageToken"].as_str() else {
                return Ok(found);
            };
            page = next.into();
        }
        Err("Too many Drive results.".into())
    }
    fn children(&self, id: &str) -> Result<Vec<Entry>, String> {
        self.list(&format!(
            "trashed = false and '{}' in parents",
            safe_id(id)?
        ))
    }
}
fn safe_id(id: &str) -> Result<&str, String> {
    if !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        Ok(id)
    } else {
        Err(API.into())
    }
}
fn follower(name: &str) -> bool {
    name == "followers.json"
        || name
            .strip_prefix("followers_")
            .and_then(|v| v.strip_suffix(".json"))
            .is_some_and(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
}

pub fn report(handle: &str, baseline: &BTreeSet<String>) -> Result<drive::Report, String> {
    let handle = username(handle).ok_or(API)?;
    let v: Value = serde_json::from_slice(&credentials::load()?).map_err(|_| AUTH)?;
    let c = client()?;
    let token = exchange(
        &c,
        &[
            ("client_id", field(&v, "id")?),
            ("client_secret", field(&v, "secret")?),
            ("refresh_token", field(&v, "refresh")?),
            ("grant_type", "refresh_token"),
        ],
    )?;
    let d = Drive {
        c,
        token: field(&token, "access_token")?.into(),
    };
    let prefix = format!("instagram-{handle}-");
    let roots = d.list(&format!(
        "trashed = false and 'me' in owners and name contains '{prefix}' and mimeType = '{FOLDER}'"
    ))?;
    #[cfg(test)]
    for r in &roots {
        println!(
            "Export folder created {} modified {}",
            r.created, r.modified
        );
    }
    for root in roots
        .into_iter()
        .filter(|e| e.name.to_ascii_lowercase().starts_with(&prefix))
        .take(8)
    {
        let mut id = root.id;
        let mut complete = true;
        for sub in ["connections", "followers_and_following"] {
            let Some(folder) = d
                .children(&id)?
                .into_iter()
                .find(|e| e.mime == FOLDER && e.name == sub)
            else {
                complete = false;
                break;
            };
            id = folder.id;
        }
        if !complete {
            continue;
        }
        let parts: Vec<_> = d
            .children(&id)?
            .into_iter()
            .filter(|e| follower(&e.name))
            .collect();
        if parts.is_empty() {
            continue;
        }
        let modified = parts.iter().map(|p| p.modified.clone()).max();
        let tmp = tempfile::tempdir().map_err(|_| IO)?;
        let mut budget = 64 * 1024 * 1024u64;
        for part in parts {
            let mut r =
                d.c.get(format!("{FILES}/{}", safe_id(&part.id)?))
                    .query(&[("alt", "media")])
                    .bearer_auth(&d.token)
                    .send()
                    .and_then(|r| r.error_for_status())
                    .map_err(|_| API)?
                    .take(budget + 1);
            let mut out = fs::File::create_new(tmp.path().join(part.name)).map_err(|_| IO)?;
            let n = std::io::copy(&mut r, &mut out).map_err(|_| API)?;
            budget = budget.checked_sub(n).ok_or("Export exceeds 64 MB.")?;
        }
        let mut result = drive::report(tmp.path().to_str().ok_or(IO)?, baseline)?;
        #[cfg(test)]
        println!(
            "Follower delivery created {} last file change {:?}",
            root.created, modified
        );
        result.modified = modified;
        result.created = Some(root.created);
        result.delivery = Some(root.name);
        return Ok(result);
    }
    Err(format!(
        "No matching Instagram JSON delivery for @{handle} in this Drive yet."
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore = "requires a connected Drive and the matching local export"]
    fn live_drive_matches_export() {
        let handle = std::env::var("STALKXR_TEST_HANDLE").unwrap();
        let path = std::env::var("STALKXR_TEST_EXPORT").unwrap();
        let expected: BTreeSet<_> = crate::export::load(&[path]).unwrap().into_iter().collect();
        assert!(!expected.is_empty());
        let result = report(&handle, &expected).unwrap();
        let actual: BTreeSet<_> = result.names.into_iter().collect();
        println!(
            "Expected {} retrieved {} missing {} unexpected {}",
            expected.len(),
            actual.len(),
            expected.difference(&actual).count(),
            actual.difference(&expected).count()
        );
        assert!(actual == expected);
    }
    #[test]
    fn only_follower_json() {
        assert!(follower("followers_1.json") && follower("followers.json"));
        for bad in [
            "following.json",
            "followers_../1.json",
            "followers_1.html",
            "close_friends.json",
            "followers_.json",
        ] {
            assert!(!follower(bad))
        }
        assert!(safe_id("abc-123_").is_ok() && safe_id("../").is_err());
    }
}

#[tauri::command]
pub async fn first_google(handle: String) -> Result<drive::Report, String> {
    tauri::async_runtime::spawn_blocking(move || report(&handle, &BTreeSet::new()))
        .await
        .map_err(|_| API)?
}
#[tauri::command]
pub fn google_configured() -> bool {
    option_env!("STALKXR_DESKTOP_OAUTH").is_some()
}
