//! Membership identity and best-effort weekly feature counters.
//! Recording a feature never performs disk or network I/O.
use std::{collections::{BTreeMap, BTreeSet}, path::PathBuf, sync::Mutex, time::Instant};
use chrono::{Datelike, Duration, Utc};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, State};
use crate::state::AppState;

const FEATURES: &[&str] = &["note_created", "note_edited", "tag_add", "alarm_set", "iphone_send", "iphone_receive", "search_open", "note_duplicate", "note_archive", "launcher_store", "outline_toggle", "image_attach", "web_sync", "note_read", "web_guide_open"];
const LOCAL_ONLY_FEATURES: &[&str] = &[
    "note_pin", "window_fold", "notes_import", "manual_backup",
    "note_opacity", "markdown_save", "filename_follow", "monthly_backup", "settings_open",
    "pool_window", "hotkey_ctrl_n", "double_modifier_trigger", "tray_new_note", "new_note_button",
    "autostart_enable", "screen_capture", "clipboard_image_paste", "drop_image_paste",
    "auto_save", "explicit_save", "auto_filename", "initial_vault_setup",
    "bold_highlight", "floating_format_bar", "editor_hotkey",
    "image_annotate", "image_crop", "image_resize",
    "heading_format", "checklist_format", "table_format", "mermaid_diagram", "insert_datetime",
    "note_color", "note_font_size", "startup_restore", "multi_monitor_rescue",
    "kanban_arrange", "tag_filter", "toggle_all_notes", "quick_launcher_open",
    "atomic_save", "backup_restore", "note_trash", "trash_cleanup_90d",
    "vault_change", "privacy_view", "sound_effect", "language_switch",
    "desktop_shortcut", "diagnostics_open", "note_crystallize",
    "member_number_view", "usage_analytics_view", "feedback_hotline",
    "developer_board", "support_developer", "update_check",
];

fn valid_batch_feature(name: &str, local_only: bool) -> bool {
    FEATURES.contains(&name) || (local_only && LOCAL_ONLY_FEATURES.contains(&name))
}

