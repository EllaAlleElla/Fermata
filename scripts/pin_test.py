"""Verify the actual topmost bit in our temporary app, before and after playback."""
import ctypes as ct
import tempfile
from desktop_test import run,work,sync_playwright
from upgrade_test import window

def check(page,ctx,button,invoke,saved):
 hwnd=window(page.fermata_pid)
 u=ct.windll.user32
 def toggle(on):
  button("窗口置顶" if on else "取消置顶").click()
  saved()
  for _ in range(15):
   if bool(u.GetWindowLongW(hwnd,-20) & 8)==on:break
   page.wait_for_timeout(100)
  actual=bool(u.GetWindowLongW(hwnd,-20) & 8)
  print("wanted",on,"OS",actual,"saved",invoke("load_library")["settings"].get("pinned"),"foreground",u.GetForegroundWindow()==hwnd.value,flush=True)
  assert actual==on and invoke('load_library')['settings'].get('pinned')==on
 toggle(True)
 toggle(False)
 button("试用示例旋律《潮汐来信》").click()
 page.locator(".songTitle").first.click()
 button("暂停").click()
 page.locator(".footerTrack").click()
 button("外观与联动").click()
 button("松夜").click()
 button("保存外观").click()
 saved()
 for _ in range(3):
  toggle(True)
  toggle(False)
 toggle(True)

def restart(page,ctx,button,invoke,saved):
 hwnd=window(page.fermata_pid)
 button("取消置顶").wait_for()
 for _ in range(15):
  if ct.windll.user32.GetWindowLongW(hwnd,-20)&8:break
  page.wait_for_timeout(100)
 assert ct.windll.user32.GetWindowLongW(hwnd,-20)&8
 print("pin restored after restart",flush=True)

if __name__=="__main__":
 with sync_playwright() as p:
  with tempfile.TemporaryDirectory(dir=work,ignore_cleanup_errors=True) as folder:
   run(p,folder,scenario=check)
   run(p,folder,scenario=restart)
 print("PASS Windows pin")
