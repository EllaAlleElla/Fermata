"""Windows regression for signed audio repeat, tray close, restore and exit.
Uses a local test tone. Only addresses windows owned by the disposable player.
"""
import ctypes as ct
from ctypes import wintypes as wt
import os, subprocess, tempfile, threading, time
from http.server import ThreadingHTTPServer
from pathlib import Path
from desktop_test import run, work, sync_playwright
from p2_test import BV, Fixture, requests

user32 = ct.WinDLL("user32", use_last_error=True)
user32.PostMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.IsWindowVisible.argtypes = [wt.HWND]


class OnePlay(Fixture):
    """Reject repeat lookups, as can happen if the API is temporarily down."""
    def do_GET(self):
        if "/audio.m4s" in requests and self.path.startswith("/x/"):
            requests.append("redundant lookup")
            self.send_error(503)
            return
        super().do_GET()


def window(pid, kind):
    handles = []

    @ct.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
    def inspect(hwnd, _):
        owner = wt.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ct.byref(owner))
        if owner.value == pid:
            title, name = ct.create_unicode_buffer(96), ct.create_unicode_buffer(96)
            user32.GetWindowTextW(hwnd, title, 96)
            user32.GetClassNameW(hwnd, name, 96)
            if (kind == "main" and title.value == "Fermata") or name.value == kind:
                handles.append(hwnd)
        return True

    user32.EnumWindows(inspect, 0)
    assert len(handles) == 1, (kind, handles)
    return handles[0]


def until(check, timeout=12):
    limit = time.monotonic() + timeout
    while time.monotonic() < limit:
        if check():
            return
        time.sleep(0.12)
    raise AssertionError("Timed out waiting for " + str(check))


def hide(page):
    main = window(page.fermata_pid, "main")
    assert user32.IsWindowVisible(main)
    assert user32.PostMessageW(main, 0x10, 0, 0)  # WM_CLOSE
    until(lambda: not user32.IsWindowVisible(main))
    assert not page.is_closed()
    return main, window(page.fermata_pid, "tray_icon_app")


class Icon(ct.Structure):
    _fields_ = [("size", wt.DWORD), ("hwnd", wt.HWND), ("uid", wt.UINT),
                ("guid", ct.c_byte * 16)]


def restore(main, tray, invoke):
    # tray-icon 0.27.0 receives Shell_NotifyIcon notifications as message 6002.
    time.sleep(0.6)
    rect = wt.RECT()
    for uid in (1, 0, 2):
        icon = Icon(ct.sizeof(Icon), tray, uid)
        result = ct.windll.shell32.Shell_NotifyIconGetRect(ct.byref(icon), ct.byref(rect))
        if result in (0, 1):
            break
    print("tray rectangle result", result, "id", uid, flush=True)
    if result == 0:
        assert user32.PostMessageW(tray, 6002, uid, 0x201)
        assert user32.PostMessageW(tray, 6002, uid, 0x202)  # WM_LBUTTONUP
    else:
        # Explorer may move the icon to its collapsed overflow area. Use the
        # wheel's restore command without opening the user's notification area.
        print("testing restore via wheel command, no visible tray rectangle", flush=True)
        invoke("window_action", action="show")
    until(lambda: user32.IsWindowVisible(main))


