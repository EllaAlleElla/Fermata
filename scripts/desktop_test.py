"""Windows desktop smoke test. Uses a temporary library, muted mpv, and a loopback WebView2 test session."""
from pathlib import Path
import tempfile,os,sys,json,subprocess,time,socket,threading
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright,expect
from urllib.request import urlopen
root=Path(__file__).resolve().parents[1]
work=root/'.tools'
version=json.loads((root/'package.json').read_text(encoding='utf8'))['version']
exe=Path(os.environ.get('FERMATA_TEST_EXE',root/f'dist/windows-{version}/fermata.exe'))
assert exe.exists()
class Mock(BaseHTTPRequestHandler):
 received=[]
 def do_GET(self):
  assert self.path=='/v1/models'
  out=b'{"data":[{"id":"mock"},{"id":"other"}]}'
  self.send_response(200);self.send_header('Content-Length',str(len(out)));self.end_headers();self.wfile.write(out)
 structured=True
 def do_POST(self):
  msg=json.loads(self.rfile.read(int(self.headers['content-length'])))
  if self.structured:
   assert self.path=='/api/generate' and msg['raw'] and not msg['stream']
   items=json.loads(msg['prompt'].split('原始数据：',1)[1].splitlines()[0])
   assert msg['format']['items']['properties']['id']['enum']==[r['id'] for r in items]
  else:
   assert self.path=='/v1/chat/completions'
   items=json.loads(msg['messages'][1]['content'])
  assert msg['model']=='mock'
  Mock.received.extend(i["title"] for i in items)
  assert all(set(row)=={'title','id'} for row in items)
  generated=[dict(id=x['id'],title='Test Song',artist='Test Artist',evidence=x['title']) for x in items]
  out=json.dumps({'response':json.dumps(generated)} if self.structured else {'choices':[{'message':{'content':json.dumps(generated)}}]}).encode()
  self.send_response(200);self.send_header('Content-Length',str(len(out)));self.end_headers();self.wfile.write(out)
