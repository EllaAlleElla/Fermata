"""Run a Windows Installer administrative extraction in an isolated directory.
This does not install the app, add shortcuts or enable the extension.
"""
from pathlib import Path
import os,hashlib,json,tempfile,subprocess,sys,time
import desktop_test as desktop

root=desktop.root
version=json.loads((root/"package.json").read_text(encoding="utf8"))["version"]
release=root/"dist"/("release-"+version)
package=root/"dist"/("Fermata-"+version+"-win64.msi")
def digest(path):
 with open(path,"rb") as f:return hashlib.file_digest(f,'sha256').hexdigest()

def check(page,ctx,button,invoke,saved):
 assert not invoke('load_library')['tracks'],"Unexpected nonempty test library"
 button("试用示例旋律《潮汐来信》").click()
 page.locator(".songTitle").first.click()
 button("暂停").wait_for()
 page.wait_for_timeout(800)
 assert invoke("control",op="status")['time']>0
 button('暂停').click()
 button('AI 整理').click()
 button('来源流程').click()
 button('保存来源流程').wait_for()
 page.keyboard.press('Escape')
 button('外观与联动').click()
 button('背景').click()
 page.get_by_label("背景图层").select_option("wallpaper")
 button("读取壁纸库").wait_for()
 page.keyboard.press('Escape')
 saved()
 print('extracted release: playback, source recipe and Wallpaper Engine dialogs OK',flush=True)

if __name__=="__main__":
 with tempfile.TemporaryDirectory(dir=desktop.work,ignore_cleanup_errors=True) as d:
  base=Path(d)
  target=base/"image"
  print("Extracting MSI",flush=True)
  # MSI needs a quoted property value when the target contains spaces.
  cmd=subprocess.list2cmdline(["msiexec.exe","/a",str(package),"/qn","/L*v",str(desktop.work/"admin-040.log")])
  subprocess.run(cmd+" TARGETDIR="+subprocess.list2cmdline([str(target)]),check=True,timeout=200)
  exe,=target.rglob('fermata.exe')
  for name in ['fermata.exe','fermata-bridge.exe','WebView2Loader.dll','libmpv-2.dll']:
   assert digest(exe.parent/name)==digest(release/name),name
  for name in ['ffmpeg.exe','ffprobe.exe']:assert (exe.parent/name).is_file()
  ext,=target.rglob('manifest.json')
  assert json.loads(ext.read_text(encoding='utf8'))['version']==version
  link,=target.rglob('extension-link.ps1')
  assert "dist\\windows'" in link.read_text(encoding='utf8')
  print("MSI: four runtime checksums match, FFmpeg tools, extension, host setup OK",flush=True)
  desktop.exe=exe
  with desktop.sync_playwright() as p:
   desktop.run(p,d,scenario=check)
  assert (base/'io.ellaalleella.fermata'/'fermata.sqlite').exists()
  time.sleep(3)
 print("PASS MSI extracted build")
