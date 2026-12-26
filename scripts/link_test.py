"""Isolated Edge native messaging with an intercepted video page and a temporary library."""
import os, json, winreg, tempfile, shutil, struct, subprocess, time
from pathlib import Path
from base64 import b64encode
from contextlib import contextmanager
from desktop_test import run, sync_playwright, root, work, expect, exe

bv="BV1xP3000001"
host=exe.parent/"fermata-bridge.exe"
def native(msg,folder):
 body=json.dumps(msg).encode()
 data=subprocess.check_output([str(host)],input=struct.pack("<I",len(body))+body,env={**os.environ,"LOCALAPPDATA":str(folder)})
 return json.loads(data[4:])

def receive(page,ctx,button,invoke,saved):
 button('导入音乐').first.click()
 button("接收扩展清单").click()
 page.get_by_role("dialog").wait_for(state="hidden")
 saved()
 return invoke('load_library')['tracks'][0]

def setup(page,ctx,button,invoke,saved):
 t=receive(page,ctx,button,invoke,saved)
 assert len(t['lyrics'])==2 and len(t['cuts'])==1
 button("外观与联动").click();button("字幕联动").click()
 page.get_by_label("开启浏览器联动").check()
 button("保存外观").click()
 saved()
 print("dual tracks, cuts and opt-in saved",flush=True)

def verify(page,ctx,button,invoke,saved):
 t=receive(page,ctx,button,invoke,saved)
 assert len(t['cuts'])==2,t['cuts']
 rows=invoke('browser_stats')
 assert 1000<=sum(r['ms'] for r in rows)<6500,rows
 assert sum(r['plays'] for r in rows)==1
 button('收听统计').click()
 page.get_by_label("统计来源").select_option("web")
 expect(page.locator(".qTitle")).to_contain_text("语音练习")
 page.get_by_label("统计来源").select_option("desktop")
 expect(page.locator(".qTitle")).to_have_count(0)
 button('关闭').click()
 button("外观与联动").click();button("字幕联动").click()
 page.get_by_label("开启浏览器联动").uncheck()
 button("保存外观").click()
 saved()
 print("desktop accepted web segment and time",rows[0]["ms"],flush=True)

@contextmanager
def registration(folder,origin):
 manifest=folder/"native.json"
 manifest.write_text(json.dumps(dict(name="io.ellaalleella.fermata",type="stdio",description="Fermata temporary test",path=str(host),allowed_origins=[origin])),encoding="utf-8")
 key=r"SOFTWARE\Microsoft\Edge\NativeMessagingHosts\io.ellaalleella.fermata"
 try:
  with winreg.OpenKey(winreg.HKEY_CURRENT_USER,key): raise RuntimeError("Existing native host left unchanged")
 except FileNotFoundError:pass
 with winreg.CreateKey(winreg.HKEY_CURRENT_USER,key) as reg:winreg.SetValueEx(reg,None,0,winreg.REG_SZ,str(manifest))
 try:yield
 finally:
  with winreg.OpenKey(winreg.HKEY_CURRENT_USER,key) as reg:
   assert winreg.QueryValue(reg,None)==str(manifest)
  winreg.DeleteKey(winreg.HKEY_CURRENT_USER,key)
  print("temporary registration removed",flush=True)

