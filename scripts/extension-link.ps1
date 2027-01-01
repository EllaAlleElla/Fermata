param(
 [Parameter(Mandatory=$true)][ValidateSet("Edge","Chrome")][string]$Browser,
 [Parameter(Mandatory=$true)][ValidatePattern("^[a-p]{32}$")][string]$ExtensionId,
 [switch]$Remove
)
$ErrorActionPreference='Stop'
$dist=Join-Path (Split-Path $PSScriptRoot) 'dist\windows-0.4.1'
$release=Join-Path (Split-Path $PSScriptRoot) 'dist\release-0.4.1'
if(!(Test-Path -LiteralPath (Join-Path $dist 'fermata-bridge.exe')) -and
   (Test-Path -LiteralPath (Join-Path $release 'fermata-bridge.exe'))){$dist=$release}
$exe=Join-Path $dist 'fermata-bridge.exe'
$spec=Join-Path $dist "bridge-$Browser.json"
$branch=if($Browser -eq 'Edge'){'Microsoft\Edge'}else{'Google\Chrome'}
$key="HKCU:\SOFTWARE\$branch\NativeMessagingHosts\io.ellaalleella.fermata"
if(Test-Path -LiteralPath $key){
 $existing=(Get-Item -LiteralPath $key).GetValue('')
 if($existing -ne $spec){
   # Only migrate a previous build in this checkout, bound to this same extension.
   $distRoot=Split-Path $dist
   $known=@('windows','windows-0.1.1','windows-0.2.0','windows-0.2.1','windows-0.3.0','windows-0.4.0','release-0.4.0','windows-0.4.1','release-0.4.1') |
     ForEach-Object {Join-Path (Join-Path $distRoot $_) "bridge-$Browser.json"}
   if($existing -notin $known){throw 'A different Fermata host is already registered.'}
   $previous=Get-Content -LiteralPath $existing -Encoding UTF8 -Raw | ConvertFrom-Json
   if($previous.name -ne 'io.ellaalleella.fermata' -or $previous.type -ne 'stdio' -or
      $previous.path -ne (Join-Path (Split-Path $existing) 'fermata-bridge.exe') -or
      @($previous.allowed_origins).Count -ne 1 -or
      $previous.allowed_origins[0] -cne "chrome-extension://$ExtensionId/"){
     throw 'The registered extension or native host differs. Existing registration left untouched.'
   }
 }
}
if ($Remove) {
 if(Test-Path -LiteralPath $key){
   if ((Get-Item -LiteralPath $key).SubKeyCount -or (Get-Item -LiteralPath $key).ValueCount -ne 1){throw 'Unexpected registration data'}
   Remove-Item -LiteralPath $key
 }
 return
}
if(!(Test-Path -LiteralPath $exe)){throw 'Please build Fermata first.'}
$hostSpec=@{name='io.ellaalleella.fermata';description='Fermata library bridge';path=$exe;type='stdio';allowed_origins=@("chrome-extension://$ExtensionId/")}
[System.IO.File]::WriteAllText($spec,($hostSpec|ConvertTo-Json),[System.Text.UTF8Encoding]::new($false))
if(!(Test-Path -LiteralPath $key)){New-Item -Path $key -Force|Out-Null}
Set-Item -LiteralPath $key -Value $spec
Write-Output "Registered $Browser host for $ExtensionId"
