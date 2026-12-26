"""Probe only the specified public collection without user credentials."""
import urllib.request as http,json,os
folder=os.environ.get('FERMATA_TEST_FID','')
if not folder.isdecimal():raise SystemExit('Set FERMATA_TEST_FID to a public collection ID first.')
from urllib.error import HTTPError
url='https://api.bilibili.com/x/v3/fav/resource/list?media_id='+folder+'&pn=1&ps=20&platform=web'
try:
 with http.urlopen(url,timeout=12) as r:
  d=json.load(r)
  data=d.get('data') or {}
  print("HTTP",r.status,"code",d.get('code'),"matched id",str(data.get('info',{}).get('id'))==folder,"rows",len(data.get('medias') or []))
except HTTPError as e: print('HTTP',e.code,'manual import required')
