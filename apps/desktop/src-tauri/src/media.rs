use crate::{library, player, projects};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::Command,
};
type R<T> = Result<T, String>;
const TYPES: &[&str] = &[
    "mp3", "flac", "wav", "ogg", "oga", "opus", "aiff", "aac", "m4a", "mka", "wma", "ape", "mp4",
    "mkv", "mov", "webm", "avi", "m4v", "flv", "ts",
];
fn command(name: &str) -> Command {
    // Prefer the tools beside Fermata when installed. A source checkout uses PATH.
    let tool = std::env::current_exe()
        .ok()
        .and_then(|exe| {
            Some(
                exe.parent()?
                    .join(format!("{}{}", name, std::env::consts::EXE_SUFFIX)),
            )
        })
        .filter(|p| p.is_file());
    let mut cmd = Command::new(tool.unwrap_or_else(|| PathBuf::from(name)));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd
}
fn supported(p: &Path) -> bool {
    p.extension()
        .and_then(|s| s.to_str())
        .is_some_and(|e| TYPES.contains(&e.to_ascii_lowercase().as_str()))
}
fn scan(p: &Path, out: &mut Vec<PathBuf>, errors: &mut Vec<String>) {
    if p.is_symlink() {
        return;
    }
    if projects::supported(p)
        && (p.is_file()
            || matches!(
                p.extension()
                    .and_then(|s| s.to_str())
                    .map(str::to_lowercase)
                    .as_deref(),
                Some("logicx" | "band")
            ))
    {
        out.push(p.to_owned());
    } else if p.is_dir() {
        if let Ok(dir) = fs::read_dir(p) {
            for e in dir.flatten() {
                scan(&e.path(), out, errors)
            }
        } else {
            errors.push(format!("无法读取 {}", p.display()))
        }
    } else if supported(p) {
        out.push(p.to_owned())
    }
}
fn subtitle(p: &Path, index: usize) -> Option<Value> {
    let s = command("ffmpeg")
        .args([
            "-nostdin",
            "-v",
            "error",
            "-protocol_whitelist",
            "file,pipe",
            "-i",
        ])
        .arg(p)
        .args(["-map", &format!("0:{index}"), "-f", "srt", "pipe:1"])
        .output()
        .ok()?;
    if !s.status.success() || s.stdout.len() > 2_000_000 {
        return None;
    }
    let raw = String::from_utf8_lossy(&s.stdout);
    (!raw.is_empty()).then(|| json!({"name":format!("内置字幕 {}",index),"text":raw}))
}
pub(super) fn inspect(p: &Path) -> R<Value> {
    if !p.is_file() || !supported(p) {
        return Err("文件不存在或类型不支持".into());
    }
    let raw = command("ffprobe")
        .args([
            "-v",
            "error",
            "-protocol_whitelist",
            "file,pipe",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            "-i",
        ])
        .arg(p)
        .output()
        .map_err(|_| "找不到 ffprobe，请确认 FFmpeg 已加入 PATH")?;
    if !raw.status.success() {
        return Err("媒体损坏或格式无法识别".into());
    }
    let data: Value = serde_json::from_slice(&raw.stdout).map_err(|e| e.to_string())?;
    let info = &data["format"];
    let mut video = false;
    let mut audio = false;
    let mut subs = Vec::new();
    let mut cover = false;
    for s in data["streams"].as_array().ok_or("没有媒体流")? {
        match s["codec_type"].as_str() {
            Some("video") if s["disposition"]["attached_pic"] == 1 => cover = true,
            Some("video") => video = true,
            Some("audio") => audio = true,
            Some("subtitle") => {
                if let Some(id) = s["index"].as_u64() {
                    if let Some(v) = subtitle(p, id as usize) {
                        subs.push(v)
                    }
                }
            }
            _ => (),
        }
    }
    if !video && !audio {
        return Err("没有可播放的音视频轨道".into());
    }
    let tags = info["tags"].as_object();
    let tag = |name: &str| {
        tags.and_then(|t| t.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)))
            .and_then(|(_, v)| v.as_str())
            .unwrap_or("")
    };
    let name = p.file_stem().unwrap_or_default().to_string_lossy();
    let duration = info["duration"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or_default();
    Ok(
        json!({"title":if tag("title").is_empty(){&*name}else{tag("title")},"original":name,"artist":tag("artist"),"author":tag("composer"),"album":tag("album"),"subtitles":subs,
 "asset":{"path":p,"video":video,"audio":audio,"duration":duration,"cover":cover}}),
    )
}
// Copy one audio stream without decoding it. Never open an input for writing.
pub(super) fn copy_audio(input: &Path, output: &Path, direct: bool) -> R<()> {
    if !input.is_absolute() || !input.is_file() || (!direct && !supported(input)) || input == output
    {
        return Err("音频来源无效或已移动".into());
    }
    let mut cmd = command("ffmpeg");
    cmd.args([
        "-nostdin",
        "-v",
        "error",
        "-xerror",
        "-n",
        "-protocol_whitelist",
        "file",
    ]);
    if direct {
        cmd.args([
            "-format_whitelist",
            "mov,mp4,m4a,3gp,3g2,mj2,ogg,wav,flac,mp3,aac",
        ]);
    }
    cmd.arg("-i").arg(input);
    if direct {
        // Reject video masquerading as audio in cache::checked, even if MIME is wrong.
        cmd.args(["-map", "0:V?"]);
    }
    let status = cmd
        .args([
            "-map",
            "0:a:0",
            "-c",
            "copy",
            "-map_metadata",
            "-1",
            "-map_chapters",
            "-1",
            "-fs",
            "539000000",
            "-f",
            "matroska",
        ])
        .arg(output)
        .output()
        .map_err(|_| "找不到 FFmpeg，无法提取音轨")?;
    if !status.status.success() {
        return Err("无法无损提取音轨，请检查媒体格式、可用空间及文件完整性".into());
    }
    Ok(())
}
fn batch(files: Vec<PathBuf>) -> Value {
    let mut all = vec![];
    let mut errors = vec![];
    let mut rows = vec![];
    for p in files {
        scan(&p, &mut all, &mut errors)
    }
    all.sort();
    all.dedup();
    let mut attached = std::collections::HashSet::new();
    // Group project and its sidecar when the user drops both together.
    for p in all.iter().filter(|p| projects::supported(p)) {
        match projects::read(p) {
            Ok(row) => {
                if let Some(path) = row["asset"]["path"].as_str() {
                    attached.insert(path.to_lowercase());
                }
                rows.push(row)
            }
            Err(e) => errors.push(e),
        }
    }
    for p in all {
        if projects::supported(&p) || attached.contains(&p.to_string_lossy().to_lowercase()) {
            continue;
        }
        match inspect(&p) {
            Ok(v) => rows.push(v),
            Err(e) => errors.push(format!(
                "{} · {e}",
                p.file_name().unwrap_or_default().to_string_lossy()
            )),
        }
    }
    json!({"rows":rows,"errors":errors})
}
#[tauri::command]
pub async fn pick_media(kind: String, paths: Vec<PathBuf>) -> R<Value> {
    let files = match kind.as_str() {
        "projects" => rfd::AsyncFileDialog::new()
            .add_filter("音乐制作工程", projects::TYPES)
            .pick_files()
            .await
            .unwrap_or_default()
            .into_iter()
            .map(|p| p.path().to_owned())
            .collect(),
        "files" => rfd::AsyncFileDialog::new()
            .add_filter("音频与视频", TYPES)
            .pick_files()
            .await
            .unwrap_or_default()
            .into_iter()
            .map(|p| p.path().to_owned())
            .collect(),
        "folder" => rfd::AsyncFileDialog::new()
            .pick_folder()
            .await
            .map(|p| p.path().to_owned())
            .into_iter()
            .collect(),
        "drop" => paths,
        "demo" => {
            let dir = library::root().join("Examples");
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let p = dir.join("潮汐来信.wav");
            if !p.exists() {
                demo(&p).map_err(|e| e.to_string())?
            }
            vec![p]
        }
        _ => return Err("请选择音频文件或文件夹".into()),
    };
    tauri::async_runtime::spawn_blocking(move || Ok(batch(files)))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn subtitle_files() -> R<Value> {
    let files = rfd::AsyncFileDialog::new()
        .add_filter("歌词与字幕", &["lrc", "vtt", "srt", "txt", "bcc", "json"])
        .pick_files()
        .await
        .unwrap_or_default();
    let mut items = vec![];
    for f in files {
        let mut bytes = Vec::new();
        fs::File::open(f.path())
            .map_err(|e| e.to_string())?
            .take(2_000_001)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() > 2_000_000 {
            return Err("字幕文件超过 2 MB".into());
        }
        items.push(json!({"name":f.file_name(),"text":String::from_utf8(bytes).map_err(|_|"请使用 UTF-8 编码的歌词")?}))
    }
    Ok(Value::Array(items))
}
#[tauri::command]
pub async fn play_file(
    state: tauri::State<'_, player::Engine>,
    path: String,
    video: bool,
    at: f64,
    paused: Option<bool>,
) -> R<()> {
    let p = Path::new(&path);
    if !p.is_file() || !p.is_absolute() || !supported(p) {
        return Err("本地文件已移动或无法读取".into());
    }
    player::with(&state, |player| {
        player.command(&["set", "loop-file", "no"])?;
        player.command(&["set", "vid", if video { "auto" } else { "no" }])?;
        player.command(&[
            "loadfile",
            &path,
            "replace",
            "-1",
            &format!("start={:.3}", at.max(0.)),
        ])?;
        player.command(&[
            "set",
            "pause",
            if paused == Some(true) { "yes" } else { "no" },
        ])?;
        player.path = path;
        Ok(())
    })
}
#[tauri::command]
pub async fn artwork(path: String) -> R<String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !supported(Path::new(&path)) || !Path::new(&path).is_file() {
            return Err("文件不可用".into());
        }
        let out = command("ffmpeg")
            .args([
                "-nostdin",
                "-v",
                "error",
                "-protocol_whitelist",
                "file,pipe",
                "-i",
            ])
            .arg(path)
            .args([
                "-frames:v",
                "1",
                "-vf",
                "scale=520:520:force_original_aspect_ratio=decrease",
                "-f",
                "image2pipe",
                "-vcodec",
                "mjpeg",
                "pipe:1",
            ])
            .output()
            .map_err(|e| e.to_string())?;
        if !out.status.success() || out.stdout.is_empty() {
            return Ok(String::new());
        }
        Ok(format!(
            "data:image/jpeg;base64,{}",
            STANDARD.encode(out.stdout)
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn waveform(path: String, duration: f64) -> R<Vec<f64>> {
    tauri::async_runtime::spawn_blocking(move || {
        if !supported(Path::new(&path)) || !Path::new(&path).is_file() {
            return Err("文件不可用".into());
        }
        let rate = (500000. / duration.max(0.1)).clamp(120., 8000.).round() as usize;
        let out = command("ffmpeg")
            .args([
                "-nostdin",
                "-v",
                "error",
                "-protocol_whitelist",
                "file,pipe",
                "-i",
            ])
            .arg(path)
            .args([
                "-vn",
                "-ac",
                "1",
                "-ar",
                &rate.to_string(),
                "-t",
                &duration.clamp(1., 14400.).to_string(),
                "-f",
                "s16le",
                "pipe:1",
            ])
            .output()
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            return Err("无法读取音频波形".into());
        }
        let mut bins = vec![0.0f64; 640];
        let size = out.stdout.len() / 2;
        for (i, pair) in out.stdout.chunks_exact(2).enumerate() {
            let j = i * 640 / size;
            bins[j] = bins[j].max(i16::from_le_bytes([pair[0], pair[1]]).unsigned_abs() as f64);
        }
        let peak = bins.iter().cloned().fold(1f64, f64::max);
        Ok(bins.into_iter().map(|v| (v / peak).sqrt()).collect())
    })
    .await
    .map_err(|e| e.to_string())?
}
fn demo(path: &Path) -> std::io::Result<()> {
    let sr = 22050u32;
    let mut samples = vec![0f32; sr as usize * 20];
    for (k, notes) in [
        [50, 57, 62, 66, 69, 73],
        [47, 54, 59, 62, 66, 69],
        [43, 50, 55, 59, 62, 69],
        [45, 52, 57, 61, 64, 71],
        [50, 57, 62, 66, 69, 74],
    ]
    .iter()
    .enumerate()
    {
        let mut play = |t: f32, key: i32, d: f32, amp: f32| {
            let w = std::f32::consts::TAU * 440. * 2f32.powf((key as f32 - 69.) / 12.);
            let start = ((4. * k as f32 + t) * sr as f32) as usize;
            for (j, s) in samples
                .iter_mut()
                .skip(start)
                .take((d * sr as f32) as usize)
                .enumerate()
            {
                let x = j as f32 / sr as f32;
                let z = x * w;
                *s += amp
                    * (z.sin() + 0.19 * (z * 2.002).sin() + 0.1 * (z * 3.013).sin())
                    * (x * 75.).min(1.)
                    * (-3.7 * x / d).exp()
                    * (18. * (d - x)).min(1.);
            }
        };
        play(0., notes[0], 4., 0.1);
        for (j, n) in [2, 3, 4, 5, 3, 4, 2, 1].iter().enumerate() {
            play(j as f32 * 0.5, notes[*n], 1.72, 0.105)
        }
        for (j, n) in [5, 4, 3, 4].iter().enumerate() {
            play([0., 0.75, 1.5, 2.5][j], notes[*n] + 12, 1.8, 0.055)
        }
    }
    let size = samples.len() as u32 * 2;
    let mut buf = b"RIFF".to_vec();
    buf.extend((36 + size).to_le_bytes());
    buf.extend(b"WAVEfmt ");
    for n in [16u32, 65537, sr, sr * 2, 1048578] {
        buf.extend(n.to_le_bytes())
    }
    buf.extend(b"data");
    buf.extend(size.to_le_bytes());
    for a in samples {
        buf.extend(((a * 30000.) as i16).to_le_bytes())
    }
    fs::write(path, buf)
}
