[CmdletBinding(DefaultParameterSetName = "Launch")]
param(
    [Parameter(ParameterSetName = "Launch", Mandatory = $true)][string]$Executable,
    [Parameter(ParameterSetName = "Launch")][ValidatePattern('^\d{3,4}x\d{3,4}$')][string]$WindowSize,
    [Parameter(ParameterSetName = "Attach", Mandatory = $true)][ValidateRange(1, 2147483647)][int]$RootProcessId,
    [Parameter(Mandatory = $true)][string]$Output,
    [ValidateSet("Idle", "Active")][string]$Mode = "Idle",
    [ValidateRange(1, 86400)][int]$DurationSeconds = 305,
    [ValidateRange(50, 60000)][int]$IntervalMs = 1000
)
$ErrorActionPreference = "Stop"
$culture = [System.Globalization.CultureInfo]::InvariantCulture
$launch = $PSCmdlet.ParameterSetName -eq "Launch"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$local = [IO.Path]::GetFullPath((Join-Path $workspace ".local")) + "\"
$directory = [IO.Path]::GetFullPath($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output))
if (!$directory.StartsWith($local, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Output must be a new directory under .local."
}
if (Test-Path -LiteralPath $directory) { throw "Choose a new output directory." }
if (!$IsWindows -and $PSVersionTable.PSEdition -ne "Desktop") { throw "Windows is required." }
if (!("HexScopeProcessSnapshot" -as [type])) { Add-Type -Path (Join-Path $PSScriptRoot "ProcessSnapshot.cs") }
if ($launch) {
    if ($WindowSize -and !("HexScopeBenchmarkWindow" -as [type])) {
        Add-Type -Path (Join-Path $PSScriptRoot "BenchmarkWindow.cs")
    }
    $exe = (Resolve-Path -LiteralPath $Executable).ProviderPath
    if (!$exe.StartsWith(($local + "phase2\"), [StringComparison]::OrdinalIgnoreCase) -or
        [IO.Path]::GetFileName($exe) -ine "hexscope.exe") {
        throw "Launch only a project benchmark build under .local/phase2."
    }
    # A release ignores HEXSCOPE_TEST_PROFILE. Require the dedicated Tauri ID.
    & node -e "if (!require('node:fs').readFileSync(process.argv[1]).includes(Buffer.from('app.hexscope.audit'))) process.exit(2)" $exe
    if ($LASTEXITCODE -ne 0) { throw "Missing audit identifier in the benchmark build." }
    $hash = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
} else {
    $root = [Diagnostics.Process]::GetProcessById($RootProcessId)
    if ($root.ProcessName -ine "hexscope") { throw "RootProcessId must refer to HexScope." }
}

function Get-HexScopeRole([Diagnostics.Process]$Process, [hashtable]$Descriptions) {
    if ($Process.Id -eq $RootProcessId) { return "rust" }
    if ($Process.ProcessName -ieq "conhost") { return "console-host" }
    if ($Process.ProcessName -ine "msedgewebview2") { return "other" }
    # Query only a newly observed WebView2 descendant. Never serialize this value.
    $id = $Process.Id
    try {
        $cmd = $Descriptions[$id]
        if (!$cmd) { return "webview-unknown" }
        if ($cmd -notmatch '(?:^|\s)--type=([^\s"]+)') { return "browser" }
        switch ($Matches[1]) {
            "renderer" { return "renderer" }
            "gpu-process" { return "gpu" }
            "crashpad-handler" { return "crashpad" }
            "utility" {
                if ($cmd -match 'network\.mojom\.NetworkService') { return "utility-network" }
                if ($cmd -match 'storage\.mojom\.StorageService') { return "utility-storage" }
                return "utility"
            }
            default { return "webview-other" }
        }
    } catch { return "webview-unknown" }
}

[void][IO.Directory]::CreateDirectory($directory)
$utf8 = [Text.UTF8Encoding]::new($false)
$csv = [IO.StreamWriter]::new((Join-Path $directory "processes.csv"), $false, $utf8)
$csv.AutoFlush = $true
$csv.WriteLine("sample,utc,elapsedMs,mode,pid,ppid,role,privateBytes,workingSetBytes,peakWorkingSetBytes,cpuTimeMs,threads,handles,startUtc")
$clock = [Diagnostics.Stopwatch]::new()
$versions = @{}
$known = @{}
$processors = [Environment]::ProcessorCount
$sample = 0
$skipped = 0
$partial = 0
$missingTime = 0
$reason = "duration"
if ($launch) { $root = $null }
$window = $null
try {
    if ($launch) {
        $previous = $env:WEBVIEW2_USER_DATA_FOLDER
        $previousArguments = $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
        try {
            $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $directory "webview-profile"
            $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $null
            $clock.Start()
            $root = Start-Process -WindowStyle Hidden -FilePath $exe -PassThru
            $RootProcessId = $root.Id
        } finally {
            $env:WEBVIEW2_USER_DATA_FOLDER = $previous
            $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $previousArguments
        }
    } else { $clock.Start() }
    $rootStart = $root.StartTime.ToUniversalTime()
    if ($launch -and $WindowSize) {
        $dims = $WindowSize.Split("x")
        $width = [int]$dims[0]
        $height = [int]$dims[1]
        if ($width -lt 780 -or $height -lt 540) { throw "Below the configured window minimum." }
        while (!$root.HasExited -and $root.MainWindowHandle -eq 0 -and $clock.ElapsedMilliseconds -lt 12000) {
            Start-Sleep -Milliseconds 40
            $root.Refresh()
        }
        # Tauri applies the undecorated frame asynchronously during initialization.
        Start-Sleep -Milliseconds 1600
        $original = [HexScopeBenchmarkWindow]::Measure($root, $width, $height, $false)
        # Tauri dimensions describe the client. GetWindowRect includes the resize frame.
        $outerWidth = $width + $original[0] - $original[5]
        $outerHeight = $height + $original[1] - $original[6]
        for ($attempt = 0; $attempt -lt 3; $attempt++) {
            [void][HexScopeBenchmarkWindow]::Measure($root, $outerWidth, $outerHeight, $true)
            Start-Sleep -Milliseconds 250
            $actual = [HexScopeBenchmarkWindow]::Measure($root, $width, $height, $false)
            if ($actual[5] -eq $width -and $actual[6] -eq $height) { break }
            $outerWidth += $width - $actual[5]
            $outerHeight += $height - $actual[6]
        }
        if ($actual[5] -ne $width -or $actual[6] -ne $height) {
            throw "Requested $WindowSize, received $($actual[5])x$($actual[6])."
        }
        $window = [ordered]@{
            requested = $WindowSize; initialWidth = $original[0]; initialHeight = $original[1]
            width = $actual[0]; height = $actual[1]; dpi = $actual[2]
            clientWidth = $actual[5]; clientHeight = $actual[6]
            initialClientWidth = $original[5]; initialClientHeight = $original[6]
            screenWidth = $actual[3]; screenHeight = $actual[4]
            appliedAtMs = [int]([DateTime]::UtcNow - $rootStart).TotalMilliseconds
        }
    }
    $next = 0L
    $limit = 1000L * $DurationSeconds
    while ($next -le $limit) {
        $wait = $next - $clock.ElapsedMilliseconds
        if ($wait -gt 0) { Start-Sleep -Milliseconds $wait }
        if ($root.HasExited) { $reason = "root-exited"; break }
        $parents = [HexScopeProcessSnapshot]::Parents()
        if (!$parents.ContainsKey($RootProcessId)) { $reason = "root-exited"; break }
        $elapsed = $clock.ElapsedMilliseconds
        $utc = [DateTime]::UtcNow.ToString("o", $culture)
        $selected = [HexScopeProcessSnapshot]::Descendants($parents, $RootProcessId)
        $skippedBefore = $skipped
        $entries = [Collections.Generic.List[string]]::new()
        $descriptions = @{}
        $described = $false
        $included = @{}
        $queue = [Collections.Generic.Queue[int]]::new()
        $queue.Enqueue($RootProcessId)
        try {
          while ($queue.Count) {
            $id = $queue.Dequeue()
            $parent = $parents[$id]
            $process = $null
            try {
                if (!$selected.ContainsKey($id)) { $skipped++; continue }
                $process = $selected[$id]
                # Windows PowerShell can turn an inaccessible process property into
                # $null when the process exits between the snapshot and the query.
                $startTime = $process.StartTime
                $cpuTime = $process.TotalProcessorTime
                if ($null -eq $startTime -or $null -eq $cpuTime) {
                    $missingTime++
                    $skipped++
                    continue
                }
                $started = $startTime.ToUniversalTime()
                if ($id -eq $RootProcessId) {
                    if ($started -ne $rootStart) { throw "Root identity changed." }
                } elseif (!$included.ContainsKey($parent) -or $started -lt $included[$parent]) { continue }
                $identity = "$id/$($started.Ticks)"
                if (!$known.ContainsKey($identity)) {
                    if (!$described -and $process.ProcessName -ieq "msedgewebview2") {
                        $described = $true
                        $filter = ($selected.Keys | ForEach-Object { "ProcessId=$_" }) -join " OR "
                        try {
                            foreach ($detail in (Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe' AND ($filter)" -Property ProcessId,CommandLine)) {
                                $descriptions[[int]$detail.ProcessId] = $detail.CommandLine
                            }
                            $detail = $null
                        } catch { $descriptions.Clear() }
                    }
                    $known[$identity] = Get-HexScopeRole $process $descriptions
                    if ($process.ProcessName -ieq "msedgewebview2" -and !$versions.Count) {
                        try { $version = $process.MainModule.FileVersionInfo.FileVersion }
                        catch { $version = $null }
                        if ($version -match '^\d+(\.\d+){3}$') { $versions[$version] = $true }
                    }
                }
                $row = @($sample, $utc, $elapsed, $Mode, $id, $parent, $known[$identity],
                    $process.PrivateMemorySize64, $process.WorkingSet64, $process.PeakWorkingSet64,
                    $cpuTime.TotalMilliseconds.ToString("F4", $culture),
                    $process.Threads.Count, $process.HandleCount, $started.ToString("o", $culture))
                if ($process.HasExited) { $skipped++; continue }
                $entries.Add(($row -join ","))
                $included[$id] = $started
                foreach ($child in $selected.Keys) {
                    if ($parents[$child] -eq $id -and !$included.ContainsKey($child)) { $queue.Enqueue($child) }
                }
            } catch [ArgumentException] { $skipped++ }
              catch [InvalidOperationException] { $skipped++ }
              catch [ComponentModel.Win32Exception] { $skipped++ }
          }
        } finally {
            $descriptions.Clear()
            foreach ($process in $selected.Values) { $process.Dispose() }
        }
        if ($root.HasExited) { $reason = "root-exited"; break }
        if (!$included.ContainsKey($RootProcessId) -or $skipped -gt $skippedBefore) {
            # Keep partial ticks out of the tree totals and report them explicitly.
            $partial++
        } else {
            foreach ($line in $entries) { $csv.WriteLine($line) }
            $sample++
        }
        if ($next -eq $limit) { break }
        $next = [math]::Min([long]$limit, [long]($next + $IntervalMs))
        while ($next -lt $clock.ElapsedMilliseconds -and $next -lt $limit) {
            $next = [math]::Min([long]$limit, [long]($next + $IntervalMs))
        }
    }
    if ($window -and !$root.HasExited) {
        $final = [HexScopeBenchmarkWindow]::Measure($root, $width, $height, $false)
        $window.finalWidth = $final[0]
        $window.finalHeight = $final[1]
        $window.finalDpi = $final[2]
        $window.finalClientWidth = $final[5]
        $window.finalClientHeight = $final[6]
    }
} finally {
    $csv.Dispose()
    if ($root) {
        if ($launch -and !$root.HasExited) {
            [void]$root.CloseMainWindow()
            if (!$root.WaitForExit(5000)) { $root.Kill(); [void]$root.WaitForExit(5000) }
        }
        $root.Dispose()
    }
}
if (!$sample) { throw "No live root sample captured." }
$meta = [ordered]@{
    schema = 1; rootPid = $RootProcessId; launched = $launch; mode = $Mode
    logicalProcessors = $processors; webviewVersions = @($versions.Keys)
    intervalMs = $IntervalMs; durationSeconds = $DurationSeconds; stopReason = $reason
    samples = $sample; skippedProcesses = $skipped; executableSha256 = $hash
    discardedTicks = $partial; unavailableProcessTimes = $missingTime
    window = $window
}
[IO.File]::WriteAllText((Join-Path $directory "run.json"), ($meta | ConvertTo-Json), $utf8)
& node (Join-Path $PSScriptRoot "summarize-memory.mjs") $directory
if ($LASTEXITCODE -ne 0) { throw "Memory aggregation failed. Raw samples remain in processes.csv." }
