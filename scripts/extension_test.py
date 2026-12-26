from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True)
 page=b.new_page()
 page.set_default_timeout(5000)
 # Simulated activeTab fixture. No calls to a live account.
 page.route("**/*",lambda r:r.fulfill(body='<body><div id="send"></div><div id="copy"></div><p id="message"></p><main></main></body>',content_type='text/html'))
 page.goto('https://space.bilibili.com/123456789/favlist?fid=987654321',wait_until='domcontentloaded')
 page.evaluate("""()=>{window.chrome.tabs={query:async()=>[{id:42,url:location.href}]};
 window.chrome.scripting={executeScript:async({args,func})=>[{result:func(...args)}]}}""")
 page.add_script_tag(path=str(root/'apps/extension/popup.js'))
 page.locator("main").evaluate("""el=>el.innerHTML='<a href="https://www.bilibili.com/video/BV17x411w7KC/">unrelated</a>'""")
 assert page.evaluate("async()=>{try{await collect();return false}catch(e){return true}}")
 page.locator("main").evaluate("""el=>el.innerHTML+='<div class="favlist-main"><a href="https://www.bilibili.com/video/BV1xx411c7FS/">Clip</a><a href="https://www.bilibili.com/video/BV1xx411c7FS/">dupe</a></div>'""")
 assert page.evaluate("collect()")==[dict(bvid='BV1xx411c7FS',title='Clip')]
 for path in ['/123456789/favlist?fid=987654321&ftype=create','/123456789?fid=987654321']:
  page.evaluate('(path)=>history.replaceState(null,"",path)',path)
  assert page.evaluate("collect()")==[dict(bvid='BV1xx411c7FS',title='Clip')]
 print('Fixture passed. Homepage links ignored, duplicate video omitted.')
 page.goto('https://www.bilibili.com/video/BV1a12345678/')
 page.evaluate("""()=>{
  document.body.insertAdjacentHTML("beforeend",'<button id=readCC></button><div id=tracks hidden><select id=languages></select><button id=sendCC></button><button id=saveCC></button></div>')
  window.chrome.tabs={query:async()=>[{id:42,url:location.href}]};
  window.chrome.scripting={executeScript:async({args,func})=>[{result:await func(...args)}]};
  window.chrome.runtime={sendMessage:async(msg)=>{window.delivered=msg;return {queued:1}}};
  window.calls=[];
  window.fetch=async(url,options)=>{
    calls.push([String(url),options.credentials]);
    const response=body=>({ok:true,json:async()=>body});
    if(String(url).includes('x/web-interface/view'))return response({code:0,data:{bvid:'BV1a12345678',title:'Demo',cid:123}});
    if(String(url).includes('x/player/v2'))return response({code:0,data:{subtitle:{subtitles:[
     {lan_doc:'English',id_str:'100',subtitle_url:'//i0.hdslb.com/demo.bcc?test=1'},
     {lan_doc:'Other',id_str:'101',subtitle_url:'https://example.org/demo.bcc'}
    ]}}});
    if(String(url).startsWith('https://i0.hdslb.com/'))return response({body:[{from:0,to:1,content:'Demo line'}]});
    throw Error("unexpected host");
  };
 }""")
 page.add_script_tag(path=str(root/'apps/extension/popup.js'))
 page.locator("#readCC").click()
 page.locator("#languages").wait_for()
 assert page.locator('#languages option').count()==1
 page.locator("#sendCC").click()
 page.wait_for_function("()=>!!window.delivered")
 item=page.evaluate("delivered.items[0]")
 assert item['cc']==dict(name='English',id='123-100',body=[dict(content='Demo line',**{'from':0,'to':1})])
 assert page.evaluate("calls.at(-1)[1]")=='omit'
 assert not page.evaluate("JSON.stringify(delivered).includes('https:')")
 with page.expect_download() as download:
  page.locator("#saveCC").click()
 assert download.value.suggested_filename.endswith('.bcc')
 print('CC: fixture main page -> selected track -> validated payload + BCC download')
 b.close()
