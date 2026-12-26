//! Project files are opaque local references. Never load plugins or execute a DAW.
use crate::media;
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};
pub const TYPES: &[&str] = &[
    "flp",
    "als",
    "rpp",
    "cpr",
    "npr",
    "song",
    "ptx",
    "aup3",
    "aup",
    "bwproject",
    "logicx",
    "band",
    "sesx",
    "mmp",
    "mmpz",
    "cakewalk",
    "cwp",
    "studio",
    "reason",
];
fn extension(p: &Path) -> String {
    p.extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase()
}
pub fn supported(p: &Path) -> bool {
    TYPES.contains(&extension(p).as_str())
}
fn kind(p: &Path) -> &'static str {
    match extension(p).as_str() {
        "flp" => "FL Studio",
        "als" => "Ableton Live",
        "rpp" => "REAPER",
        "cpr" => "Cubase",
        "npr" => "Nuendo",
        "song" => "Studio One",
        "ptx" => "Pro Tools",
        "aup3" | "aup" => "Audacity",
        "bwproject" => "Bitwig Studio",
        "logicx" => "Logic Pro",
        "band" => "GarageBand",
        "sesx" => "Audition",
        "mmp" | "mmpz" => "LMMS",
        "cwp" | "cakewalk" => "Cakewalk",
        "reason" => "Reason",
        _ => "音乐工程",
    }
}
const AUDIO: &[&str] = &[
    "wav", "flac", "aiff", "m4a", "mp3", "opus", "ogg", "aac", "wma", "ape", "mka",
];
fn modified(p: &Path) -> u64 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
pub fn read(p: &Path) -> Result<Value, String> {
    if !p.is_absolute()
        || !supported(p)
        || p.is_symlink()
        || !(p.is_file() || (p.is_dir() && matches!(extension(p).as_str(), "logicx" | "band")))
    {
        return Err("工程文件已移动或不受支持".into());
    }
    let name = p.file_stem().unwrap_or_default().to_string_lossy();
    let mut row = json!({"title":name,"original":name,"album":"","artist":"","author":"","subtitles":[],"project":{"path":p,"app":kind(p),"modified":modified(p)}});
    for ext in AUDIO {
        let file = p.with_extension(ext);
        if !file.is_file() || file.is_symlink() {
            continue;
        }
        if let Ok(info) = media::inspect(&file) {
            if info["asset"]["audio"] != true || info["asset"]["video"] == true {
                continue;
            }
            row["asset"] = info["asset"].clone();
            row["project"]["export"] = json!(file);
            row["project"]["exported"] = json!(modified(&file));
            for key in ["artist", "author", "album"] {
                row[key] = info[key].clone();
            }
            break;
        }
    }
    Ok(row)
}
#[tauri::command]
pub async fn refresh_project(path: PathBuf) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || read(&path))
        .await
        .map_err(|e| e.to_string())?
}
#[test]
fn opaque_projects() {
    for (name, app) in [
        ("test.flp", "FL Studio"),
        ("mix.ALS", "Ableton Live"),
        ("夜.rpp", "REAPER"),
        ("x.cpr", "Cubase"),
        ("demo.aup3", "Audacity"),
    ] {
        assert!(supported(Path::new(name)));
        assert_eq!(kind(Path::new(name)), app);
    }
    assert!(!supported(Path::new("a.flp.exe")));
    assert!(read(Path::new("missing.flp")).is_err());
}
