"""Exercise the second P2 delivery on Windows, exclusively in a disposable library."""
import hashlib, os, threading, tempfile, time, uuid
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from desktop_test import run,work,sync_playwright,expect

class Samples(BaseHTTPRequestHandler):
 def log_message(self,*args): pass
 def do_GET(self):
  self.server.requests.append(self.path)
  data=(work/('check.mp4' if self.path=='/bad' else 'check.wav')).read_bytes()
  self.send_response(200)
  self.send_header("Content-Type","audio/mp4" if self.path=="/bad" else "audio/wav")
  self.send_header("Content-Length",str(len(data)))
  self.end_headers()
  self.wfile.write(data)

def digest(path):
 return hashlib.sha256(Path(path).read_bytes()).hexdigest()

def session(page,ctx,button,invoke,saved):
 def shot(key):
  page.mouse.move(15,15)
  page.screenshot(path=str(work/("session-"+key+".png")))
 def state():return invoke("control",op="status")
 def db():return invoke("load_library")
 def dismiss():page.keyboard.press('Escape')
 def drag(left,right):
  box=page.locator(".cutWave").bounding_box()
  x=box['x']; y=box['y']+box['height']/2
  page.mouse.move(x+left*box['width'],y)
  page.mouse.down()
  page.mouse.move(x+right*box['width'],y,steps=12)
  page.mouse.up()
 button('试用示例旋律《潮汐来信》').click()
 page.locator('.songTitle').first.click()
 page.wait_for_function("()=>+document.querySelector('[aria-label=播放进度]').value>1.15")
 button("暂停").click()
 button("剪辑时间轴").click()
 page.locator('.cutWave rect').first.wait_for()
 saved()
 t=db()['tracks'][0]
 original=t['media'][0]['path']
 before=digest(original)
 base=db()['listening'][0]['ms']
 assert 800<base<3000,base
 drag(.1,.32)
 button("添加跳过区间").click()
 drag(.55,.74)
 button("添加跳过区间").click()
 expect(page.locator('.cutItem')).to_have_count(2)
 button('移除区间 2').click()
 button('撤销').click()
 page.get_by_label('启用跳过').uncheck()
 saved()
 assert db()['tracks'][0]['bypassCuts']
 page.get_by_label('启用跳过').check()
 page.get_by_label('起点秒数').fill('18')
 page.get_by_label('终点秒数').fill('20')
 button('添加跳过区间').click()
 saved()
 cuts=db()['tracks'][0]['cuts']
 assert len(cuts)==3 and abs(cuts[0]['start']-2)<0.09,cuts
 assert digest(original)==before
 assert db()['listening'][0]['ms']==base
 shot("clip")
 print("three ranges, disable, undo, unchanged bytes, no paused listening",cuts,flush=True)
 button("播放").click()
 page.wait_for_function("()=>+document.querySelector('[aria-label=播放进度]').value>6.1",timeout=3500)
 button("暂停").click()
 saved()
 assert 6.2<state()['time']<8
 spent=db()['listening'][0]
 assert spent['ms']<base+2000 and spent['plays']==1,spent
 button("收听统计").click();button("全部时间").click()
 expect(page.locator('.qTitle')).to_contain_text('潮汐来信')
 shot("stats");dismiss()
 print("auto-skip not counted",spent,flush=True)
 page.locator('.nav').first.click()
 paths=[str(work/'check.mp4'),str(work/'check.wav')]
 hashes=[digest(f) for f in paths]
 page.evaluate("""paths=>window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{event:'tauri://drag-drop',payload:{paths,position:{x:80,y:80}}})""",paths)
 page.locator('.songTitle').nth(2).wait_for()
 page.get_by_title("管理离线音频").first.click()
 button("缓存音频").click()
 button("清除缓存").wait_for()
 saved()
 cached=db()['tracks'][0]['media'][0]
 assert cached['audio'] and not cached['video'] and cached['cached'] and Path(cached['path']).is_file()
 dismiss()
 page.get_by_title("管理离线音频").nth(1).click()
 button("缓存音频").click()
 button("清除缓存").wait_for()
 dismiss()
 saved()
 assert [digest(f) for f in paths]==hashes
 print("local video and audio caches, source hashes match",flush=True)
 button("导入音乐").first.click();button("导入音频直链").click()
 page.locator('[name=url]').fill("https://audio.fermata.test/study.wav")
 page.locator('[name=title]').fill("声学练习 · 单音")
 button("加入音乐库").click()
 button("缓存音频").wait_for()
 saved()
 key=db()['tracks'][0]['id']
 baseurl="http://127.0.0.1:"+os.environ['FERMATA_TEST_BILI_PORT']
 # The native transport permits only this one loopback origin in test builds.
 button("缓存音频").click()
 button("清除缓存").wait_for()
 saved()
 asset=db()['tracks'][0]['media'][0]
 assert asset['cached'] and not asset['video']
 try:
  invoke('audio_cache',bvid=str(uuid.uuid4()),remove=False,url=baseurl+'/bad')
  raise AssertionError('disguised video accepted')
 except Exception as e:
  assert "纯音频" in str(e),str(e)
 dismiss()
 button("离线缓存").click()
 page.get_by_label("仅看已缓存").check()
 expect(page.locator('.qRow')).to_have_count(3)
 shot("cache")
 dismiss()
 print("controlled audio HTTP source cached, mislabeled video refused",flush=True)
 button("查看播放队列").click()
 button("从当前列表选曲").click()
 page.get_by_label('范围起始').fill("2")
 page.get_by_label('范围结束').fill("4")
 button("选中范围").click()
 button("仅播放所选").click()
 saved()
 tracks=db()['tracks']
 ids=[t['id'] for t in tracks]
 assert db()['settings']['queue']['ids']==ids[1:]
 assert state()['width']==0
 page.locator('.actions [title=下一首播放]').first.click()
 button("查看播放队列").click()
 grip=page.locator('.handle').last.bounding_box()
 page.mouse.move(grip['x']+6,grip['y']+6)
 page.mouse.down();page.mouse.move(grip['x']+6,grip['y']-45,steps=10);page.mouse.up()
 page.get_by_label('顺序循环').check()
 saved()
 shot('queue')
 queue=db()['settings']['queue']
 assert queue['ids']==[ids[1],ids[0],ids[3],ids[2]],queue
 button("另存为歌单").click()
 page.get_by_label("新歌单名称").fill("试听队列")
 button("保存歌单").click()
 saved()
 assert db()['lists'][0]['ids']==queue['ids']
 button("下一首").click()
 expect(page.locator('.footerTrack')).to_contain_text('声学练习')
 button("下一首").click()
 expect(page.locator('.footerTrack')).to_contain_text('潮汐来信')
 page.wait_for_timeout(550)
 invoke('control',op='seek',value=17.6)
 expect(page.locator('.footerTrack')).not_to_contain_text('潮汐来信',timeout=2500)
 saved()
 assert db()['settings']['queue']['selected']==ids[2]
 assert digest(original)==before
 print("queue range, insert, reorder, playlist save, tail skip advances",flush=True)
 button("顺序播放").click()
 button("下一首").click()
 page.wait_for_timeout(450)
 button("上一首").click()
 saved()
 assert db()['settings']['queue']['selected']==ids[2]
 button("查看播放队列").click()
 button("从当前列表选曲").click()
 page.get_by_label("范围结束").fill("2")
 button("选中范围").click()
 button("插到当前之后").click()
 dismiss()
 for idx in [1,0]:
  button("下一首").click()
  saved()
  assert db()['settings']['queue']['selected']==ids[idx]
 print("shuffle back and multi-track up next OK",flush=True)

