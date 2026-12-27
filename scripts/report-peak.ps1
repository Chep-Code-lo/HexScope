param(
  [Parameter(Mandatory = $true)][ValidatePattern('^[a-zA-Z0-9_-]+$')][string]$Label,
  [string]$Executable = (Join-Path $PSScriptRoot '../target/release/examples/report_peak.exe'),
  [string]$Baseline,
  [ValidateRange(1, 100)][int]$Runs = 7
)
$ErrorActionPreference = 'Stop'
$directory = Join-Path $PSScriptRoot '../.local/phase2/report'
[void][IO.Directory]::CreateDirectory($directory)
$exe = (Resolve-Path -LiteralPath $Executable).Path
$raw = Join-Path $directory "$Label.csv"
if (Test-Path -LiteralPath $raw) { throw "Choose a new label to keep the previous measurement." }
if ($Baseline) {
  $before = (Resolve-Path -LiteralPath $Baseline).Path
  $initial = Join-Path $directory "$Label-before.csv"
  if (Test-Path -LiteralPath $initial) { throw "Choose a new label to keep the previous measurement." }
}
function Measure-HexScopeReport([string]$Size, [string]$Format, [int]$Index, [string]$Binary) {
  $info = New-Object Diagnostics.ProcessStartInfo
  $info.FileName = $Binary
  $info.Arguments = "$Size $Format"
  $info.WorkingDirectory = (Resolve-Path -LiteralPath $directory).Path
  $info.CreateNoWindow = $true
  $info.UseShellExecute = $false
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  $process = [Diagnostics.Process]::Start($info)
  try {
    $ready = $process.StandardOutput.ReadLineAsync()
    if (!$ready.Wait(30000) -or $ready.Result -ne 'ready') { throw 'Probe failed during fixture setup.' }
    $process.Refresh()
    $privateStart = $process.PrivateMemorySize64
    $wsStart = $process.WorkingSet64
    $wsPriorPeak = $process.PeakWorkingSet64
    $privatePeak = $privateStart
    $done = $process.StandardOutput.ReadLineAsync()
    $process.StandardInput.WriteLine('go')
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $samples = 0
    do {
      $process.Refresh()
      $privatePeak = [math]::Max($privatePeak, $process.PrivateMemorySize64)
      $samples++
      if ($watch.Elapsed.TotalSeconds -gt 60) { throw 'Probe export timed out.' }
      if (!$done.IsCompleted) { [Threading.Thread]::Sleep(1) }
    } until ($done.IsCompleted)
    if (!$done.Result) { throw 'Export failed.' }
    $process.Refresh()
    $privatePeak = [math]::Max($privatePeak, $process.PrivateMemorySize64)
    $wsPeak = $process.PeakWorkingSet64
    $process.StandardInput.WriteLine('done')
    if (!$process.WaitForExit(30000) -or $process.ExitCode -ne 0) { throw 'Probe did not exit successfully.' }
    $result = $done.Result | ConvertFrom-Json
    [PSCustomObject]@{
      run = $Index; size = $Size; format = $Format; rows = $result.strings
      bytes = $result.bytes; ms = $result.ms.ToString('F6', [Globalization.CultureInfo]::InvariantCulture)
      privateStart = $privateStart; privatePeakSampled = $privatePeak; privateSamples = $samples
      workingSetStart = $wsStart; workingSetPriorPeak = $wsPriorPeak; workingSetPeak = $wsPeak
    }
  } finally {
    if (!$process.HasExited) {
      $process.StandardInput.Close()
      if (!$process.WaitForExit(5000)) { $process.Kill() }
    }
    $process.Dispose()
  }
}
foreach ($size in @('small', 'medium', 'large')) {
  foreach ($format in @('json', 'html', 'csv', 'pdf')) {
    if ($format -eq 'pdf' -and $size -eq 'large') { continue }
    for ($i = 0; $i -le $Runs; $i++) {
      if ($Baseline -and $i % 2 -eq 0) {
        Measure-HexScopeReport $size $format $i $before | Export-Csv -LiteralPath $initial -NoTypeInformation -Append -Encoding UTF8
      }
      Measure-HexScopeReport $size $format $i $exe | Export-Csv -LiteralPath $raw -NoTypeInformation -Append -Encoding UTF8
      if ($Baseline -and $i % 2 -eq 1) {
        Measure-HexScopeReport $size $format $i $before | Export-Csv -LiteralPath $initial -NoTypeInformation -Append -Encoding UTF8
      }
    }
    Write-Output "$Label $size $format completed"
  }
}
