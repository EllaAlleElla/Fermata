"""Opt-in public MIT lecture playback probe. Muted, temporary data, no saved media."""
import sys
from pathlib import Path
from desktop_test import run,work,sync_playwright,tempfile,time

def scenario(page,ctx,button,invoke,saved):
    bv="BV197411s736"
    result=invoke("bili_cc",bvid=bv,ids=[])
    print("public subtitle availability",result["available"])
    children=[]
    ctx.on("page",lambda p:children.append(p))
    button("导入音乐").first.click()
    page.get_by_role("checkbox",name="自动导入可读 CC 字幕").uncheck()
    page.locator("textarea").fill(bv+" MIT 6.004")
    button("导入链接").click()
    page.locator(".songTitle").first.click()
    for _ in range(60):
        page.wait_for_timeout(350)
        state=invoke("control",op="status")
        if state["time"]>0.3:break
        if "未加载视频" in page.locator("body").inner_text():break
    print("public lecture stream",state,"child pages",len(children))
    assert state["time"]>0 and state["width"]==0 and not children
    button("暂停").click()
    page.wait_for_timeout(450)
    assert invoke("control",op="status")["paused"]
    assert not invoke("load_library")["tracks"][0]["media"]
    if "--cache" in sys.argv:
        invoke("control",op="stop")
        cached=invoke("audio_cache",bvid=bv,remove=False)
        path=Path(cached["path"])
        print("lecture bytes",cached["bytes"],"seconds",cached["duration"])
        assert path.is_relative_to(work) and cached["audio"] and not cached["video"]
        assert cached["bytes"]==path.stat().st_size and abs(cached["duration"]-state["duration"])<3
        ctx.set_offline(True)
        invoke("play_file",path=str(path),video=False,at=7)
        page.wait_for_timeout(950)
        status=invoke("control",op="status")
        assert status["time"]>7 and status["width"]==0
        invoke("control",op="stop")
        page.wait_for_timeout(400)
        invoke("audio_cache",bvid=bv,remove=True)
        assert not path.exists()
        print("temporary lecture audio cached, verified and removed")

if __name__=='__main__':
    with tempfile.TemporaryDirectory(dir=work,ignore_cleanup_errors=True) as d:
        with sync_playwright() as p:run(p,d,scenario=scenario)
        time.sleep(4)
    print("PASS spoken lecture")