def offline(page,ctx,button,invoke,saved):
 data=invoke("load_library")
 assert sorted(data['settings']['queue']['ids'])==sorted(data['lists'][0]['ids'])
 assert len(data['tracks'][-1]['cuts'])==3
 assert data['listening'] and data['listening'][0]['ms']>0
 ctx.set_offline(True)
 page.wait_for_timeout(450)
 page.locator('.songTitle').first.click()
 page.wait_for_timeout(700)
 snap=invoke('control',op='status')
 assert snap['time']>0.1 and not snap['width']
 button("暂停").click()
 page.get_by_title("管理离线音频").first.click()
 button("清除缓存").click()
 button("确认清除").click()
 button("缓存音频").wait_for()
 assert not Path(data['tracks'][0]['media'][0]['path']).exists()
 print("queue, listening, edits persisted, offline direct source plays and clears",flush=True)

if __name__=="__main__":
 with tempfile.TemporaryDirectory(dir=work,ignore_cleanup_errors=True) as folder:
  server=ThreadingHTTPServer(("127.0.0.1",0),Samples)
  server.requests=[]
  os.environ['FERMATA_TEST_BILI_PORT']=str(server.server_port)
  threading.Thread(target=server.serve_forever,daemon=True).start()
  try:
   with sync_playwright() as p:
    run(p,folder,scenario=session)
    run(p,folder,scenario=offline)
   assert server.requests==["/study.wav","/bad"],server.requests
  finally:
   server.shutdown();server.server_close()
  time.sleep(4)
 print("PASS P2 session")