#[cfg(test)]
#[test]
fn expanded_usage_is_local_only() {
    assert!(valid_batch_feature("note_pin", true));
    assert!(!valid_batch_feature("note_pin", false));
    assert!(!valid_batch_feature("private_note", true));
    assert!(valid_batch_feature("note_edited", false));
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FeatureCount { count: u64, active_days: BTreeSet<String>, last_used_day: String, #[serde(default)] first_used_at: Option<String>, #[serde(default)] last_used_at: Option<String> }

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DailyUsage { observed_at: Option<String>, #[serde(default)] observed_through: Option<String>, #[serde(default)] supported_features: Vec<String>, features: BTreeMap<String, FeatureCount> }

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyUsage { week: String, schema: u8, app_version: String, features: BTreeMap<String, FeatureCount>, #[serde(default)] days: BTreeMap<String, DailyUsage>, #[serde(default)] measurement_started_at: Option<String>, #[serde(default)] supported_features: Vec<String> }

#[derive(Clone, Serialize, Deserialize, Default)]
pub struct MemberLocal {
    member_id: String, secret: String, general_number: Option<u64>,
    #[serde(default)] analytics_subject: Option<String>,
    #[serde(default, rename="consent", skip_serializing)] legacy_consent: Option<bool>,
    #[serde(default, rename="consent_linked", skip_serializing)] legacy_consent_linked: bool,
    #[serde(default)] local_months: BTreeMap<String, BTreeMap<String, u64>>,
    #[serde(default)] local_counts: BTreeMap<String, u64>,
    #[serde(default)] local_batch_ids: Vec<String>,
    #[serde(default)] local_reporter_id: Option<String>,
    #[serde(default)] weeks: BTreeMap<String, WeeklyUsage>,
    #[serde(default)] first_use_at: Option<String>,
    #[serde(default)] measurement_started_at: Option<String>,
    #[serde(default)] reporter_id: Option<String>,
    #[serde(default)] recorded_batch_ids: Vec<String>,
    #[serde(default)] read_announcement_ids: BTreeSet<String>,
    #[serde(default)] announcements: Vec<AnnouncementPayload>,
    #[serde(default)] announcement_reads_enabled: bool,
    #[serde(default)] announcement_reads: BTreeMap<String, AnnouncementRead>,
    #[serde(default)] last_heartbeat_date: Option<String>,
    #[serde(default)] last_heartbeat_at: Option<String>,
    #[serde(default)] last_heartbeat_version: Option<String>,
    #[serde(default)] last_announcement_check_at: Option<String>,
    #[serde(default)] announcement_interval_minutes: Option<u32>,
    #[serde(default)] last_announcement_attempt_at: Option<String>,
    #[serde(default)] last_announcement_error: bool,
    #[serde(skip)] announcement_checking: bool,
    #[serde(default)] open_seconds: u64,
    #[serde(default)] last_usage_sync_consent: Option<bool>,
    #[serde(default)] last_usage_sync_week: Option<String>,
    #[serde(default)] last_usage_sync_features: Vec<String>,
    #[serde(default)] last_usage_sync_at: Option<String>,
    /// Local UI scheduling only; never included in usage history.
    #[serde(default)] first_note_saved_at: Option<String>,
    #[serde(default)] consent_prompt_state: Option<String>,
    #[serde(default)] consent_prompt_postponed_at: Option<String>,
    #[serde(default)] last_usage_sync_status: Option<String>,
    #[serde(default)] partner_stars: u64,
    #[serde(skip)] syncing: bool,
    #[serde(skip)] usage_syncing: bool,
    #[serde(skip)] open_time_tick: Option<Instant>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MemberView { general_number: Option<u64>, analytics_subject: Option<String>, environment: String, partner_stars: u64, consent_prompt_eligible: bool, consent_prompt_state: String }
impl MemberLocal {
    fn view(&self) -> MemberView { MemberView { general_number:self.general_number, analytics_subject:self.analytics_subject.clone(), environment:environment().into(), partner_stars:self.partner_stars, consent_prompt_eligible:consent_prompt_eligible(self, Utc::now()), consent_prompt_state:self.consent_prompt_state.clone().unwrap_or_else(||"not_presented".into()) } }
}
fn consent_prompt_eligible(member:&MemberLocal, now:chrono::DateTime<Utc>)->bool {
    let saved_before_today=member.first_note_saved_at.as_deref().and_then(|date|chrono::DateTime::parse_from_rfc3339(date).ok()).map(|date|now.signed_duration_since(date.with_timezone(&Utc))>=Duration::hours(24)).unwrap_or(false);
    saved_before_today && member.consent_prompt_postponed_at.as_deref().map(|date|chrono::DateTime::parse_from_rfc3339(date).map(|date|now.signed_duration_since(date.with_timezone(&Utc))>=Duration::days(7)).unwrap_or(false)).unwrap_or(true)
}
fn consent_status(member:&MemberLocal,consent:Option<bool>)->&str {
    match consent {Some(true)=>"granted",Some(false)=>"denied",None=>member.consent_prompt_state.as_deref().unwrap_or("not_presented")}
}
/// A single local milestone for scheduling the request; no note content or usage counts.
pub fn should_remember_note_save(allow_rename:bool,is_welcome:bool,body:&str,old_body:&str)->bool {
    allow_rename && !is_welcome && !body.trim().is_empty() && body!=old_body
}
pub fn remember_first_note_save(state:&mut AppState)->Result<(),String>{
    let member=ensure(state)?;
    if member.first_note_saved_at.is_none(){
        member.first_note_saved_at=Some(Utc::now().to_rfc3339());
        if let Err(error)=persist(member){member.first_note_saved_at=None;return Err(error);}
    }
    Ok(())
}

#[tauri::command]
pub fn member_consent_prompt_event(app:tauri::AppHandle,state:State<'_,Mutex<AppState>>,event:String)->Result<(),String>{
    if event!="presented"&&event!="postponed" {return Err("Invalid consent prompt event".into());}
    let mut g=state.lock().map_err(|_|"State unavailable")?;
    let member=ensure(&mut g)?;
    let before=member.clone();
    member.consent_prompt_state=Some(if event=="postponed"{"postponed"}else{"unanswered"}.into());
    if event=="postponed"{member.consent_prompt_postponed_at=Some(Utc::now().to_rfc3339());}
    if let Err(error)=persist(member){*member=before;return Err(error);}
    let _=app.emit("member_updated",member.view());
    Ok(())
}
fn week_key(now: chrono::DateTime<Utc>) -> String { let iso=now.iso_week(); format!("{}-W{:02}",iso.year(),iso.week()) }

fn environment() -> &'static str {
    #[cfg(windows)]
    if let Ok(name) = windows::ApplicationModel::Package::Current().and_then(|p| p.Id()).and_then(|id| id.Name()) {
        return match name.to_string().as_str() { "ONFStudios.FUSEN"=>"production", "ONFStudios.FUSEN.Dev"=>"development", _=>"disabled" };
    }
    option_env!("FUSEN_MEMBER_ENV").unwrap_or(if cfg!(debug_assertions) { "development" } else { "disabled" })
}

/// Feedback remains available in an unpackaged release, while unknown packages fail closed.
#[tauri::command]
pub fn feedback_environment() -> &'static str {
    let member_environment = environment();
    #[cfg(windows)]
    let unpackaged = windows::ApplicationModel::Package::Current()
        .err().is_some_and(|error| error.code().0 as u32 == 0x80073D54);
    #[cfg(not(windows))]
    let unpackaged = false;
    select_feedback_environment(member_environment, unpackaged && !cfg!(debug_assertions))
}
fn select_feedback_environment(member_environment: &str, unpackaged_release: bool) -> &'static str {
    match member_environment {
        "production" => "production",
        "development" => "development",
        "disabled" if unpackaged_release => "production",
        _ => "disabled",
    }
}
fn endpoint() -> Result<String,String> {
    let url=match environment() {
        "development"=>option_env!("FUSEN_MEMBER_DEV_API_URL").unwrap_or("https://ore-no-fusen-git-develop-uch54s-projects.vercel.app/api/members"),
        "production"=>option_env!("FUSEN_MEMBER_API_URL").unwrap_or("https://ore-no-fusen.vercel.app/api/members"),
        "test"=>option_env!("FUSEN_MEMBER_API_URL").ok_or("Member test service is not configured")?,
        _=>return Err("Member service is disabled".into()),
    };
    let parsed=url::Url::parse(url).map_err(|_|"Invalid member service URL")?;
    if parsed.scheme()!="https" || parsed.host_str().is_none() { return Err("Invalid member service URL".into()); }
    Ok(url.trim_end_matches('/').into())
}
fn identity_path() -> Result<PathBuf,String> {
    let base=std::env::var_os("LOCALAPPDATA").ok_or("Local application data unavailable")?;
    Ok(PathBuf::from(base).join("OreNoFusen").join("membership").join(environment()).join("identity.bin"))
}
fn persist(value:&MemberLocal)->Result<(),String>{
    let path=identity_path()?;
    std::fs::create_dir_all(path.parent().ok_or("Invalid member path")?).map_err(|_|"Cannot create member storage")?;
    let protected=protect(&serde_json::to_vec(value).map_err(|_|"Cannot encode member identity")?)?;
    let temp=path.with_extension("tmp"); use std::io::Write;
    let mut file=std::fs::File::create(&temp).map_err(|_|"Cannot save member identity")?;
    file.write_all(&protected).and_then(|_|file.sync_all()).map_err(|_|"Cannot save member identity")?; drop(file);
    replace_file(&temp,&path)
}
#[cfg(windows)]
fn replace_file(from:&std::path::Path,to:&std::path::Path)->Result<(),String>{
    use std::os::windows::ffi::OsStrExt;
    use windows::{core::PCWSTR,Win32::Storage::FileSystem::{MoveFileExW,MOVEFILE_REPLACE_EXISTING,MOVEFILE_WRITE_THROUGH}};
    let source:Vec<u16>=from.as_os_str().encode_wide().chain(Some(0)).collect();
    let target:Vec<u16>=to.as_os_str().encode_wide().chain(Some(0)).collect();
    unsafe{MoveFileExW(PCWSTR(source.as_ptr()),PCWSTR(target.as_ptr()),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH)}.map_err(|_|"Cannot replace member identity".into())
}
#[cfg(not(windows))]
fn replace_file(from:&std::path::Path,to:&std::path::Path)->Result<(),String>{std::fs::rename(from,to).map_err(|_|"Cannot replace member identity".into())}
fn load_member(state:&mut AppState)->Result<(),String>{
    if state.member.is_none(){
        let path=identity_path()?;
        let value=match std::fs::read(&path){
            Ok(bytes)=>serde_json::from_slice(&unprotect(&bytes)?).map_err(|_|"Member identity damaged; do not reissue")?,
            Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{
                use rand_core::{OsRng,RngCore}; use base64::Engine;
                let mut secret=[0u8;32]; OsRng.fill_bytes(&mut secret);
                let value=MemberLocal{member_id:uuid::Uuid::new_v4().to_string(),secret:base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(secret),..Default::default()}; persist(&value)?; value
            },
            Err(_)=>return Err("Cannot read member identity".into()),
        }; state.member=Some(value);
    }
    Ok(())
}
fn ensure(state:&mut AppState)->Result<&mut MemberLocal,String>{
    load_member(state)?;
    let mut settings = crate::storage::load_settings()?;
    let member = state.member.as_mut().ok_or("Member identity unavailable")?;
    if !member.legacy_consent_linked && preserve_legacy_refusal(member.legacy_consent, settings.analytics_consent.as_deref()) {
        settings.analytics_consent = Some("denied".into());
        crate::storage::save_settings(&settings)?;
    }
    let next = choice(settings.analytics_consent.as_deref());
    if state.usage_consent != next { member.open_time_tick = None; }
    state.usage_consent = next;
    if next == Some(true) && member.measurement_started_at.is_none() { member.measurement_started_at = Some(Utc::now().to_rfc3339()); }
    let migrated = member.legacy_consent.take().is_some() || member.legacy_consent_linked;
    member.legacy_consent_linked = false;
    let cleared = state.usage_consent != Some(true) && clear_usage(member);
    if migrated || cleared { persist(member)?; }
    Ok(member)
}

fn choice(value: Option<&str>) -> Option<bool> {
    match value { Some("granted") => Some(true), Some("denied") => Some(false), _ => None }
}

fn clear_usage(member: &mut MemberLocal) -> bool {
    let changed = !member.weeks.is_empty() || member.open_seconds != 0 || member.first_use_at.is_some() || member.measurement_started_at.is_some() || !member.recorded_batch_ids.is_empty();
    member.weeks.clear(); member.recorded_batch_ids.clear(); member.open_seconds = 0; member.open_time_tick = None; member.first_use_at=None; member.measurement_started_at=None;
    changed
}

fn preserve_legacy_refusal(legacy: Option<bool>, analytics: Option<&str>) -> bool {
    legacy == Some(false) && analytics == Some("granted")
}

pub fn apply_usage_setting(state: &mut AppState, value: Option<&str>) -> Result<(), String> {
    load_member(state)?;
    let changed = state.usage_consent != choice(value);
    state.usage_consent = choice(value);
    let member = state.member.as_mut().ok_or("Member identity unavailable")?;
    if changed { member.open_time_tick = None; }
    let migrated = member.legacy_consent.take().is_some() || member.legacy_consent_linked;
    member.legacy_consent_linked = false;
    let cleared = state.usage_consent != Some(true) && clear_usage(member);
    if migrated || cleared { persist(member)?; }
    Ok(())
}

fn usage_enabled(state: &mut AppState) -> Result<bool,String> {
    ensure(state)?;
    Ok(state.usage_consent == Some(true))
}
fn usage_choice(state:&mut AppState)->Result<Option<bool>,String>{ensure(state)?;Ok(state.usage_consent)}

#[tauri::command]
pub fn member_get(state:State<'_,Mutex<AppState>>)->Result<MemberView,String>{let mut g=state.lock().map_err(|_|"State unavailable")?;Ok(ensure(&mut g)?.view())}

/// Adds and durably saves one UI-side batch. Replayed batch IDs are ignored.
#[tauri::command]
pub fn member_record_batch(state:State<'_,Mutex<AppState>>,batch_id:String,counts:BTreeMap<String,u64>,local_only:Option<bool>,weekly_only:Option<bool>)->Result<(),String>{
    if counts.is_empty(){return Ok(());}
    if batch_id.len()!=36 || uuid::Uuid::parse_str(&batch_id).is_err()
        || counts.iter().any(|(name, count)| !valid_batch_feature(name, local_only == Some(true) && weekly_only != Some(true)) || *count==0 || *count>1_000_000)
    {
        return Err("Invalid feature batch".into());
    }
    let mut g=state.lock().map_err(|_|"State unavailable")?;
    ensure(&mut g)?;
    let before = g.member.as_ref().ok_or("Member identity unavailable")?.clone();
    if !record_local_batch(&mut g, batch_id, counts, local_only == Some(true), weekly_only == Some(true), Utc::now()) { return Ok(()); }
    if let Err(error)=persist(g.member.as_ref().ok_or("Member identity unavailable")?) { g.member=Some(before); return Err(error); }
    Ok(())
}

fn record_local_batch(state: &mut AppState, batch_id: String, counts: BTreeMap<String, u64>, local_only: bool, weekly_only: bool, now: chrono::DateTime<Utc>) -> bool {
    let Some(member) = state.member.as_mut() else { return false; };
    if member.local_batch_ids.contains(&batch_id) { return false; }
    if !weekly_only { add_local_counts(member, &counts, now); }
    member.local_batch_ids.push(batch_id.clone());
    if member.local_batch_ids.len() > 512 { member.local_batch_ids.remove(0); }
    if !local_only { record_batch(state, batch_id, counts, now); }
    true
}
fn add_local_counts(member: &mut MemberLocal, counts: &BTreeMap<String, u64>, now: chrono::DateTime<Utc>) {
    let month = now.with_timezone(&chrono::Local).format("%Y-%m").to_string();
    let monthly_counts = member.local_months.entry(month).or_default();
    for (name, count) in counts {
        let total = monthly_counts.entry(name.clone()).or_default();
        *total = total.saturating_add(*count).min(1_000_000_000);
    }
}

/// Records a local-only feature at most once per calendar month to avoid repeated disk writes.
fn record_local_presence_if_missing(state: &mut AppState, feature: &str, now: chrono::DateTime<Utc>) -> bool {
    if !LOCAL_ONLY_FEATURES.contains(&feature) {
        return false;
    }
    let Some(member) = state.member.as_mut() else {
        return false;
    };
    let month = now.with_timezone(&chrono::Local).format("%Y-%m").to_string();
    if member.local_months.get(&month).and_then(|m| m.get(feature)).copied().unwrap_or(0) > 0 {
        return false;
    }
    member.local_months.entry(month).or_default().insert(feature.to_string(), 1);
    true
}

pub(crate) fn record_local_presence<R: tauri::Runtime>(app: &tauri::AppHandle<R>, feature: &str) {
    let Some(state) = app.try_state::<Mutex<AppState>>() else {
        return;
    };
    let Ok(mut g) = state.lock() else {
        return;
    };
    if ensure(&mut g).is_err() {
        return;
    }
    let before = match g.member.as_ref() {
        Some(m) => m.clone(),
        None => return,
    };
    if !record_local_presence_if_missing(&mut g, feature, Utc::now()) {
        return;
    }
    if let Some(member) = g.member.as_ref() {
        if persist(member).is_err() {
            g.member = Some(before);
        }
    }
}

pub(crate) fn record_local_presence_async<R: tauri::Runtime>(app: tauri::AppHandle<R>, feature: &'static str) {
    std::thread::spawn(move || {
        record_local_presence(&app, feature);
    });
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalUsageReport {
    months: BTreeMap<String, BTreeMap<String, u64>>,
    legacy: BTreeMap<String, u64>,
}

#[tauri::command]
pub fn member_local_usage(state: State<'_, Mutex<AppState>>) -> Result<LocalUsageReport, String> {
    let mut g = state.lock().map_err(|_| "State unavailable")?;
    let member = ensure(&mut g)?;
    Ok(LocalUsageReport { months: member.local_months.clone(), legacy: member.local_counts.clone() })
}

fn contains_snapshot(stored: &BTreeMap<String, u64>, counts: &BTreeMap<String, u64>) -> bool {
    !counts.is_empty() && counts.iter().all(|(name, count)| *count > 0 && stored.get(name).is_some_and(|total| count <= total))
}

#[tauri::command]
pub async fn member_share_local_usage(
    state: State<'_, Mutex<AppState>>, months: BTreeMap<String, BTreeMap<String, u64>>,
    legacy: BTreeMap<String, u64>,
) -> Result<(), String> {
    let snapshot = {
        let mut g = state.lock().map_err(|_| "State unavailable")?;
        let member = ensure(&mut g)?;
        if (months.is_empty() && legacy.is_empty())
            || (!legacy.is_empty() && !contains_snapshot(&member.local_counts, &legacy))
            || months.iter().any(|(month, counts)| !member.local_months.get(month).is_some_and(|stored| contains_snapshot(stored, counts)))
        {
            return Err("Invalid local usage snapshot".into());
        }
        if member.general_number.is_none() { return Err("Member registration is pending".into()); }
        if member.local_reporter_id.is_none() {
            let mut next = member.clone();
            next.local_reporter_id = Some(uuid::Uuid::new_v4().to_string());
            persist(&next)?;
            *member = next;
        }
        member.clone()
    };
    let client = reqwest::Client::builder().timeout(std::time::Duration::from_secs(15)).build().map_err(|_| "Cannot create member client")?;
    let response = post(&client, &endpoint()?, "local-usage", &snapshot,
        serde_json::json!({"reporterId": snapshot.local_reporter_id, "months": months, "counts": legacy})).await?;
    if response["saved"] != true { return Err("Usage report was not saved".into()); }
    Ok(())
}

fn record_batch(g:&mut AppState,batch_id:String,counts:BTreeMap<String,u64>,now:chrono::DateTime<Utc>)->bool{
    if g.usage_consent!=Some(true){return false;}
    let Some(member)=g.member.as_ref()else{return false;};
    if member.recorded_batch_ids.iter().any(|id|id==&batch_id){return false;}
    record_counts(g,counts,now);
    let Some(member)=g.member.as_mut()else{return false;};
    member.recorded_batch_ids.push(batch_id);
    if member.recorded_batch_ids.len()>512{let remove=member.recorded_batch_ids.len()-512;member.recorded_batch_ids.drain(..remove);}
    true
}
fn record_counts(g: &mut AppState, counts: BTreeMap<String,u64>, now: chrono::DateTime<Utc>) {
    if g.usage_consent != Some(true) { return; }
    let member=match g.member.as_mut(){Some(v)=>v,None=>return};
    let week=week_key(now); let day=now.format("%Y-%m-%d").to_string(); let instant=now.to_rfc3339();
    member.first_use_at.get_or_insert_with(||instant.clone());
    let supported=FEATURES.iter().map(|v|(*v).to_string()).collect::<Vec<_>>();
    let measurement_started_at=member.measurement_started_at.clone();
    let usage=member.weeks.entry(week.clone()).or_insert_with(||WeeklyUsage{week,schema:3,app_version:env!("CARGO_PKG_VERSION").into(),features:BTreeMap::new(),days:BTreeMap::new(),measurement_started_at:measurement_started_at.clone(),supported_features:supported});
    usage.schema = 3; usage.supported_features=FEATURES.iter().map(|v|(*v).to_string()).collect(); if usage.measurement_started_at.is_none(){usage.measurement_started_at=measurement_started_at;}
    let daily=usage.days.entry(day.clone()).or_default(); daily.observed_at.get_or_insert_with(||instant.clone()); daily.observed_through=Some(instant.clone());
    daily.supported_features=FEATURES.iter().map(|v|(*v).to_string()).collect();
    for(name,increment)in counts{let f=usage.features.entry(name.clone()).or_default();f.count=f.count.saturating_add(increment);f.active_days.insert(day.clone());f.last_used_day=day.clone();f.first_used_at.get_or_insert_with(||instant.clone());f.last_used_at=Some(instant.clone());let d=daily.features.entry(name).or_default();d.count=d.count.saturating_add(increment);d.active_days.insert(day.clone());d.last_used_day=day.clone();d.first_used_at.get_or_insert_with(||instant.clone());d.last_used_at=Some(instant.clone());}
}
fn observe_current_day(member: &mut MemberLocal, now: chrono::DateTime<Utc>) {
    let week=week_key(now); let day=now.format("%Y-%m-%d").to_string(); let instant=now.to_rfc3339();
    let supported_features=FEATURES.iter().map(|v|(*v).to_string()).collect::<Vec<_>>();
    let measurement_started_at=member.measurement_started_at.clone();
    let usage=member.weeks.entry(week.clone()).or_insert_with(||WeeklyUsage{week,schema:3,app_version:env!("CARGO_PKG_VERSION").into(),features:BTreeMap::new(),days:BTreeMap::new(),measurement_started_at,supported_features});
    usage.schema=3; usage.supported_features=FEATURES.iter().map(|v|(*v).to_string()).collect();
    let daily=usage.days.entry(day).or_default(); daily.observed_at.get_or_insert_with(||instant.clone()); daily.observed_through=Some(instant); daily.supported_features=FEATURES.iter().map(|v|(*v).to_string()).collect();
}
pub(crate) fn record_launcher_store(state: &mut AppState) {
    let counts = BTreeMap::from([("launcher_store".into(), 1)]);
    let now = Utc::now();
    if let Some(member) = state.member.as_mut() { add_local_counts(member, &counts, now); }
    record_counts(state, counts, now);
}

#[tauri::command]
pub fn member_flush(state:State<'_,Mutex<AppState>>)->Result<(),String>{
    let g = state.lock().map_err(|_| "State unavailable")?;
    match g.member.as_ref() { Some(member) => persist(member), None => Ok(()) }
}

#[tauri::command]
pub fn member_open_time_tick(state:State<'_,Mutex<AppState>>)->Result<(),String>{
    let mut g=state.lock().map_err(|_|"State unavailable")?;
    let granted=usage_enabled(&mut g)?;
    let member=g.member.as_mut().ok_or("Member identity unavailable")?;
    if granted { observe_current_day(member,Utc::now()); }
    let now=Instant::now();
    if let Some(previous)=member.open_time_tick {
        if granted {
            member.open_seconds=member.open_seconds.saturating_add(now.duration_since(previous).as_secs());
        }
    }
    member.open_time_tick=Some(now);
    if granted { persist(member)?; }
    Ok(())
}

fn current_usage_snapshot(member:&MemberLocal,consent:Option<bool>,week:&str)->(Vec<String>,Option<bool>){
    let features=if consent==Some(true) {member.weeks.get(week)
        .map(|usage|usage.features.keys().cloned().collect()).unwrap_or_default()} else {Vec::new()};
    (features,consent)
}

#[tauri::command]
pub async fn member_sync_usage(app:tauri::AppHandle,state:State<'_,Mutex<AppState>>)->Result<(),String>{
    let base=endpoint()?;
    for _ in 0..3 {
    let (snapshot,week,features,consent,status,open_seconds,history,reporter_id)={
        let mut g=state.lock().map_err(|_|"State unavailable")?;
        let consent=usage_choice(&mut g)?;
        let member=g.member.as_mut().ok_or("Member identity unavailable")?;
        let status=consent_status(member,consent).to_string();
        let week=week_key(Utc::now());
        if consent==Some(true)&&member.reporter_id.is_none() { member.reporter_id=Some(uuid::Uuid::new_v4().to_string()); }
        let history=if consent==Some(true){member.weeks.values().filter(|v|v.schema>=3).cloned().collect::<Vec<_>>()}else{Vec::new()};
        let (features,_)=current_usage_snapshot(&member,consent,&week);
        if member.usage_syncing || !should_sync_usage(member,consent,&week,&features) { return Ok(()); }
        member.usage_syncing=true;
        (member.clone(),week,features,consent,status,member.open_seconds,history,member.reporter_id.clone().unwrap_or_default())
    };
    let result=async {
        let client=reqwest::Client::builder().timeout(std::time::Duration::from_secs(15)).build().map_err(|_|"Cannot create member client")?;
        let mut payload=serde_json::json!({"consentStatus":status});
        if let Some(granted)=consent { payload.as_object_mut().unwrap().extend(serde_json::json!({"week":week,"features":features,"consent":granted,"usageSchema":3,"openMinutes":open_seconds/60,"history":history,"reporterId":reporter_id,"firstUseAt":snapshot.first_use_at}).as_object().unwrap().clone()); }
        let response=post(&client,&base,"usage",&snapshot,payload).await?;
        Ok::<Option<u64>,String>(response["partnerStars"].as_u64().filter(|stars|*stars<=999999))
    }.await;
    let mut g=state.lock().map_err(|_|"State unavailable")?;
    let member=ensure(&mut g)?;
    member.usage_syncing=false;
    if let Some(stars)=result? { member.partner_stars=stars; }
    mark_usage_synced(member,consent,&week,&features);
    member.last_usage_sync_status=Some(status.clone());
    persist(member)?;
    let _=app.emit("member_updated",member.view());
    let latest_consent=choice(crate::storage::load_settings()?.analytics_consent.as_deref());
    // A choice made while the previous report was in flight must follow it now,
    // rather than waiting three hours or letting the older choice win.
    if consent_status(member,latest_consent)==status{return Ok(());}
    }
    Ok(())
}

fn should_sync_usage(member:&MemberLocal,consent:Option<bool>,week:&str,features:&[String])->bool {
    if member.last_usage_sync_consent!=consent { return true; }
    let Some(consent)=consent else{return member.last_usage_sync_status.as_deref()!=Some(consent_status(member,None));};
    member.last_usage_sync_consent!=Some(consent) || (consent &&
        (member.last_usage_sync_week.as_deref()!=Some(week) || member.last_usage_sync_features!=features || member.last_usage_sync_at.as_deref().and_then(|v|chrono::DateTime::parse_from_rfc3339(v).ok()).map(|v|Utc::now()-v.with_timezone(&Utc)>=Duration::hours(3)).unwrap_or(true)))
}

fn mark_usage_synced(member:&mut MemberLocal,consent:Option<bool>,week:&str,features:&[String]) {
    member.last_usage_sync_status=Some(consent_status(member,consent).to_string());
    member.last_usage_sync_consent=consent;
    member.last_usage_sync_week=Some(week.into());
    member.last_usage_sync_features=features.to_vec();
    member.last_usage_sync_at=Some(Utc::now().to_rfc3339());
}

fn mark_heartbeat_usage_synced(member:&mut MemberLocal,consent:Option<bool>,week:&str,features:&[String]) {
    // A heartbeat contains a usage snapshot only after an explicit choice.
    // Prompt status is sent separately by member_sync_usage; acknowledging a
    // heartbeat must not suppress a failed or still-pending status report.
    if consent.is_some() { mark_usage_synced(member,consent,week,features); }
}

#[tauri::command]
pub fn member_closed_summaries(state:State<'_,Mutex<AppState>>)->Result<Vec<WeeklyUsage>,String>{
    let current=week_key(Utc::now()); let mut g=state.lock().map_err(|_|"State unavailable")?; let granted=usage_enabled(&mut g)?; let member=g.member.as_mut().ok_or("Member identity unavailable")?;
    if !granted||member.analytics_subject.is_none(){return Ok(Vec::new());}
    Ok(member.weeks.iter().filter(|(week,_)|*week<&current).map(|(_,v)|v.clone()).collect())
}

#[tauri::command]
pub fn member_mark_summary_sent(state:State<'_,Mutex<AppState>>,week:String)->Result<(),String>{
    let mut g=state.lock().map_err(|_|"State unavailable")?; let member=ensure(&mut g)?; if member.weeks.remove(&week).is_some(){persist(member)?;} Ok(())
}

#[tauri::command]
pub fn member_needs_sync(state:State<'_,Mutex<AppState>>)->Result<bool,String>{let mut g=state.lock().map_err(|_|"State unavailable")?;let m=ensure(&mut g)?;Ok(m.general_number.is_none()||m.analytics_subject.is_none())}

async fn post(client:&reqwest::Client,base:&str,operation:&str,member:&MemberLocal,mut body:serde_json::Value)->Result<serde_json::Value,String>{
    body["memberId"]=member.member_id.clone().into();body["secretToken"]=member.secret.clone().into();body["environment"]=environment().into();
    if matches!(operation, "heartbeat" | "announcements") {
        body["announcementAudienceVersion"] = 1.into();
    }
    let response=client.post(format!("{base}/{operation}")).json(&body).send().await.map_err(|_|"Member network unavailable")?;
    if !response.status().is_success(){return Err(format!("Member request failed ({})",response.status().as_u16()));}response.json().await.map_err(|_|"Invalid member response".into())
}

#[tauri::command]
pub async fn member_link_conversation(state:State<'_,Mutex<AppState>>,conversation_id:String,conversation_secret:String)->Result<(),String>{
    let base=endpoint()?;let snapshot={let mut g=state.lock().map_err(|_|"State unavailable")?;ensure(&mut g)?.clone()};if snapshot.general_number.is_none(){return Err("Member registration is pending".into());}
    let client=reqwest::Client::builder().timeout(std::time::Duration::from_secs(15)).build().map_err(|_|"Cannot create member client")?;
    post(&client,&base,"link-conversation",&snapshot,serde_json::json!({"conversationId":conversation_id,"conversationSecret":conversation_secret})).await?;Ok(())
}

#[tauri::command]
pub async fn member_sync(app:tauri::AppHandle,state:State<'_,Mutex<AppState>>)->Result<MemberView,String>{
    let base=endpoint()?;let snapshot={let mut g=state.lock().map_err(|_|"State unavailable")?;let value=ensure(&mut g)?;if value.syncing{return Ok(value.view());}value.syncing=true;value.clone()};
    let result=async{let client=reqwest::Client::builder().timeout(std::time::Duration::from_secs(15)).build().map_err(|_|"Cannot create member client")?;let registered=post(&client,&base,"register",&snapshot,serde_json::json!({})).await?;
        let number=registered["generalNumber"].as_u64().filter(|n|*n>=10000).ok_or("Invalid member number")?;
        let subject=registered["analyticsSubject"].as_str().filter(|s|s.len()>=32&&s.len()<=64).ok_or("Invalid analysis ID")?.to_string();Ok::<(u64,String),String>((number,subject))}.await;
    let view={
        let mut g=state.lock().map_err(|_|"State unavailable")?;let value=ensure(&mut g)?;value.syncing=false;let(number,subject)=result?;value.general_number=Some(number);value.analytics_subject=Some(subject);
        persist(value)?;
        value.view()
    };
    let _=app.emit("member_updated",view.clone());Ok(view)
}

// --- ハートビート（開発者ホットライン + 会員生存確認） ---

fn should_request_heartbeat(last_at: Option<&str>, last_date: Option<&str>, now: chrono::DateTime<Utc>) -> bool {
    if let Some(sent_at) = last_at.and_then(|value| chrono::DateTime::parse_from_rfc3339(value).ok()) {
        return now.signed_duration_since(sent_at.with_timezone(&Utc)) >= Duration::hours(24);
    }
    // Old installations only have a UTC date. Keep their previous daily limit until their next successful heartbeat.
    let today=now.format("%Y-%m-%d").to_string();
    last_date != Some(today.as_str())
}

fn heartbeat_due(last_at: Option<&str>, last_date: Option<&str>, last_version: Option<&str>, now: chrono::DateTime<Utc>) -> bool {
    last_version != Some(env!("CARGO_PKG_VERSION")) || should_request_heartbeat(last_at, last_date, now)
}

fn announcement_interval(configured: Option<u32>) -> u32 {
    configured.filter(|value| (180..=10080).contains(value)).unwrap_or(1440)
}

fn announcement_check_due(member: &MemberLocal, now: chrono::DateTime<Utc>) -> bool {
    if member.announcement_checking { return false; }
    let last = if member.last_announcement_error {
        member.last_announcement_attempt_at.as_deref()
    } else {
        member.last_announcement_check_at.as_deref()
    };
    should_request_announcements(last, member.last_announcement_error, member.announcement_interval_minutes, now)
}

fn should_request_announcements(last_attempt: Option<&str>, failed: bool, configured: Option<u32>, now: chrono::DateTime<Utc>) -> bool {
    let minutes = if failed { 60 } else { announcement_interval(configured) };
    last_attempt
        .and_then(|value| chrono::DateTime::parse_from_rfc3339(value).ok())
        .map_or(true, |last| now.signed_duration_since(last.with_timezone(&Utc)) >= Duration::minutes(i64::from(minutes)))
}

fn matches_segment(segment: &str, member: &MemberLocal, current_week: &str, consent: Option<bool>) -> bool {
    let analytics_consent = consent == Some(true);
    match segment {
        "all" => true,
        "veteran" => member.general_number.map_or(false, |n| n < 10050),
        "newcomer" => member.general_number.map_or(false, |n| n >= 10100),
        "feature_active" => analytics_consent && member.weeks.get(current_week)
            .map_or(false, |w| !w.features.is_empty()),
        "feature_inactive" => analytics_consent
            && member.weeks.get(current_week)
                .map_or(false, |w| w.schema>=3 && FEATURES.iter().all(|feature|w.supported_features.iter().any(|name|name==feature)) && w.features.is_empty()),
        "iphone_week_unused" => analytics_consent
            && member.weeks.get(current_week).map_or(false, |w|
                w.schema>=3 && w.supported_features.contains(&"iphone_send".to_string()) && w.supported_features.contains(&"iphone_receive".to_string())
                    && !w.features.contains_key("iphone_send") && !w.features.contains_key("iphone_receive")),
        "postponed" => consent_status(member, consent) == "postponed",
        "not_presented" => consent_status(member, consent) == "not_presented",
        "unanswered" => consent_status(member, consent) == "unanswered",
        "disabled" => consent_status(member, consent) == "denied",
        _ => {
            if let Some(feature) = segment.strip_prefix("feature_week_used:") {
                return analytics_consent && FEATURES.contains(&feature)
                    && member.weeks.get(current_week)
                        .map_or(false, |w| w.features.contains_key(feature));
            }
            if let Some(feature) = segment.strip_prefix("feature_week_unused:") {
                return analytics_consent && FEATURES.contains(&feature)
                    && member.weeks.get(current_week)
                        .map_or(false, |w| w.schema>=3 && w.supported_features.iter().any(|name|name==feature) && !w.features.contains_key(feature));
            }
            segment.strip_prefix("member:")
                .and_then(|number| number.parse::<u64>().ok())
                .map_or(false, |number| member.general_number == Some(number))
        },
    }
}

fn audience_conditions(segment: &str) -> Option<Vec<(bool, &str)>> {
    if segment.len() > 512 {
        return None;
    }
    let terms = segment.strip_prefix("and:v1:")?.split(',').collect::<Vec<_>>();
    if terms.len() > 8 {
        return None;
    }
    terms.into_iter().map(|term| {
        let (exclude, key) = if let Some(key) = term.strip_prefix('-') {
            (true, key)
        } else {
            (false, term.strip_prefix('+')?)
        };
        let valid = match key {
            "all" | "veteran" | "newcomer" | "feature_active" | "feature_inactive"
            | "iphone_week_unused" | "postponed" | "not_presented" | "unanswered" | "disabled" => true,
            _ => key.strip_prefix("feature_week_used:")
                .or_else(|| key.strip_prefix("feature_week_unused:"))
                .is_some_and(|feature| FEATURES.contains(&feature))
                || key.strip_prefix("member:").is_some_and(|number| {
                    number.parse::<u64>().is_ok_and(|n| (10000..=9_007_199_254_740_991).contains(&n) && n.to_string() == number)
                }),
        };
        valid.then_some((exclude, key))
    }).collect()
}

fn matches_announcement_audience(segment: &str, member: &MemberLocal, current_week: &str, consent: Option<bool>) -> bool {
    if !segment.starts_with("and:") {
        return matches_segment(segment, member, current_week, consent);
    }
    audience_conditions(segment).is_some_and(|conditions| conditions.into_iter().all(|(exclude, key)| {
        let matches = if key == "veteran" {
            member.general_number.is_some_and(|number| (10000..10050).contains(&number))
        } else {
            matches_segment(key, member, current_week, consent)
        };
        matches != exclude
    }))
}

fn is_individual_audience(segment: &str) -> bool {
    segment.starts_with("member:") || audience_conditions(segment)
        .is_some_and(|conditions| conditions.into_iter().any(|(exclude, key)| !exclude && key.starts_with("member:")))
}

fn new_announcements(member: &MemberLocal, announcements: Vec<AnnouncementPayload>, current_week: &str, consent: Option<bool>) -> Vec<AnnouncementPayload> {
    announcements.into_iter()
        .filter(|a| matches_announcement_audience(&a.segment, member, current_week, consent)
                    && !member.announcements.iter().any(|saved| saved.id == a.id))
        .collect()
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AnnouncementPayload {
    id: String, title: String, body: String, segment: String, created_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HeartbeatResponse {
    announcements: Vec<AnnouncementPayload>,
    announcement_interval_minutes: Option<u32>,
    announcement_reads_enabled: Option<bool>,
    #[serde(default)] acknowledged_reads: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize)]
struct AnnouncementRead {
    displayed_at: String,
    reported: bool,
}

#[tauri::command]
pub fn member_mark_announcement_displayed(id: String, state: State<'_, Mutex<AppState>>) -> Result<(), String> {
    let mut guard = state.lock().map_err(|_| "State unavailable")?;
    let Some(member) = guard.member.as_mut() else { return Ok(()); };
    if !member.announcement_reads_enabled || member.announcement_reads.contains_key(&id)
        || !member.announcements.iter().any(|letter| letter.id == id && !is_individual_audience(&letter.segment)) {
        return Ok(());
    }
    let now = Utc::now();
    let mut updated = member.clone();
    updated.announcement_reads.retain(|_, entry| chrono::DateTime::parse_from_rfc3339(&entry.displayed_at)
        .is_ok_and(|date| now.signed_duration_since(date.with_timezone(&Utc)) < Duration::days(90)));
    updated.announcement_reads.insert(id, AnnouncementRead { displayed_at: now.to_rfc3339(), reported: false });
    persist(&updated)?;
    *member = updated;
    Ok(())
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AnnouncementStatus { last_checked_at: Option<String>, failed: bool, interval_minutes: u32 }
fn announcement_status(member: &MemberLocal) -> AnnouncementStatus {
    AnnouncementStatus { last_checked_at: member.last_announcement_check_at.clone(), failed: member.last_announcement_error,
        interval_minutes: announcement_interval(member.announcement_interval_minutes) }
}

#[tauri::command]
pub fn member_announcement_status(state: State<'_, Mutex<AppState>>) -> Result<AnnouncementStatus, String> {
    let mut guard = state.lock().map_err(|_| "State unavailable")?;
    let member = ensure(&mut guard)?;
    Ok(announcement_status(member))
}

#[tauri::command]
pub fn member_announcements(state: State<'_, Mutex<AppState>>) -> Result<Vec<AnnouncementPayload>, String> {
    let mut guard = state.lock().map_err(|_| "State unavailable")?;
    Ok(ensure(&mut guard)?.announcements.clone())
}

#[tauri::command]
pub async fn member_heartbeat(
    state: State<'_, Mutex<AppState>>,
    app: tauri::AppHandle,
 ) -> Result<Vec<AnnouncementPayload>, String> {
    let base = endpoint()?;
    let (snapshot, today, week, features, consent, open_seconds, report_member, check_announcements) = {
        let mut g = state.lock().map_err(|_| "State unavailable")?;
        let consent=usage_choice(&mut g)?;
        let value=g.member.as_mut().ok_or("Member identity unavailable")?;
        let now = Utc::now();
        let today = now.format("%Y-%m-%d").to_string();

        let report_member = heartbeat_due(value.last_heartbeat_at.as_deref(), value.last_heartbeat_date.as_deref(), value.last_heartbeat_version.as_deref(), now);
        let check_announcements = announcement_check_due(value, now);
        let interval = announcement_interval(value.announcement_interval_minutes);
        let retry_blocked = value.last_announcement_error && !check_announcements;
        if value.announcement_checking || retry_blocked
            || (!report_member && !(check_announcements && (interval < 1440 || value.last_announcement_error))) {
            return Ok(Vec::new());
        }
        let week = week_key(Utc::now());
        let (features, consent) = current_usage_snapshot(value, consent, &week);
        value.last_announcement_attempt_at = Some(now.to_rfc3339());
        value.announcement_checking = true;
        (value.clone(), today, week, features, consent, value.open_seconds, report_member, check_announcements)
    };

    // Daily member reports and read-only letter checks share one request when due.
    let result = async {
      let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build().map_err(|_| "Cannot create client")?;
      let (operation, payload) = if report_member {
        let mut payload=serde_json::json!({"appVersion":env!("CARGO_PKG_VERSION"),"includeAnnouncements":check_announcements});
        if let Some(consent)=consent { payload.as_object_mut().unwrap().extend(serde_json::json!({"week":week,"features":features,"consent":consent,"usageSchema":3,"openMinutes":open_seconds/60}).as_object().unwrap().clone()); }
        if snapshot.announcement_reads_enabled {
            let cutoff = (Utc::now() - Duration::days(90)).to_rfc3339();
            let mut pending: Vec<_> = snapshot.announcement_reads.iter()
                .filter(|(_, read)| !read.reported && read.displayed_at > cutoff).collect();
            pending.sort_by(|(_, left), (_, right)| left.displayed_at.cmp(&right.displayed_at));
            if !pending.is_empty() {
                payload["announcementReads"] = serde_json::Value::Array(pending.into_iter().take(20)
                    .map(|(id, read)| serde_json::json!({"id": id, "displayedAt": read.displayed_at})).collect());
            }
        }
        ("heartbeat",payload)
      } else { ("announcements", serde_json::json!({})) };
      let response: HeartbeatResponse = serde_json::from_value(post(&client, &base, operation, &snapshot, payload).await?)
        .map_err(|_| "Invalid announcement response")?;

      let received_week = week_key(Utc::now());
      let settings_consent = crate::storage::load_settings()?.analytics_consent;
      let latest_consent = match settings_consent.as_deref() {
          Some("granted") => Some(true),
          Some("denied") => Some(false),
          _ => None,
      };
      let received = if check_announcements {
          new_announcements(&snapshot, response.announcements, &received_week, latest_consent)
      } else { Vec::new() };
      Ok::<_, String>((received, response.announcement_interval_minutes, response.announcement_reads_enabled, response.acknowledged_reads))
    }.await;

    let status;
    let outcome = {
        let mut g = state.lock().map_err(|_| "State unavailable")?;
        let value = g.member.as_mut().ok_or("Member identity unavailable")?;
        value.announcement_checking = false;
        let before = value.clone();
        value.last_announcement_error = result.is_err();
        if let Ok((received, interval, reads_enabled, acknowledged)) = &result {
            if let Some(enabled) = reads_enabled { value.announcement_reads_enabled = *enabled; }
            for id in acknowledged {
                if let Some(read) = value.announcement_reads.get_mut(id) { read.reported = true; }
            }
            if let Some(interval) = interval {
                value.announcement_interval_minutes = Some(announcement_interval(Some(*interval)));
            }
            let checked_at = Utc::now().to_rfc3339();
            if check_announcements { value.last_announcement_check_at = Some(checked_at.clone()); }
            if report_member {
                value.last_heartbeat_date = Some(today);
                value.last_heartbeat_at = Some(checked_at);
                value.last_heartbeat_version = Some(env!("CARGO_PKG_VERSION").into());
                mark_heartbeat_usage_synced(value,consent,&week,&features);
            }
            for a in received { value.read_announcement_ids.insert(a.id.clone()); }
            value.announcements.extend(received.iter().cloned());
            if value.announcements.len() > 100 {
                let excess = value.announcements.len() - 100;
                value.announcements.drain(..excess);
            }
        }
        if let Err(error) = persist(value) {
            *value = before;
            value.last_announcement_error = true;
            status = announcement_status(value);
            Err(error)
        } else {
            status = announcement_status(value);
            result.map(|(received, _, _, _)| received)
        }
    };
    let _ = app.emit("fusen:announcement_status", status);
    outcome
}

#[cfg(not(windows))] fn protect(_: &[u8])->Result<Vec<u8>,String>{Err("Protected member storage requires Windows".into())}
#[cfg(not(windows))] fn unprotect(_: &[u8])->Result<Vec<u8>,String>{Err("Protected member storage requires Windows".into())}
#[cfg(windows)]
fn protect(bytes:&[u8])->Result<Vec<u8>,String>{use windows::{core::PCWSTR,Win32::{Foundation::{LocalFree,HLOCAL},Security::Cryptography::{CryptProtectData,CRYPT_INTEGER_BLOB,CRYPTPROTECT_UI_FORBIDDEN}}};let input=CRYPT_INTEGER_BLOB{cbData:bytes.len().try_into().map_err(|_|"Identity too large")?,pbData:bytes.as_ptr()as*mut u8};let mut output=CRYPT_INTEGER_BLOB::default();unsafe{CryptProtectData(&input,PCWSTR::null(),None,None,None,CRYPTPROTECT_UI_FORBIDDEN,&mut output).map_err(|_|"Cannot protect member identity")?;let value=std::slice::from_raw_parts(output.pbData,output.cbData as usize).to_vec();let _=LocalFree(HLOCAL(output.pbData.cast()));Ok(value)}}
#[cfg(windows)]
fn unprotect(bytes:&[u8])->Result<Vec<u8>,String>{use windows::Win32::{Foundation::{LocalFree,HLOCAL},Security::Cryptography::{CryptUnprotectData,CRYPT_INTEGER_BLOB,CRYPTPROTECT_UI_FORBIDDEN}};let input=CRYPT_INTEGER_BLOB{cbData:bytes.len().try_into().map_err(|_|"Identity too large")?,pbData:bytes.as_ptr()as*mut u8};let mut output=CRYPT_INTEGER_BLOB::default();unsafe{CryptUnprotectData(&input,None,None,None,None,CRYPTPROTECT_UI_FORBIDDEN,&mut output).map_err(|_|"Cannot unlock member identity; do not reissue")?;let value=std::slice::from_raw_parts(output.pbData,output.cbData as usize).to_vec();let _=LocalFree(HLOCAL(output.pbData.cast()));Ok(value)}}

#[cfg(test)]
mod segment_tests {
    use super::*;
    #[test]
    fn feedback_environment_routes_known_packages_and_unpacked_release_safely() {
        assert_eq!(select_feedback_environment("production", false), "production");
        assert_eq!(select_feedback_environment("development", false), "development");
        assert_eq!(select_feedback_environment("disabled", false), "disabled");
        assert_eq!(select_feedback_environment("disabled", true), "production");
        assert_eq!(select_feedback_environment("unexpected", true), "disabled");
    }
    #[test]
    fn private_batch_survives_weekly_opt_out_without_entering_weekly_history() {
        let mut state = AppState { member: Some(MemberLocal::default()), usage_consent: Some(false), ..Default::default() };
        let now = Utc::now();
        let counts = BTreeMap::from([("note_edited".into(), 2)]);
        assert!(record_local_batch(&mut state, "private".into(), counts.clone(), true, false, now));
        state.usage_consent = Some(true);
        assert!(!record_local_batch(&mut state, "private".into(), counts.clone(), true, false, now));
        assert!(state.member.as_ref().unwrap().weeks.is_empty());
        assert!(record_local_batch(&mut state, "both".into(), counts, false, false, now));
        let member = state.member.as_mut().unwrap();
        assert!(!member.weeks.is_empty());
        assert!(clear_usage(member));
        assert!(member.weeks.is_empty());
        let month = now.with_timezone(&chrono::Local).format("%Y-%m").to_string();
        assert_eq!(member.local_months[&month]["note_edited"], 4);
        assert!(member.local_counts.is_empty());
    }

    #[test]
    fn local_usage_separates_months_and_preserves_undated_counts() {
        let mut member = MemberLocal::default();
        member.local_counts.insert("note_edited".into(), 12);
        let counts = BTreeMap::from([("note_edited".into(), 2)]);
        for day in ["2026-10-15T12:00:00Z", "2026-11-15T12:00:00Z"] {
            let now = chrono::DateTime::parse_from_rfc3339(day).unwrap().with_timezone(&Utc);
            add_local_counts(&mut member, &counts, now);
        }
        let decoded: MemberLocal = serde_json::from_slice(&serde_json::to_vec(&member).unwrap()).unwrap();
        assert_eq!(decoded.local_months["2026-10"]["note_edited"], 2);
        assert_eq!(decoded.local_months["2026-11"]["note_edited"], 2);
        assert_eq!(decoded.local_counts["note_edited"], 12);
    }

    #[test]
    fn launcher_store_records_counts_and_days_only_with_consent() {
        let now = chrono::DateTime::parse_from_rfc3339("2026-10-11T00:00:00Z").unwrap().with_timezone(&Utc);
        let mut state = AppState { member: Some(MemberLocal::default()), usage_consent: Some(false), ..Default::default() };
        record_counts(&mut state, BTreeMap::from([("launcher_store".into(), 1)]), now);
        assert!(state.member.as_ref().unwrap().weeks.is_empty());
        state.usage_consent = Some(true);
        record_counts(&mut state, BTreeMap::from([("launcher_store".into(), 1)]), now);
        record_counts(&mut state, BTreeMap::from([("launcher_store".into(), 1)]), now);
        let usage = &state.member.as_ref().unwrap().weeks["2026-W41"];
        assert_eq!(usage.schema, 3);
        let recorded = &usage.features["launcher_store"];
        assert_eq!(recorded.count, 2);
        assert_eq!(recorded.active_days.len(), 1);
        assert_eq!(recorded.last_used_day, "2026-10-11");
        assert!(!usage.features.contains_key("note_archive"));
        state.usage_consent = None;
        record_launcher_store(&mut state);
        assert_eq!(state.member.as_ref().unwrap().weeks["2026-W41"].features["launcher_store"].count, 2);
    }

    #[test]
    fn feature_batches_are_idempotent_and_never_record_without_consent() {
        let now=chrono::DateTime::parse_from_rfc3339("2026-10-11T00:00:00Z").unwrap().with_timezone(&Utc);
        let counts=BTreeMap::from([("note_edited".into(),2)]);
        let mut state=AppState{member:Some(MemberLocal::default()),usage_consent:Some(true),..Default::default()};
        assert!(record_batch(&mut state,"batch-1".into(),counts.clone(),now));
        assert!(!record_batch(&mut state,"batch-1".into(),counts.clone(),now));
        assert_eq!(state.member.as_ref().unwrap().weeks["2026-W41"].features["note_edited"].count,2);
        state.usage_consent=Some(false);
        assert!(!record_batch(&mut state,"batch-2".into(),counts,now));
        assert_eq!(state.member.as_ref().unwrap().weeks["2026-W41"].features["note_edited"].count,2);
    }

    #[test]
    fn daily_real_use_timestamps_are_utc_and_weeks_switch_without_overwriting() {
        let mut state=AppState{member:Some(MemberLocal::default()),usage_consent:Some(true),..Default::default()};
        let first=chrono::DateTime::parse_from_rfc3339("2026-10-11T23:59:59Z").unwrap().with_timezone(&Utc);
        let next_week=chrono::DateTime::parse_from_rfc3339("2026-10-12T00:00:01Z").unwrap().with_timezone(&Utc);
        record_counts(&mut state,BTreeMap::from([("note_edited".into(),1)]),first);
        record_counts(&mut state,BTreeMap::from([("note_edited".into(),1)]),next_week);
        let member=state.member.as_ref().unwrap();
        assert_eq!(member.weeks["2026-W41"].days["2026-10-11"].features["note_edited"].first_used_at.as_deref(),Some("2026-10-11T23:59:59+00:00"));
        assert_eq!(member.weeks["2026-W42"].days["2026-10-12"].features["note_edited"].last_used_at.as_deref(),Some("2026-10-12T00:00:01+00:00"));
        assert_eq!(member.weeks["2026-W41"].supported_features.len(),FEATURES.len());
    }

    #[test]
    fn single_consent_enables_collection_and_stop_clears_local_usage() {
        let mut member = MemberLocal::default();
        assert_eq!(current_usage_snapshot(&member, Some(true), "2026-W41").1, Some(true));
        member.open_seconds = 120;
        member.first_use_at=Some("2026-10-01T10:00:00Z".into());
        member.measurement_started_at=Some("2026-10-01T09:00:00Z".into());
        member.weeks.insert("2026-W41".into(), WeeklyUsage { week: "2026-W41".into(), schema: 1, app_version: "5.5.1".into(), features: BTreeMap::new(), ..Default::default() });
        clear_usage(&mut member);
        assert_eq!(current_usage_snapshot(&member, Some(false), "2026-W41").1, Some(false));
        assert!(member.weeks.is_empty());
        assert_eq!(member.open_seconds, 0);
        assert_eq!(member.first_use_at,None);
        assert_eq!(member.measurement_started_at,None);
    }

    #[test]
    fn migration_does_not_treat_unselected_as_refusal_or_override_explicit_refusal() {
        assert!(!preserve_legacy_refusal(None, Some("granted")));
        assert!(!preserve_legacy_refusal(Some(true), Some("granted")));
        assert!(preserve_legacy_refusal(Some(false), Some("granted")));
        assert!(!preserve_legacy_refusal(None, Some("denied")));
        assert!(!preserve_legacy_refusal(None, None));
    }

    #[test]
    fn membership_waits_twenty_four_hours() {
        use chrono::TimeZone;
        let now=Utc.with_ymd_and_hms(2026,9,24,0,1,0).unwrap();
        assert!(!should_request_heartbeat(Some("2026-09-23T23:59:00Z"),Some("2026-09-23"),now));
        assert!(!should_request_heartbeat(Some("2026-09-23T00:01:01Z"),Some("2026-09-23"),now));
        assert!(should_request_heartbeat(Some("2026-09-23T00:01:00Z"),Some("2026-09-23"),now));
        assert!(!should_request_heartbeat(None,Some("2026-09-24"),now));
        assert!(should_request_heartbeat(None,Some("2026-09-23"),now));
        assert!(should_request_heartbeat(None,None,now));
    }

    #[test]
    fn letters_use_daily_default_and_remote_interval() {
        use chrono::TimeZone;
        let now = Utc.with_ymd_and_hms(2026, 10, 12, 13, 0, 0).unwrap();
                assert!(!should_request_announcements(Some("2026-10-12T10:00:01Z"), false, Some(180), now));
        assert!(!should_request_announcements(Some("2026-10-12T10:00:00Z"), false, None, now));
        assert!(should_request_announcements(Some("2026-10-11T13:00:00Z"), false, None, now));
        assert!(!should_request_announcements(Some("2026-10-11T13:00:00Z"), false, Some(2880), now));
        assert!(should_request_announcements(Some("2026-10-12T10:00:00Z"), false, Some(180), now));
        assert!(!should_request_heartbeat(Some("2026-10-12T10:00:00Z"), None, now));
        assert!(should_request_announcements(None, false, None, now));
        assert!(!should_request_announcements(Some("2026-10-12T14:00:00Z"), false, None, now));
    }

    #[test]
    fn failed_letter_checks_retry_after_sixty_minutes_and_never_overlap() {
        use chrono::TimeZone;
        let now = Utc.with_ymd_and_hms(2026, 10, 12, 13, 0, 0).unwrap();
        assert!(!should_request_announcements(Some("2026-10-12T12:00:01Z"), true, None, now));
        assert!(should_request_announcements(Some("2026-10-12T12:00:00Z"), true, None, now));
        assert!(!should_request_announcements(Some("2026-10-12T12:55:00Z"), false, None, now));
        assert!(!should_request_announcements(Some("2026-10-12T12:55:00Z"), false, Some(5), now));
        assert!(!announcement_check_due(&MemberLocal { announcement_checking: true, ..Default::default() }, now));
    }

    #[test]
    fn new_version_reports_at_next_start_even_within_twenty_four_hours() {
        use chrono::TimeZone;
        let now=Utc.with_ymd_and_hms(2026,9,24,0,1,0).unwrap();
        let last_at=Some("2026-09-23T23:59:00Z");
        assert!(heartbeat_due(last_at,Some("2026-09-23"),None,now));
        assert!(heartbeat_due(last_at,Some("2026-09-23"),Some("5.4.0"),now));
        assert!(!heartbeat_due(last_at,Some("2026-09-23"),Some(env!("CARGO_PKG_VERSION")),now));
    }

    #[test]
    fn received_announcements_stay_visible_and_do_not_duplicate() {
        let letter = AnnouncementPayload { id: "letter-1".into(), title: "題".into(), body: "本文".into(), segment: "veteran".into(), created_at: "2026-09-25T00:00:00Z".into() };
        let mut member = MemberLocal { general_number: Some(10001), ..Default::default() };
        member.read_announcement_ids.insert(letter.id.clone());
        let first = new_announcements(&member, vec![letter.clone()], "2026-W39", Some(false));
        assert_eq!(first.len(), 1); // 旧版で既読扱いになったお便りも会話履歴へ移す。
        member.announcements = first;
        assert!(new_announcements(&member, vec![letter.clone()], "2026-W39", Some(false)).is_empty());
        member.general_number = Some(10101);
        member.announcements.clear();
        assert!(new_announcements(&member, vec![letter], "2026-W39", Some(false)).is_empty());
    }

    #[test]
    fn announcement_audience_and_includes_unconfirmed_people_only_for_exclusion() {
        let week = "2026-W39";
        let mut member = MemberLocal { general_number: Some(10000), ..Default::default() };
        let expression = "and:v1:+all,-feature_active";
        assert!(!matches_segment(expression, &member, week, None));
        assert!(matches_announcement_audience(expression, &member, week, None));
        assert!(matches_announcement_audience(expression, &member, week, Some(true)));
        assert!(!matches_announcement_audience("and:v1:+feature_active", &member, week, Some(true)));
        for bad in ["and:v1:+all,-bogus", "and:v1:+all,-feature_week_used:bogus", "and:v2:+all", "and:v1:"] {
            assert!(!matches_announcement_audience(bad, &member, week, None));
        }
        let mut usage = WeeklyUsage::default();
        usage.features.insert("note_edited".into(), FeatureCount::default());
        member.weeks.insert(week.into(), usage);
        assert!(!matches_announcement_audience(expression, &member, week, Some(true)));
        assert!(matches_announcement_audience("and:v1:+feature_active,+veteran", &member, week, Some(true)));
        assert!(!matches_announcement_audience("and:v1:+feature_active,-member:10000", &member, week, Some(true)));
        assert!(is_individual_audience("and:v1:+member:10000,-disabled"));
        assert!(!is_individual_audience("and:v1:-member:10000"));
    }

    #[test]
    fn member_number_segment_matches_only_its_recipient() {
        let member = MemberLocal { general_number: Some(10123), ..Default::default() };
        assert!(matches_segment("member:10123", &member, "2026-W39", Some(false)));
        assert!(!matches_segment("member:10124", &member, "2026-W39", Some(false)));
        assert!(!matches_segment("member:invalid", &member, "2026-W39", Some(false)));
    }

    #[test]
    fn specific_weekly_features_require_consent_and_match_the_selected_feature() {
        let mut member = MemberLocal::default();
        assert!(!matches_segment("feature_week_unused:note_edited", &member, "2026-W39", Some(true)));
        let mut features = BTreeMap::new();
        features.insert("note_edited".to_string(), FeatureCount::default());
        member.weeks.insert("2026-W39".to_string(), WeeklyUsage {
            week: "2026-W39".into(), schema: 3, app_version: "5.5.1".into(), features, supported_features: FEATURES.iter().map(|f|f.to_string()).collect(),
            ..Default::default()
        });
        assert!(matches_segment("feature_week_used:note_edited", &member, "2026-W39", Some(true)));
        assert!(!matches_segment("feature_week_unused:note_edited", &member, "2026-W39", Some(true)));
        assert!(matches_segment("feature_week_unused:iphone_send", &member, "2026-W39", Some(true)));
        assert!(!matches_segment("feature_week_used:iphone_send", &member, "2026-W39", Some(true)));
        assert!(!matches_segment("feature_week_unused:unknown", &member, "2026-W39", Some(true)));
        assert!(!matches_segment("feature_week_unused:iphone_send", &member, "2026-W39", Some(false)));
        assert!(!matches_segment("feature_week_used:note_edited", &member, "2026-W39", Some(false)));
        assert!(!matches_segment("feature_week_unused:iphone_send", &member, "2026-W39", Some(false)));
    }

    #[test]
    fn inactive_segment_requires_a_complete_supported_week_and_consent() {
        let mut member=MemberLocal::default();
        assert!(!matches_segment("feature_inactive",&member,"2026-W41",Some(true)));
        member.weeks.insert("2026-W41".into(),WeeklyUsage{week:"2026-W41".into(),schema:3,supported_features:FEATURES.iter().map(|f|f.to_string()).collect(),..Default::default()});
        assert!(matches_segment("feature_inactive",&member,"2026-W41",Some(true)));
        member.weeks.get_mut("2026-W41").unwrap().features.insert("note_edited".into(),FeatureCount::default());
        assert!(!matches_segment("feature_inactive",&member,"2026-W41",Some(true)));
        member.weeks.get_mut("2026-W41").unwrap().features.clear();
        member.weeks.get_mut("2026-W41").unwrap().supported_features.pop();
        assert!(!matches_segment("feature_inactive",&member,"2026-W41",Some(true)));
        assert!(!matches_segment("feature_inactive",&member,"2026-W41",Some(false)));
    }

    #[test]
    fn iphone_week_unused_requires_consent_and_no_send_or_receive_this_week() {
        let mut member = MemberLocal::default();
        assert!(!matches_segment("iphone_week_unused", &member, "2026-W39", Some(true)));
        member.weeks.insert("2026-W39".into(), WeeklyUsage { week:"2026-W39".into(), schema:3, supported_features:FEATURES.iter().map(|f|f.to_string()).collect(), ..Default::default() });
        assert!(matches_segment("iphone_week_unused", &member, "2026-W39", Some(true)));
        let mut features = BTreeMap::new();
        features.insert("iphone_send".to_string(), FeatureCount::default());
        member.weeks.insert("2026-W39".into(), WeeklyUsage {
            week: "2026-W39".into(), schema: 3, app_version: "5.5.1".into(), features, supported_features: FEATURES.iter().map(|f|f.to_string()).collect(),
            ..Default::default()
        });
        assert!(!matches_segment("iphone_week_unused", &member, "2026-W39", Some(true)));
        member.weeks.insert("2026-W40".into(), WeeklyUsage { week:"2026-W40".into(), schema:3, supported_features:FEATURES.iter().map(|f|f.to_string()).collect(), ..Default::default() });
        assert!(matches_segment("iphone_week_unused", &member, "2026-W40", Some(true)));
        member.weeks.get_mut("2026-W39").unwrap().features.clear();
        member.weeks.get_mut("2026-W39").unwrap().features.insert("iphone_receive".into(), FeatureCount::default());
        assert!(!matches_segment("iphone_week_unused", &member, "2026-W39", Some(true)));
        assert!(!matches_segment("iphone_week_unused", &member, "2026-W39", Some(false)));
    }

    #[test]
    fn consent_state_segments_match_member_status() {
        let mut member = MemberLocal::default();
        // Default is not_presented when consent is None
        assert!(matches_segment("not_presented", &member, "2026-W39", None));
        assert!(!matches_segment("postponed", &member, "2026-W39", None));
        assert!(!matches_segment("unanswered", &member, "2026-W39", None));
        assert!(!matches_segment("disabled", &member, "2026-W39", None));

        // When prompt was postponed
        member.consent_prompt_state = Some("postponed".into());
        assert!(matches_segment("postponed", &member, "2026-W39", None));
        assert!(!matches_segment("not_presented", &member, "2026-W39", None));

        // When prompt was presented but unanswered
        member.consent_prompt_state = Some("unanswered".into());
        assert!(matches_segment("unanswered", &member, "2026-W39", None));
        assert!(!matches_segment("postponed", &member, "2026-W39", None));

        // When user explicitly disabled
        assert!(matches_segment("disabled", &member, "2026-W39", Some(false)));
        assert!(!matches_segment("unanswered", &member, "2026-W39", Some(false)));

        // When user granted consent
        assert!(!matches_segment("disabled", &member, "2026-W39", Some(true)));
        assert!(!matches_segment("postponed", &member, "2026-W39", Some(true)));
    }

    #[test]
    fn usage_snapshot_contains_only_this_week_and_respects_single_consent() {
        let mut member = MemberLocal::default();
        let mut features = BTreeMap::new();
        features.insert("iphone_send".into(), FeatureCount::default());
        member.weeks.insert("2026-W39".into(), WeeklyUsage {
            week: "2026-W39".into(), schema: 1, app_version: "5.4.0".into(), features,
            ..Default::default()
        });
        assert_eq!(current_usage_snapshot(&member,Some(true),"2026-W39"),(vec!["iphone_send".into()],Some(true)));
        assert_eq!(current_usage_snapshot(&member,Some(true),"2026-W40"),(Vec::new(),Some(true)));
        assert_eq!(current_usage_snapshot(&member,Some(false),"2026-W39"),(Vec::new(),Some(false)));
        assert_eq!(current_usage_snapshot(&member,None,"2026-W39"),(Vec::new(),None));
    }

    #[test]
    fn usage_api_syncs_changed_features_and_week_without_resending_unchanged_data() {
        let mut member=MemberLocal::default();
        let week="2026-W41";
        let features=vec!["note_edited".into()];
        assert!(should_sync_usage(&member,None,week,&[]));
        // Default local state models a previously granted device so this path
        // can verify sending a withdrawal; unselected users report only prompt state.
        member.last_usage_sync_consent=Some(true);
        assert!(should_sync_usage(&member,Some(false),week,&[]));
        mark_usage_synced(&mut member,Some(false),week,&[]);
        assert!(!should_sync_usage(&member,Some(false),week,&[]));
        assert!(should_sync_usage(&member,Some(true),week,&[]));
        mark_usage_synced(&mut member,Some(true),week,&[]);
        assert!(!should_sync_usage(&member,Some(true),week,&[]));
        member.open_seconds=24*60*60;
        assert!(!should_sync_usage(&member,Some(true),week,&[]));
        assert!(should_sync_usage(&member,Some(true),week,&features));
        // Failed sends do not update the marker, so the next check retries.
        assert!(should_sync_usage(&member,Some(true),week,&features));
        mark_usage_synced(&mut member,Some(true),week,&features);
        assert!(!should_sync_usage(&member,Some(true),week,&features));
        assert!(should_sync_usage(&member,Some(true),"2026-W42",&[]));
        assert!(should_sync_usage(&member,Some(false),week,&[]));
        mark_usage_synced(&mut member,Some(false),week,&[]);
        assert!(!should_sync_usage(&member,Some(false),week,&[]));
        assert!(should_sync_usage(&member,None,week,&[]));
        mark_usage_synced(&mut member,None,week,&[]);
        assert!(!should_sync_usage(&member,None,week,&[]));
        assert!(should_sync_usage(&member,Some(true),week,&features));
    }

    #[test]
    fn heartbeat_does_not_acknowledge_prompt_status_that_it_did_not_send() {
        for status in ["not_presented","unanswered","postponed"] {
            let mut member=MemberLocal { consent_prompt_state:Some(status.into()), ..Default::default() };
            assert!(should_sync_usage(&member,None,"2026-W43",&[]));
            mark_heartbeat_usage_synced(&mut member,None,"2026-W43",&[]);
            assert!(member.last_usage_sync_status.is_none());
            assert!(should_sync_usage(&member,None,"2026-W43",&[]));
            let mut restored:MemberLocal=serde_json::from_slice(&serde_json::to_vec(&member).unwrap()).unwrap();
            assert!(should_sync_usage(&restored,None,"2026-W43",&[]));
            mark_usage_synced(&mut restored,None,"2026-W43",&[]);
            assert!(!should_sync_usage(&restored,None,"2026-W43",&[]));
            restored.consent_prompt_state=Some("next-state".into());
            mark_heartbeat_usage_synced(&mut restored,None,"2026-W43",&[]);
            assert!(should_sync_usage(&restored,None,"2026-W43",&[]));
        }
        for consent in [true,false] {
            let mut member=MemberLocal::default();
            mark_heartbeat_usage_synced(&mut member,Some(consent),"2026-W43",&[]);
            assert!(!should_sync_usage(&member,Some(consent),"2026-W43",&[]));
        }
    }

    #[test]
    fn daily_history_resends_at_three_hour_interval_but_not_each_five_minute_flush() {
        let mut member=MemberLocal::default(); let features=Vec::new();
        mark_usage_synced(&mut member,Some(true),"2026-W41",&features);
        member.last_usage_sync_at=Some((Utc::now()-Duration::hours(2)).to_rfc3339());
        assert!(!should_sync_usage(&member,Some(true),"2026-W41",&features));
        member.last_usage_sync_at=Some((Utc::now()-Duration::hours(3)).to_rfc3339());
        assert!(should_sync_usage(&member,Some(true),"2026-W41",&features));
    }

    #[test]
    fn usage_consent_sync_progress_survives_restart() {
        let mut member=MemberLocal { open_seconds: 24*60*60, ..Default::default() };
        let features=vec!["note_duplicate".into(),"note_edited".into()];
        mark_usage_synced(&mut member,Some(true),"2026-W41",&features);
        let restored:MemberLocal=serde_json::from_slice(&serde_json::to_vec(&member).unwrap()).unwrap();
        assert!(!should_sync_usage(&restored,Some(true),"2026-W41",&features));
        assert_eq!(restored.open_seconds,24*60*60);
    }

    #[test]
    fn legacy_success_without_a_feature_marker_resends_retained_usage() {
        let member=MemberLocal { last_usage_sync_consent:Some(true), ..Default::default() };
        assert!(should_sync_usage(&member,Some(true),"2026-W41",&vec!["note_edited".into()]));
    }
}

#[cfg(all(test,windows))]
mod tests{use super::*;use chrono::TimeZone;#[test]fn iso_week_key_uses_monday_based_week_year(){assert_eq!(week_key(Utc.with_ymd_and_hms(2027,1,1,0,0,0).unwrap()),"2026-W53");}#[test]fn protected_identity_roundtrip(){let identity=MemberLocal{member_id:uuid::Uuid::new_v4().to_string(),secret:"private-member-secret".into(),general_number:Some(10000),analytics_subject:Some("0123456789abcdef0123456789abcdef".into()),..Default::default()};let bytes=serde_json::to_vec(&identity).unwrap();let protected=protect(&bytes).unwrap();assert!(!protected.windows(identity.secret.len()).any(|w|w==identity.secret.as_bytes()));let restored:MemberLocal=serde_json::from_slice(&unprotect(&protected).unwrap()).unwrap();assert_eq!(restored.analytics_subject,identity.analytics_subject);}#[test]fn protected_file_can_replace_an_existing_identity(){let dir=std::env::temp_dir().join(format!("fusen-member-{}",uuid::Uuid::new_v4()));std::fs::create_dir_all(&dir).unwrap();let target=dir.join("identity.bin");let replacement=dir.join("identity.tmp");std::fs::write(&target,b"old").unwrap();std::fs::write(&replacement,b"new").unwrap();replace_file(&replacement,&target).unwrap();assert_eq!(std::fs::read(&target).unwrap(),b"new");std::fs::remove_dir_all(dir).unwrap();}#[test]fn app_state_never_serializes_member(){let mut state=AppState::default();state.member=Some(MemberLocal{secret:"private-member-secret".into(),..Default::default()});let json=serde_json::to_value(state).unwrap();assert!(json.get("member").is_none());}}

#[cfg(test)]
mod single_setting_tests {
    use super::*;
    #[test]
    fn legacy_choice_is_read_but_never_written() {
        let mut old=serde_json::to_value(MemberLocal::default()).unwrap();
        old["consent"]=false.into();
        old["consent_linked"]=true.into();
        let member: MemberLocal = serde_json::from_value(old).unwrap();
        assert_eq!(member.legacy_consent, Some(false));
        assert!(member.legacy_consent_linked);
        let saved=serde_json::to_value(member).unwrap();
        assert!(saved.get("consent").is_none());
        assert!(saved.get("consent_linked").is_none());
    }
    #[test]
    fn only_the_saved_setting_defines_the_choice() {
        assert_eq!(choice(Some("granted")),Some(true));
        assert_eq!(choice(Some("denied")),Some(false));
        assert_eq!(choice(None),None);
        let mut state=AppState::default();
        state.usage_consent=Some(true);
        assert!(serde_json::to_value(state).unwrap().get("usage_consent").is_none());
    }
}

#[cfg(test)]
mod partner_star_tests {
    use super::*;

    #[test]
    fn partner_stars_are_kept_in_protected_identity_and_exposed_as_camel_case() {
        let member = MemberLocal { partner_stars: 12, ..Default::default() };
        let saved = serde_json::to_vec(&member).unwrap();
        let restored: MemberLocal = serde_json::from_slice(&saved).unwrap();
        assert_eq!(restored.partner_stars, 12);

        let view = serde_json::to_value(restored.view()).unwrap();
        assert_eq!(view["partnerStars"], 12);
        assert!(view.get("partner_stars").is_none());
    }

    #[test]
    fn old_member_identity_without_partner_stars_defaults_to_zero() {
        let mut saved = serde_json::to_value(MemberLocal::default()).unwrap();
        saved.as_object_mut().unwrap().remove("partner_stars");
        let restored: MemberLocal = serde_json::from_value(saved).unwrap();
        assert_eq!(restored.partner_stars, 0);
    }
}

#[cfg(test)]
mod consent_prompt_tests {
    use super::*;
    #[test]
    fn welcome_empty_and_unchanged_saves_do_not_schedule_a_request() {
        assert!(should_remember_note_save(true,false,"my note",""));
        assert!(!should_remember_note_save(false,false,"my note",""));
        assert!(!should_remember_note_save(true,true,"checked welcome","welcome"));
        assert!(!should_remember_note_save(true,false,"   ",""));
        assert!(!should_remember_note_save(true,false,"my note","my note"));
    }
    #[test]
    fn first_day_never_prompts_and_postponement_survives_restart() {
        let now=Utc::now();
        let mut member=MemberLocal::default();
        assert!(!consent_prompt_eligible(&member,now));
        member.first_note_saved_at=Some(now.to_rfc3339());
        assert!(!consent_prompt_eligible(&member,now));
        assert!(!consent_prompt_eligible(&member,now+Duration::hours(24)-Duration::seconds(1)));
        member.first_note_saved_at=Some((now-Duration::hours(24)).to_rfc3339());
        assert!(consent_prompt_eligible(&member,now));
        member.consent_prompt_state=Some("postponed".into());
        member.consent_prompt_postponed_at=Some(now.to_rfc3339());
        let restored:MemberLocal=serde_json::from_slice(&serde_json::to_vec(&member).unwrap()).unwrap();
        assert!(!consent_prompt_eligible(&restored,now+Duration::days(7)-Duration::seconds(1)));
        assert!(consent_prompt_eligible(&restored,now+Duration::days(7)));
    }
    #[test]
    fn unsent_and_explicit_postponement_are_not_the_same() {
        let mut member=MemberLocal::default();
        assert_eq!(consent_status(&member,None),"not_presented");
        assert!(should_sync_usage(&member,None,"2026-W43",&[]));
        mark_usage_synced(&mut member,None,"2026-W43",&[]);
        assert!(!should_sync_usage(&member,None,"2026-W43",&[]));
        member.consent_prompt_state=Some("postponed".into());
        assert!(should_sync_usage(&member,None,"2026-W43",&[]));
        assert_eq!(consent_status(&member,Some(false)),"denied");
        assert_eq!(consent_status(&member,Some(true)),"granted");
    }
    #[test]
    fn local_presence_records_only_once_per_month() {
        let mut state = AppState { member: Some(MemberLocal::default()), ..Default::default() };
        let now = Utc::now();
        assert!(record_local_presence_if_missing(&mut state, "pool_window", now));
        assert!(!record_local_presence_if_missing(&mut state, "pool_window", now));
        assert!(!record_local_presence_if_missing(&mut state, "unknown_feature", now));
        let month = now.with_timezone(&chrono::Local).format("%Y-%m").to_string();
        assert_eq!(state.member.as_ref().unwrap().local_months[&month]["pool_window"], 1);
    }
}
