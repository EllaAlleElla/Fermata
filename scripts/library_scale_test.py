"""Exercise a large synthetic collection with a loopback chat service only."""
from desktop_test import run,work,sync_playwright,tempfile,time,expect,ThreadingHTTPServer,threading,Mock

def scenario(page,ctx,button,invoke,saved):
 button('试用示例旋律《潮汐来信》').click()
 page.locator('.songTitle').first.click()
 button('导入音乐').click()
 rows=['BV'+str(i).zfill(10)+' 练习曲 '+str(i).zfill(3) for i in range(1,462)]
 page.locator('textarea').fill('\n'.join(rows))
 before=time.monotonic()
 button('导入链接').click()
 page.locator('.songTitle').first.get_by_text('练习曲 001',exact=True).wait_for()
 print('461 rows to first visible',round((time.monotonic()-before)*1000),'ms')
 saved()
 assert len(invoke('load_library')['tracks'])==462
 assert 1<page.locator('.songTitle').count()<50
 page.locator('.songs').evaluate('node=>node.scrollTop=node.scrollHeight')
 page.locator('.songTitle').last.get_by_text('潮汐来信',exact=True).wait_for()
 print('full list scroll OK, mounted',page.locator('.songTitle').count())
 page.get_by_placeholder('搜索歌曲、艺术家、专辑').fill('练习曲 46')
 expect(page.locator('.songTitle')).to_have_count(2)
 server=ThreadingHTTPServer(('127.0.0.1',0),Mock)
 threading.Thread(target=server.serve_forever,daemon=True).start()
 try:
  before=time.monotonic()
  button('AI 整理').click()
  button('Ollama').wait_for()
  print('AI dialog visible',round((time.monotonic()-before)*1000),'ms')
  button('Ollama').click()
  page.get_by_placeholder('https://…/v1').fill('http://127.0.0.1:'+str(server.server_port)+'/v1')
  button('读取本机模型').click()
  expect(page.get_by_placeholder('模型 ID')).to_have_value('mock')
  button('保存预设').click()
  page.get_by_label('整理范围').select_option('all')
  expect(button('确认发送并整理 461 首')).to_be_enabled()
  page.get_by_label('整理范围').select_option('here')
  expect(button('确认发送并整理 2 首')).to_be_enabled()
  page.get_by_label('整理范围').select_option('custom')
  expect(button('确认发送并整理 0 首')).to_be_disabled()
  page.locator('.aiList input').first.check()
  page.get_by_placeholder('搜索歌名、UP 主或 BV 号').fill('461')
  page.locator('.aiList input').last.check()
  page.get_by_placeholder('搜索歌名、UP 主或 BV 号').fill('')
  page.locator('.toast').wait_for(state='hidden')
  page.mouse.move(8,8)
  page.screenshot(path=str(work/'ai-selection.png'))
  button('确认发送并整理 2 首').click()
  page.get_by_role('dialog').wait_for(state="hidden")
  saved()
  tracks=invoke('load_library')['tracks']
  assert len([t for t in tracks if t['artist']=='Test Artist'])==2
  assert Mock.received==['练习曲 001','练习曲 461'],Mock.received
  print('only 2 of 461 titles received by loopback model')
 finally:server.shutdown();server.server_close()

if __name__=='__main__':
 with tempfile.TemporaryDirectory(dir=work,ignore_cleanup_errors=True) as d:
  with sync_playwright() as p:run(p,d,scenario=scenario)
  time.sleep(4)
 print('PASS scale and selection')
