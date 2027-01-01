use crate::library;
use std::path::PathBuf;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder,
};

const TRAY_ID: &str = "fermata";

fn restore(app: &AppHandle) -> tauri::Result<()> {
    if let Some(main) = app.get_window("main") {
        main.show()?;
        main.unminimize()?;
        main.set_focus()?;
        if let Some(tray) = app.tray_by_id(TRAY_ID) {
            tray.set_visible(false)?;
        }
    }
    Ok(())
}

fn to_tray(app: &AppHandle) -> Result<(), String> {
    let main = app.get_window("main").ok_or("主窗口已关闭")?;
    let fail = |e: tauri::Error| format!("系统托盘不可用，已保留主窗口。{e}");
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        tray.set_visible(true).map_err(fail)?;
    } else {
        let icon = app
            .default_window_icon()
            .ok_or("缺少托盘图标，已保留主窗口")?;
        let open =
            MenuItem::with_id(app, "restore", "打开 Fermata", true, None::<&str>).map_err(fail)?;
        let quit =
            MenuItem::with_id(app, "quit", "退出 Fermata", true, None::<&str>).map_err(fail)?;
        let menu = Menu::with_items(app, &[&open, &quit]).map_err(fail)?;
        TrayIconBuilder::with_id(TRAY_ID)
            .icon(icon.clone())
            .tooltip("Fermata")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_tray_icon_event(|tray, event| {
                if matches!(
                    event,
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    }
                ) {
                    let _ = restore(tray.app_handle());
                }
            })
            .on_menu_event(|app, event| match event.id.as_ref() {
                "restore" => {
                    let _ = restore(app);
                }
                "quit" => {
                    // Use the same save-and-destroy path as a normal close.
                    if app.emit_to("main", "tray-quit", ()).is_err() {
                        let _ = restore(app);
                    }
                }
                _ => {}
            })
            .build(app)
            .map_err(fail)?;
    }
    // Never hide the only entry point before the icon is available.
    main.hide().map_err(|e| e.to_string())
}

#[cfg(windows)]
fn pin(main: &tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = LOCK.lock().map_err(|_| "窗口置顶暂不可用")?;
    let hwnd = main.hwnd().map_err(|e| e.to_string())?.0;
    // The toolkit can report success for an inactive window without
    // WS_EX_TOPMOST changing. Verify and retry on the owning UI thread.
    main.set_always_on_top(enabled).map_err(|e| e.to_string())?;
    for attempt in 0..5 {
        std::thread::sleep(std::time::Duration::from_millis(80));
        let current = unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST != 0 };
        if current == enabled {
            return Ok(());
        }
        if attempt == 4 {
            break;
        }
        if attempt == 0 && enabled && unsafe { IsIconic(hwnd) == 0 } {
            let _ = main.set_focus();
        }
        let win = main.clone();
        main.run_on_main_thread(move || {
            let Ok(handle) = win.hwnd() else {
                return;
            };
            let z = if enabled {
                HWND_TOPMOST
            } else {
                HWND_NOTOPMOST
            };
            let flags = SWP_NOMOVE | SWP_NOSIZE | if enabled { 0 } else { SWP_NOACTIVATE };
            unsafe {
                SetWindowPos(handle.0, z, 0, 0, 0, 0, flags);
            }
        })
        .map_err(|e| e.to_string())?;
    }
    Err("Windows 未能更改置顶状态，请返回主窗口重试".into())
}
#[cfg(not(windows))]
fn pin(main: &tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    main.set_always_on_top(enabled).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn window_action(
    app: AppHandle,
    action: String,
    enabled: Option<bool>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let main = app.get_webview_window("main").ok_or("主窗口已关闭")?;
        match action.as_str() {
            "pin" => return pin(&main, enabled.unwrap_or(false)),
            "show" => restore(&app),
            "tray" => return to_tray(&app),
            "wheel" => {
                static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
                let Ok(_guard) = LOCK.try_lock() else {
                    return Ok(());
                };
                if let Some(w) = app.get_webview_window("wheel") {
                    w.close()
                } else {
                    WebviewWindowBuilder::new(
                        &app,
                        "wheel",
                        WebviewUrl::App("index.html?wheel".into()),
                    )
                    .title("Fermata · 轮盘")
                    .inner_size(268., 304.)
                    .resizable(false)
                    .decorations(false)
                    .transparent(true)
                    .shadow(false)
                    .always_on_top(true)
                    .skip_taskbar(true)
                    .build()
                    .map(|_| ())
                }
            }
            _ => return Err("不支持的窗口操作".into()),
        }
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn background_file(
    app: AppHandle,
    path: Option<String>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let types = ["png", "jpg", "jpeg", "webp", "gif", "mp4", "webm", "m4v"];
        let input = if let Some(raw) = path {
            if !app.asset_protocol_scope().is_allowed(&raw) && !library::known_background(&raw)? {
                return Err("请重新选择本机背景".into());
            }
            PathBuf::from(raw)
        } else {
            let Some(file) = rfd::FileDialog::new()
                .add_filter("图片或静音视频", &types)
                .pick_file()
            else {
                return Ok(None);
            };
            file
        };
        let ext = input
            .extension()
            .and_then(|v| v.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        if !input.is_absolute()
            || !types.contains(&ext.as_str())
            || input.is_symlink()
            || !input.is_file()
        {
            return Err("无法读取本地背景文件".into());
        }
        // Only grant individual media files, never their parent directory.
        app.asset_protocol_scope()
            .allow_file(&input)
            .map_err(|_| "无法使用此文件作为背景")?;
        Ok(Some(input.to_string_lossy().to_string()))
    })
    .await
    .map_err(|e| e.to_string())?
}
