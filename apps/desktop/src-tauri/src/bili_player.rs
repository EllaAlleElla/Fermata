//! The external player lives in its own restricted child webview. All commands
//! originate in the local UI. Never interpolate media titles or page content.
use serde_json::{json, Value};
use std::{sync::mpsc, time::Duration};
use tauri::{
    webview::{NewWindowResponse, WebviewBuilder},
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl,
};
type R = Result<Value, String>;
const LABEL: &str = "bili";
fn empty() -> Value {
    json!({"time":0,"duration":0,"paused":true,"ended":false,"idle":true,"volume":0,"width":0})
}
fn run(
    app: AppHandle,
    op: &str,
    bvid: Option<String>,
    value: Option<f64>,
    rect: Option<[i32; 4]>,
    at: Option<f64>,
    paused: Option<bool>,
) -> R {
    let value = value.filter(|n| n.is_finite()).unwrap_or(0.);
    let child = app.get_webview(LABEL);
    let msg = |e: tauri::Error| e.to_string();
    if op == "stop" {
        if let Some(child) = child {
            child.close().map_err(msg)?;
        }
        return Ok(empty());
    }
    if op == "open" {
        let bv = bvid
            .filter(|id| crate::sources::valid_id(id))
            .ok_or("视频编号无效")?;
        let url = url::Url::parse(&format!(
            "https://player.bilibili.com/player.html?bvid={bv}&p=1&danmaku=0&autoplay=0&muted=0"
        ))
        .map_err(|_| "原站地址无效")?;
        if let Some(child) = child {
            child.close().map_err(msg)?;
        }
        let builder = WebviewBuilder::new(LABEL, WebviewUrl::External(url.clone()))
            .on_navigation(move |target| target == &url)
            .on_new_window(|_, _| NewWindowResponse::Deny)
            .on_download(|_, _| false)
            .initialization_script(format!(
                "({})({},{},{})",
                include_str!("bili.js"),
                value.clamp(0., 100.),
                at.filter(|x| x.is_finite()).unwrap_or(0.).max(0.),
                paused.unwrap_or(false)
            ));
        let main = app.get_window("main").ok_or("播放器窗口已关闭")?;
        main.add_child(
            builder,
            PhysicalPosition::new(-4096, 0),
            PhysicalSize::new(640u32, 360u32),
        )
        .map_err(msg)?;
        return Ok(empty());
    }
    let Some(child) = child else {
        return Err("内嵌播放器已关闭".into());
    };
    match op {
        "video" => return Ok(empty()),
        "rect" => {
            let [x, y, w, h] = rect.ok_or("缺少画面位置")?;
            let (x, y, w, h) = if w <= 0 || h <= 0 {
                (-4096, 0, 640u32, 360u32)
            } else {
                (x.max(0), y.max(0), w.min(16000) as u32, h.min(16000) as u32)
            };
            child
                .set_bounds(tauri::Rect {
                    position: PhysicalPosition::new(x, y).into(),
                    size: PhysicalSize::new(w, h).into(),
                })
                .map_err(msg)?;
            return Ok(empty());
        }
        "pause" | "seek" | "speed" | "volume" | "status" => (),
        _ => return Err("不支持此操作".into()),
    }
    let (tx, rx) = mpsc::channel();
    child
        .eval_with_callback(
            format!("window.__fermataTransport?.('{op}',{value})"),
            move |raw| {
                let _ = tx.send(raw);
            },
        )
        .map_err(msg)?;
    let raw = rx
        .recv_timeout(Duration::from_millis(2200))
        .map_err(|_| "内嵌播放器无响应，可重试或手动打开原站")?;
    let v: Value = serde_json::from_str(&raw).unwrap_or_default();
    if v["error"] == true {
        return Err("原站未能播放，请检查网络和视频权限，或手动打开原站".into());
    }
    if !v["time"].is_number()
        || !v["duration"].is_number()
        || !v["paused"].is_boolean()
        || !v["ended"].is_boolean()
        || !v["idle"].is_boolean()
    {
        return Ok(empty());
    }
    Ok(
        json!({"time":v["time"],"duration":v["duration"],"paused":v["paused"],"idle":v["idle"],"ended":v["ended"],"width":v["width"].as_u64().unwrap_or(0),"volume":v["volume"].as_f64().unwrap_or(0.)}),
    )
}
#[tauri::command]
pub async fn web_control(
    app: AppHandle,
    op: String,
    bvid: Option<String>,
    value: Option<f64>,
    rect: Option<[i32; 4]>,
    at: Option<f64>,
    paused: Option<bool>,
) -> R {
    tauri::async_runtime::spawn_blocking(move || run(app, &op, bvid, value, rect, at, paused))
        .await
        .map_err(|e| e.to_string())?
}
