use reqwest::{Client, Url, redirect::Policy};
use scraper::{Html, Selector};
use serde_json::Value;
use std::collections::BTreeSet;
use std::time::Duration;

const UNAVAILABLE: &str =
    "Instagram didn’t return a public profile. Check the username or try another source.";
const MAX_PAGE: usize = 8 * 1024 * 1024;

pub fn username(s: &str) -> Option<String> {
    let name = s.trim().trim_start_matches('@');
    (!name.is_empty()
        && name.len() <= 30
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'.' || c == b'_')
        && !name.starts_with('.')
        && !name.ends_with('.')
        && !name.contains(".."))
    .then(|| name.to_ascii_lowercase())
}

pub fn profile_link(link: &str) -> Option<String> {
    let url = Url::parse(link).ok()?;
    if !matches!(url.host_str()?, "www.instagram.com" | "instagram.com") {
        return None;
    }
    let path = url.path().trim_matches('/');
    username(path.strip_prefix("_u/").unwrap_or(path))
}

// A count, a face pile, or the first page of a list is never a snapshot.
fn complete_list(profile: &Value, handle: &str) -> Option<Vec<String>> {
    if !profile["username"].as_str()?.eq_ignore_ascii_case(handle)
        || profile["is_private"].as_bool()?
    {
        return None;
    }
    let connection = &profile["edge_followed_by"];
    let edges = connection["edges"].as_array()?;
    if connection["count"].as_u64()? != edges.len() as u64
        || connection["page_info"]["has_next_page"].as_bool()?
    {
        return None;
    }
    let names = edges
        .iter()
        .map(|edge| username(edge["node"]["username"].as_str()?))
        .collect::<Option<BTreeSet<_>>>()?;
    (names.len() == edges.len()).then(|| names.into_iter().collect())
}

fn find_profile(value: &Value, handle: &str) -> Option<Vec<String>> {
    match value {
        Value::Object(map) => {
            if map.contains_key("edge_followed_by")
                && let Some(names) = complete_list(value, handle)
            {
                return Some(names);
            }
            map.values().find_map(|v| find_profile(v, handle))
        }
        Value::Array(values) => values.iter().find_map(|v| find_profile(v, handle)),
        _ => None,
    }
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicProfile {
    display_name: String,
    count_label: String,
    followers: Option<Vec<String>>,
}

fn parse_public(html: &str, handle: &str) -> Result<PublicProfile, String> {
    let doc = Html::parse_document(html);
    let meta = |name: &str| {
        doc.select(&Selector::parse(&format!("meta[property='og:{name}']")).unwrap())
            .next()
            .and_then(|tag| tag.value().attr("content"))
            .unwrap_or("")
            .to_string()
    };
    let title = meta("title");
    let mut profile = PublicProfile {
        display_name: title
            .split_once(" (@")
            .map_or("", |(name, _)| name)
            .chars()
            .take(100)
            .collect(),
        count_label: meta("description")
            .split_whitespace()
            .next()
            .unwrap_or("")
            .chars()
            .take_while(|c| c.is_ascii_digit() || ",.KMB".contains(*c))
            .take(20)
            .collect(),
        followers: None,
    };
    let scripts = Selector::parse("script").unwrap();
    for script in doc.select(&scripts) {
        let text = script.text().collect::<String>();
        if !text.contains("edge_followed_by") {
            continue;
        }
        let json = text
            .trim()
            .trim_start_matches("window._sharedData = ")
            .trim_end_matches(';');
        if let Ok(value) = serde_json::from_str::<Value>(json)
            && let Some(names) = find_profile(&value, handle)
        {
            profile.followers = Some(names);
            return Ok(profile);
        }
    }
    if profile_link(
        meta("url")
            .trim_end_matches('/')
            .trim_end_matches("/followers"),
    )
    .as_deref()
        == Some(handle)
        && title.to_ascii_lowercase().contains(&format!("@{handle}"))
    {
        return Ok(profile);
    }
    Err(UNAVAILABLE.into())
}

#[tauri::command]
pub async fn check_public(handle: String) -> Result<PublicProfile, String> {
    let name = username(&handle).ok_or("Enter an Instagram username.")?;
    let network = "Couldn’t reach Instagram. Check your connection or import a local export.";
    let client = Client::builder()
        .user_agent("Stalkxr/1.0")
        .redirect(Policy::none())
        .timeout(Duration::from_secs(14))
        .build()
        .map_err(|_| network)?;
    let mut response = client
        .get(format!("https://www.instagram.com/{name}/followers/"))
        .header("Accept-Language", "en-US")
        .send()
        .await
        .map_err(|_| network)?;
    if !response.status().is_success() {
        return Err(UNAVAILABLE.into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| network)? {
        if body.len() + chunk.len() > MAX_PAGE {
            return Err(UNAVAILABLE.into());
        }
        body.extend_from_slice(&chunk);
    }
    parse_public(std::str::from_utf8(&body).map_err(|_| UNAVAILABLE)?, &name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn public_metadata_does_not_create_an_empty_snapshot() {
        let html = r#"<meta property="og:url" content="https://www.instagram.com/demo/">
            <meta property="og:title" content="Example (&#064;demo) • Instagram">
            <meta property="og:description" content="1,036 Followers, 52 Following">"#;
        let p = parse_public(html, "demo").unwrap();
        assert_eq!(p.display_name, "Example");
        assert_eq!(p.count_label, "1,036");
        assert!(p.followers.is_none());
    }

    #[test]
    #[ignore = "requests the public Instagram profile without a session"]
    fn live_public_profile() {
        let p = tauri::async_runtime::block_on(check_public("instagram".into())).unwrap();
        println!(
            "{} followers label {}, list available: {}",
            p.display_name,
            p.count_label,
            p.followers.is_some()
        );
        assert!(!p.count_label.is_empty());
    }

    #[test]
    fn only_a_full_public_list_for_the_requested_account() {
        let mut user = json!({"username": "Sample", "is_private": false,
            "edge_followed_by": {"count": 1, "page_info": {"has_next_page": false},
                "edges": [{"node":{"username":"First"}}]}});
        let page =
            format!("<script type='application/json'>{{\"data\":[{{\"user\":{user}}}]}}</script>");
        assert_eq!(
            parse_public(&page, "sample").unwrap().followers.unwrap(),
            ["first"]
        );
        assert!(parse_public(&page, "other").is_err());
        assert!(parse_public("<title>Login</title>", "sample").is_err());
        user["is_private"] = json!(true);
        assert!(complete_list(&user, "sample").is_none());
        user["is_private"] = json!(false);
        user["edge_followed_by"]["page_info"]["has_next_page"] = json!(true);
        assert!(complete_list(&user, "sample").is_none());
        user["edge_followed_by"]["page_info"]["has_next_page"] = json!(false);
        user["edge_followed_by"]["count"] = json!(2);
        assert!(complete_list(&user, "sample").is_none());
        user["edge_followed_by"]["edges"] =
            json!([{"node":{"username":"A"}},{"node":{"username":"a"}}]);
        assert!(complete_list(&user, "sample").is_none());
        user["edge_followed_by"] = json!({"count": 0});
        assert!(complete_list(&user, "sample").is_none());
    }
}
