#![windows_subsystem = "windows"]
mod ai;
mod bili_audio;
mod bili_player;
mod cache;
mod desktop;
mod library;
mod media;
mod player;
mod projects;
mod sources;
mod wallpaper;
#[cfg(debug_assertions)]
use serde_json::json;
use std::sync::Mutex;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
fn float_window(app: &tauri::AppHandle) -> tauri::Result<tauri::WebviewWindow> {
    WebviewWindowBuilder::new(app, "lyrics", WebviewUrl::App("index.html?float".into()))
        .title("Fermata · 桌面歌词")
        .inner_size(580., 112.)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .shadow(false)
        .skip_taskbar(true)
        .build()
}
#[tauri::command]
async fn floating(app: tauri::AppHandle) -> Result<(), String> {
    // Building WebView2 on the synchronous invoke thread can deadlock Windows.
    static TOGGLING: std::sync::Mutex<()> = std::sync::Mutex::new(());
    tauri::async_runtime::spawn_blocking(move || {
        let Ok(_guard) = TOGGLING.try_lock() else {
            return Ok(());
        };
        if let Some(w) = app.get_webview_window("lyrics") {
            w.close().map_err(|e| e.to_string())?
        } else {
            float_window(&app).map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(debug_assertions)]
fn probe(app: tauri::AppHandle, path: std::path::PathBuf) {
    use std::{fs, thread, time::Duration};
    let out = path.with_file_name("probe.json");
    let run = || -> Result<serde_json::Value, String> {
        let state = app.state::<player::Engine>();
        let float = float_window(&app).map_err(|e| e.to_string())?;
        let top = float.is_always_on_top().map_err(|e| e.to_string())?;
        let no_frame = !float.is_decorated().map_err(|e| e.to_string())?;
        let load = |file: &std::path::Path| {
            player::with(&state, |p| {
                p.place([40, 80, 480, 270]);
                p.command(&["loadfile", file.to_str().unwrap(), "replace"])?;
                p.command(&["set", "pause", "no"])
            })
        };
        load(&path)?;
        let mut video = json!(null);
        for _ in 0..80 {
            thread::sleep(Duration::from_millis(100));
            video = player::with(&state, |p| Ok(p.status()))?;
            if video["time"].as_f64().unwrap_or_default() >= 0.5 {
                break;
            }
        }
        let visible = player::with(&state, |p| {
            p.command(&["set", "pause", "yes"])?;
            p.command(&["seek", "3", "absolute+exact"])?;
            Ok(p.visible())
        })?;
        thread::sleep(Duration::from_millis(500));
        let seek = player::with(&state, |p| Ok(p.status()))?;
        std::thread::sleep(Duration::from_millis(1200));
        let wav = path.with_extension("wav");
        load(&wav)?;
        thread::sleep(Duration::from_millis(1000));
        let audio = player::with(&state, |p| Ok(p.status()))?;
        Ok(
            json!({"topmost":top,"frameless":no_frame,"visible":visible,"video":video,"seek":seek,"audio":audio}),
        )
    };
    let r = run().unwrap_or_else(|e| json!({"error":e}));
    fs::write(out, r.to_string()).unwrap();
    app.exit(0)
}
fn main() {
    #[cfg(windows)]
    {
        // WebView2 cannot tell that a separate libmpv instance is playing.
        // Its timers drive cuts, lyrics and listening stats even when hidden.
        // Append before creating any webviews, keeping the host's own arguments.
        const KEY: &str = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";
        let mut args = std::env::var_os(KEY).unwrap_or_default();
        args.push(" --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows");
        std::env::set_var(KEY, args);
    }
    let commands: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
        player::control,
        bili_player::web_control,
        bili_audio::prepare_audio,
        bili_audio::start_audio,
        cache::audio_cache,
        bili_audio::bili_cc,
        ai::models,
        floating,
        desktop::window_action,
        desktop::background_file,
        wallpaper::wallpaper,
        library::browser_stats,
        sources::bilibili,
        sources::original,
        library::load_library,
        library::save_library,
        library::inbox,
        media::pick_media,
        projects::refresh_project,
        media::play_file,
        media::artwork,
        media::waveform,
        media::subtitle_files,
        ai::secret,
        ai::propose_recipe,
        ai::analyze
    ];
    tauri::Builder::default()
        .setup(|app| {
            let main = app.get_webview_window("main").unwrap();
            if let Ok(Some(monitor)) = main.current_monitor() {
                let work = monitor
                    .work_area()
                    .size
                    .to_logical::<f64>(monitor.scale_factor());
                let width = (work.width - 48.0).clamp(860.0, 1180.0);
                let height = (work.height - 54.0).clamp(580.0, 780.0);
                main.set_size(tauri::LogicalSize::new(width, height))?;
                main.center()?;
            }
            let engine = player::Player::open(&main)
                .map_err(|e| eprintln!("{e}"))
                .ok();
            app.manage(Mutex::new(engine));
            app.manage(library::Library(library::root()));
            #[cfg(debug_assertions)]
            if let Some(path) = std::env::var_os("FERMATA_PROBE") {
                let handle = app.handle().clone();
                std::thread::spawn(move || probe(handle, path.into()));
            }
            Ok(())
        })
        .on_window_event(|w, e| {
            if w.label() == "main" && matches!(e, tauri::WindowEvent::Destroyed) {
                w.app_handle().exit(0)
            }
        })
        .invoke_handler(move |invoke| {
            if !matches!(
                invoke.message.webview().label(),
                "main" | "lyrics" | "wheel"
            ) {
                invoke.resolver.reject("此网页无权访问本机");
                return true;
            }
            commands(invoke)
        })
        .run(tauri::generate_context!())
        .expect("无法启动 Fermata");
}
