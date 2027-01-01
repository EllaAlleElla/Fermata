"""Smoke test the previous Windows binary -> current binary using the same TEMP database."""
import ctypes as ct
from ctypes import wintypes as wt
import desktop_test as desktop
from desktop_test import run, root,work,sync_playwright,tempfile,time,expect
u=ct.windll.user32
def window(pid):
 handles=[]
 @ct.WINFUNCTYPE(wt.BOOL,wt.HWND,wt.LPARAM)
 def visit(hwnd,lp):
  owner=wt.DWORD()
  u.GetWindowThreadProcessId(hwnd,ct.byref(owner))
  if owner.value==pid and u.IsWindowVisible(hwnd):
   name=ct.create_unicode_buffer(256)
   u.GetWindowTextW(hwnd,name,256)
   if name.value=='Fermata':handles.append(hwnd)
  return True
 u.EnumWindows(visit,0)
 assert len(handles)==1,handles
 return wt.HWND(handles[0])

def create(page,ctx,button,invoke,saved):
 button("试用示例旋律《潮汐来信》").click()
 page.locator(".actions").get_by_title("收藏到歌单").click()
 button("新建歌单并收藏").click()
 page.get_by_label("歌单名称").fill("旧版歌单")
 page.keyboard.press("Enter")
 button("切换主题").click()
 saved()
 global previous
 previous=invoke("load_library")
 print("previous version ok",flush=True)

def verify(page,ctx,button,invoke,saved):
 db=invoke("load_library")
 assert db["lists"]==previous["lists"] and db["tracks"]==previous["tracks"]
 assert db["settings"]==previous["settings"] and not db["listening"]
 print(f"0.4.0 -> {desktop.version} preserved library, lyrics, playlist, settings",flush=True)
 page.locator(".songTitle").first.click()
 page.wait_for_timeout(550)
 button("暂停").click()
 button("剪辑时间轴").click()
 for a,b in [(0,2),(3.2,6),(7.4,10)]:
  page.get_by_label("起点秒数").fill(str(a))
  page.get_by_label("终点秒数").fill(str(b))
  button("添加跳过区间").click()
 saved()
 page.screenshot(path=str(work/"session-dark.png"))
 button("播放").click()
 hwnd=window(page.fermata_pid)
 u.ShowWindow(hwnd,6)
 try:
  assert u.IsIconic(hwnd)
  last=0
  times=[]
  for _ in range(30):
   page.wait_for_timeout(115)
   t=invoke("control",op="status")["time"]
   if t>last+0.8: times.append((round(last,3),round(t,3)))
   last=t
  print("minimized observed jumps",times,flush=True)
 finally:
  u.ShowWindow(hwnd,9)
 button("暂停").click()
 saved()
 assert len(times)==3 and all(abs(at-a)<0.38 for (at,to),a in zip(times,[0,3.2,7.4])),times
 val=invoke("load_library")["listening"][0]
 print("background listening",val['ms'],val['plays'],flush=True)
 assert 2600<val["ms"]<5400 and val['plays']==1

if __name__=="__main__":
 with tempfile.TemporaryDirectory(dir=work,ignore_cleanup_errors=True) as folder:
  with sync_playwright() as p:
   new=desktop.exe
   desktop.exe=root/'dist/windows-0.4.0/fermata.exe'
   try:run(p,folder,scenario=create)
   finally:desktop.exe=new
   run(p,folder,scenario=verify)
  time.sleep(4)
 print("PASS upgrade + minimized")
