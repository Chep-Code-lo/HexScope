# Windows host only. All application install, update and removal happens in a
# newly allocated offline Windows Sandbox. No current desktop data is shared.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][ValidateSet("Clean","Update")][string]$Scenario,
    [string]$SevenZip = "$env:ProgramFiles\7-Zip\7z.exe"
)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$trial = [guid]::NewGuid().ToString()
$folder = Join-Path $root ".local\phase2\sandbox-$trial"
$source = Join-Path $folder 'input'
$output = Join-Path $folder 'output'
[void](Get-Command wsb.exe -ErrorAction Stop)
if (!(Test-Path -LiteralPath $SevenZip -PathType Leaf)) { throw 'Install verification needs an existing 7-Zip CLI.' }
if (Test-Path -LiteralPath $folder) { throw 'Run ID collision' }
[void](New-Item -ItemType Directory -Path $source)
[void](New-Item -ItemType Directory -Path $output)
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'sandbox-guest.ps1') -Destination $source
$hashes=@{}
$builds = @{current='phase2-release'}
if ($Scenario -eq 'Update') { $builds['previous']='audit-release' }
foreach ($key in $builds.Keys) {
    $build = Join-Path $root ('target\' + $builds[$key])
    $exe = Join-Path $build 'hexscope.exe'
    $version = (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion
    $setup = Join-Path $build "bundle\nsis\HexScope_${version}_x64-setup.exe"
    $copy = Join-Path $source "$key.exe"
    Copy-Item -LiteralPath $setup -Destination $copy
    $dest = Join-Path $folder "payload-$key"
    & $SevenZip e "-o$dest" $copy 'hexscope.exe' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Cannot extract payload $key" }
    $payload = Join-Path $dest 'hexscope.exe'
    # The Tauri bundler labels the installed binary before invoking NSIS.
    # Require exact equality after this single documented marker replacement.
    $check = @'
const fs=require('fs'),assert=require('assert/strict');
const binary=fs.readFileSync(process.argv[1]),payload=fs.readFileSync(process.argv[2]);
const key=Buffer.from('__TAURI_BUNDLE_TYPE_VAR_UNK');
const at=binary.indexOf(key);
assert.ok(at>=0 && at===binary.lastIndexOf(key),'unexpected bundle type marker');
binary.write('NSS',at+key.length-3,3,'ascii');
assert.ok(binary.equals(payload),'NSIS contains an unexpected application binary');
'@
    & node -e $check $exe $payload
    if ($LASTEXITCODE -ne 0) { throw "Invalid NSIS payload $key" }
    $hashes[$key]=@{host=(Get-FileHash $payload).Hash;installer=(Get-FileHash $copy).Hash;version=$version}
}
$hashes | ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $source 'hashes.json')
$readPath=[Security.SecurityElement]::Escape($source)
$writePath=[Security.SecurityElement]::Escape($output)
$cfg="<Configuration><Networking>Disable</Networking><ClipboardRedirection>Disable</ClipboardRedirection><AudioInput>Disable</AudioInput><VideoInput>Disable</VideoInput><PrinterRedirection>Disable</PrinterRedirection><MappedFolders><MappedFolder><HostFolder>$readPath</HostFolder><SandboxFolder>C:\HexScopeInput</SandboxFolder><ReadOnly>true</ReadOnly></MappedFolder><MappedFolder><HostFolder>$writePath</HostFolder><SandboxFolder>C:\HexScopeResult</SandboxFolder><ReadOnly>false</ReadOnly></MappedFolder></MappedFolders></Configuration>"
$cfg | Set-Content -Encoding UTF8 (Join-Path $folder 'settings.wsb')
Write-Output "Sandbox $trial $Scenario"
$created = & wsb.exe start --raw --id $trial --config $cfg
if ($LASTEXITCODE -ne 0 -or ($created | ConvertFrom-Json).Id -ne $trial) { throw 'Failed to create owned sandbox' }
$created | Set-Content (Join-Path $folder 'start.json')
try {
    Start-Process -FilePath wsb.exe -ArgumentList @('connect','--id',$trial,'--raw') -WindowStyle Hidden -RedirectStandardOutput (Join-Path $folder 'connect.log') -RedirectStandardError (Join-Path $folder 'connect.err')
    $command = "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\HexScopeInput\sandbox-guest.ps1 -Scenario $Scenario"
    $report=Join-Path $output 'checks.json'
    for ($attempt=0;$attempt -lt 12;$attempt++) {
        Start-Sleep -Seconds 4
        # A desktop session must exist. Never run an installer as SYSTEM.
        $prev = $ErrorActionPreference
        try {
            $ErrorActionPreference = 'Continue'
            $status= & wsb.exe exec --raw --id $trial --run-as ExistingLogin --command $command 2>&1
        } finally { $ErrorActionPreference = $prev }
        if ($LASTEXITCODE -eq 0 -or (Test-Path -LiteralPath $report)) { break }
        if (($status -join ' ') -notmatch '0x80070520') { throw ($status -join ' ') }
    }
    $status | Set-Content (Join-Path $folder 'exec.log')
    if (!(Test-Path -LiteralPath $report)) { throw 'Sandbox did not return any checks' }
    $steps = Get-Content $report -Raw -Encoding UTF8 | ConvertFrom-Json
    $steps | ForEach-Object { Write-Output ($_.step + ' ' + ($_.value | ConvertTo-Json -Compress)) }
    if (($status -join ' ') -notmatch '"ExitCode"\s*:\s*0\s*}' -or $steps[-1].step -ne 'done') { throw 'Incomplete guest verification' }
} finally {
    & wsb.exe stop --raw --id $trial
    if ($LASTEXITCODE -ne 0) { throw "Failed to stop sandbox $trial" }
}