def edge(p,folder):
 # Pre-grant in this disposable test copy only. Never touch the user's profile.
 extension=folder/"test-extension"
 shutil.copytree(root/"apps/extension",extension)
 manifest=extension/"manifest.json"
 cfg=json.loads(manifest.read_text(encoding="utf-8"))
 cfg["host_permissions"]=cfg.pop("optional_host_permissions")
 manifest.write_text(json.dumps(cfg),encoding="utf-8")
 browser=p.chromium.launch_persistent_context(str(folder/"edge"),channel='msedge',headless=True,
   env={**os.environ,"LOCALAPPDATA":str(folder)},args=[f"--disable-extensions-except={extension}",f"--load-extension={extension}","--mute-audio"])
 try:
  worker=browser.service_workers[0] if browser.service_workers else browser.wait_for_event("serviceworker",timeout=15000)
  origin=worker.url.rsplit('/',1)[0]+'/'
  assert origin.startswith('chrome-extension://')
  with registration(folder,origin):
   def call(msg):
    return worker.evaluate("msg=>chrome.runtime.sendNativeMessage('io.ellaalleella.fermata',msg)",msg)
   projection=call({"op":"lookup","bvid":bv})
   assert projection.get("ok") and projection["lyrics"][0][0][2]=="山间的回声",str(projection)[:140]
   assert "media" not in projection and "settings" not in projection
   worker.evaluate("""async()=>chrome.scripting.registerContentScripts([{id:"fermata-automatic",matches:["https://www.bilibili.com/*"],js:["automatic.js","overlay.js"],runAt:"document_idle"}])""")
   page=browser.new_page()
   page.set_default_timeout(8000)
   page.on("pageerror",lambda e:print("web error",str(e)[:120]))
   data=b64encode((work/"check.mp4").read_bytes()).decode()
   doc='<body style="background:#203736"><h1>语音练习</h1><video style="width:80vw" muted preload="auto" src="data:video/mp4;base64,'+data+'"></video></body>'
   page.route("https://www.bilibili.com/**",lambda route:route.fulfill(body=doc,content_type="text/html; charset=utf-8"))
   page.goto("https://www.bilibili.com/video/"+bv+"/",wait_until="domcontentloaded")
   page.locator("#fermata-overlay").wait_for()
   def panel(action,**kw):
    return worker.evaluate("""async m=>{const t=(await chrome.tabs.query({url:"https://www.bilibili.com/*"}))[0];return chrome.tabs.sendMessage(t.id,m)}""",dict(op="fermata-page",bvid=bv,action=action,**kw))
   assert panel("status")["enabled"]
   page.screenshot(path=str(work/"link-overlay.png"))
   page.evaluate("document.querySelector('video').play()")
   page.wait_for_function("()=>document.querySelector('video').currentTime>2.8",timeout=2400)
   page.evaluate("document.querySelector('video').pause()")
   page.wait_for_timeout(550)
   print("automatic overlay and desktop skip OK",flush=True)
   assert panel("pause",begin=2.7,end=3.65).get("message")
   page.evaluate("document.querySelector('video').play()")
   page.wait_for_function("()=>document.querySelector('video').paused",timeout=2000)
   assert 3.6<=page.evaluate("document.querySelector('video').currentTime")<4.3
   assert panel("loop",begin=3.6,end=4.25).get("message")
   page.evaluate("document.querySelector('video').play()")
   page.wait_for_timeout(1600)
   page.evaluate("document.querySelector('video').pause()")
   assert 3.55<=page.evaluate("document.querySelector('video').currentTime")<4.45
   # Exercise the actual extension popup with the fixture as its active tab.
   # Capture the command in this disposable page, without touching the clipboard.
   popup=browser.new_page()
   popup.set_default_timeout(6000)
   popup.add_init_script("""Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>{window.testCommand=t}}})""")
   popup.goto(origin+"popup.html")
   page.bring_to_front()
   def click(key):popup.locator("#"+key).evaluate("el=>el.click()")
   click("connect")
   popup.wait_for_function("()=>!!window.testCommand")
   command=popup.evaluate("window.testCommand")
   assert command==r".\scripts\extension-link.ps1 -Browser Edge -ExtensionId '"+origin.split("/")[2]+"'",command
   click("disable")
   expect(popup.locator("#message")).to_contain_text("停止")
   click("enable")
   expect(popup.locator("#message")).to_contain_text("2 轨歌词")
   popup.evaluate("""()=>{document.querySelector("#start").value="4.3";document.querySelector("#end").value="5.1"}""")
   click("skip")
   expect(popup.locator("#message")).to_contain_text("接收扩展清单")
   print("actual popup: connection command, manual link and clip sent",flush=True)
   click("disable")
   expect(popup.locator("#message")).to_contain_text("停止")
   page.wait_for_timeout(500)
   assert not page.locator("#fermata-overlay").count()
   print("web pause, loop, exported skip and overlay close OK",flush=True)
 finally:browser.close()

if __name__=="__main__":
 with tempfile.TemporaryDirectory(dir=work,ignore_cleanup_errors=True) as tmp:
  folder=Path(tmp)
  items=[dict(bvid=bv,title="语音练习",cc=dict(name=name,id=str(i),body=[dict(content=text,**{"from":0,"to":5.9})])) for i,(name,text) in enumerate([("中文","山间的回声"),("English","An echo in the hills")])]
  items[0]["skip"]={"start":1.3,"end":2.8,"duration":6}
  assert native({"op":"import","items":items},folder)["queued"]==2
  with sync_playwright() as p:
   run(p,tmp,scenario=setup)
   edge(p,folder)
   run(p,tmp,scenario=verify)
  assert native({"op":"lookup","bvid":bv},folder).get("error")
  time.sleep(3)
 print("PASS Edge two-way link")
