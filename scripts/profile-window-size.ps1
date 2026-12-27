param(
    [Parameter(Mandatory = $true)][string]$Executable,
    [Parameter(Mandatory = $true)][ValidatePattern('^[a-zA-Z0-9_-]+$')][string]$Label
)
$ErrorActionPreference = "Stop"
$directory = Join-Path $PSScriptRoot "../.local/phase2/$Label"
if (Test-Path -LiteralPath $directory) { throw "Use a new label." }
[void][IO.Directory]::CreateDirectory($directory)
$sizes = @("1360x850", "960x600", "1600x1000", "1600x1000", "960x600", "1360x850")
for ($index = 0; $index -lt $sizes.Length; $index++) {
    $size = $sizes[$index]
    $output = Join-Path $directory "$($index + 1)-$size"
    # Each observation gets a new child, never an attached or existing window.
    & (Join-Path $PSScriptRoot "profile-memory.ps1") -Executable $Executable -Mode Idle -Output $output -DurationSeconds 22 -IntervalMs 250 -WindowSize $size
    if (!$?) { throw "Size probe failed." }
}
& node (Join-Path $PSScriptRoot "summarize-window-size.mjs") $directory
if ($LASTEXITCODE -ne 0) { throw "Inconsistent window profile." }
