"""Measure Win32 visibility, DWM transparency and actual video pixels during the Tauri probe."""
from pathlib import Path
from PIL import ImageGrab, ImageStat
import json,os,subprocess,time,ctypes as c
from ctypes import wintypes as w
root=Path(__file__).resolve().parents[1]
bin_dir=Path(os.environ["LOCALAPPDATA"])/'FermataTools/target/debug'
u=c.windll.user32
u.SetProcessDPIAware()
def windows(pid):
 found={}
 @c.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
 def visit(hwnd,_):
  owner=w.DWORD()
  u.GetWindowThreadProcessId(hwnd,c.byref(owner))
  if owner.value==pid and u.IsWindowVisible(hwnd):
   text=c.create_unicode_buffer(512)
   u.GetWindowTextW(hwnd,text,512)
   if 'Fermata' in text.value:
    rect=w.RECT()
    u.GetWindowRect(hwnd,c.byref(rect))
    found[text.value]=(hwnd,(rect.left,rect.top,rect.right,rect.bottom))
  return 1
 u.EnumWindows(visit,0)
 return found
work=root/'.tools'
env={**os.environ,"FERMATA_MPV":str(work/'mpv/libmpv-2.dll'),"FERMATA_NULL_AUDIO":"1","FERMATA_PROBE":str(work/'check.mp4')}
report=work/'probe.json'
before=time.time()
app=subprocess.Popen([str(bin_dir/'fermata.exe')],cwd=root,env=env)
try:
 for i in range(200):
  if app.poll() is not None:break
  walls=windows(app.pid)
  if len(walls)>1:
   print('native windows',walls,flush=True)
   time.sleep(1.35)
   for name,(hwnd,box) in walls.items():
    # Capture only the app's video rectangle and the test lyric surface.
    is_main=name=='Fermata'
    if is_main:
     pt=w.POINT(40,80)
     u.ClientToScreen(hwnd,c.byref(pt))
     box=(pt.x,pt.y,pt.x+480,pt.y+270)
    shot=ImageGrab.grab(bbox=box,all_screens=True,include_layered_windows=True)
    shot.save(work/('video-test.png' if is_main else 'float-test.png'))
    print(name,ImageStat.Stat(shot).stddev)
   break
  time.sleep(.1)
 assert app.wait(timeout=30)==0
 assert report.stat().st_mtime>=before
 r=json.loads(report.read_text())
 print(r)
 assert r['topmost'] and r['frameless'] and r['visible']
 assert r['audio']['time']>0 and r['video']['width']==320
 assert abs(r['seek']['time']-3)<.3
finally:
 if app.poll() is None:app.terminate()
