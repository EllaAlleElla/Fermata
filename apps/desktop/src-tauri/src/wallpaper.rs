//! Only accept wallpaper projects, never arbitrary program or command strings.
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    path::{Component, Path, PathBuf},
};
use tauri::Manager;

type R<T> = Result<T, String>;

#[cfg(windows)]
fn engine() -> R<PathBuf> {
    use std::os::windows::process::CommandExt;
    // Windows PowerShell is used only to inspect the running, signed Steam
    // process. No project path, input, or other user string is evaluated.
    let script = r#"$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
$p=Get-Process -Name wallpaper32,wallpaper64 -ErrorAction SilentlyContinue | Where-Object {$_.Path} | Select-Object -First 1
if(!$p){exit 1}
$s=Get-AuthenticodeSignature -LiteralPath $p.Path
if($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch '^CN=Skutta Software GmbH,'){exit 2}
[Console]::Write($p.Path)"#;
    let system = PathBuf::from(std::env::var_os("SystemRoot").ok_or("无法取得 Windows 目录")?);
    let out =
        std::process::Command::new(system.join(r"System32\WindowsPowerShell\v1.0\powershell.exe"))
            .env_remove("PSModulePath")
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .creation_flags(0x08000000)
            .output()
            .map_err(|_| "无法验证 Wallpaper Engine")?;
    let p = PathBuf::from(
        String::from_utf8_lossy(&out.stdout)
            .trim()
            .trim_start_matches('\u{feff}'),
    );
    if out.status.success()
        && p.is_absolute()
        && !p.is_symlink()
        && matches!(
            p.file_name().and_then(|s| s.to_str()),
            Some("wallpaper32.exe" | "wallpaper64.exe")
        )
    {
        Ok(p)
    } else {
        Err("未找到运行中的 Wallpaper Engine 或无法验证签名，可以手动选择项目".into())
    }
}
#[cfg(not(windows))]
fn engine() -> R<PathBuf> {
    Err("Wallpaper Engine 联动仅在 Windows 可用".into())
}
fn local(base: &Path, entry: &str, allowed: &[&str]) -> Option<PathBuf> {
    let child = Path::new(entry);
    if !child
        .components()
        .all(|v| matches!(v, Component::Normal(_)))
        || entry.contains(':')
        || entry.is_empty()
    {
        return None;
    }
    let p = base.join(child);
    let ext = p.extension()?.to_str()?.to_ascii_lowercase();
    (allowed.contains(&ext.as_str())
        && p.is_file()
        && !p.is_symlink()
        && p.canonicalize()
            .ok()?
            .starts_with(base.canonicalize().ok()?))
    .then_some(p)
}
fn load(p: &Path) -> R<Value> {
    if !p.is_absolute()
        || p.file_name().and_then(|x| x.to_str()) != Some("project.json")
        || p.is_symlink()
        || !p.is_file()
    {
        return Err("请选择壁纸目录内的 project.json".into());
    }
    let dir = p.parent().ok_or("缺少壁纸目录")?;
    let mut raw = String::new();
    fs::File::open(p)
        .and_then(|f| f.take(2_000_000).read_to_string(&mut raw))
        .map_err(|_| "无法读取壁纸配置")?;
    let doc: Value =
        serde_json::from_str(raw.trim_start_matches('\u{feff}')).map_err(|_| "无法识别壁纸配置")?;
    let kind = doc["type"].as_str().unwrap_or("scene").to_ascii_lowercase();
    if !matches!(kind.as_str(), "video" | "scene" | "web" | "image") {
        return Err("不支持应用程序类壁纸".into());
    }
    let file = doc["file"].as_str().unwrap_or("");
    if !Path::new(file)
        .components()
        .all(|v| matches!(v, Component::Normal(_)))
        || file.contains(':')
        || file.is_empty()
    {
        return Err("无效的壁纸资源路径".into());
    }
    let extension = Path::new(file)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let valid = match kind.as_str() {
        "scene" => matches!(extension.as_str(), "json" | "pkg"),
        "web" => matches!(extension.as_str(), "html" | "htm"),
        "video" => matches!(
            extension.as_str(),
            "mp4" | "m4v" | "webm" | "avi" | "mkv" | "mov"
        ),
        "image" => matches!(extension.as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp"),
        _ => false,
    };
    if !valid {
        return Err("壁纸类型与资源格式不匹配".into());
    }
    let original = local(
        dir,
        file,
        &["webm", "mp4", "m4v", "gif", "jpeg", "jpg", "png", "webp"],
    );
    let live = original.is_some();
    let art = original
        .or_else(|| {
            local(
                dir,
                doc["preview"].as_str().unwrap_or(""),
                &["gif", "png", "jpg", "jpeg", "webp", "mp4", "webm"],
            )
        })
        .ok_or("此壁纸没有可用的本地画面或预览图")?;
    let title = doc["title"]
        .as_str()
        .unwrap_or("Wallpaper Engine")
        .chars()
        .take(100)
        .collect::<String>();
    Ok(json!({"project":p,"file":art,"live":live,"kind":kind,"title":title}))
}
fn list() -> R<Value> {
    let exe = engine()?;
    let home = exe.parent().ok_or("未找到壁纸目录")?;
    let mut items = vec![];
    let mut roots = vec![
        home.join("projects/defaultprojects"),
        home.join("projects/myprojects"),
    ];
    if let Some(steam) = home.parent().and_then(Path::parent) {
        roots.push(steam.join("workshop/content/431960"))
    }
    for root in roots {
        if let Ok(entries) = fs::read_dir(root) {
            for entry in entries.flatten().take(1200) {
                let p = entry.path();
                if !p.is_symlink() {
                    if let Ok(data) = load(&p.join("project.json")) {
                        items.push(json!({"title":data["title"],"project":data["project"],"kind":data["kind"]}))
                    }
                }
            }
        }
    }
    Ok(Value::Array(items))
}
#[tauri::command]
pub async fn wallpaper(app: tauri::AppHandle, action: String, path: Option<PathBuf>) -> R<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        if action == "list" {
            return list();
        }
        let path = if action == "choose" {
            let Some(selected) = rfd::FileDialog::new()
                .add_filter("Wallpaper Engine · project.json", &["json"])
                .pick_file()
            else {
                return Ok(Value::Null);
            };
            selected
        } else {
            path.ok_or("请选择壁纸项目")?
        };
        let info = load(&path)?;
        let art = info["file"].as_str().ok_or("壁纸资源不可读")?;
        if action == "apply" {
            if !app.asset_protocol_scope().is_allowed(art)
                && !crate::library::known_background(art)?
            {
                return Err("请先预览这张壁纸".into());
            }
            if !matches!(info["kind"].as_str(), Some("scene" | "video" | "image")) {
                return Err("网页壁纸只显示预览，不自动打开网页内容".into());
            }
            let exe = engine()?;
            let mut cmd = std::process::Command::new(&exe);
            cmd.current_dir(exe.parent().ok_or("程序路径无效")?)
                .args(["-control", "openWallpaper", "-file"])
                .arg(&path);
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000);
            }
            cmd.spawn().map_err(|_| "Wallpaper Engine 未能收到指令")?;
        } else if matches!(action.as_str(), "choose" | "preview") {
            app.asset_protocol_scope()
                .allow_file(art)
                .map_err(|_| "壁纸画面不可用")?;
        } else {
            return Err("不支持此操作".into());
        }
        Ok(info)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[test]
fn scoped_wallpaper_paths() {
    for name in [
        "../cover.jpg",
        "file:///bg.png",
        "C:\\bg.mp4",
        "tool.exe",
        "nested/../../a.jpg",
    ] {
        assert!(local(Path::new("."), name, &["jpg", "mp4", "png"]).is_none());
    }
}
