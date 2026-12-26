[CmdletBinding(SupportsShouldProcess=$true)]
param([switch]$Preview)
$ErrorActionPreference = 'Stop'
# This script is deliberately limited to named Fermata development leftovers.
$project = (Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).ProviderPath
$cache = Join-Path $project '.tools'
if (!(Test-Path -LiteralPath $cache -PathType Container)) { Write-Host 'No build cache.'; return }
function Assert-FermataPath([string]$Path, [string]$Parent) {
    $resolved = (Resolve-Path -LiteralPath $Path).ProviderPath
    $item = Get-Item -Force -LiteralPath $resolved
    if ($resolved -ne $Path -or (Split-Path -Parent $resolved) -ne $Parent -or
        ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Unsafe path. Nothing will be removed from $Path"
    }
}
function Measure-FermataTree([string]$Path) {
    $node = Get-Item -LiteralPath $Path -Force
    if (!$node.PSIsContainer) { return $node.Length }
    $stack = New-Object 'System.Collections.Generic.Stack[System.IO.DirectoryInfo]'
    $stack.Push($node)
    [long]$bytes = 0
    while ($stack.Count) {
        foreach ($entry in $stack.Pop().EnumerateFileSystemInfos()) {
            if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Link found in $Path" }
            if ($entry -is [IO.DirectoryInfo]) { $stack.Push($entry) }
            else { $bytes += $entry.Length }
        }
    }
    return $bytes
}
Assert-FermataPath $cache $project
$names = @(
    'rustup-init.exe',
    'winlibs-x86_64-posix-seh-gcc-16.2.0-mingw-w64ucrt-14.0.0-r3.7z',
    'mpv-dev-x86_64-20261210-git-afd386480c.7z',
    'tmpc7_c2ix0','tmpersz9tji','tmpf_91gprm','tmpgk8mm16b','tmpk9uj_6sz',
    'tmptirlb0pv','tmpua0sxohs','tmpw449xl4a','tmplkycfpkq','tmpkdttp0xf'
)
$duplicate = Join-Path $cache 'gcc'
$working = Join-Path $env:LOCALAPPDATA 'FermataTools\gcc\mingw64\bin\gcc.exe'
if ((Test-Path -LiteralPath $duplicate -PathType Container) -and (Test-Path -LiteralPath $working -PathType Leaf)) {
    Assert-FermataPath $duplicate $cache
    $copy = Join-Path $duplicate 'mingw64\bin\gcc.exe'
    if ((Test-Path -LiteralPath $copy -PathType Leaf) -and
        (Get-FileHash -LiteralPath $copy).Hash -eq (Get-FileHash -LiteralPath $working).Hash) { $names += 'gcc' }
}
$plan = @()
foreach ($name in $names) {
    $path = Join-Path $cache $name
    if (!(Test-Path -LiteralPath $path)) { continue }
    try {
        Assert-FermataPath $path $cache
        if ($name.StartsWith('tmp')) {
            $children = @(Get-ChildItem -LiteralPath $path -Force)
            if ($children | Where-Object { $_.Name -notin @('webview','wv','io.ellaalleella.fermata','browser','manifest.json') }) {
                throw "Unexpected files in $path"
            }
        }
        $bytes = Measure-FermataTree $path
        $plan += [PSCustomObject]@{ Path=$path; Bytes=$bytes }
    } catch { Write-Warning $_.Exception.Message }
}
if (!$plan.Count) { Write-Host 'Nothing eligible.';return }
Write-Host '仅清理下面列出的开发工具副本、安装包和隔离测试缓存。'
foreach ($item in $plan) { Write-Host ('{0,8:N1} MiB   {1}' -f ($item.Bytes/1MB),$item.Path) }
Write-Host ('合计 {0:N1} MiB' -f (($plan | Measure-Object -Property Bytes -Sum).Sum/1MB))
if ($Preview -or $WhatIfPreference) { Write-Host '仅预览，未删除。';return }
if ((Read-Host '确认永久删除上列项目？输入 Y 继续，直接回车取消') -ne 'Y') { return }
foreach ($item in $plan) {
    try {
        Assert-FermataPath $cache $project
        Assert-FermataPath $item.Path $cache
        if ((Measure-FermataTree $item.Path) -ne $item.Bytes) {throw "Changed since preview: $($item.Path)"}
        if ($PSCmdlet.ShouldProcess($item.Path,'Remove Fermata build cache')) {
            Remove-Item -LiteralPath $item.Path -Recurse -Force
        }
    } catch { Write-Warning $_.Exception.Message }
}
Write-Host '处理结束。被占用或发生变化的项目会保留。'
