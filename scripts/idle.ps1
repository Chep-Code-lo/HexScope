param([string]$Executable = (Join-Path $PSScriptRoot '../target/release/hexscope.exe'))
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'process-tree.ps1')
$time = [Diagnostics.Stopwatch]::StartNew()
$process = Start-Process -FilePath $Executable -PassThru -WindowStyle Hidden
try {
  while (!$process.HasExited -and $process.MainWindowHandle -eq 0 -and $time.Elapsed.TotalSeconds -lt 15) { Start-Sleep -Milliseconds 30; $process.Refresh() }
  if ($process.HasExited) { throw 'Application exited before measurement' }
  if ($process.MainWindowHandle -ne 0) { Write-Output "Window handle observed after $($time.ElapsedMilliseconds) ms" }
  Start-Sleep -Seconds 8
  $a = Get-HexScopeTreeSample $process.Id
  Start-Sleep -Seconds 12
  $b = Get-HexScopeTreeSample $process.Id
  $a
  $b
  $elapsed = ($b.Tick - $a.Tick) / [Diagnostics.Stopwatch]::Frequency
  $cpu = 100 * ($b.CPU - $a.CPU) / ($elapsed * [Environment]::ProcessorCount)
  Write-Output "System-normalized CPU $cpu percent over $elapsed seconds"
} finally {
  if (!$process.HasExited) {
    [void]$process.CloseMainWindow()
    if (!$process.WaitForExit(5000)) { Stop-Process -Id $process.Id }
  }
}
