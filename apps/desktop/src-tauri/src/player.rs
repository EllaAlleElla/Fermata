use libloading::Library;
use serde_json::{json, Value};
use std::{
    ffi::{c_char, c_void, CStr, CString},
    sync::Mutex,
};
type Handle = *mut c_void;
type R<T> = Result<T, String>;
pub struct Player {
    handle: Handle,
    lib: Library,
    surface: isize,
    pub path: String,
}
// libmpv's synchronous client API is thread-safe. Access to one client is serialized by Engine.
unsafe impl Send for Player {}
pub type Engine = Mutex<Option<Player>>;
impl Drop for Player {
    fn drop(&mut self) {
        unsafe {
            if let Ok(close) = self
                .lib
                .get::<unsafe extern "C" fn(Handle)>(b"mpv_terminate_destroy\0")
            {
                close(self.handle)
            }
        }
    }
}
fn cs(s: &str) -> R<CString> {
    CString::new(s).map_err(|_| "路径含无效字符".into())
}
impl Player {
    pub fn open(main: &tauri::WebviewWindow) -> R<Self> {
        #[cfg(windows)]
        let surface = unsafe {
            use windows_sys::{core::w, Win32::UI::WindowsAndMessaging::*};
            let hwnd = CreateWindowExW(
                0,
                w!("STATIC"),
                std::ptr::null(),
                WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS,
                0,
                0,
                320,
                180,
                main.hwnd().map_err(|e| e.to_string())?.0 as _,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null(),
            );
            if hwnd.is_null() {
                return Err("无法创建视频窗口".into());
            }
            hwnd as isize
        };
        #[cfg(not(windows))]
        let surface = 0;
        let path = std::env::var_os("FERMATA_MPV")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| {
                std::env::current_exe()
                    .unwrap()
                    .with_file_name("libmpv-2.dll")
            });
        unsafe {
            let lib = Library::new(path).map_err(|e| format!("无法加载 libmpv-2.dll，{e}"))?;
            let handle = lib
                .get::<unsafe extern "C" fn() -> Handle>(b"mpv_create\0")
                .map_err(|e| e.to_string())?();
            if handle.is_null() {
                return Err("播放器初始化失败".into());
            }
            let p = Player {
                handle,
                lib,
                surface,
                path: String::new(),
            };
            let set = p
                .lib
                .get::<unsafe extern "C" fn(Handle, *const c_char, *const c_char) -> i32>(
                    b"mpv_set_option_string\0",
                )
                .map_err(|e| e.to_string())?;
            for (k, v) in [
                ("wid", surface.to_string().as_str()),
                ("config", "no"),
                ("ytdl", "no"),
                ("load-scripts", "no"),
                ("input-default-bindings", "no"),
                ("idle", "yes"),
                ("keep-open", "yes"),
                ("osc", "no"),
                ("osd-level", "0"),
                ("sub-auto", "no"),
                ("audio-file-auto", "no"),
                ("hwdec", "auto-safe"),
            ] {
                if set(handle, cs(k)?.as_ptr(), cs(v)?.as_ptr()) < 0 {
                    return Err(format!("不支持的播放选项 {k}"));
                }
            }
            if std::env::var_os("FERMATA_NULL_AUDIO").is_some() {
                set(handle, cs("ao")?.as_ptr(), cs("null")?.as_ptr());
            }
            let init = p
                .lib
                .get::<unsafe extern "C" fn(Handle) -> i32>(b"mpv_initialize\0")
                .map_err(|e| e.to_string())?;
            if init(handle) < 0 {
                return Err("播放引擎启动失败".into());
            }
            Ok(p)
        }
    }
    pub fn command(&self, args: &[&str]) -> R<()> {
        let strings = args.iter().map(|s| cs(s)).collect::<R<Vec<_>>>()?;
        let mut ptrs = strings.iter().map(|s| s.as_ptr()).collect::<Vec<_>>();
        ptrs.push(std::ptr::null());
        let code = unsafe {
            self.lib
                .get::<unsafe extern "C" fn(Handle, *const *const c_char) -> i32>(b"mpv_command\0")
                .map_err(|e| e.to_string())?(self.handle, ptrs.as_ptr())
        };
        if code < 0 {
            return Err(format!("播放命令 {} 失败 ({code})", args[0]));
        }
        Ok(())
    }
    fn prop(&self, k: &str) -> String {
        unsafe {
            let get = self
                .lib
                .get::<unsafe extern "C" fn(Handle, *const c_char) -> *mut c_char>(
                    b"mpv_get_property_string\0",
                )
                .unwrap();
            let free = self
                .lib
                .get::<unsafe extern "C" fn(*mut c_void)>(b"mpv_free\0")
                .unwrap();
            let ptr = get(self.handle, cs(k).unwrap().as_ptr());
            if ptr.is_null() {
                return String::new();
            }
            let s = CStr::from_ptr(ptr).to_string_lossy().into_owned();
            free(ptr as _);
            s
        }
    }
    pub fn status(&self) -> Value {
        let number = |k| self.prop(k).parse::<f64>().unwrap_or_default();
        json!({"time":number("time-pos"),"duration":number("duration"),"paused":self.prop("pause")=="yes","ended":self.prop("eof-reached")=="yes","width":number("video-params/w"),"vo":self.prop("current-vo"),"idle":self.prop("idle-active")=="yes","audio":self.prop("current-ao"),"volume":number("volume")})
    }
    pub fn place(&self, rect: [i32; 4]) {
        #[cfg(windows)]
        unsafe {
            use windows_sys::Win32::UI::WindowsAndMessaging::*;
            let [x, y, w, h] = rect;
            SetWindowPos(
                self.surface as _,
                HWND_TOP,
                x,
                y,
                w,
                h,
                SWP_NOACTIVATE
                    | SWP_ASYNCWINDOWPOS
                    | if w > 0 && h > 0 {
                        SWP_SHOWWINDOW
                    } else {
                        SWP_HIDEWINDOW
                    },
            );
        }
    }
    #[cfg(debug_assertions)]
    pub fn visible(&self) -> bool {
        #[cfg(windows)]
        unsafe {
            use windows_sys::Win32::UI::WindowsAndMessaging::*;
            IsWindowVisible(self.surface as _) != 0
                && !GetWindow(self.surface as _, GW_CHILD).is_null()
        }
        #[cfg(not(windows))]
        {
            false
        }
    }
}
pub fn with<T>(state: &Engine, f: impl FnOnce(&mut Player) -> R<T>) -> R<T> {
    let mut guard = state.lock().map_err(|_| "播放器不可用")?;
    f(guard
        .as_mut()
        .ok_or("未加载播放引擎，请检查 libmpv-2.dll")?)
}
#[tauri::command]
pub async fn control(
    state: tauri::State<'_, Engine>,
    op: String,
    value: Option<f64>,
    rect: Option<[i32; 4]>,
    expected: Option<String>,
) -> R<Value> {
    with(&state, |p| {
        let v = value.unwrap_or_default();
        match op.as_str() {
            "repeat" | "restart" => {
                if p.path.is_empty() || expected.as_deref() != Some(p.path.as_str()) {
                    return Err("播放资源已切换".into());
                }
                if op == "repeat" {
                    p.command(&["set", "loop-file", if v > 0. { "inf" } else { "no" }])?;
                } else {
                    p.command(&["seek", &v.max(0.).to_string(), "absolute+exact"])?;
                    p.command(&["set", "pause", "no"])?;
                }
            }
            "rect" => p.place(rect.ok_or("窗口坐标缺失")?),
            "pause" => p.command(&["set", "pause", if v > 0. { "yes" } else { "no" }])?,
            "seek" => p.command(&["seek", &v.max(0.).to_string(), "absolute+exact"])?,
            "speed" => p.command(&["set", "speed", &v.clamp(0.5, 2.).to_string()])?,
            "volume" => p.command(&["set", "volume", &v.clamp(0., 100.).to_string()])?,
            "video" => p.command(&["set", "vid", if v > 0. { "auto" } else { "no" }])?,
            "stop" => {
                p.command(&["stop"])?;
                p.path.clear();
                p.place([0; 4])
            }
            "status" => {}
            _ => return Err("未知命令".into()),
        }
        Ok(p.status())
    })
}
