"""Use --live for a short, muted public embed check. Default is an offline media fixture."""
from desktop_test import run,work,sync_playwright,tempfile,time,sys,expect
from base64 import b64encode
import os
def scenario(page,ctx,button,invoke,saved):
 live='--live' in sys.argv
 opened=[]
 ctx.on('page',lambda p:opened.append(p))
 if not live:
  src=b64encode((work/'check.mp4').read_bytes()).decode()
  ctx.route('https://player.bilibili.com/**',lambda r:r.fulfill(content_type='text/html',body='<video style="width:100%" src="data:video/mp4;base64,'+src+'"></video>'))
 button('试用示例旋律《潮汐来信》').click()
 button('导入音乐').click()
 page.locator('textarea').fill('https://www.bilibili.com/video/BV1B7411m7LV/?spm_id_from=x Embedded test')
 page.get_by_role('checkbox',name='自动导入可读 CC 字幕').uncheck()
 button('导入链接').click()
 song=page.locator('.songTitle').filter(has_text='Embedded test')
 def wait_web():
  for _ in range(55):
   page.wait_for_timeout(350)
   if page.locator('[aria-label="播放进度"]').evaluate('x=>Number(x.value)')>0.12:break
  s=invoke('web_control',op='status')
  print('embedded',s,flush=True)
  assert s['time']>0 and not s['paused']
  return s
 page.locator('.trackRow').filter(has_text='Embedded test').get_by_title('播放规则').click()
 page.get_by_label("单曲 video").select_option("video")
 page.keyboard.press("Escape")
 song.dblclick()
 s=wait_web()
 assert len(opened)==1, len(opened)
 child=opened[0]
 assert 'player.bilibili.com/player.html' in child.url
 assert not child.evaluate("""async()=>{try{return !!(await window.__TAURI_INTERNALS__.invoke("load_library"))}catch{return false}}""")
 button('暂停').click()
 page.wait_for_timeout(530)
 assert invoke('web_control',op='status')['paused']
 page.locator('.video').wait_for()
 page.wait_for_timeout(600)
 size=child.evaluate("()=>[innerWidth,innerHeight]")
 print('video slot',size,flush=True)
 assert size[0]>150 and size[1]>100
 def seek(value):
  page.get_by_label('播放进度').evaluate("""(el,x)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,x);el.dispatchEvent(new Event('input',{bubbles:true}))}""",value)
 seek(2.5)
 page.wait_for_timeout(500)
 print("after seek",invoke("web_control",op="status"),flush=True)
 assert abs(invoke('web_control',op='status')['time']-2.5)<0.35
 button('桌面歌词').dblclick()
 page.wait_for_timeout(1100)
 assert len([p for p in ctx.pages if '?float' in p.url])==1
 button('播放').click()
 page.wait_for_timeout(1050)
 assert invoke('web_control',op='status')['time']>2.55
 button('桌面歌词').click()
 page.wait_for_timeout(600)
 assert invoke('load_library')['tracks']
 if not live:
  button('顺序播放').click();button('随机播放').click();button('单曲循环').click()
  seek(5.7)
  page.wait_for_timeout(1300)
  assert invoke('web_control',op='status')['ended']
  expect(page.locator('.footerTrack')).to_contain_text('Embedded test')
  print('end and pause passed')
  button('播完暂停').click()
  button('播放').click()
  wait_web()
  seek(5.7)
 else:button('下一首').click()
 expect(page.locator('.footerTrack')).to_contain_text('潮汐来信')
 page.wait_for_timeout(1100)
 assert invoke("control",op="status")['time']>0
 assert not any("player.bilibili.com" in p.url for p in ctx.pages)
 button('桌面歌词').click()
 page.wait_for_timeout(1000)
 button('桌面歌词').click()
 assert invoke('control',op='status')['time']>1
 print('web -> local and lyrics passed')
 if live:
  try:
   if not os.environ.get("FERMATA_TEST_COLLECTION"):return
   entries=invoke("bilibili",input=os.environ["FERMATA_TEST_COLLECTION"])
   print('public folder returned',len(entries),'entries')
  except Exception as e:print("public folder unavailable",str(e)[:120])
 else:
  page.locator('.top .plain').first.click()
  song.click()
  page.wait_for_timeout(650)
  page.locator('.nav').first.click()
  page.locator('.songTitle').last.click()
  page.wait_for_timeout(1300)
  assert invoke('control',op='status')['time']>0
  assert not any("player.bilibili.com" in p.url for p in ctx.pages)
  print("switch during load OK")
if __name__=='__main__':
 with tempfile.TemporaryDirectory(dir=work,ignore_cleanup_errors=True) as d:
  with sync_playwright() as p:run(p,d,scenario=scenario)
  time.sleep(4)
 print('PASS web playback')
