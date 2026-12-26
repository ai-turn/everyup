# Connects a Windows server to EveryUp: installs the official OpenTelemetry Collector package
# (otelcol-contrib), adds one configuration file of its own and starts the Windows service.
#
#   & ([scriptblock]::Create((irm '<url>/api/v1/collector/install.ps1'))) -Url '<url>' -ApiKey '<key>'
#
# It runs as a script block, so no execution policy applies. Running the command again gives the same result.
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidUsingWriteHost', '', Justification = 'Pasted into a console')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', 'ApiKey', Justification = 'The functions below read it')]
param([string] $Url, [string] $ApiKey)

$ErrorActionPreference = 'Stop'
# Invoke-WebRequest in Windows PowerShell 5.1 is many times slower while it draws its progress bar.
$ProgressPreference = 'SilentlyContinue'

$Url = $Url.TrimEnd('/')

# The pinned release. Update the version, the checksums (GitHub release asset digests) and
# COLLECTOR_VERSION in the web frontend together.
$version = '0.167.0'
$checksums = @{
    x64   = '1d42b83ff36caecb2ff3361e501ceaa4904df4a7ada1846098f1edc9ee9f3ff3'
    arm64 = '6b5169c480f1241d091f1fd5bd68b6df7a624c7369922845919a8265044300a4'
}
# The package's example config.yaml. It opens ports on every interface and exports nowhere, so EveryUp
# does not run it. A file with any other content is someone's own and stays in use.
$exampleChecksum = '94ae5edd50f1a08ab26817d72bbc5d0879b6b42184a47e8e5e7549f3b82be21a'

$service = 'otelcol-contrib'
$installDir = "$env:ProgramFiles\OpenTelemetry Collector"

