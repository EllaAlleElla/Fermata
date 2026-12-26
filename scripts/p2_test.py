"""Isolated Windows E2E for DASH audio, CC import, offline cache and removal.
All API and media requests terminate on a synthetic loopback fixture."""
import os, json, tempfile, threading, subprocess, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
from base64 import b64encode
from desktop_test import run,work,sync_playwright,expect

BV="BV1a12345678"
requests=[]
class Fixture(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  parts=urlsplit(self.path)
  query=parse_qs(parts.query)
  name=parts.path
  requests.append(name)
  base="http://127.0.0.1:"+str(self.server.server_port)
  bv=query.get("bvid",[BV])[0]
  if name=="/x/web-interface/view":
   data={"bvid":bv,"cid":888,"rights":{"download":int(bv!="BV1c12345678")}}
  elif name=="/x/player/playurl":
   assert query["fnval"]==["16"]
   data={"dash":{"video":[{"baseUrl":base+"/never-video.m4s"}],"audio":[]},
         "durl":[{"url":base+"/never-mixed.mp4"}]}
   if bv!="BV1b12345678":
    data["dash"]["audio"]=[{"mimeType":"audio/mp4","codecs":"mp4a.40.2",
       "baseUrl":base+("/broken.m4s" if bv=="BV1d12345678" else "/audio.m4s"),"bandwidth":128000}]
  elif name=="/x/player/v2":
   data={"subtitle":{"subtitles":[{"lan":lang,"lan_doc":lang,"id":i+1,"subtitle_url":base+"/"+lang+".bcc"} for i,lang in enumerate(["中文","English","Deutsch"])]}}
  elif name.endswith(".bcc"):
   from urllib.parse import unquote
   lang=unquote(name)[1:-4]
   self.reply(json.dumps({"body":[{"from":0,"to":4.6,"content":lang+" test"},{"from":4.7,"to":5.8,"content":"End"}]}).encode(),"application/json")
   return
  elif name=="/audio.m4s":
   self.reply(self.server.audio,"audio/mp4");return
  elif name=="/broken.m4s":
   self.reply(b"x"*500,"audio/mp4");return
  else:self.send_error(404);return
  self.reply(json.dumps({"code":0,"data":data}).encode(),"application/json")
 def reply(self,raw,mime):
  start=int((self.headers.get("Range") or "bytes=0-").split("=")[1].split("-")[0])
  self.send_response(206 if self.headers.get("Range") else 200)
  self.send_header("Accept-Ranges","bytes")
  if self.headers.get("Range"):self.send_header("Content-Range",f"bytes {start}-{len(raw)-1}/{len(raw)}")
  self.send_header("Content-Length",str(len(raw)-start))
  self.send_header("Content-Type",mime)
  self.end_headers();self.wfile.write(raw[start:])

def prepare(page,ctx,button,invoke,saved):
 opened=[]
 ctx.on("page",lambda p:opened.append(p))
 source=b64encode((work/"check.mp4").read_bytes()).decode()
 ctx.route("https://player.bilibili.com/**",lambda r:r.fulfill(content_type="text/html",body='<video src="data:video/mp4;base64,'+source+'"></video>'))
 button("导入音乐").first.click()
 page.locator('textarea').fill(BV+" Synthetic lecture")
 button('导入链接').click()
 page.locator(".songTitle").first.wait_for()
 for _ in range(25):
  page.wait_for_timeout(150)
  if len(invoke("load_library")["tracks"][0]["lyrics"])==2:break
 tracks=invoke("load_library")["tracks"]
 assert len(tracks[0]["lyrics"])==2, (requests,tracks[0]["lyrics"])
 print("automatic CC and timing OK")
 page.locator(".songTitle").first.dblclick()
 page.wait_for_function("()=>Number(document.querySelector('[aria-label=播放进度]').value)>0.12",timeout=9000)
 status=invoke("control",op="status")
 print("stream",status,"requests",requests)
 assert status["time"]>0 and status["width"]==0 and "/audio.m4s" in requests and not opened
 button("暂停").click()
 page.wait_for_timeout(450)
 page.locator(".footerTrack").click()
 expect(page.locator(".sing .current")).to_contain_text("中文 test")
 expect(page.locator(".subLine")).to_have_text("English test")
 button("桌面歌词").click()
 page.wait_for_timeout(1550)
 floating=next(p for p in ctx.pages if "?float" in p.url)
 expect(floating.locator(".floating")).to_contain_text("English test")
 button("桌面歌词").click()
 print("main and floating lyrics OK")
 button("音频缓存与字幕").click()
 button("读取字幕").click()
 page.locator(".ccChoices input").nth(2).check()
 button("导入所选 1 轨").click()
 expect(page.get_by_role("combobox",name="副歌词",exact=True)).to_be_visible()
 page.get_by_role("combobox",name="副歌词",exact=True).select_option("2")
 button("缓存音频").click()
 button("清除缓存").wait_for(timeout=18000)
 page.locator(".toast").wait_for(state="hidden")
 page.mouse.move(16,16)
 page.screenshot(path=str(work/"p2-resources.png"))
 saved()
 t=invoke("load_library")["tracks"][0]
 assert len(t["lyrics"])==3 and t["lyrics"][2]["secondary"]
 a=t["media"][0]
 assert a["audio"] and not a["video"] and a["cached"] and Path(a["path"]).is_file()
 page.keyboard.press('Escape')
 expect(page.locator(".subLine")).to_have_text("Deutsch test")
 page.screenshot(path=str(work/"p2-player.png"))
 assert not any("never-" in s for s in requests)
 print("selected third CC + cache OK",a["bytes"],"video requests: zero")
 for command,bvid,test in [("prepare_audio","BV1b12345678","独立音轨"),("audio_cache","BV1c12345678","未开放下载"),("audio_cache","BV1d12345678","无法识别")]:
  try:
   invoke(command,bvid=bvid,remove=False)
  except Exception as exc:
   assert test in str(exc),str(exc)
  else:raise AssertionError("unexpected acceptance: "+bvid)
 assert not any("never-" in s for s in requests)
 assert len(list(Path(a["path"]).parent.iterdir()))==1
 print("no mixed fallback, denied download and invalid cache rejected")
 button("显示视频").click()
 page.locator(".video").wait_for()
 page.wait_for_timeout(1450)
 assert any("player.bilibili.com" in p.url for p in ctx.pages)
 assert invoke("web_control",op="status")["paused"]
 button("切换为音频").click()
 page.wait_for_timeout(1000)
 assert not any("player.bilibili.com" in p.url for p in ctx.pages)
 snap=invoke("control",op="status")
 assert snap["paused"] and snap["width"]==0 and abs(status["time"]-snap["time"])<0.55,snap
 print("video switch preserves position and pause")
 page.get_by_title("歌词对轴").click()
 page.get_by_label('歌词轨道').select_option("1")
 button("设为主歌词").click()
 saved()
 assert invoke("load_library")["tracks"][0]["lyrics"][0]["name"].endswith("English")
 print("primary reassignment OK")
 # A user-approved caption from the extension attaches to an existing BV.
 import struct
 from desktop_test import exe
 for _ in range(2):
  payload={"op":"import","items":[{"bvid":BV,"title":"Existing lecture","cc":{"id":"888-44","name":"Fourth","body":[{"from":0.25,"to":3,"content":"Fourth language"}]}}]}
  packet=json.dumps(payload).encode()
  response=subprocess.check_output([str(exe.parent/"fermata-bridge.exe")],input=struct.pack("<I",len(packet))+packet,env={**os.environ,"LOCALAPPDATA":folder})
  assert json.loads(response[4:])['queued']==1
  button("导入音乐").click()
  button("接收扩展清单").click()
  page.get_by_role('dialog').wait_for(state="hidden")
  saved()
  assert len(invoke("load_library")["tracks"][0]["lyrics"])==4
  assert len(invoke("load_library")["tracks"])==1
 print("extension caption merge, deduplication OK")
 page.get_by_label("歌词轨道").select_option("3")
 page.get_by_title("移除本轨，可撤销").click()
 saved()
 assert len(invoke("load_library")["tracks"][0]["lyrics"])==3
 button("撤销").click()
 saved()
 assert len(invoke("load_library")["tracks"][0]["lyrics"])==4
 page.get_by_title("移除本轨，可撤销").click()
 saved()
 print("delete and undo CC OK")
 # Keep the same timeline across the independent stream, video and offline audio.
 button("剪辑时间轴").click()
 page.get_by_label("起点秒数").fill("1")
 page.get_by_label("终点秒数").fill("3.2")
 button("添加跳过区间").click()
 saved()
 button("播放").click()
 page.wait_for_function("()=>Number(document.querySelector('[aria-label=播放进度]').value)>3.1",timeout=2700)
 button("暂停").click()
 assert invoke("control",op="status")["time"]>=3.1
 button("显示视频").click()
 page.wait_for_timeout(1250)
 button("试听衔接").click()
 # Prove the preview really restarted from before the cut. A stale audio
 # position from the channel switch must never count as the web skip.
 page.wait_for_function("()=>Number(document.querySelector('[aria-label=播放进度]').value)<1",timeout=2000)
 button("暂停").wait_for()
 page.wait_for_function("()=>Number(document.querySelector('[aria-label=播放进度]').value)>3.1",timeout=2700)
 button("暂停").click()
 assert invoke("web_control",op="status")["time"]>=3.1
 print("shared edit skips on streamed audio and embedded fixture")

def offline(page,ctx,button,invoke,saved):
 before=len(requests)
 ctx.set_offline(True)
 page.wait_for_timeout(500)
 page.locator(".songTitle").first.click()
 page.wait_for_timeout(1250)
 assert invoke("control",op="status")["time"]>=3.1
 row=invoke("load_library")["tracks"][0]
 assert len(row["lyrics"])==3 and row["lyrics"][0]["name"].endswith("English")
 assert len(requests)==before
 print("offline restart and playback without requests OK")
 page.get_by_title("音频缓存与字幕").click()
 button("清除缓存").click()
 button("确认清除").click()
 button("缓存音频").wait_for()
 page.get_by_text("离线 · 已保存",exact=True).wait_for()
 assert not Path(row["media"][0]["path"]).exists()
 assert not invoke("load_library")["tracks"][0]["media"]
 print("cache removed, source and lyrics preserved")

if __name__=="__main__":
 with tempfile.TemporaryDirectory(dir=work,ignore_cleanup_errors=True) as folder:
  f=Path(folder)/'audio.m4a'
  subprocess.run(["ffmpeg","-v","error","-i",str(work/"check.mp4"),"-vn","-c:a","copy","-movflags","+faststart",str(f)],check=True)
  server=ThreadingHTTPServer(("127.0.0.1",0),Fixture)
  server.audio=f.read_bytes()
  os.environ["FERMATA_TEST_BILI_PORT"]=str(server.server_port)
  threading.Thread(target=server.serve_forever,daemon=True).start()
  try:
   with sync_playwright() as p:
    run(p,folder,scenario=prepare)
    run(p,folder,scenario=offline)
  finally:
   server.shutdown();server.server_close()
  time.sleep(4)
 print("PASS P2")
