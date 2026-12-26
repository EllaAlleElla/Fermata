"""Exercise registration, previous-version migration and cleanup in a temporary checkout.
Requires the same explicit temporary Edge registration permission as bridge_test.py.
"""
from pathlib import Path
import tempfile, json, winreg, shutil, subprocess

root=Path(__file__).resolve().parents[1]
key=r"SOFTWARE\Microsoft\Edge\NativeMessagingHosts\io.ellaalleella.fermata"
def registered():
 try:
  with winreg.OpenKey(winreg.HKEY_CURRENT_USER,key) as reg:
   return winreg.QueryValue(reg,None)
 except FileNotFoundError:return None

if registered() is not None:raise RuntimeError("Existing registration, left unchanged")
with tempfile.TemporaryDirectory(dir=root/".tools") as folder:
 test=Path(folder)
 script=test/"scripts/extension-link.ps1"
 script.parent.mkdir()
 shutil.copy(root/"scripts/extension-link.ps1",script)
 old=test/"dist/windows-0.2.1/bridge-Edge.json"
 new=test/"dist/windows-0.4.0/bridge-Edge.json"
 for p in (old,new):
  p.parent.mkdir(parents=True)
  shutil.copy(root/"dist/windows-0.4.0/fermata-bridge.exe",p.parent)
 def run(*options,id="a"*32,ok=True):
  res=subprocess.run(["powershell.exe","-NoProfile","-File",str(script),"-Browser","Edge","-ExtensionId",id,*options],capture_output=True)
  assert (res.returncode==0)==ok,res.stderr[:500]
 try:
  run()
  assert registered()==str(new)
  cfg=json.loads(new.read_text("utf8"))
  assert cfg["allowed_origins"]==["chrome-extension://"+"a"*32+"/"]
  cfg["path"]=str(old.parent/"fermata-bridge.exe")
  old.write_text(json.dumps(cfg),encoding="utf8")
  with winreg.OpenKey(winreg.HKEY_CURRENT_USER,key,0,winreg.KEY_SET_VALUE) as reg:
   winreg.SetValueEx(reg,None,0,winreg.REG_SZ,str(old))
  run(id="b"*32,ok=False)
  assert registered()==str(old)
  run()
  assert registered()==str(new)
  run("-Remove")
  assert registered() is None
  print("PASS temporary registration, mismatched ID rejected, migration, removal")
 finally:
  if registered() in [str(old),str(new)]:
   winreg.DeleteKey(winreg.HKEY_CURRENT_USER,key)