def repeat(page, ctx, button, invoke, saved):
    def state():
        return invoke("control", op="status")

    def db():
        return invoke("load_library")

    button("导入音乐").first.click()
    page.locator("textarea").fill(BV + " Repeat fixture")
    page.get_by_role("checkbox", name="自动导入可读 CC 字幕").uncheck()
    button("导入链接").click()
    page.locator(".songTitle").first.wait_for()
    button("外观与联动").click()
    button("布局").click()
    option = page.get_by_label("关闭主窗口时最小化到系统托盘")
    assert not option.is_checked()
    option.check()
    button("保存外观").click()
    saved()
    assert db()["settings"]["closeToTray"]
    page.locator(".songTitle").first.click()
    until(lambda: state()["time"] > 0.15)
    button("顺序播放").click()
    button("随机播放").click()
    saved()
    assert db()["settings"]["mode"] == "one"
    main, tray = hide(page)
    prev = state()["time"]
    wraps = 0
    deadline = time.monotonic() + 26
    while time.monotonic() < deadline and wraps < 3:
        time.sleep(0.18)
        status = state()
        assert not status["idle"] and status["width"] == 0, (status, requests)
        if prev - status["time"] > 1.5:
            wraps += 1
        prev = status["time"]
    assert wraps == 3 and not user32.IsWindowVisible(main), (wraps, requests)
    restore(main, tray, invoke)
    saved()
    stats = db()["listening"][0]
    print("hidden repeats", wraps, "requests", requests, "plays", stats["plays"], flush=True)
    assert stats["plays"] >= 2, stats
    assert len(ctx.pages) == 1
    button("单曲循环").click()
    until(lambda: state()["ended"])
    print("first EOF", db()["settings"]["mode"], state(), flush=True)
    until(lambda: state()["paused"] and state()["ended"], timeout=4)
    print("settled EOF", db()["settings"]["mode"], state(), flush=True)
    assert db()["settings"]["mode"] == "stop" and state()["paused"]
    assert requests == ["/x/web-interface/view", "/x/player/playurl", "/audio.m4s"], requests
    print("stop-after-track restored, no duplicate lookup, no video", flush=True)
    hide(page)
    # Send the same event used by the tray's Quit item to exercise the save path.
    invoke("plugin:event|emit_to", target={"kind": "AnyLabel", "label": "main"},
           event="tray-quit", payload=None)
    until(lambda: not user32.IsWindow(main))


def reopen(page, ctx, button, invoke, saved):
    settings = invoke("load_library")["settings"]
    assert settings["closeToTray"] and settings["mode"] == "stop"
    main, tray = hide(page)
    restore(main, tray, invoke)
    button("外观与联动").click()
    button("布局").click()
    page.get_by_label("关闭主窗口时最小化到系统托盘").uncheck()
    button("保存外观").click()
    saved()
    assert not invoke("load_library")["settings"]["closeToTray"]
    print("tray option persisted, then disabled; normal close expected", flush=True)


def edited(page, ctx, button, invoke, saved):
    def status():
        return invoke("control", op="status")

    button("试用示例旋律《潮汐来信》").click()
    page.locator(".songTitle").first.click()
    button("暂停").click()
    button("剪辑时间轴").click()
    for start, end in [(0, 1), (4, 20)]:
        page.get_by_label("起点秒数").fill(str(start))
        page.get_by_label("终点秒数").fill(str(end))
        button("添加跳过区间").click()
    button("顺序播放").click()
    button("随机播放").click()
    button("播放").click()
    for _ in range(2):
        until(lambda: 2.5 < status()["time"] < 4.1)
        until(lambda: 0.95 < status()["time"] < 2.4)
    button("单曲循环").click()
    until(lambda: status()["paused"] and status()["time"] >= 3.95)
    print("edited local audio repeated from the first kept second and stopped at the tail cut", flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        audio = Path(folder) / "test.m4a"
        subprocess.run(["ffmpeg", "-v", "error", "-i", str(work / "check.mp4"),
                        "-vn", "-c:a", "copy", "-movflags", "+faststart", str(audio)], check=True)
        server = ThreadingHTTPServer(("127.0.0.1", 0), OnePlay)
        server.audio = audio.read_bytes()
        os.environ["FERMATA_TEST_BILI_PORT"] = str(server.server_port)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as p:
                run(p, folder, scenario=repeat)
                run(p, folder, scenario=reopen)
                with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as local:
                    run(p, local, scenario=edited)
        finally:
            server.shutdown()
            server.server_close()
        time.sleep(4)
    print("PASS repeat and tray")