def run(p,folder,restart=False,scenario=None):
 with socket.socket() as sock:
  sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 url=f'http://127.0.0.1:{port}'
 data=Path(folder)/'io.ellaalleella.fermata'
 data.mkdir(exist_ok=True)
 env={**os.environ,'LOCALAPPDATA':str(folder),'FERMATA_TEST_DATA':str(data),'FERMATA_NULL_AUDIO':'1','WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS':f'--mute-audio --remote-debugging-port={port} --remote-debugging-address=127.0.0.1','WEBVIEW2_USER_DATA_FOLDER':str(data/'webview')}
 env.pop('FERMATA_PROBE',None)
 env.pop('FERMATA_MPV',None)
 proc=subprocess.Popen([str(exe)],env=env,cwd=root)
 page=None
 try:
  for i in range(150):
   if proc.poll()!=None:raise RuntimeError('native exit '+str(proc.returncode))
   try:
    with urlopen(url+'/json/list',timeout=.4) as stream:
     if any('tauri.localhost' in v.get('url','') for v in json.load(stream)):break
   except OSError:pass
   time.sleep(.2)
  browser=p.chromium.connect_over_cdp(url,timeout=60000)
  ctx=browser.contexts[0]
  page=ctx.pages[0] if ctx.pages else ctx.wait_for_event('page',timeout=12000)
  page.wait_for_url('http://tauri.localhost/**',timeout=20000)
  page.on('pageerror',lambda e:print('web error',e))
  page.on('console',lambda e:print('console',e.text) if e.type=='error' else None)
  page.set_default_timeout(9000)
  def shot(name):
   page.screenshot(path=str(work/(name+'.png')),timeout=6000)
  def button(name):return page.get_by_role('button',name=name,exact=True)
  def invoke(cmd,**data):return page.evaluate("([cmd,data])=>window.__TAURI_INTERNALS__.invoke(cmd,data)",[cmd,data])
  def saved():
   page.wait_for_timeout(280)
   page.get_by_text("已保存",exact=True).wait_for()
  print('opened',page.url,page.viewport_size,flush=True)
  saved()
  if scenario:
   page.fermata_pid=proc.pid
   scenario(page,ctx,button,invoke,saved)
   return
  if restart:
   actual=invoke('load_library')
   print('reload',len(actual['tracks']),len(actual['lists']),actual['rev'])
   assert len(actual['tracks'])==4 and len(actual['lists'])==2
   assert actual['lists'][0]['position']==0 and actual['settings']['dark']
   assert any(t['artist']=='手动录入' and t['locked'] for t in actual['tracks'])
   assert actual['lists'][0]['ids'][1]==actual['lists'][1]['ids'][0]
   assert any(t['title']=='Test Song' for t in actual['tracks'])
   assert any(t['title']=='潮汐来信' and t['lyrics'][0]['lines'][1]['text']=='改过的歌词' for t in actual['tracks'])
   shot('reload')
   return
  shot('library-empty')
  button('试用示例旋律《潮汐来信》').click()
  page.locator('.songTitle').first.click()
  page.wait_for_timeout(1200)
  print('playing',invoke('control',op='status'))
  assert invoke('control',op='status')['time']>0
  button('桌面歌词').dblclick()
  page.wait_for_timeout(1100)
  assert sum('?float' in t.url for t in ctx.pages)==1
  assert invoke('load_library')['tracks']
  button('暂停').click()
  page.wait_for_timeout(450)
  assert invoke('control',op='status')['paused']
  button('桌面歌词').click()
  page.wait_for_timeout(550)
  assert not any('?float' in t.url for t in ctx.pages)
  button('播放').click()
  print('lyrics toggle, double click and resume OK')
  button('歌词对轴').click()
  page.locator('#lyric-1').fill('改过的歌词')
  page.locator('#lyric-1').press('Enter')
  page.wait_for_timeout(400)
  shot('editor')
  button('撤销').click()
  page.locator('.editor').get_by_role('button',name='添加一句').click()
  page.locator('#lyric-5').fill('测试行')
  button('撤销').click()
  page.locator('.top .plain').first.click()
  def collect(i):
   page.locator('.trackRow .actions').nth(i).get_by_title('收藏到歌单').click()
  for label in ['夜航','下午']:
   if page.locator('.nav').count() and not page.locator('.songTitle').count():page.locator('.nav').first.click()
   collect(0);button('新建歌单并收藏').click()
   page.get_by_label('歌单名称').fill(label);page.keyboard.press('Enter')
  page.locator('.nav').first.click()
  button('导入音乐').click()
  clean='https://space.bilibili.com/123456789/favlist?fid=987654321'
  page.locator('textarea').fill(clean+'&ftype=create&spm_id_from=source')
  page.locator('textarea').blur()
  expect(page.locator('textarea')).to_have_value(clean)
  page.locator('textarea').fill('BV17x411w7KC Test Artist - Test Song')
  page.get_by_role('checkbox',name='自动导入可读 CC 字幕').uncheck()
  button('导入链接').click()
  page.get_by_text('Test Artist - Test Song',exact=True).first.wait_for()
  collect(0);button('夜航').click();page.keyboard.press('Escape')
  page.locator('.nav').filter(has_text='夜航').click()
  page.get_by_title('下移').first.click()
  page.get_by_title('播放规则').first.click()
  page.locator('[role=dialog] select').first.select_option('0')
  page.locator('[role=dialog] select').nth(1).select_option('local')
  shot('rules')
  page.keyboard.press('Escape')
  page.locator('.nav').first.click()
  server=ThreadingHTTPServer(('127.0.0.1',0),Mock)
  threading.Thread(target=server.serve_forever,daemon=True).start()
  try:
   button('AI 整理').click()
   button('Ollama').click()
   expect(page.get_by_placeholder('https://…/v1')).to_have_value('http://127.0.0.1:11434/v1')
   button('LM Studio').click()
   Mock.structured=False
   expect(page.get_by_placeholder('https://…/v1')).to_have_value('http://127.0.0.1:1234/v1')
   page.get_by_placeholder('https://…/v1').fill('http://127.0.0.1:'+str(server.server_port)+'/v1')
   button('读取本机模型').click()
   expect(page.get_by_placeholder('模型 ID')).to_have_value('mock')
   button('保存预设').click()
   shot('ai-scope')
   button('确认发送并整理 1 首').click()
   page.get_by_text('Test Artist',exact=True).first.wait_for()
   assert Mock.received==['Test Artist - Test Song']
  finally:server.shutdown();server.server_close()
  (data/'sub.srt').write_text('1\n00:00:00,100 --> 00:00:04,800\n同步字幕\n',encoding='utf8')
  subprocess.run(['ffmpeg','-v','error','-i',str(work/'check.mp4'),'-i',str(data/'sub.srt'),'-c','copy',str(data/'测试字幕.mkv')],check=True)
  cc=invoke('pick_media',kind='drop',paths=[str(data/'测试字幕.mkv')])
  assert '同步字幕' in cc['rows'][0]['subtitles'][0]['text']
  print('embedded Chinese subtitle decoded')
  paths=[str(work/'check.mp4'),str(work/'check.wav')]
  page.evaluate("""paths=>window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{event:'tauri://drag-drop',payload:{paths,position:{x:80,y:80}}})""",paths)
  page.locator('.songTitle').nth(3).wait_for(timeout=15000)
  button('AI 整理').click()
  expect(page.locator('.aiList input')).to_have_count(2)
  expect(button('确认发送并整理 0 首')).to_be_disabled()
  page.get_by_label('整理范围').select_option("all")
  expect(button('确认发送并整理 2 首')).to_be_enabled()
  page.get_by_label('整理范围').select_option("custom")
  button('只选第一首').click()
  expect(button('确认发送并整理 1 首')).to_be_enabled()
  page.locator('.aiList input').last.check()
  expect(button('确认发送并整理 2 首')).to_be_enabled()
  button('清空').click()
  expect(button('确认发送并整理 0 首')).to_be_disabled()
  page.keyboard.press('Escape')
  page.locator('.songTitle').first.click()
  page.wait_for_timeout(850)
  button('显示视频').click()
  page.wait_for_timeout(700)
  assert invoke('control',op='status')['width']==320
  button('切换为音频').click()
  page.locator('.top .plain').first.click()
  page.locator('.songTitle').nth(1).click()
  page.wait_for_timeout(600);button('暂停').click()
  print('paused',invoke('control',op='status'))
  saved()
  shot('library-full')
  page.get_by_title('编辑资料').nth(1).click()
  page.get_by_label('演唱者').fill('手动录入')
  button('保存资料').click()
  page.get_by_text('手动录入',exact=True).first.wait_for()
  page.get_by_placeholder('搜索歌曲、艺术家、专辑').fill('check')
  expect(page.locator('.songTitle')).to_have_count(2)
  button('顺序播放').click()
  page.locator('.songTitle').first.click()
  page.wait_for_timeout(480)
  button('下一首').click()
  page.locator('.footerTrack').get_by_text('手动录入').wait_for()
  print('shuffle confined to two filtered local files')
  button('清除搜索').click()
  button('随机播放').click()
  page.locator('.songTitle').nth(1).click()
  page.wait_for_timeout(470)
  invoke('control',op='seek',value=5.7)
  page.wait_for_timeout(1300)
  snap=invoke('control',op='status')
  print('loop',snap)
  assert snap['time']<4 and not snap['ended']
  button('单曲循环').click()
  button('播完暂停').click()
  page.locator('.songTitle').first.click()
  page.wait_for_timeout(550)
  invoke('control',op='seek',value=5.6)
  page.wait_for_timeout(1450)
  page.locator('.footerTrack').get_by_text('手动录入').wait_for()
  print('auto advance OK')
  page.context.set_offline(True)
  page.wait_for_timeout(500)
  page.locator('.songTitle').nth(2).click()
  page.locator('.toast').filter(has_text='离线').wait_for()
  page.locator('.songTitle').nth(3).click()
  page.wait_for_timeout(700)
  assert invoke('control',op='status')['time']>0
  print('offline local playback OK')
  page.context.set_offline(False)
  button('切换主题').click()
  saved()
  shot('dark-library')
  # Use the real compiled host, without touching the user's inbox.
  import struct
  packet=json.dumps({'op':'import','items':[{'bvid':'BV1xx411c7FS','title':'Bridge demo'}]}).encode('utf8')
  r=subprocess.check_output([str(exe.parent/'fermata-bridge.exe')],input=struct.pack('<I',len(packet))+packet,env={**os.environ,'LOCALAPPDATA':folder})
  assert json.loads(r[4:])['queued']==1
  assert len(list((data/'inbox').glob('*.json')))==1
  button('导入音乐').click();button('接收扩展清单').click()
  page.get_by_text('Bridge demo',exact=True).first.wait_for()
  saved()
  assert not list((data/'inbox').glob('*.json'))
  print('native host import acknowledged')
  page.get_by_title('编辑资料').first.click()
  button('移出音乐库').click();button('确认移出音乐库，保留文件').click()
  saved()
  assert len(invoke('load_library')['tracks'])==4
  print('library removal OK')
 except Exception:
  if page:
   try:
    print('UI',page.locator('body').inner_text()[:900])
    page.screenshot(path=str(work/'failure.png'),timeout=4000)
   except Exception as diag:print('Failure capture unavailable',str(diag)[:100])
  raise
 finally:
  if page:
   try:page.evaluate('()=>window.__TAURI_INTERNALS__.invoke("plugin:window|close",{label:"main"})')
   except Exception:pass
  scenario_failed=sys.exc_info()[0] is not None
  try:
   code=proc.wait(timeout=10)
   print('exit',code)
   assert code==0
  except subprocess.TimeoutExpired:
   proc.terminate();proc.wait(timeout=6)
   if not scenario_failed:raise RuntimeError("Failed to close normally")
if __name__=='__main__':
 with tempfile.TemporaryDirectory(dir=work,ignore_cleanup_errors=True) as d:
  with sync_playwright() as p:
   run(p,d)
   run(p,d,True)
  # WebView2 children can hold the cache briefly after the native window exits.
  time.sleep(4)
 print('PASS desktop smoke')
