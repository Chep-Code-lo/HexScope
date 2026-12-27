# Run only inside a disposable Windows Sandbox created by verify-installer.ps1.
param([ValidateSet("Clean", "Update")][string]$Scenario)
$ErrorActionPreference = "Stop"
if ($env:USERNAME -ne "WDAGUtilityAccount" -or $PSScriptRoot -ne "C:\HexScopeInput" -or
    !(Test-Path -LiteralPath 'C:\HexScopeResult') -or !(Test-Path -LiteralPath 'C:\HexScopeInput\hashes.json')) {
    throw "Installer verification requires a fresh isolated guest."
}
$expected = Get-Content "$PSScriptRoot\hashes.json" -Raw | ConvertFrom-Json
$exe = Join-Path $env:LOCALAPPDATA "HexScope\hexscope.exe"
$remove = Join-Path $env:LOCALAPPDATA "HexScope\uninstall.exe"
$db = Join-Path $env:APPDATA "app.hexscope.desktop\hexscope.db"
$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\HexScope'
$result = 'C:\HexScopeResult\checks.json'
$events = [Collections.Generic.List[object]]::new()
function Add-HexScopeCheck($Name, $Data) {
    $events.Add([ordered]@{step=$Name; value=$Data})
    ConvertTo-Json -InputObject $events.ToArray() -Depth 6 | Set-Content $result -Encoding UTF8
}
function Wait-HexScopeCondition([scriptblock]$Check, [string]$Reason) {
    for ($i=0; $i -lt 100; $i++) {
        if (& $Check) { return }
        Start-Sleep -Milliseconds 200
    }
    throw $Reason
}
function Install-HexScopePackage($Kind, $Upgrade) {
    $package = Join-Path $PSScriptRoot "$Kind.exe"
    $hash = $expected.$Kind
    if ((Get-FileHash $package).Hash -ne $hash.installer) { throw "Package checksum mismatch" }
    $flags = if ($Upgrade) { '/S /UPDATE' } else { '/S' }
    $task = Start-Process -FilePath $package -ArgumentList $flags -WindowStyle Hidden -PassThru
    if (!$task.WaitForExit(60000) -or $task.ExitCode -ne 0) { throw "Installer did not exit successfully" }
    if (!(Test-Path -LiteralPath $remove) -or (Get-FileHash $exe).Hash -ne $hash.host) { throw "Installed bytes differ" }
    $version = (Get-ItemProperty -LiteralPath $reg).DisplayVersion
    if ($version -ne $hash.version) { throw "Registration mismatch" }
    Add-HexScopeCheck "install-$Kind" @{version=$version; upgraded=$Upgrade; sha256=$hash.host; exit=$task.ExitCode}
}
function Find-HexScopeControl($Root,$Label,$Type) {
    $byName = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,$Label)
    $byType = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::ControlTypeProperty,$Type)
    $criteria = [Windows.Automation.AndCondition]::new($byName,$byType)
    $Root.FindFirst([Windows.Automation.TreeScope]::Descendants,$criteria)
}
function Test-HexScopeTheme($Window,$Change) {
    $button=[Windows.Automation.ControlType]::Button
    $settings = Find-HexScopeControl $Window 'Settings' $button
    if (!$settings) { throw "No settings button in accessibility tree" }
    # The activity bar and the sidebar both expose Settings. A new WebView
    # can publish its automation tree before an Invoke reaches the React root.
    $selector=$null
    $attempts=0
    for ($i=0;$i -lt 60 -and !$selector;$i++) {
        if (($i % 15) -eq 0) {
            $settings=Find-HexScopeControl $Window 'Settings' $button
            if ($settings) {
                $settings.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
                $attempts++
            }
        }
        Start-Sleep -Milliseconds 200
        $selector=Find-HexScopeControl $Window 'Theme' ([Windows.Automation.ControlType]::ComboBox)
    }
    if (!$selector) { throw 'No theme selector' }
    $value=$selector.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
    $before=$value.Current.Value
    if ($Change) {
        $selector.SetFocus()
        Start-Sleep -Milliseconds 200
        if (!$selector.Current.HasKeyboardFocus) { throw 'Theme selector focus unavailable' }
        [Windows.Forms.SendKeys]::SendWait('{HOME}{DOWN}{ENTER}')
        Start-Sleep -Milliseconds 700
    }
    return @{before=$before;after=$value.Current.Value;invocations=$attempts}
}
function Test-HexScopeLaunch($Stage, $Change) {
    $process = Start-Process -FilePath $exe -WindowStyle Hidden -PassThru
    try {
        Wait-HexScopeCondition {
            $process.Refresh()
            !$process.HasExited -and $process.MainWindowHandle -ne 0 -and $process.Responding -and
                (Test-Path -LiteralPath $db) -and (Get-Item -LiteralPath $db).Length -gt 512
        } 'Window or SQLite unavailable'
        $window = [Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
        $open=$null
        for ($i=0;$i -lt 40 -and !$open;$i++) {
            Start-Sleep -Milliseconds 250
            $open=Find-HexScopeControl $window 'Open File Ctrl O' ([Windows.Automation.ControlType]::Button)
        }
        $view=@{home=($null -ne $open);title=$process.MainWindowTitle;responsive=$process.Responding}
        if ($open) {
            try {
                $view.theme=Test-HexScopeTheme $window $Change
            } catch {
                $view.themeError=$_.Exception.Message
            }
        }
        if (!$view.home -or $view.themeError) {
            $controls=$window.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
            $view.controls=@($controls | Where-Object {$_.Current.ControlType.ProgrammaticName -in @('ControlType.ComboBox','ControlType.Button','ControlType.Document')} | ForEach-Object { $_.Current.ControlType.ProgrammaticName+' '+$_.Current.Name } | Select-Object -First 65)
        }
        Add-HexScopeCheck "view-$Stage" $view
        if ($view.theme -and ($view.theme.after -ne "Light" -or (!$Change -and $view.theme.before -ne "Light"))) {
            throw "Theme readback mismatch"
        }
        $process.Refresh()
        if (!$process.CloseMainWindow() -or !$process.WaitForExit(20000) -or $process.ExitCode -ne 0) { throw "Unclean exit" }
        Add-HexScopeCheck "exit-$Stage" @{exit=$process.ExitCode;dbBytes=(Get-Item -LiteralPath $db).Length}
    } finally {
        if (!$process.HasExited) { $process.Kill() }
    }
}
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms
try {
    if ((Test-Path -LiteralPath $exe) -or (Test-Path -LiteralPath $reg) -or (Test-Path -LiteralPath $db)) { throw "Guest not clean" }
    $principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
    Add-HexScopeCheck 'fresh' @{scenario=$Scenario;admin=$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator);os=[Environment]::OSVersion.Version.ToString()}
    if ($Scenario -eq 'Update') {
        Install-HexScopePackage 'previous' $false
        Test-HexScopeLaunch 'previous' $true
        Install-HexScopePackage 'current' $true
        Test-HexScopeLaunch 'updated' $false
    } else {
        Install-HexScopePackage 'current' $false
        Test-HexScopeLaunch 'first' $true
    }
    Test-HexScopeLaunch 'restart' $false
    $hash = (Get-FileHash $db).Hash
    $task = Start-Process -FilePath $remove -ArgumentList '/S' -PassThru -WindowStyle Hidden
    if (!$task.WaitForExit(60000) -or $task.ExitCode -ne 0) { throw 'Uninstall failed' }
    Wait-HexScopeCondition {!(Test-Path -LiteralPath $exe) -and !(Test-Path -LiteralPath $reg) -and !(Test-Path -LiteralPath $remove)} "Uninstall incomplete"
    if ((Get-FileHash $db).Hash -ne $hash) { throw "User database changed during uninstall" }
    Add-HexScopeCheck 'uninstalled' @{databasePreserved=$true;exit=$task.ExitCode}
    Install-HexScopePackage 'current' $false
    Test-HexScopeLaunch 'reinstalled' $false
    $incomplete = @($events | Where-Object { $_.step -like "view-*" -and (!$_.value.home -or !$_.value.theme) })
    if ($incomplete.Count) { throw "Installation lifecycle finished, UI checks incomplete" }
    Add-HexScopeCheck 'done' $true
} catch {
    Add-HexScopeCheck 'failure' @{at=$_.InvocationInfo.ScriptLineNumber;reason=$_.Exception.Message}
    exit 1
}
