"""Local MV follows the native video only when its video channel is in use."""
import tempfile
from desktop_test import run,work,sync_playwright,expect

def configure(page,button):
 button("外观与联动").click()
 button("背景").click()
 page.get_by_label("背景图层").select_option("mv")
 button("保存外观").click()

def mv(page,ctx,button,invoke,saved):
 path=str(work/'check.mp4')
 try:
  invoke('background_file',path=path)
 except Exception as e:
  assert "请重新选择" in str(e)
 else:raise AssertionError("Arbitrary background should not be accessible")
 configure(page,button)
 saved()
 page.evaluate("""paths=>window.__TAURI_INTERNALS__.invoke('plugin:event|emit',{event:'tauri://drag-drop',payload:{paths,position:{x:80,y:80}}})""",[path])
 page.locator('.songTitle').first.click()
 button('暂停').wait_for()
 page.locator(".footerTrack").click()
 expect(page.locator(".now")).to_be_visible()
 bg=page.locator('.artLayer video')
 expect(bg).to_have_count(0)
 button("显示视频").click()
 bg.wait_for()
 page.wait_for_function("()=>{const e=document.querySelector('.artLayer video');return e.muted && !e.paused && e.currentTime>.4}")
 button("暂停").click()
 page.wait_for_function("()=>document.querySelector('.artLayer video').paused")
 page.get_by_label('播放进度').evaluate("""el=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,3);el.dispatchEvent(new Event('input',{bubbles:true}))}""")
 page.wait_for_function("()=>Math.abs(document.querySelector('.artLayer video').currentTime-3)<.41",timeout=2400)
 print("MV: permissions, audio-only fallback, muted playback, paused seek OK",flush=True)
 # Reopening the player while paused must restore the frame at its actual position.
 page.locator(".footerTrack").click()
 expect(bg).to_have_count(0)
 page.locator(".footerTrack").click()
 bg.wait_for()
 page.wait_for_timeout(900)
 snap=invoke('control',op='status')
 current=bg.evaluate("el=>el.currentTime")
 print("after reopen",snap['time'],current,flush=True)
 assert abs(current-snap["time"])<.41
 button("切换为音频").click()
 expect(bg).to_have_count(0)

if __name__=="__main__":
 with sync_playwright() as p:
  with tempfile.TemporaryDirectory(dir=work,ignore_cleanup_errors=True) as folder:
   run(p,folder,scenario=mv)
 print("PASS local MV")