function Test-Administrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    ([Security.Principal.WindowsPrincipal] $identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# PSReadLine 2 keeps lines with the word ApiKey out of its history file. The versions before it save every line.
function Clear-KeyFromHistory {
    if (-not (Get-Command Get-PSReadLineOption -ErrorAction SilentlyContinue)) { return }
    $path = (Get-PSReadLineOption).HistorySavePath
    if (-not $path -or -not (Test-Path -LiteralPath $path)) { return }
    $lines = [IO.File]::ReadAllLines($path)
    $kept = @($lines | Where-Object { -not $_.Contains($ApiKey) })
    if ($kept.Count -lt $lines.Count) { [IO.File]::WriteAllLines($path, [string[]] $kept) }
}

function Get-Architecture {
    if (-not [Environment]::Is64BitProcess) { throw 'Open the 64-bit Windows PowerShell and paste the command again.' }
    if ([Environment]::OSVersion.Version.Major -lt 10) { throw 'The OpenTelemetry Collector needs Windows Server 2016 or later.' }
    if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
}

# The distributions installed from an official package, as Name and Version.
function Get-CollectorPackage {
    foreach ($key in Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall') {
        if ([string] $key.GetValue('DisplayName') -match '^OpenTelemetry Collector \((.+)\) - (\S+) distribution$') {
            [pscustomobject] @{ Name = $Matches[2]; Version = $Matches[1] }
        }
    }
}

function Get-CollectorService { Get-CimInstance Win32_Service -Filter "Name='$service'" }

# The registry alone is not enough: the service manager reads the command line only when it starts itself.
function Edit-CollectorService([string] $CommandLine, [string] $StartMode) {
    $result = Get-CollectorService | Invoke-CimMethod -MethodName Change -Arguments @{ PathName = $CommandLine; StartMode = $StartMode }
    if ($result.ReturnValue -ne 0) { throw "Windows could not change the $service service (code $($result.ReturnValue))." }
}

# Splits a service command line into the program and its options, with '--config <file>' joined to '--config=<file>'.
function Split-CommandLine([string] $CommandLine) {
    if ($CommandLine -notmatch '^\s*(?:"(?<exe>[^"]+)"|(?<exe>.+?\.exe))(?:\s+(?<rest>.*))?$') { throw "Could not read the $service service's command: $CommandLine" }
    $exe = $Matches.exe
    $options = @()
    $isValue = $false
    foreach ($token in [regex]::Matches([string] $Matches.rest, '(?:[^\s"]|"[^"]*")+')) {
        $option = $token.Value
        if ($isValue) { $option = "--config=$option"; $isValue = $false }
        elseif ($option -eq '--config') { $isValue = $true; continue }
        $options += $option
    }
    [pscustomobject] @{ Exe = $exe; Options = $options }
}

function Test-ExampleConfig([string] $Path) {
    -not (Test-Path -LiteralPath $Path) -or (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -eq $exampleChecksum
}

# The options without the files EveryUp adds: what this server ran before.
function Select-OtherOption([string[]] $Options) {
    foreach ($option in $Options) {
        if ($option -and ($option -replace '"') -match '^--config=(?:file:)?(.+)$') {
            $path = $Matches[1]
            if ($path -like (Join-Path $installDir 'everyup*.yaml')) { continue }
            if ($path -eq (Join-Path $installDir 'config.yaml') -and (Test-ExampleConfig $path)) { continue }
        }
        if ($option) { $option }
    }
}

# Only this file holds the key, and only SYSTEM (the service) and administrators can read it.
function Write-ProtectedFile([string] $Path, [string] $Text) {
    if (-not (Test-Path -LiteralPath $Path)) { New-Item -ItemType File -Path $Path | Out-Null }
    $acl = New-Object Security.AccessControl.FileSecurity
    $acl.SetSecurityDescriptorSddlForm('O:BAG:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)')
    Set-Acl -LiteralPath $Path -AclObject $acl
    [IO.File]::WriteAllText($Path, $Text)
}

function Get-InfrastructureConfig([bool] $Alone) {
    # No load scraper: Windows has no load average, and the Collector reports 0 for it.
    $config = @"
# Written by the EveryUp install command. Running the command again replaces this file.
receivers:
  host_metrics/everyup:
    collection_interval: 30s
    scrapers:
      cpu:
        metrics:
          system.cpu.utilization:
            enabled: true
      memory:
      paging:
      filesystem:
        # A disc in the drive is always 100% full.
        exclude_fs_types:
          match_type: strict
          fs_types: [CDFS, UDF]
      network:
exporters:
  otlp_http/everyup:
    endpoint: "$Url/api/v1/otlp"
    headers:
      Authorization: "Bearer $ApiKey"
service:
  pipelines:
    metrics/everyup:
      receivers: [host_metrics/everyup]
      exporters: [otlp_http/everyup]

"@
    if ($Alone) {
        $config += @'
  # The Collector's own metrics page (port 8888) stays off. Remove this block if you need it.
  telemetry:
    metrics:
      level: none

'@
    }
    $config -replace "`r"
}

function Install-CollectorPackage([string] $Architecture) {
    $file = "${service}_${version}_windows_$Architecture.msi"
    $source = "https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v$version/$file"
    # Not in a temporary folder, where other accounts could swap the file after the check.
    $msi = Join-Path $installDir $file
    $log = Join-Path $installDir 'everyup-install.log'
    Write-Host "Downloading $file (about 100 MB)..."
    try {
        try { Invoke-WebRequest -UseBasicParsing -Uri $source -OutFile $msi }
        catch { throw "Could not download $source. If this server cannot reach the internet, copy that file here, install it, and run this command again. ($($_.Exception.Message))" }
        if ((Get-FileHash -LiteralPath $msi -Algorithm SHA256).Hash -ne $checksums[$Architecture]) { throw 'The downloaded package does not match its checksum. Nothing was installed.' }
        # The package starts the service while it installs. This keeps it off the example config.
        $config = Join-Path $installDir 'everyup.yaml'
        $arguments = "/i `"$msi`" /qn /norestart /l* `"$log`" COLLECTOR_SVC_ARGS=`"--config=`"`"$config`"`"`""
        $code = (Start-Process msiexec.exe -ArgumentList $arguments -Wait -PassThru).ExitCode
        # 3010: installed, and Windows wants a restart at some point.
        if ($code -notin 0, 3010) { throw "Windows Installer could not install the package (code $code). See $log" }
        Remove-Item -LiteralPath $log -ErrorAction SilentlyContinue
    }
    finally { Remove-Item -LiteralPath $msi -ErrorAction SilentlyContinue }
}

# Validates with the service's own environment variables and folder. Returns why it failed, or nothing:
# without the lists of every known component, and once (the Collector prints its error again in its log).
function Get-ConfigError([string] $Exe, [string] $Options) {
    $start = New-Object Diagnostics.ProcessStartInfo $Exe, "validate $Options"
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardError = $true
    $start.WorkingDirectory = [Environment]::SystemDirectory
    foreach ($line in (Get-Item "HKLM:\SYSTEM\CurrentControlSet\Services\$service").GetValue('Environment')) {
        $name, $value = $line -split '=', 2
        $start.EnvironmentVariables[$name] = $value
    }
    $process = [Diagnostics.Process]::Start($start)
    $message = $process.StandardError.ReadToEnd().Trim()
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) { "$message " -replace ' \(valid values: \[[^\]]*\]\)' -replace '(?s)\r?\n\d{4}/\d\d/\d\d .*' }
}

# "Running" once proves little: the same process must stay up.
function Test-CollectorStart {
    try { Restart-Service $service -Force -WarningAction SilentlyContinue } catch { return $false }
    Start-Sleep 2
    $first = (Get-CollectorService).ProcessId
    Start-Sleep 4
    $now = Get-CollectorService
    $now.State -eq 'Running' -and $now.ProcessId -eq $first
}

# On Windows the service writes its log to the Application event log.
function Get-StartError([datetime] $Since) {
    $filter = @{ LogName = 'Application'; ProviderName = $service; Level = 1, 2; StartTime = $Since }
    Get-WinEvent -FilterHashtable $filter -MaxEvents 5 -ErrorAction SilentlyContinue | ForEach-Object { $_.Message }
}

function Save-Collector {
    $files = @{}
    foreach ($file in Get-ChildItem -Path (Join-Path $installDir 'everyup*.yaml') -ErrorAction SilentlyContinue) {
        $files[$file.FullName] = [IO.File]::ReadAllText($file.FullName)
    }
    [pscustomobject] @{ Files = $files; Service = Get-CollectorService }
}

function Restore-Collector($Previous) {
    Remove-Item -Path (Join-Path $installDir 'everyup*.yaml') -ErrorAction SilentlyContinue
    foreach ($path in $Previous.Files.Keys) { Write-ProtectedFile $path $Previous.Files[$path] }
    if (-not (Get-CollectorService)) { return }
    if ($Previous.Service) {
        $mode = if ($Previous.Service.StartMode -eq 'Auto') { 'Automatic' } else { $Previous.Service.StartMode }
        Edit-CollectorService $Previous.Service.PathName $mode
        if ($Previous.Service.State -eq 'Running') {
            Restart-Service $service -Force -WarningAction SilentlyContinue
            Write-Host 'The configuration this server used before is back in place and running.'
            return
        }
    }
    else { Edit-CollectorService (Get-CollectorService).PathName 'Disabled' }
    Stop-Service $service -Force -WarningAction SilentlyContinue
    Write-Host 'The change was undone and the service is off, as before.'
}

function Install-Collector {
    if ($Url -notmatch '^https?://[][A-Za-z0-9._~:/%-]+$') { throw "The EveryUp address must start with http:// or https:// and have no special characters: $Url" }
    if ($ApiKey -notmatch '^[A-Za-z0-9._-]+$') { throw 'The API key is missing. Copy the whole command from EveryUp and paste it again.' }
    Clear-KeyFromHistory
    if (-not (Test-Administrator)) { throw 'Right-click Windows PowerShell, choose "Run as administrator", and paste the command again. Nothing was changed.' }
    $architecture = Get-Architecture

    $previous = Save-Collector
    $packages = @(Get-CollectorPackage)
    $package = $packages | Where-Object Name -eq $service
    $others = @()
    if ($previous.Service) {
        $current = Split-CommandLine $previous.Service.PathName
        if ((Split-Path $current.Exe -Leaf) -ne "$service.exe") { throw "The $service service on this server runs another program: $($current.Exe). Nothing was changed." }
        $others = @(Select-OtherOption $current.Options)
    }
    elseif ($packages) {
        # Every distribution's package has the same upgrade code: Windows Installer removes an older one and fails on the same version.
        throw "This server already has the $($packages[0].Name) package, and Windows cannot keep it next to $service. Uninstall it first if you no longer need it. Nothing was changed."
    }

    $done = $false
    try {
        New-Item -ItemType Directory -Force -Path $installDir | Out-Null
        Write-ProtectedFile (Join-Path $installDir 'everyup.yaml') (Get-InfrastructureConfig -Alone ($others.Count -eq 0))
        if (-not $previous.Service) { Install-CollectorPackage $architecture }
        elseif ($package -and [version] $package.Version -lt [version] $version) {
            if ($others) { Write-Host "Keeping $service $($package.Version), which this server already uses." }
            else { Install-CollectorPackage $architecture }
        }

        $exe = (Split-CommandLine (Get-CollectorService).PathName).Exe
        $files = Get-ChildItem -Path (Join-Path $installDir 'everyup*.yaml') | Sort-Object Name | ForEach-Object { "--config=`"$($_.FullName)`"" }
        $options = (@($others) + @($files)) -join ' '
        $problem = Get-ConfigError $exe $options
        if ($problem) { throw "The Collector$(if ($package) { " ($((Get-CollectorPackage | Where-Object Name -eq $service).Version))" }) rejected the configuration, so it was not applied. EveryUp uses version $version.`n$problem" }

        Edit-CollectorService "`"$exe`" $options" 'Automatic'
        $since = Get-Date
        if (-not (Test-CollectorStart)) { throw "The Collector did not stay running, so the change was not applied.`n$(Get-StartError $since)" }
        $done = $true
    }
    # Runs on Ctrl+C too: a half-made change never stays.
    finally { if (-not $done) { Restore-Collector $previous } }

    Write-Host ''
    Write-Host "Done. This server now reports to $Url and keeps doing so after a restart."
    if ($others) { Write-Host 'Your own Collector configuration is unchanged and still running.' }
    Write-Host "Settings: $(Join-Path $installDir 'everyup.yaml')"
    Write-Host "Status:   Get-Service $service"
}

# No exit: the command runs inside the console it was pasted into.
try { Install-Collector } catch { Write-Host "Error: $($_.Exception.Message)" -ForegroundColor Red }
