"""Real WebView2, isolated media and settings, local-only model and metadata fixture."""
from desktop_test import run,sync_playwright,work,expect
from pathlib import Path
import tempfile,threading,json,os,shutil,time
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer

bv='BV1a12345678'
seen=[]
class Fixture(BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def respond(self,value):
  raw=json.dumps(value).encode()
  self.send_response(200)
  self.send_header('Content-Length',str(len(raw)))
  self.send_header('Content-Type','application/json')
  self.end_headers()
  self.wfile.write(raw)
 def do_GET(self):
  seen.append(self.path)
  if self.path=='/v1/models':return self.respond({'data':[{'id':'mock'}]})
  if self.path.startswith('/x/web-interface/view?'):
   return self.respond(dict(code=0,data={'bvid':bv,'title':'Practice','owner':{'mid':12,'name':'not shared'},'desc':'Artist - Session','aid':123}))
  self.send_error(404)
 def do_POST(self):
  data=json.loads(self.rfile.read(int(self.headers['content-length'])))
  arg=json.loads(data['messages'][1]['content'])
  seen.append(arg)
  if isinstance(arg,dict):
   assert set(arg)=={'sample','source'} and arg['source']=='B 站'
   result=dict(layout="artistFirst",fields=["title","artist"],extras=["description"])
  else:
   result=[]
   for row in arg:
    r={'id':row['id'],'evidence':'Practice','author':'Forbidden field'}
    if 'details' in row:r.update(title='Session',artist='Artist')
    result.append(r)
  self.respond({'choices':[{'message':{'content':json.dumps(result)}}]})

def projects(page,ctx,button,invoke,saved):
 def drop(paths):
  page.evaluate("""paths=>window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{event:'tauri://drag-drop',payload:{paths,position:{x:80,y:80}}})""",[str(p) for p in paths])
 first=folder/'薄荷.flp'
 second=folder/'Session.als'
 for p in (first,second):p.write_bytes(b'placeholder: no DAW content')
 a=first.with_suffix('.wav')
 shutil.copyfile(work/'check.wav',a)
 probe=invoke('pick_media',kind='drop',paths=[str(first),str(second),str(a)])
 assert len(probe['rows'])==2 and not probe['errors']
 drop([first,second,a])
 expect(page.locator('.songTitle')).to_have_count(2,timeout=18000)
 page.locator('.songTitle').filter(has_text='薄荷').click()
 button('暂停').wait_for()
 page.wait_for_timeout(480)
 assert invoke('control',op='status')['time']>0
 button('暂停').click()
 page.locator('.songTitle').filter(has_text='Session').click()
 button('重新匹配').wait_for()
 page.mouse.move(3,3)
 page.screenshot(path=str(work/'p4-project.png'))
 shutil.copyfile(a,second.with_suffix('.wav'))
 button("重新匹配").click()
 page.get_by_text('已匹配，保存资料后优先使用新导出。').wait_for()
 button("保存资料").click()
 saved()
 assert all(t['media'] for t in invoke('load_library')['tracks'])
 drop([first,a])
 page.wait_for_timeout(950);saved()
 assert len(invoke('load_library')['tracks'])==2
 assert first.read_bytes()==second.read_bytes()==b'placeholder: no DAW content'
 print('project references, folder sidecars, native playback, refresh, deduplication OK',flush=True)
 button('导入音乐').click()
 page.locator('textarea').fill(bv+' Practice')
 page.get_by_role('checkbox',name='自动导入可读 CC 字幕').uncheck()
 button('导入链接').click()
 page.locator('.songTitle').filter(has_text='Practice').wait_for()
 button('AI 整理').click()
 button('LM Studio').click()
 page.get_by_placeholder('https://…/v1').fill('http://127.0.0.1:'+str(server.server_port)+'/v1')
 button('读取本机模型').click()
 expect(page.get_by_placeholder('模型 ID')).to_have_value('mock')
 button('保存预设').click()
 button('来源流程').click()
 page.locator('.recipeEditor textarea').fill('Artist - Session，只从标题和简介识别歌名和演唱者')
 button('AI 设计流程').click()
 expect(page.get_by_label('标题格式')).to_have_value('artistFirst')
 assert not invoke('load_library')['settings'].get('recipes')
 page.mouse.move(1,1)
 page.screenshot(path=str(work/'p4-recipe.png'))
 button('保存来源流程').click()
 saved()
 page.locator('.aiList label').filter(has_text='Practice').locator('input').check()
 page.get_by_role('checkbox',name='标题信息不足时，联网补查 B 站资料').check()
 button('确认发送并整理 1 首').click()
 page.locator('.songTitle').filter(has_text='Session').nth(1).wait_for()
 saved()
 row=next(t for t in invoke('load_library')['tracks'] if t.get('bvid'))
 assert row['artist']=='Artist' and not row['author']
 batches=[v for v in seen if isinstance(v,list)]
 assert len(batches)==2 and len(batches[0])==1 and set(batches[0][0])=={'id','title'}
 assert batches[1][0]['details']=={'description':'Artist - Session'}
 assert not any(('card?' in v or 'reply?' in v) for v in seen if isinstance(v,str))
 print("AI design draft, confirmation, exact fields filtered, only the selected lookup requested",flush=True)

def walls(page,ctx,button,invoke,saved):
 db=invoke('load_library')
 assert db['settings']['recipes']['B 站']['extras']==['description']
 assert sum(bool(t.get('project') and t['media']) for t in db['tracks'])==2
 proj=folder/'project.json'
 def write(entry):proj.write_text(json.dumps(entry))
 write(dict(type='application',file='anything.exe',preview='sample.mp4'))
 try:invoke('wallpaper',action='preview',path=str(proj))
 except Exception as e:assert '应用程序' in str(e)
 else:raise AssertionError('app wallpaper accepted')
 write(dict(type='video',file='sample.mp4',title='Test'))
 shutil.copyfile(work/'check.mp4',folder/'sample.mp4')
 info=invoke('wallpaper',action='preview',path=str(proj))
 assert info['live'] and info['file'].endswith('sample.mp4')
 button('外观与联动').click()
 button('背景').click()
 page.get_by_label('背景图层').select_option('wallpaper')
 if os.environ.get('FERMATA_CHECK_ENGINE'):
  button('读取壁纸库').click()
  select=page.get_by_label('已安装壁纸')
  select.wait_for(timeout=32000)
  items=select.locator('option').all_text_contents()
  assert len(items)>1
  select.select_option(index=next(i for i,name in enumerate(items) if name.endswith('· scene')))
  button('同时应用到系统桌面…').wait_for()
  page.wait_for_function("()=>document.querySelector('.styleDemo .artLayer img')?.naturalWidth>0",timeout=6000)
  button('保存外观').click()
  saved()
  assert invoke('load_library')['settings']['looks']['global']['wallpaper']['project'].endswith('project.json')
  print('installed Wallpaper Engine verified by signature, list + preview saved; did not apply desktop change',flush=True)
 else:page.keyboard.press('Escape')
 print('video reference, application rejection and persisted sources OK',flush=True)
if __name__=='__main__':
 with tempfile.TemporaryDirectory(dir=work,ignore_cleanup_errors=True) as tmp:
  folder=Path(tmp)
  server=ThreadingHTTPServer(('127.0.0.1',0),Fixture)
  os.environ['FERMATA_TEST_BILI_PORT']=str(server.server_port)
  threading.Thread(target=server.serve_forever,daemon=True).start()
  try:
   with sync_playwright() as p:
    run(p,tmp,scenario=projects)
    run(p,tmp,scenario=walls)
  finally:server.shutdown();server.server_close()
  time.sleep(3)
 print('PASS P4')
