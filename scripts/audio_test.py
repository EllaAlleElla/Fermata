"""Exercise the Windows output device with silence, without changing system volume."""
from pathlib import Path
import os, subprocess, tempfile, json, time
root=Path(__file__).resolve().parents[1]
version=json.loads((root/'package.json').read_text(encoding='utf8'))['version']
exe=root/f'dist/windows-{version}/fermata.exe'
with tempfile.TemporaryDirectory(dir=root/'.tools',ignore_cleanup_errors=True) as tmp:
 path=Path(tmp)/'silent.mp4'
 subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=320x180:rate=24','-f','lavfi','-i','anullsrc=sample_rate=44100:channel_layout=stereo','-t','6','-c:v','libx264','-threads','1','-c:a','aac',str(path)],check=True)
 subprocess.run(['ffmpeg','-v','error','-i',str(path),'-vn',str(path.with_suffix('.wav'))],check=True)
 env={**os.environ,'FERMATA_PROBE':str(path),'FERMATA_TEST_DATA':tmp,'WEBVIEW2_USER_DATA_FOLDER':str(Path(tmp)/'webview')}
 env.pop('FERMATA_NULL_AUDIO',None)
 env.pop('FERMATA_MPV',None)
 subprocess.run([str(exe)],env=env,timeout=45,check=True)
 data=json.loads((path.parent/'probe.json').read_text())
 print(data)
 assert data['video']['width']==320 and data['visible'] and data['frameless'] and data['topmost']
 assert data['audio']['audio'] not in ('null','') and data['audio']['time']>0
 assert abs(data['seek']['time']-3)<.3
 time.sleep(4)
