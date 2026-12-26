"""Build an unsigned, per-user Windows installer for local evaluation.
Use CPython 3.12 x64 (msilib). No network, custom installer actions or service.
The local package includes third-party binaries. See THIRD_PARTY.md before sharing.
"""
from pathlib import Path
import json, shutil, tempfile, uuid, warnings
warnings.filterwarnings("ignore", category=DeprecationWarning, module="__main__")
import msilib as m
from msilib import schema, sequence
root=Path(__file__).resolve().parents[1]
version=json.loads((root/'package.json').read_text(encoding='utf-8'))['version']
build=root/'dist'/('release-'+version)
out=root/'dist'/('Fermata-'+version+'-win64.msi')
upgrade="{28785EF3-D1B2-45A7-9F98-C50878B3EAD6}"
def identity(name):
 return "{"+str(uuid.uuid5(uuid.UUID(upgrade),name)).upper()+"}"
if not m.AMD64:raise RuntimeError('Use 64-bit CPython 3.12')
if not (build/'fermata.exe').is_file():raise RuntimeError('Run scripts/build.ps1 -Release first')
if not all(shutil.which(name) for name in ['ffmpeg.exe','ffprobe.exe']):raise RuntimeError("Missing FFmpeg/FFprobe")
def build_package(tmp):
 db=m.init_database(str(tmp/'output.msi'),schema,'Fermata',identity('product/'+version),version,'EllaAlleElla')
 si=db.GetSummaryInformation(6)
 si.SetProperty(m.PID_WORDCOUNT,10) # compressed, long names, no elevation
 si.SetProperty(m.PID_PAGECOUNT,500)
 si.Persist()
 for name in sequence.tables:
  actions=[(a,c,225 if a=='LaunchConditions' else n) for a,c,n in getattr(sequence,name) if n>0]
  m.add_data(db,name,actions)
 m.add_data(db,'TextStyle',[('Normal','Segoe UI',9,0,0),('Heading','Segoe UI',16,0,1)])
 m.add_data(db,'Property',[('DefaultUIFont','Normal')])
 welcome=m.Dialog(db,'Welcome',50,50,320,148,3,'Fermata Setup','Install','Install','Cancel')
 welcome.text('Title',16,12,260,24,3,'{\\Heading}Fermata '+version)
 welcome.text('Body',16,44,290,57,3,'Install the music player and optional extension files for this Windows account. Your local library and media will be preserved. Open Fermata from the Start menu after setup.')
 welcome.pushbutton('Install',159,110,70,22,3,'&Install','Cancel').event('EndDialog','Return')
 welcome.pushbutton('Cancel',234,110,70,22,3,'Cancel','Install').event('EndDialog','Exit')
 m.add_data(db,'InstallUISequence',[('Welcome','NOT Installed AND NOT REMOVE AND UILevel >= 5',1250)])
 for name,message,order in [('Complete','Setup completed.',-1),('ErrorExit','Setup could not finish. Check disk space, close Fermata and retry.',-3),('Canceled','Setup was canceled.',-2)]:
  dlg=m.Dialog(db,name,50,50,290,100,3,'Fermata Setup','OK','OK','OK')
  dlg.text('Message',16,16,258,40,3,message)
  dlg.pushbutton('OK',205,65,66,19,3,'OK','OK').event('EndDialog','Return')
  m.add_data(db,'InstallUISequence',[(name,'UILevel >= 5',order)])
 m.add_data(db,'Property',[
  ('UpgradeCode',upgrade),('ARPNOMODIFY','1'),('ARPURLINFOABOUT','https://github.com/EllaAlleElla/Fermata'),
  ('SecureCustomProperties','OLDERFERMATA;NEWERFERMATA'),('INSTALLLEVEL','1')])
 m.add_data(db,'Upgrade',[(upgrade,None,version,None,1,None,'OLDERFERMATA'),(upgrade,version,None,None,2,None,'NEWERFERMATA')])
 m.add_data(db,'LaunchCondition',[('VersionNT64','Fermata requires 64-bit Windows.'),('Installed OR NOT NEWERFERMATA','A newer Fermata version is already installed.')])
 feature=m.Feature(db,"Player","Fermata","Fermata desktop player and optional browser extension",1)
 feature.set_current()
 cab=m.CAB("fermata.cab")
 def directory(logical,parent=None,default="."):
  return m.Directory(db,cab,parent,str(tmp),logical,default,0)
 target=directory("TARGETDIR",default="SourceDir")
 base=directory("LocalAppDataFolder",target)
 programs=directory("Programs",base,"Programs")
 app=directory("INSTALLDIR",programs,"Fermata")
 binaries=directory("Binaries",directory("Dist",app,"dist"),"windows")
 extension=directory("Extension",directory("Apps",app,"apps"),"EXT|extension")
 scripts=directory("Scripts",app,"scripts")
 directory("ProgramMenuFolder",target)
 def add(src,folder=binaries):
  src=Path(src)
  if not src.is_file():raise FileNotFoundError(src)
  # The Windows cabinet writer accepts legacy local code pages only.
  # Stage ASCII names outside the checkout. Keep all file bytes intact.
  tmpfile=tmp/src.name
  shutil.copyfile(src,tmpfile)
  component=m.make_id('c_'+src.name)
  cid=identity(folder.logical+'/'+src.name)
  folder.start_component(component,feature,0,keyfile=src.name,uuid=cid)
  return folder.add_file(src.name,src=str(tmpfile))
 exe=add(build/'fermata.exe')
 for name in ['fermata-bridge.exe','WebView2Loader.dll','libmpv-2.dll']:add(build/name)
 for name in ['ffmpeg.exe','ffprobe.exe']:add(shutil.which(name))
 for name in ['manifest.json','automatic.js','overlay.js','worker.js','popup.html','panel.js','popup.js']:add(root/'apps'/'extension'/name,extension)
 license_file=Path(shutil.which("ffmpeg.exe")).resolve().parents[1]/"LICENSE"
 if license_file.is_file():add(license_file,app)
 install_script=tmp/'registration'/'extension-link.ps1'
 install_script.parent.mkdir()
 install_script.write_text((root/'scripts'/'extension-link.ps1').read_text('utf8').replace("dist\\windows-"+version,"dist\\windows"),encoding="utf8")
 add(install_script,scripts)
 for name in ['README.md','README.en.md','THIRD_PARTY.md']:add(root/name,app)
 m.add_data(db,'Shortcut',[('FermataMenu','ProgramMenuFolder','Fermata','c_fermata.exe','[#'+exe+']',None,'Fermata',None,None,None,1,'Binaries')])
 print("Compressing",cab.index,"files",flush=True)
 cab.commit(db)
 db.Commit()
 del si,db
if __name__=="__main__":
 with tempfile.TemporaryDirectory(prefix='FermataMSI-') as temp:
  tmp=Path(temp)
  build_package(tmp)
  shutil.copyfile(tmp/'output.msi',out)
 print('Created',out.name,out.stat().st_size)
