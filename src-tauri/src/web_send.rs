use std::{
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};

use reqwest::Client;
use serde::Deserialize;
use tauri::{Emitter, Manager};

use crate::{file_drop, gdrive, AppState};

const DRIVE_FILES: &str = "https://www.googleapis.com/drive/v3/files";
const MAX_SIZE: u64 = 10_000_000;
static CONFIG_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn receiver_path() -> PathBuf {
    gdrive::get_token_path().with_file_name("web-send-receiver")
}

fn drive_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 150
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiverLink {
    pc_id: String,
    drive_key: String,
}

#[tauri::command]
pub async fn fusen_prepare_web_send() -> Result<ReceiverLink, String> {
    let _guard = CONFIG_LOCK.lock().await;
    let client = Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    let token = gdrive::get_access_token(&client).await?;
    let pc = gdrive::local_pc_id()?;
    let folder = gdrive::ensure_folder(&client, &token).await?;
    if !drive_id(&folder) || uuid::Uuid::parse_str(&pc).is_err() {
        return Err("Invalid Web send receiver".into());
    }
    gdrive::upload_json(
        &client,
        &token,
        &format!("web-send-target-{pc}.json"),
        &serde_json::json!({ "version": 1, "pcId": &pc }),
    )
    .await?;
    std::fs::write(receiver_path(), &folder).map_err(|e| e.to_string())?;
    Ok(ReceiverLink {
        pc_id: pc,
        drive_key: crate::iphone_source_hash(&folder),
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Pending {
    version: u32,
    pc_id: String,
    original_name: String,
    memo: String,
    size: u64,
}

#[derive(Deserialize)]
struct Entry {
    id: String,
    name: String,
    description: Option<String>,
    size: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    files: Vec<Entry>,
    next_page_token: Option<String>,
}

impl Entry {
    fn pending(&self, pc: &str) -> Option<Pending> {
        if !drive_id(&self.id) || self.name != format!("web-send-{pc}-{}", self.id) {
            return None;
        }
        let description = self.description.as_deref()?;
        if description.len() > 10_000 {
            return None;
        }
        let note: Pending = serde_json::from_str(description).ok()?;
        let size = self.size.as_deref()?.parse::<u64>().ok()?;
        (note.version == 1
            && note.pc_id == pc
            && (1..=MAX_SIZE).contains(&note.size)
            && note.size == size
            && note.memo.encode_utf16().count() <= 1000
            && (1..=120).contains(&note.original_name.chars().count()))
        .then_some(note)
    }
}

fn save_attachment(
    vault: &Path,
    id: &str,
    original_name: &str,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    let root = vault.canonicalize().map_err(|e| e.to_string())?;
    let mut dir = root.clone();
    for component in ["assets", "files", "web-send", id] {
        dir.push(component);
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        if !dir
            .canonicalize()
            .map_err(|e| e.to_string())?
            .starts_with(&root)
        {
            return Err("Web send attachment outside Vault".into());
        }
    }
    let path = dir.join(file_drop::safe_name(original_name));
    match std::fs::read(&path) {
        Ok(existing) if existing == bytes => return Ok(path),
        Ok(_) => return Err("Existing Web send attachment differs".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.to_string()),
    }
    let temporary = dir.join(format!(".partial-{}", uuid::Uuid::new_v4()));
    let result = (|| -> std::io::Result<()> {
        let mut output = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)?;
        output.write_all(bytes)?;
        output.sync_all()?;
        drop(output);
        // Reserve the final filename without replacing a file another process might have placed there.
        std::fs::hard_link(&temporary, &path)
    })();
    let _ = std::fs::remove_file(temporary);
    result.map_err(|e| e.to_string())?;
    Ok(path)
}

async fn receive_one(
    client: &Client,
    token: &str,
    app: &tauri::AppHandle,
    vault: &str,
    entry: &Entry,
    note: Pending,
) -> Result<(), String> {
    let source_id = format!("web-send:{}", entry.id);
    let url = format!("{DRIVE_FILES}/{}", entry.id);
    let receipt_dir = Path::new(vault).join(".iphone-receipts");
    let receipt = receipt_dir.join(crate::iphone_source_hash(&source_id));
    if !crate::fusen_has_iphone_note(vault.to_owned(), source_id.clone()) {
        let mut response = client
            .get(&url)
            .query(&[("alt", "media")])
            .bearer_auth(token)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|e| e.to_string())?;
        let mut buffer = Vec::with_capacity(note.size as usize);
        while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
            if buffer.len() + chunk.len() > note.size as usize {
                return Err("Web send attachment size exceeds metadata".into());
            }
            buffer.extend_from_slice(&chunk);
        }
        if buffer.len() != note.size as usize {
            return Err("Web send attachment size mismatch".into());
        }
        let path = save_attachment(Path::new(vault), &entry.id, &note.original_name, &buffer)?;
        let display: String = note
            .original_name
            .chars()
            .map(|c| if c.is_control() { ' ' } else { c })
            .collect();
        let attachment = format!("📎 {display}\n保存先:\n{}", path.display());
        let body = if note.memo.trim().is_empty() {
            attachment
        } else {
            format!("{}\n\n{attachment}", note.memo)
        };
        let result = crate::fusen_create_iphone_note(
            app.state::<Mutex<AppState>>(),
            vault.to_owned(),
            display,
            body,
            source_id,
            None,
            None,
            None,
        )?;
        if result.created {
            if let Err(error) = app.emit(
                "fusen:open_note",
                serde_json::json!({ "path": result.note.meta.path, "receivedFile": true }),
            ) {
                crate::logger::log_warn(&format!("[web send] open received note failed: {error}"));
            }
            let _ = app.emit("fusen:notes_updated", ());
        }
    }
    let root = Path::new(vault).canonicalize().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&receipt_dir).map_err(|e| e.to_string())?;
    if !receipt_dir
        .canonicalize()
        .map_err(|e| e.to_string())?
        .starts_with(root)
    {
        return Err("Web send receipt outside Vault".into());
    }
    std::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(receipt)
        .and_then(|file| file.sync_all())
        .map_err(|e| e.to_string())?;
    // Trashing keeps the Drive ID visible for a browser retry after a lost success response.
    client
        .patch(&url)
        .bearer_auth(token)
        .json(&serde_json::json!({ "trashed": true }))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn poll(app: &tauri::AppHandle) -> Result<(), String> {
    let Ok(folder) = std::fs::read_to_string(receiver_path()) else {
        return Ok(());
    };
    if !drive_id(&folder) {
        return Err("Invalid Web send folder".into());
    }
    let state = app.state::<Mutex<AppState>>();
    let vault = {
        let guard = state.lock().unwrap_or_else(|e| e.into_inner());
        guard.base_path.clone().or(guard.folder_path.clone())
    };
    let Some(vault) = vault else {
        return Ok(());
    };
    let pc = gdrive::local_pc_id()?;
    if uuid::Uuid::parse_str(&pc).is_err() {
        return Err("Invalid local PC ID".into());
    }
    let client = Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    let token = gdrive::get_access_token(&client).await?;
    let query = format!("'{folder}' in parents and name contains 'web-send-{pc}-' and trashed=false and 'me' in owners");
    let mut next = String::new();
    loop {
        let page: Page = client
            .get(DRIVE_FILES)
            .bearer_auth(&token)
            .query(&[
                ("q", query.as_str()),
                ("fields", "nextPageToken,files(id,name,description,size)"),
                ("pageSize", "100"),
                ("pageToken", next.as_str()),
            ])
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        for entry in &page.files {
            if let Some(note) = entry.pending(&pc) {
                if let Err(e) = receive_one(&client, &token, app, &vault, entry, note).await {
                    crate::logger::log_warn(&format!("[web send] receive failed: {e}"));
                }
            }
        }
        let Some(page_token) = page.next_page_token else {
            break;
        };
        if page_token == next {
            break;
        }
        next = page_token;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_destination_size_and_exact_resource_name() {
        let mut entry = Entry {
            id: "drive-id".into(),
            name: "web-send-pc-drive-id".into(),
            size: Some("3".into()),
            description: Some(
                serde_json::json!({
                    "version": 1, "pcId": "pc", "originalName": "資料.pdf", "memo": "", "size": 3,
                })
                .to_string(),
            ),
        };
        assert!(entry.pending("pc").is_some());
        assert!(entry.pending("other").is_none());
        entry.size = Some("4".into());
        assert!(entry.pending("pc").is_none());
    }

    #[test]
    fn attachment_retry_preserves_bytes_and_does_not_overwrite() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&root).unwrap();
        let saved = save_attachment(&root, "drive-id", "資料.pdf", b"pdf").unwrap();
        assert_eq!(
            saved,
            save_attachment(&root, "drive-id", "資料.pdf", b"pdf").unwrap()
        );
        assert!(save_attachment(&root, "drive-id", "資料.pdf", b"bad").is_err());
        assert_eq!(std::fs::read(saved).unwrap(), b"pdf");
        std::fs::remove_dir_all(root).unwrap();
    }
}
