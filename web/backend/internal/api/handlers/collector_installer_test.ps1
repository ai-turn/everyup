# Runs the real installer against stub Windows commands in a temporary folder, so its branches are covered
# without touching the machine (TestCollectorInstallerWindows). A real Windows Server covers the rest.
param([string] $Installer)
$ErrorActionPreference = 'Stop'
$failed = 0

function Test-Installer([string] $Name, [scriptblock] $Arrange, [scriptblock] $Assert, [string] $Url = 'http://everyup:3001/', [string] $ApiKey = 'key_1') {
    # Everything but the last line, which runs it.
    $source = [IO.File]::ReadAllText($Installer).TrimEnd()
    . ([scriptblock]::Create($source.Substring(0, $source.LastIndexOf("`n")))) -Url $Url -ApiKey $ApiKey
    $installDir = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid())
    $own = "--config=`"$(Join-Path $installDir 'everyup.yaml')`""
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
    function Get-ConfigError { if ($state.Reject) { 'line 3: bad' } }
    function Test-CollectorStart { $state.Calls += 'restart'; -not $state.Crash }
    function Get-StartError { 'port in use' }
    function Restart-Service { $state.Calls += 'restore' }
    function Stop-Service { $state.Service.State = 'Stopped' }
    function Get-PSReadLineOption { [pscustomobject] @{ HistorySavePath = $state.History } }
    function Write-Host($Object) { $state.Output += "$Object`n" }
    function Get-Setting { [IO.File]::ReadAllText((Join-Path $installDir 'everyup.yaml')) }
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

if ($failed) { exit 1 }
[Console]::WriteLine('ok')
