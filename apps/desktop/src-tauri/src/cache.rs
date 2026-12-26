use crate::{bili_audio, library, media, sources};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs,
    io::{Read, Write},
    net::{IpAddr, ToSocketAddrs},
    path::PathBuf,
    sync::{LazyLock, Mutex},
    time::Duration,
};
use tauri::Emitter;
use url::Url;
type R<T> = Result<T, String>;

// Resolve once inside the transport. Only the local test fixture may use loopback.
fn public_ip(ip: IpAddr) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(a) => {
            let [x, y, z, _] = a.octets();
            !(a.is_private()
                || a.is_loopback()
                || a.is_link_local()
                || a.is_documentation()
                || x == 0
                || x >= 224
                || x == 100 && (64..=127).contains(&y)
                || x == 192 && y == 0 && z == 0
                || x == 198 && matches!(y, 18 | 19))
        }
        IpAddr::V6(a) => {
            let [x, y, ..] = a.segments();
            (0x2000..0x4000).contains(&x)
                && x != 0x2002
                && !(x == 0x2001 && (y < 0x200 || y == 0xdb8))
        }
    }
}
fn direct(raw: &str) -> R<ureq::Response> {
    let u = Url::parse(raw).map_err(|_| "音频地址无效")?;
    #[cfg(debug_assertions)]
    let u = match sources::fixture() {
        Some(base) if u.origin().ascii_serialization() == "https://audio.fermata.test" => {
            Url::parse(&format!("{base}{}", u.path())).map_err(|_| "无效的测试地址")?
        }
        _ => u,
    };
    let fixture = sources::fixture().is_some_and(|s| s == u.origin().ascii_serialization());
    if (!fixture && (u.scheme() != "https" || u.port().is_some() || u.domain().is_none()))
        || !u.username().is_empty()
        || u.password().is_some()
        || u.fragment().is_some()
        || u.query().is_some()
        || raw.len() > 2048
    {
        return Err("请用不含账号、参数和片段的公开 HTTPS 音频文件地址".into());
    }
    let r = ureq::AgentBuilder::new()
        .redirects(0)
        .timeout(Duration::from_secs(240))
        .resolver(move |addr: &str| {
            addr.to_socket_addrs()
                .map(|ips| ips.filter(|s| fixture || public_ip(s.ip())).collect())
        })
        .build()
        .get(u.as_str())
        .set("Accept", "audio/*")
        .call()
        .map_err(|_| "无法获取音频文件，请检查地址与访问权限")?;
    let mime = r.content_type().to_ascii_lowercase();
    if r.status() != 200
        || !matches!(
            mime.as_str(),
            "audio/flac"
                | "audio/x-flac"
                | "audio/mpeg"
                | "audio/wav"
                | "audio/x-wav"
                | "audio/wave"
                | "audio/mp4"
                | "audio/ogg"
                | "audio/opus"
                | "audio/aac"
        )
    {
        return Err("只接受可直接下载的音频文件，不支持网页、视频或重定向".into());
    }
    Ok(r)
}
fn key_kind(key: &str) -> R<bool> {
    if sources::valid_id(key) {
        return Ok(true);
    }
    if key.len() != 36
        || !key.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
    {
        return Err("缓存编号无效".into());
    }
    Ok(false)
}
const MAX_BYTES: u64 = 512 * 1024 * 1024;
struct PendingFile(PathBuf);
impl Drop for PendingFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
fn checked(path: &PathBuf) -> R<Value> {
    let mut asset = media::inspect(path)?["asset"].take();
    if asset["audio"] != true
        || asset["video"] != false
        || asset["duration"].as_f64().unwrap_or(0.) <= 0.
    {
        return Err("资源未通过纯音频检查，已取消缓存".into());
    }
    asset["cached"] = json!(true);
    asset["bytes"] = json!(fs::metadata(path).map_err(|e| e.to_string())?.len());
    Ok(asset)
}
fn cache_file(bvid: &str) -> R<PathBuf> {
    let bili = key_kind(bvid)?;
    let dir = library::root().join(if bili { "bili-audio" } else { "offline-audio" });
    fs::create_dir_all(&dir).map_err(|_| "无法创建缓存目录")?;
    if dir.is_symlink() {
        return Err("不支持重定向的缓存目录".into());
    }
    let ext = if bili { "m4a" } else { "mka" };
    let target = dir.join(format!("{bvid}.{ext}"));
    if target.is_symlink() {
        return Err("缓存路径异常".into());
    }
    Ok(target)
}
fn cache(
    app: tauri::AppHandle,
    bvid: String,
    remove: bool,
    local: Option<String>,
    url: Option<String>,
) -> R<Value> {
    let target = cache_file(&bvid)?;
    if remove {
        if target.is_file() {
            fs::remove_file(&target).map_err(|_| "未能清除缓存，请先停止播放")?
        }
        return Ok(Value::Null);
    }
    if target.is_file() {
        return checked(&target);
    }
    let bili = key_kind(&bvid)?;
    let ext = if bili { "m4a" } else { "mka" };
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let part = target.with_file_name(format!("{bvid}.{}.{stamp}.part.{ext}", std::process::id()));
    if part.exists() || part.is_symlink() {
        return Err("临时文件冲突".into());
    }
    let temp = PendingFile(part);
    if bili {
        let resp = bili_audio::download(&bvid)?;
        transfer(&app, &bvid, resp, &temp)?;
    } else if let Some(raw) = url {
        let resp = direct(&raw)?;
        let input = PendingFile(temp.0.with_extension("source"));
        transfer(&app, &bvid, resp, &input)?;
        media::copy_audio(&input.0, &temp.0, true)?;
    } else {
        let input = PathBuf::from(local.ok_or("请选择本地音视频")?);
        media::copy_audio(&input, &temp.0, false)?;
    }
    let mut asset = checked(&temp.0)?;
    if asset["bytes"].as_u64().unwrap_or_default() > MAX_BYTES {
        return Err("音频缓存超过 512 MiB".into());
    }
    fs::rename(&temp.0, &target).map_err(|_| "无法保存缓存")?;
    asset["path"] = json!(target);
    Ok(asset)
}
fn transfer(app: &tauri::AppHandle, bvid: &str, resp: ureq::Response, temp: &PendingFile) -> R<()> {
    let size = resp
        .header("Content-Length")
        .and_then(|s| s.parse::<u64>().ok())
        .ok_or("原站未返回文件大小，已取消缓存")?;
    if !(32..=MAX_BYTES).contains(&size) {
        return Err("音轨大小异常或超过单首 512 MiB 上限".into());
    }
    let mut src = resp.into_reader();
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp.0)
        .map_err(|_| "无法创建临时缓存")?;
    let mut buf = [0; 65536];
    let mut saved = 0u64;
    let mut last = 0;
    loop {
        let n = src
            .read(&mut buf)
            .map_err(|_| "音频传输中断，未保留不完整缓存")?;
        if n == 0 {
            break;
        }
        saved += n as u64;
        if saved > size {
            return Err("音频长度异常".into());
        }
        file.write_all(&buf[..n])
            .map_err(|_| "缓存写入失败，请检查剩余空间")?;
        let percent = saved * 100 / size;
        if percent > last {
            let _ = app.emit_to(
                "main",
                "audio-progress",
                json!({"bvid":bvid,"percent":percent}),
            );
            last = percent;
        }
    }
    if saved != size {
        return Err("音频不完整，已取消缓存".into());
    }
    file.sync_all().map_err(|_| "缓存写入失败")?;
    Ok(())
}
#[tauri::command]
pub async fn audio_cache(
    app: tauri::AppHandle,
    bvid: String,
    remove: bool,
    local: Option<String>,
    url: Option<String>,
) -> R<Value> {
    static JOBS: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(|| Mutex::new(HashSet::new()));
    tauri::async_runtime::spawn_blocking(move || {
        if !JOBS
            .lock()
            .map_err(|_| "缓存状态异常")?
            .insert(bvid.clone())
        {
            return Err("正在处理此曲目的缓存".into());
        }
        let result = cache(app, bvid.clone(), remove, local, url);
        if let Ok(mut jobs) = JOBS.lock() {
            jobs.remove(&bvid);
        }
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

#[test]
fn scoped_targets() {
    assert!(cache_file("../escape").is_err());
    assert!(key_kind("../../foo").is_err());
    assert_eq!(key_kind("60e1af90-80af-4fcc-a651-ad7e9cfe830b"), Ok(false));
    for ip in [
        "127.0.0.1",
        "169.254.10.1",
        "::1",
        "::ffff:192.168.1.1",
        "fe80::1",
        "100.64.0.1",
    ] {
        assert!(!public_ip(ip.parse().unwrap()))
    }
    assert!(direct("http://example.org/file.mp3").is_err());
    assert!(direct("https://example.org/test?key=secret").is_err());
}
