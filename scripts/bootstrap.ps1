# Run only when setting up this checkout for Windows x64 development.
. "$PSScriptRoot\env.ps1"
New-Item .tools -ItemType Directory -Force | Out-Null
function Get-VerifiedFile([string]$url,[string]$digest,[string]$out) {
 if(!(Test-Path -LiteralPath $out) -or (Get-FileHash -LiteralPath $out).Hash -ne $digest) {
   curl.exe -fLsS --retry 3 $url -o $out
   if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $out).Hash -ne $digest){throw "Download verification failed for $out"}
 }
}
function Expand-Tool([string]$repo,[string]$release,[string]$archive,[string]$digest,[string]$output) {
 Get-VerifiedFile "https://github.com/$repo/releases/download/$release/$archive" $digest ".tools/$archive"
 7z.exe x ".tools/$archive" "-o$output" -y -bso0
 if($LASTEXITCODE){throw "Could not extract $archive"}
}
if(!(Test-Path "$tools\gcc\mingw64\bin\gcc.exe")) {
 Expand-Tool 'brechtsanders/winlibs_mingw' '16.2.0posix-23.1.3-14.0.0-ucrt-r3' 'winlibs-x86_64-posix-seh-gcc-16.2.0-mingw-w64ucrt-14.0.0-r3.7z' 'db014a73b71907c6c778fd1c938056cddcae9023f89f8dfff7783d9e45baf975' "$tools\gcc"
}
if(!(Test-Path -LiteralPath $env:FERMATA_MPV)){
 Expand-Tool 'shinchiro/mpv-winbuild-cmake' '20261210' 'mpv-dev-x86_64-20261210-git-afd386480c.7z' '9f7cb0c52e4e1297aa5ab2e33fe59273b81646a8d93b9361042d8d4c875d3af5' '.tools/mpv'
}
if(!(Get-Command rustup -ErrorAction SilentlyContinue)){
 $url='https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-gnu/rustup-init.exe'
 $digest=(Invoke-RestMethod "$url.sha256").Split(' ')[0].Trim()
 Get-VerifiedFile $url $digest '.tools/rustup-init.exe'
 & .\.tools\rustup-init.exe -y --profile minimal --default-host x86_64-pc-windows-gnu --default-toolchain stable --no-modify-path
 if($LASTEXITCODE){throw 'Rust setup failed'}
}
rustup toolchain install stable-x86_64-pc-windows-gnu --profile minimal --no-self-update
if($LASTEXITCODE){throw 'Rust toolchain unavailable'}
npm.cmd ci --no-audit --no-fund
if($LASTEXITCODE){throw 'npm failed'}
cargo fetch --locked --target x86_64-pc-windows-gnu
if($LASTEXITCODE){throw 'Cargo fetch failed'}
