param([int]$RootProcessId = 0)
function Get-HexScopeTreeSample([int]$RootProcessId) {
  $tree = Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId
  $ids = @($RootProcessId)
  do {
    $more = @($tree | Where-Object { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids } | Select-Object -ExpandProperty ProcessId)
    $ids += $more
  } while ($more.Count -gt 0)
  $processes = Get-Process -Id $ids -ErrorAction SilentlyContinue
  [PSCustomObject]@{
    Count = $processes.Count
    Handles = ($processes | Measure-Object -Property HandleCount -Sum).Sum
    Threads = ($processes | ForEach-Object { $_.Threads.Count } | Measure-Object -Sum).Sum
    WorkingSetMiB = [math]::Round(($processes | Measure-Object -Property WorkingSet64 -Sum).Sum / 1MB, 2)
    PrivateMiB = [math]::Round(($processes | Measure-Object -Property PrivateMemorySize64 -Sum).Sum / 1MB, 2)
    CPU = ($processes | Measure-Object -Property CPU -Sum).Sum
    Tick = [System.Diagnostics.Stopwatch]::GetTimestamp()
  }
}

if ($RootProcessId -gt 0) {
  Get-HexScopeTreeSample -RootProcessId $RootProcessId | ConvertTo-Json -Compress
}
