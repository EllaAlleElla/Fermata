"""Temporary test only. Never replaces an existing native host."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json, winreg, os
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]
version=json.loads((base/'package.json').read_text(encoding='utf8'))['version']
exe=base/f'dist/windows-{version}/fermata-bridge.exe'
ext=base/'apps/extension'
assert exe.exists()
with TemporaryDirectory(dir=base/'.tools') as d, sync_playwright() as p:
 profile=Path(d)
 channel=os.environ.get("FERMATA_BROWSER","msedge")
 browser=p.chromium.launch_persistent_context(str(profile/'browser'),channel=channel,headless=True,args=[f'--disable-extensions-except={ext}',f'--load-extension={ext}'])
 try:
  sw=browser.service_workers[0] if browser.service_workers else browser.wait_for_event("serviceworker",timeout=12000)
  origin=sw.url.rsplit('/',1)[0]+'/'
  assert origin.startswith('chrome-extension://')
  m=profile/'manifest.json'
  m.write_text(json.dumps(dict(name='io.ellaalleella.fermata',description='Fermata temporary bridge',type='stdio',path=str(exe),allowed_origins=[origin])))
  branch=r'SOFTWARE\Microsoft\Edge' if channel=='msedge' else r'SOFTWARE\Google\Chrome'
  if channel=='chromium':branch=r'SOFTWARE\Chromium'
  key=branch+'\\NativeMessagingHosts\\io.ellaalleella.fermata'
  try:
   with winreg.OpenKey(winreg.HKEY_CURRENT_USER,key): raise RuntimeError('Native host already registered')
  except FileNotFoundError:pass
  with winreg.CreateKey(winreg.HKEY_CURRENT_USER,key) as reg:
   winreg.SetValueEx(reg,None,0,winreg.REG_SZ,str(m))
  try:
   print('runtime',channel,origin)
   result=sw.evaluate("""async ()=>chrome.runtime.sendNativeMessage('io.ellaalleella.fermata',{op:'ping',nonce:852141})""")
   print('reply',result)
   invalid=sw.evaluate("""async ()=>chrome.runtime.sendNativeMessage('io.ellaalleella.fermata',{op:'import',items:[{bvid:'not-valid'}]})""")
   assert invalid.get('error')
   print('invalid entry rejected')
   # A regular subprocess test exercises the import branch with an isolated data directory.
   import struct,subprocess
   request=json.dumps(dict(op='import',items=[dict(bvid='BV17x411w7KC',title='Example')])).encode()
   packet=struct.pack('<I',len(request))+request
   response=subprocess.check_output([str(exe)],input=packet,env={**os.environ,'LOCALAPPDATA':str(profile)})
   assert len(response)-4==struct.unpack('<I',response[:4])[0]
   assert json.loads(response[4:])['queued']==1
   inbox=profile/'io.ellaalleella.fermata/inbox'
   assert json.loads(next(inbox.glob('*.json')).read_text())[0]['title']=='Example'
   print("temporary import OK")
   assert result==dict(ok=True,version=1,nonce=852141)
  finally:
   with winreg.OpenKey(winreg.HKEY_CURRENT_USER,key) as reg:
    assert winreg.QueryValue(reg,None)==str(m)
   winreg.DeleteKey(winreg.HKEY_CURRENT_USER,key)
   try:
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER,key): raise RuntimeError('Cleanup failed')
   except FileNotFoundError: print("test registration removed")
 finally:browser.close()
