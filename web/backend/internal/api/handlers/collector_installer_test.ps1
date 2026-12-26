# Runs the real installer against stub Windows commands in a temporary folder, so its branches are covered
# without touching the machine (TestCollectorInstallerWindows). A real Windows Server covers the rest.
param([string] $Installer)
$ErrorActionPreference = 'Stop'
$failed = 0

function Test-Installer([string] $Name, [scriptblock] $Arrange, [scriptblock] $Assert, [string] $Url = 'http://everyup:3001/', [string] $ApiKey = 'key_1', [hashtable] $Logs = @{}) {
    # Everything but the last line, which runs it.
    $source = [IO.File]::ReadAllText($Installer).TrimEnd()
    . ([scriptblock]::Create($source.Substring(0, $source.LastIndexOf("`n")))) -Url $Url -ApiKey $ApiKey @Logs
    $installDir = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid())
    $own = "--config=`"$(Join-Path $installDir 'everyup.yaml')`""
    $ownLogs = "--config=`"$(Join-Path $installDir 'everyup-logs-app-1.yaml')`""
    $example = Join-Path $installDir 'config.yaml'
    $state = @{ Service = $null; Packages = @(); Calls = @(); Admin = $true; Reject = $false; Crash = $false; History = Join-Path $installDir 'history.txt' }

    function Test-Administrator { $state.Admin }
    function Get-Architecture { 'x64' }
    function Get-CollectorPackage { $state.Packages }
    function Get-CollectorService { if ($state.Service) { [pscustomobject] $state.Service } }
    function Edit-CollectorService($CommandLine, $StartMode) { $state.Service.PathName = $CommandLine; $state.Service.StartMode = $StartMode -replace 'matic' }
    function Install-CollectorPackage {
        $state.Calls += 'install'
        $state.Service = @{ PathName = "`"C:\c\otelcol-contrib.exe`" $own"; State = 'Running'; StartMode = 'Auto' }
        $state.Packages = @([pscustomobject] @{ Name = 'otelcol-contrib'; Version = $version })
    }
    function Write-ProtectedFile($Path, $Text) { [IO.File]::WriteAllText($Path, $Text) }
    function Initialize-StateDirectory { 'C:\state' }
    function Get-WinEvent([string] $ListLog) { if ($ListLog -eq 'Application') { 'Application' } }
    function Get-ConfigError { if ($state.Reject) { 'line 3: bad' } }
    function Test-CollectorStart { $state.Calls += 'restart'; -not $state.Crash }
    function Get-StartError { 'port in use' }
    function Restart-Service { $state.Calls += 'restore' }
    function Stop-Service { $state.Service.State = 'Stopped' }
    function Get-PSReadLineOption { [pscustomobject] @{ HistorySavePath = $state.History } }
    function Write-Host($Object) { $state.Output += "$Object`n" }
    function Get-Setting([string] $Name = 'everyup.yaml') { [IO.File]::ReadAllText((Join-Path $installDir $Name)) }
    function Set-Running($Options, $Version = '0.167.0') {
        $state.Service = @{ PathName = "`"C:\c\otelcol-contrib.exe`" $Options"; State = 'Running'; StartMode = 'Auto' }
        $state.Packages = @([pscustomobject] @{ Name = 'otelcol-contrib'; Version = $Version })
    }

    New-Item -ItemType Directory $installDir | Out-Null
    try {
        . $Arrange
        try { Install-Collector } catch { $state.Output += "Error: $($_.Exception.Message)" }
        foreach ($check in & $Assert) {
            if (-not $check) { $script:failed++; [Console]::WriteLine("FAIL $Name`n$($state.Output)`n$($state.Service.PathName)"); break }
        }
    }
    finally { Remove-Item -Recurse -Force $installDir }
}

Test-Installer 'new server' {} {
    "$($state.Calls)" -eq 'install restart'
    $state.Service.PathName -eq "`"C:\c\otelcol-contrib.exe`" $own"
    (Get-Setting).Contains('endpoint: "http://everyup:3001/api/v1/otlp"')
    (Get-Setting).Contains('Bearer key_1')
    (Get-Setting).Contains('level: none')
    -not (Get-Setting).Contains("`r")
    $state.Output -match 'Done\.'
}
Test-Installer 'second run changes only the restart' { Set-Running $own } {
    "$($state.Calls)" -eq 'restart'
    $state.Service.PathName -eq "`"C:\c\otelcol-contrib.exe`" $own"
}
Test-Installer 'own configuration stays, whichever way it is written' { Set-Running '--config "C:\my files\a.yaml" --set=x=1' '0.130.0' } {
    "$($state.Calls)" -eq 'restart'
    $state.Service.PathName -eq "`"C:\c\otelcol-contrib.exe`" --config=`"C:\my files\a.yaml`" --set=x=1 $own"
    -not (Get-Setting).Contains('telemetry')
    $state.Output -match 'Keeping otelcol-contrib 0\.130\.0'
}
Test-Installer 'edited config.yaml is their own' { [IO.File]::WriteAllText($example, 'mine'); Set-Running "--config `"$example`"" } {
    $state.Service.PathName.Contains("--config=`"$example`" $own")
}
Test-Installer 'untouched example is dropped' {
    [IO.File]::WriteAllText($example, 'example'); $exampleChecksum = (Get-FileHash $example).Hash
    Set-Running "--config `"$example`""
} { $state.Service.PathName -eq "`"C:\c\otelcol-contrib.exe`" $own" }
Test-Installer 'older version that only EveryUp uses is upgraded' { Set-Running $own '0.130.0' } { "$($state.Calls)" -eq 'install restart' }
Test-Installer 'rejected configuration is undone' {
    Set-Running "--config=C:\a.yaml $own"; $before = $state.Service.PathName; Write-ProtectedFile (Join-Path $installDir 'everyup.yaml') 'before'; $state.Reject = $true
} {
    $state.Service.PathName -eq $before
    (Get-Setting) -eq 'before'
    "$($state.Calls)" -eq 'restore'
    $state.Output -match 'line 3: bad'
}
Test-Installer 'service that does not stay up is undone' { $state.Crash = $true } {
    $state.Service.StartMode -eq 'Disabled'
    $state.Service.State -eq 'Stopped'
    -not (Test-Path (Join-Path $installDir 'everyup.yaml'))
    $state.Output -match 'port in use'
}
Test-Installer 'another distribution is not removed' { $state.Packages = @([pscustomobject] @{ Name = 'otelcol'; Version = '0.167.0' }) } {
    -not $state.Calls
    $state.Output -match 'cannot keep it next to otelcol-contrib'
}
Test-Installer 'service that runs another program is left alone' { $state.Service = @{ PathName = 'C:\nssm\nssm.exe'; State = 'Running'; StartMode = 'Auto' } } {
    -not $state.Calls
    $state.Output -match 'runs another program'
}
Test-Installer 'needs an administrator' { $state.Admin = $false } {
    -not $state.Calls
    -not (Test-Path (Join-Path $installDir 'everyup.yaml'))
    $state.Output -match 'Run as administrator'
}
Test-Installer 'refuses an address that would break the configuration' {} { -not $state.Calls; $state.Output -match 'must start with' } -Url 'http://a"b'
Test-Installer 'needs the key' {} { -not $state.Calls; $state.Output -match 'API key is missing' } -ApiKey ''
Test-Installer 'the key leaves the command history' { [IO.File]::WriteAllLines($state.History, [string[]] @('dir', '... -ApiKey ''key_1''', 'cls')) } {
    ([IO.File]::ReadAllLines($state.History) -join ',') -eq 'dir,cls'
}

# Logs.
Test-Installer 'logs next to infrastructure' { Set-Running $own; Write-ProtectedFile (Join-Path $installDir 'everyup.yaml') 'before' } {
    $state.Service.PathName.Contains($own)
    $state.Service.PathName.Contains($ownLogs)
    (Get-Setting) -eq 'before'
} -Logs @{ App = 'app-1'; EventLog = 'Application' }
Test-Installer 'logs keep the extensions of their own configuration' { Set-Running '--config=C:\a.yaml' } {
    $state.Service.PathName -eq "`"C:\c\otelcol-contrib.exe`" --config=C:\a.yaml --feature-gates=confmap.enableMergeAppendOption $ownLogs"
    Install-Collector
    $state.Service.PathName -eq "`"C:\c\otelcol-contrib.exe`" --config=C:\a.yaml --feature-gates=confmap.enableMergeAppendOption $ownLogs"
} -Logs @{ App = 'app-1'; EventLog = 'Application' }
foreach ($case in @(
        @{ Logs = @{ LogFile = 'app.log' }; Says = 'full path' }
        @{ Logs = @{ EventLog = 'Nope' }; Says = 'no event log named Nope' }
        @{ Logs = @{}; Says = 'at least one' })) {
    $case.Logs.App = 'app-1'
    Test-Installer $case.Says {} { -not $state.Calls; $state.Output -match $case.Says } -Logs $case.Logs
}
# Windows paths and code pages: PowerShell on Linux, where CI also runs this, has neither.
if ($env:OS -eq 'Windows_NT') {
    # Each file is written the way its encoding is, and read back by the installer's own check.
    $folder = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid())
    New-Item -ItemType Directory $folder | Out-Null
    $korean = "$([char] 0xC8FC)$([char] 0xBB38)"
    foreach ($file in @{ Name = 'utf8.log'; Page = 65001 }, @{ Name = 'cp949.log'; Page = 949 }, @{ Name = 'utf16.log'; Page = 1200 }) {
        [IO.File]::WriteAllText((Join-Path $folder $file.Name), "first`r`n$korean`r`n", [Text.Encoding]::GetEncoding($file.Page))
    }
    [IO.File]::WriteAllText((Join-Path $folder "it's `$1.log"), 'plain')

    Test-Installer 'logs on a new server' {} {
        "$($state.Calls)" -eq 'install restart'
        $text = Get-Setting 'everyup-logs-app-1.yaml'
        $text.Contains("include: ['$folder\utf8.log', '$folder\utf8.log{.,-}[0-9]*', '$folder\it''s `$`$1.log', '$folder\it''s `$`$1.log{.,-}[0-9]*']")
        $text.Contains("channel: 'Application'")
        $text.Contains('receivers: [file_log/everyup-app-1, windows_event_log/everyup-app-1-Application]')
        $text.Contains('level: none')
        -not (Test-Path (Join-Path $installDir 'everyup.yaml'))
    } -Logs @{ App = 'app-1'; LogFile = "$folder\utf8.log", "$folder\it's `$1.log"; EventLog = 'Application' }
    foreach ($case in @{ File = 'utf8.log'; Right = 'utf-8' }, @{ File = 'cp949.log'; Right = 'euc-kr' }, @{ File = 'utf16.log'; Right = 'utf-16le' }) {
        foreach ($encoding in 'utf-8', 'euc-kr', 'utf-16le') {
            Test-Installer "$($case.File) as $encoding" {} { ($state.Output -match 'Done\.') -eq ($encoding -eq $case.Right) } -Logs @{ App = 'app-1'; LogFile = "$folder\$($case.File)"; Encoding = $encoding }
        }
    }
    Test-Installer 'No file matches' {} { -not $state.Calls; $state.Output -match 'No file matches' } -Logs @{ App = 'app-1'; LogFile = "$folder\none*.log" }
    Remove-Item -Recurse -Force $folder
}

if ($failed) { exit 1 }
[Console]::WriteLine('ok')
