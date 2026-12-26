$ErrorActionPreference = 'Stop'
$root=Split-Path $PSScriptRoot
Set-Location -LiteralPath $root
$tools="$env:LOCALAPPDATA\FermataTools"
$env:Path="$HOME\.cargo\bin;$tools\gcc\mingw64\bin;$env:Path"
$env:CARGO_TARGET_DIR="$tools\target"
$env:CARGO_BUILD_JOBS='2'
$env:CARGO_TERM_COLOR='never'
$env:RUSTUP_TOOLCHAIN='stable-x86_64-pc-windows-gnu'
$env:FERMATA_MPV="$root\.tools\mpv\libmpv-2.dll"
