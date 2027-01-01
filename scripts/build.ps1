param([switch]$Probe,[switch]$SkipUI,[switch]$Release)
if($Probe -and $Release){throw "Probe uses a development build"}
. "$PSScriptRoot\env.ps1"
if(!$SkipUI){
 npm.cmd run build
 if($LASTEXITCODE){throw 'UI build failed'}
}
$profile='debug'
if($Release){$profile='release';cargo build --release --locked --workspace}
else{cargo build --locked --workspace}
if($LASTEXITCODE){throw 'Rust build failed'}
$dest=Join-Path $env:CARGO_TARGET_DIR $profile
Copy-Item -LiteralPath $env:FERMATA_MPV -Destination $dest -Force
$loader=Get-ChildItem "$dest\build\webview2-com-sys*" -Directory | Get-ChildItem -Recurse -Filter WebView2Loader.dll | Where-Object {$_.Directory.Name -eq 'x64'} | Select-Object -First 1
if ($loader) {Copy-Item -LiteralPath $loader.FullName -Destination $dest -Force}
$version=(Get-Content -LiteralPath "$root\package.json" -Raw | ConvertFrom-Json).version
$appDir=Join-Path $root $(if($Release){"dist\release-$version"}else{"dist\windows-$version"})
New-Item -ItemType Directory -Path $appDir -Force |Out-Null
foreach($f in @('fermata.exe','fermata-bridge.exe','libmpv-2.dll','WebView2Loader.dll')){
 Copy-Item -LiteralPath (Join-Path $dest $f) -Destination (Join-Path $appDir $f) -Force
}
if ($Probe) {
 ffmpeg.exe -loglevel error -f lavfi -i 'testsrc2=size=320x180:rate=24' -f lavfi -i 'sine=frequency=440:sample_rate=44100' -t 6 -c:v libx264 -threads 1 -pix_fmt yuv420p -c:a aac -y .tools/check.mp4
 ffmpeg.exe -loglevel error -i .tools/check.mp4 -vn -y .tools/check.wav
 $env:FERMATA_TEST_DATA="$root\.tools\probe-data"
 $env:FERMATA_PROBE="$root\.tools\check.mp4"
 $env:FERMATA_NULL_AUDIO="1"
 $start=Get-Date
 & "$dest\fermata.exe" | Out-Null
 if ($LASTEXITCODE -or (Get-Item .tools/probe.json).LastWriteTime -lt $start){throw 'Probe did not run'}
 $p=Get-Content .tools/probe.json -Raw|ConvertFrom-Json
 $p|ConvertTo-Json -Depth 5
 if (!$p.visible -or !$p.topmost -or !$p.frameless -or $p.video.width -ne 320 -or $p.audio.time -le 0 -or [Math]::Abs($p.seek.time-3) -gt 0.3){throw 'Probe failed'}
}
