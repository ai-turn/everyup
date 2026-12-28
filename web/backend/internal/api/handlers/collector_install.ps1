# Connects a Windows server to EveryUp: installs the official OpenTelemetry Collector package
# (otelcol-contrib), adds one configuration file of its own and starts the Windows service.
#
#   & ([scriptblock]::Create((irm '<url>/api/v1/collector/install.ps1'))) -Url '<url>' -ApiKey '<key>'
#
# With -App '<app-id>' and -LogFile '<path>',... or -EventLog '<channel>',... it sends those logs to one
# app instead of the server's infrastructure metrics. Both can run on one server, for any number of apps.
#
# With -App, -ServiceName or -PoolName, -Language, -AppName and -Signals it installs no Collector: it makes
# a running Windows service or IIS application pool send its own data (traces,logs,metrics) and restarts it
# once. With -App and -Signals alone it changes what that app sends. With -ServiceName or -PoolName and -Remove it
# undoes the connection.
#
# It runs as a script block, so no execution policy applies. Running the command again gives the same result.
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidUsingWriteHost', '', Justification = 'Pasted into a console')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', '', Justification = 'The functions below read them')]
param([string] $Url, [string] $ApiKey, [string] $App, [string[]] $LogFile, [string[]] $EventLog, [string] $Encoding = 'utf-8',
    [string] $ServiceName, [string] $PoolName, [string] $Language, [string] $AppName, [string] $Signals, [switch] $Remove)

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
$mergeLists = '--feature-gates=confmap.enableMergeAppendOption'
$fileName = if ($App) { "everyup-logs-$App.yaml" } else { 'everyup.yaml' }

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

# How far each log was read, and lines EveryUp has not accepted yet. They are log text: closed to other accounts too.
function Initialize-StateDirectory {
    $directory = Join-Path $installDir 'everyup-state'
    New-Item -ItemType Directory -Force -Path $directory | Out-Null
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetSecurityDescriptorSddlForm('O:BAG:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)')
    Set-Acl -LiteralPath $directory -AclObject $acl
    $directory
}

# A YAML string that stands for exactly this text. The Collector expands $ in it.
function ConvertTo-YamlString([string] $Text) { "'$($Text.Replace("'", "''").Replace('$', '$$'))'" }

# The last part of a file, opened the way that lets its app keep writing, renaming and deleting it.
function Read-FileEnd([string] $File) {
    $stream = New-Object IO.FileStream $File, 'Open', 'Read', 'ReadWrite, Delete'
    try {
        $start = [Math]::Max(0, $stream.Length - 65536)
        $head = New-Object byte[] 2
        $null = $stream.Read($head, 0, 2)
        $null = $stream.Seek($start, 'Begin')
        $bytes = New-Object byte[] ($stream.Length - $start)
        $count = $stream.Read($bytes, 0, $bytes.Length)
        [pscustomobject] @{ Head = $head; Bytes = $bytes; Count = $count }
    }
    finally { $stream.Dispose() }
}

# What the file's own bytes say about its encoding, or nothing when they fit any (plain English text).
function Get-FileEncoding([string] $File) {
    $end = Read-FileEnd $File
    if ($end.Head[0] -eq 0xFF -and $end.Head[1] -eq 0xFE) { return 'utf-16le' }
    if ([Array]::IndexOf($end.Bytes, [byte] 0, 0, $end.Count) -ge 0) { return 'utf-16le' }
    # The part may begin and end in the middle of a character.
    $first = [Array]::IndexOf($end.Bytes, [byte] 10, 0, $end.Count) + 1
    $last = [Array]::LastIndexOf($end.Bytes, [byte] 10)
    if ($last -le $first) { $first = 0; $last = $end.Count }
    $plain = $true
    for ($i = $first; $i -lt $last; $i++) { if ($end.Bytes[$i] -ge 0x80) { $plain = $false; break } }
    if ($plain) { return }
    try { $null = (New-Object Text.UTF8Encoding $false, $true).GetString($end.Bytes, $first, $last - $first); 'utf-8' } catch { 'euc-kr' }
}

# A mistyped path or channel would otherwise look connected and send nothing.
function Test-LogSource {
    $names = @{ 'utf-8' = 'UTF-8'; 'euc-kr' = 'CP949'; 'utf-16le' = 'UTF-16' }
    if ($App -notmatch '^[A-Za-z0-9-]+$') { throw "The app ID has characters that are not allowed: $App" }
    if (-not $names.ContainsKey($Encoding)) { throw "The encoding must be one of $($names.Keys -join ', ')." }
    if (-not $LogFile -and -not $EventLog) { throw 'Name at least one log file or event log.' }
    foreach ($name in $EventLog) {
        if (-not (Get-WinEvent -ListLog ([Management.Automation.WildcardPattern]::Escape($name)) -ErrorAction SilentlyContinue)) { throw "This server has no event log named $name. Run 'Get-WinEvent -ListLog *' to see the names." }
    }
    foreach ($pattern in $LogFile) {
        if ($pattern -notmatch '^([A-Za-z]:|\\\\[^\\]+)\\') { throw "Use the full path of the log file, such as C:\logs\app.log: $pattern" }
        # In a Collector path [ ] are wildcards too, but PowerShell reads them the same way.
        $files = @(Get-ChildItem -Path $pattern -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
        if (-not $files) { throw "No file matches $pattern. Check the path. If the app has not written its log yet, start it first." }
        $found = try { Get-FileEncoding $files[0].FullName } catch { throw "Could not read $($files[0].FullName): $($_.Exception.Message)" }
        if ($found -and $found -ne $Encoding) { throw "$($files[0].FullName) is written in $($names[$found]), not $($names[$Encoding]). Choose $($names[$found]) in EveryUp and paste the new command." }
    }
}

# One app's logs. Every such file repeats the same storage, which the Collector merges into one.
# Both storages and on_truncate are as in collector_install.sh, which says why.
function Get-LogConfig([string] $StateDirectory) {
    $receivers = @()
    $text = @"
# Written by the EveryUp install command. Running the command again replaces this file.
extensions:
  file_storage/everyup:
    directory: $(ConvertTo-YamlString $StateDirectory)
    fsync: true
    recreate: true
  file_storage/everyup-journal:
    directory: $(ConvertTo-YamlString $StateDirectory)
    recreate: true
receivers:

"@
    if ($LogFile) {
        $receivers += "file_log/everyup-$App"
        # One second instead of 0.2: an app cannot rename a file in the moment the Collector reads it.
        $text += @"
  file_log/everyup-${App}:
    # The second path is the rotated file, app.log.1 or app.log-20270101, whose last lines may be unread.
    include: [$(($LogFile | ForEach-Object { ConvertTo-YamlString $_; ConvertTo-YamlString "$_{.,-}[0-9]*" }) -join ', ')]
    exclude: ['**\*.gz', '**\*.zip', '**\*.7z']
    encoding: $Encoding
    poll_interval: 1s
    on_truncate: read_new
    storage: file_storage/everyup
    retry_on_failure:
      enabled: true
      max_elapsed_time: 0
    operators:
      # The mark some programs put at the start of a file.
      - type: regex_replace
        field: body
        regex: '^\x{FEFF}'
        replace_with: ''

"@
    }
    # Until a first event is read, the Collector has no place in the channel and would start at its end each time,
    # without the events of a restart. So it reads from the time of the connection instead. The place is stored
    # under the whole query: a second run keeps the time, or it would lose the place.
    # Windows Server 2022 without updates matches no event at all if the time has no milliseconds.
    $file = Join-Path $installDir $fileName
    $current = if (Test-Path -LiteralPath $file) { [IO.File]::ReadAllText($file) }
    foreach ($name in $EventLog) {
        # Escaped for XML, which leaves no quote, and $ for the Collector.
        $path = [Security.SecurityElement]::Escape($name).Replace('$', '$$')
        $query = "query: '<QueryList><Query Id=`"0`"><Select Path=`"$path`">*[System[TimeCreated[@SystemTime&gt;=`""
        $since = if ($current -cmatch "$([regex]::Escape($query))([^`"]+)") { $Matches[1] } else { "$([DateTime]::UtcNow.ToString('s')).000Z" }
        # The offset is stored under this name, so it must not depend on the order of the channels.
        $id = "windows_event_log/everyup-$App-$($name -replace '[^A-Za-z0-9]', '-')"
        $receivers += $id
        # The Collector reads levels by their English names. The number in the event works in every language.
        $text += @"
  ${id}:
    $query$since`"]]]</Select></Query></QueryList>'
    start_at: beginning
    # The Collector logs to Application. An error about an event there would be read as the next event, without end.
    exclude_providers: [$service]
    storage: file_storage/everyup-journal
    retry_on_failure:
      enabled: true
      max_elapsed_time: 0
    include_log_record_original: true
    operators:
      - type: regex_parser
        parse_from: attributes["log.record.original"]
        regex: '<Level>(?P<level>\d+)</Level>'
        parse_to: attributes["everyup"]
        severity:
          parse_from: attributes["everyup"].level
          preset: none
          mapping: {fatal: '1', error: '2', warn: '3', info: ['0', '4'], debug: '5'}
      - {type: remove, field: 'attributes["log.record.original"]'}
      - {type: remove, field: 'attributes["everyup"]'}
      - {type: move, from: body.channel, to: 'attributes["windows.event.channel"]'}
      - {type: move, from: body.provider.name, to: 'attributes["windows.event.provider"]'}
      - {type: move, from: body.event_id.id, to: 'attributes["windows.event.id"]'}
      # Windows cannot always look up the text of an event: its program is gone, or Windows itself lacks updates.
      - type: add
        field: body.message
        value: 'EXPR(join(map(sort(keys(body.event_data)), (# startsWith "param" ? "" : # + ": ") + string(body.event_data[#])), "\n"))'
        if: 'body.message == "" and any(values(body.event_data), # != "")'
      - {type: move, from: body.message, to: body, if: 'body.message != ""'}

"@
    }
    $text += @"
exporters:
  otlp_http/everyup-${App}:
    endpoint: "$Url/api/v1/otlp"
    headers:
      Authorization: "Bearer $ApiKey"
    # While EveryUp is unreachable, lines wait on disk and reading pauses.
    retry_on_failure:
      max_elapsed_time: 0
    sending_queue:
      storage: $(if ($LogFile) { 'file_storage/everyup' } else { 'file_storage/everyup-journal' })
      batch:
        flush_timeout: 1s
        sizer: bytes
        min_size: 1000000
        max_size: 3000000
service:
  extensions: [file_storage/everyup, file_storage/everyup-journal]
  pipelines:
    logs/everyup-${App}:
      receivers: [$($receivers -join ', ')]
      exporters: [otlp_http/everyup-$App]

"@
    $text
}

function Get-InfrastructureConfig {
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
    $config
}

# The file for this command. Without a Collector configuration of the server's own, $Alone.
function Get-CollectorConfig([bool] $Alone) {
    $config = if ($App) { Get-LogConfig (Initialize-StateDirectory) } else { Get-InfrastructureConfig }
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
        $config = Join-Path $installDir $fileName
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

# The list of installed programs has a script and a scheduled task of its own (collector_versions.ps1), which undoes
# itself when it fails. The metrics arrive either way.
function Install-VersionList {
    try {
        $text = Invoke-RestMethod "$Url/api/v1/collector/versions.ps1"
        & ([scriptblock]::Create($text)) -Install $text -Url $Url -ApiKey $ApiKey
    }
    catch { Write-Host "The versions of installed programs could not be sent: $($_.Exception.Message)`
Everything else works. Run this command again to retry." }
}

function Install-Collector {
    if ($Url -notmatch '^https?://[][A-Za-z0-9._~:/%-]+$') { throw "The EveryUp address must start with http:// or https:// and have no special characters: $Url" }
    if ($ApiKey -notmatch '^[A-Za-z0-9._-]+$') { throw 'The API key is missing. Copy the whole command from EveryUp and paste it again.' }
    Clear-KeyFromHistory
    if (-not (Test-Administrator)) { throw 'Right-click Windows PowerShell, choose "Run as administrator", and paste the command again. Nothing was changed.' }
    $architecture = Get-Architecture
    if ($App) { Test-LogSource }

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
        Write-ProtectedFile (Join-Path $installDir $fileName) (Get-CollectorConfig -Alone ($others.Count -eq 0))
        if (-not $previous.Service) { Install-CollectorPackage $architecture }
        elseif ($package -and [version] $package.Version -lt [version] $version) {
            if ($others) { Write-Host "Keeping $service $($package.Version), which this server already uses." }
            else { Install-CollectorPackage $architecture }
        }

        $exe = (Split-CommandLine (Get-CollectorService).PathName).Exe
        $files = Get-ChildItem -Path (Join-Path $installDir 'everyup*.yaml') | Sort-Object Name | ForEach-Object { "--config=`"$($_.FullName)`"" }
        # The list of extensions is the one thing the Collector replaces instead of merging.
        if ($App -and $others -and $others -notcontains $mergeLists) { $others += $mergeLists }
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

    if (-not $App) { Install-VersionList }
    Write-Host ''
    if ($App) { Write-Host "Done. New log lines go to $Url and keep doing so after a restart." }
    else { Write-Host "Done. This server now reports to $Url and keeps doing so after a restart." }
    if ($others) { Write-Host 'Your own Collector configuration is unchanged and still running.' }
    Write-Host "Settings: $(Join-Path $installDir $fileName)"
    Write-Host "Status:   Get-Service $service"
}

# ---- Apps that run as a Windows service or in IIS ----

# One folder for OpenTelemetry. Only administrators can write below Program Files.
$agentsDir = "$env:ProgramFiles\EveryUp"
$javaVersion = '2.34.0'
$javaChecksum = 'da44154cea128257779c8a782b9651fd7c0c6aa177cd3810f9a867ac8509555d'
$languageNames = @{ node = 'Node.js'; python = 'Python'; java = 'Java'; dotnet = '.NET'; go = 'Go' }
# Variables that may already have a value of the app's own, and what this script adds to them.
$shared = @{
    NODE_OPTIONS         = " *--require `"$([regex]::Escape($agentsDir.Replace('\', '/')))/[^`"]*`""
    JAVA_TOOL_OPTIONS    = " *`"-javaagent:$([regex]::Escape($agentsDir))\\[^`"]*`""
    PYTHONPATH           = ";*$([regex]::Escape($agentsDir))\\[^;]*"
    DOTNET_STARTUP_HOOKS = ";*$([regex]::Escape($agentsDir))\\[^;]*"
}

# What Windows PowerShell has no command for: the environment, the folder and every module of another process.
function Add-ProcessReader {
    if ($PSVersionTable.PSEdition -eq 'Core') { throw 'Open Windows PowerShell, not PowerShell 7, and paste the command again. Nothing was changed.' }
    if ('EveryUp.ProcessReader' -as [type]) { return }
    Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
namespace EveryUp {
    public static class ProcessReader {
        [DllImport("kernel32")] static extern IntPtr OpenProcess(int access, bool inherit, int id);
        [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
        [DllImport("kernel32")] static extern bool ReadProcessMemory(IntPtr process, IntPtr address, byte[] buffer, IntPtr size, out IntPtr read);
        [DllImport("ntdll")] static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr[] info, int size, out int length);
        [DllImport("kernel32")] static extern bool K32EnumProcessModulesEx(IntPtr process, IntPtr[] modules, int size, out int needed, int filter);
        [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern int K32GetModuleFileNameExW(IntPtr process, IntPtr module, StringBuilder name, int size);

        static byte[] Read(IntPtr process, long address, int size) {
            byte[] buffer = new byte[size];
            IntPtr read;
            return ReadProcessMemory(process, new IntPtr(address), buffer, new IntPtr(size), out read) ? buffer : new byte[size];
        }

        // Offsets of the 64-bit PEB and RTL_USER_PROCESS_PARAMETERS. 32-bit processes on 64-bit Windows have them too.
        static byte[] Parameters(IntPtr process) {
            IntPtr[] info = new IntPtr[6];
            int length;
            if (NtQueryInformationProcess(process, 0, info, 48, out length) != 0) return new byte[0x400];
            long parameters = BitConverter.ToInt64(Read(process, info[1].ToInt64() + 0x20, 8), 0);
            return Read(process, parameters, 0x400);
        }

        static T With<T>(int id, Func<IntPtr, T> action, T none) {
            IntPtr process = OpenProcess(0x410, false, id);
            if (process == IntPtr.Zero) return none;
            try { return action(process); } finally { CloseHandle(process); }
        }

        public static string[] Environment(int id) {
            return With(id, process => {
                byte[] parameters = Parameters(process);
                int size = (int) Math.Min(BitConverter.ToInt64(parameters, 0x3F0), 1 << 20);
                string text = Encoding.Unicode.GetString(Read(process, BitConverter.ToInt64(parameters, 0x80), size));
                int end = text.IndexOf("\0\0");
                return (end < 0 ? text : text.Substring(0, end)).Split('\0');
            }, new string[0]);
        }

        public static string Folder(int id) {
            return With(id, process => {
                byte[] parameters = Parameters(process);
                return Encoding.Unicode.GetString(Read(process, BitConverter.ToInt64(parameters, 0x40), BitConverter.ToUInt16(parameters, 0x38)));
            }, "");
        }

        public static string[] Modules(int id) {
            return With(id, process => {
                IntPtr[] modules = new IntPtr[2048];
                int needed;
                List<string> names = new List<string>();
                if (!K32EnumProcessModulesEx(process, modules, modules.Length * IntPtr.Size, out needed, 3)) return names.ToArray();
                for (int i = 0; i < Math.Min(needed / IntPtr.Size, modules.Length); i++) {
                    StringBuilder name = new StringBuilder(1024);
                    K32GetModuleFileNameExW(process, modules[i], name, name.Capacity);
                    names.Add(name.ToString());
                }
                return names.ToArray();
            }, new string[0]);
        }
    }
}
'@
    # Services run as other accounts.
    [Diagnostics.Process]::EnterDebugMode()
}

function Get-ProcessEnvironment([int] $Id) { [EveryUp.ProcessReader]::Environment($Id) }

# The first value of a variable in lines of NAME=value.
function Get-Value([string[]] $Lines, [string] $Variable) {
    $line = $Lines | Where-Object { $_ -like "$Variable=*" } | Select-Object -First 1
    if ($line) { $line.Substring($Variable.Length + 1) } else { '' }
}

# Runs a program without its own window or our PYTHONPATH. Its messages come back as text.
function Invoke-Tool([string] $Exe, [string[]] $Arguments, [hashtable] $Environment = @{}, [string] $Folder = $agentsDir) {
    $start = New-Object Diagnostics.ProcessStartInfo $Exe, (($Arguments | ForEach-Object { if ($_ -match '[\s"]') { "`"$($_ -replace '"', '\"')`"" } else { $_ } }) -join ' ')
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.WorkingDirectory = $Folder
    foreach ($name in 'NODE_OPTIONS', 'PYTHONPATH', 'PYTHONHOME') { $start.EnvironmentVariables.Remove($name) }
    foreach ($name in $Environment.Keys) { $start.EnvironmentVariables[$name] = $Environment[$name] }
    $process = [Diagnostics.Process]::Start($start)
    $problems = $process.StandardError.ReadToEndAsync()
    $output = $process.StandardOutput.ReadToEnd()
    $process.WaitForExit()
    [pscustomobject] @{ Ok = $process.ExitCode -eq 0; Output = $output.Trim(); Error = $problems.Result.Trim() }
}

# ---- Where the variables of a service or pool are kept ----

function Get-IisManager {
    $library = "$env:windir\System32\inetsrv\Microsoft.Web.Administration.dll"
    if (-not (Test-Path -LiteralPath $library)) { throw 'IIS is not installed on this server.' }
    Add-Type -Path $library
    New-Object Microsoft.Web.Administration.ServerManager
}

# NSSM gives an app the variables of its own list, over those of the service.
function Get-ServiceStore([string] $Name) {
    $path = "SYSTEM\CurrentControlSet\Services\$Name"
    $key = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey("$path\Parameters")
    if ($key) {
        try { if ($key.GetValue('Application') -and $key.GetValue('AppDirectory')) { return @{ Path = "$path\Parameters"; Value = 'AppEnvironmentExtra' } } } finally { $key.Dispose() }
    }
    @{ Path = $path; Value = 'Environment' }
}

function Get-StoredEnvironment($Target) {
    if ($Target.Pool) {
        foreach ($item in (Get-IisManager).ApplicationPools[$Target.Name].GetCollection('environmentVariables')) { "$($item['name'])=$($item['value'])" }
        return
    }
    $store = Get-ServiceStore $Target.Name
    $key = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey($store.Path)
    try { $key.GetValue($store.Value, @(), 'DoNotExpandEnvironmentNames') } finally { $key.Dispose() }
}

function Set-StoredEnvironment($Target, [string[]] $Lines) {
    if ($Target.Pool) {
        $manager = Get-IisManager
        $items = $manager.ApplicationPools[$Target.Name].GetCollection('environmentVariables')
        $items.Clear()
        foreach ($line in $Lines) {
            $item = $items.CreateElement('add')
            $item['name'] = ($line -split '=', 2)[0]
            $item['value'] = ($line -split '=', 2)[1]
            [void] $items.Add($item)
        }
        $manager.CommitChanges()
        return
    }
    $store = Get-ServiceStore $Target.Name
    $key = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey($store.Path, $true)
    try { if ($Lines) { $key.SetValue($store.Value, $Lines, 'MultiString') } else { $key.DeleteValue($store.Value, $false) } } finally { $key.Dispose() }
}

# Every account can read the registry key of a service, so the API key would be readable too. The key's own
# access list is changed, not the one its subkeys get. The original list is kept for -Remove.
function Protect-ServiceKey([string] $Name) {
    $everyone = 'S-1-5-32-545', 'S-1-1-0', 'S-1-5-11', 'S-1-5-4', 'S-1-15-2-1'
    $key = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey((Get-ServiceStore $Name).Path, 'ReadWriteSubTree', 'FullControl')
    try {
        if ($key.GetValue('EveryUpPreviousAccess')) { return }
        $access = $key.GetAccessControl('Access')
        $key.SetValue('EveryUpPreviousAccess', $access.GetSecurityDescriptorSddlForm('Access'))
        $access.SetAccessRuleProtection($true, $true)
        $key.SetAccessControl($access)
        $access = $key.GetAccessControl('Access')
        foreach ($rule in $access.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
            if ($rule.IdentityReference.Value -notin $everyone -and $rule.IdentityReference.Value -notlike 'S-1-15-3-*') { continue }
            [void] $access.RemoveAccessRuleSpecific($rule)
            if ($rule.InheritanceFlags -ne 'None') {
                $access.AddAccessRule((New-Object Security.AccessControl.RegistryAccessRule $rule.IdentityReference, $rule.RegistryRights, $rule.InheritanceFlags, 'InheritOnly', $rule.AccessControlType))
            }
        }
        $account = (Get-CimInstance Win32_Service -Filter "Name='$Name'").StartName -replace '^\.\\', "$env:COMPUTERNAME\"
        if ($account -and $account -ne 'LocalSystem') { $access.AddAccessRule((New-Object Security.AccessControl.RegistryAccessRule $account, 'ReadKey', 'Allow')) }
        $key.SetAccessControl($access)
    }
    finally { $key.Dispose() }
}

function Unprotect-ServiceKey([string] $Name) {
    $key = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey((Get-ServiceStore $Name).Path, 'ReadWriteSubTree', 'FullControl')
    try {
        $previous = $key.GetValue('EveryUpPreviousAccess')
        if (-not $previous) { return }
        $access = New-Object Security.AccessControl.RegistrySecurity
        $access.SetSecurityDescriptorSddlForm($previous, 'Access')
        $key.SetAccessControl($access)
        $key.DeleteValue('EveryUpPreviousAccess')
    }
    finally { $key.Dispose() }
}

# The lines without what this script added.
function Remove-OwnVariable([string[]] $Lines) {
    foreach ($line in $Lines) {
        $name, $value = $line -split '=', 2
        if ($name -match '^(EVERYUP|OTEL|CORECLR|COR)_') { continue }
        if ($shared.ContainsKey($name)) {
            $own = $value -replace $shared[$name]
            # What is left may only be a copy of the server's own value.
            if ($own -eq $value -or ($own -and $own -ne [Environment]::GetEnvironmentVariable($name, 'Machine'))) { "$name=$own" }
        }
        elseif ($line) { $line }
    }
}

# ---- The running app ----

function Get-TargetProcess($Target) {
    $all = @(Get-CimInstance Win32_Process)
    if ($Target.Pool) { $ids = @((Get-IisManager).ApplicationPools[$Target.Name].WorkerProcesses | ForEach-Object { [int] $_.ProcessId }) }
    else { $ids = @([int] (Get-CimInstance Win32_Service -Filter "Name='$($Target.Name)'").ProcessId) }
    $ids = @($ids | Where-Object { $_ })
    for ($i = 0; $i -lt $ids.Count; $i++) {
        $parent = $all | Where-Object ProcessId -eq $ids[$i]
        if (-not $parent) { continue }
        $parent
        # Process IDs are reused: a child is never older than its parent.
        $ids += @($all | Where-Object { $_.ParentProcessId -eq $ids[$i] -and $_.ProcessId -notin $ids -and $_.CreationDate -ge $parent.CreationDate } | ForEach-Object { [int] $_.ProcessId })
    }
}

function Get-ProcessLanguage($Process) {
    $file = [string] $Process.ExecutablePath
    # WinSW is a .NET program itself.
    if ($file -and "$((Get-Item -LiteralPath $file).VersionInfo | ForEach-Object { $_.ProductName, $_.FileDescription, $_.OriginalFilename })" -match 'WinSW|Windows Service Wrapper') { return }
    switch -Regex ($Process.Name) {
        '^node\.exe$' { return 'node' }
        '^python(w|service|\d.*)?\.exe$' { return 'python' }
    }
    $modules = @([EveryUp.ProcessReader]::Modules($Process.ProcessId) | Split-Path -Leaf)
    if ($modules -contains 'jvm.dll') { return 'java' }
    if ($modules -contains 'coreclr.dll' -or $modules -contains 'clr.dll') { return 'dotnet' }
    if ($file -and $Process.Name -notin 'conhost.exe', 'cmd.exe', 'w3wp.exe' -and (Get-Item -LiteralPath $file).Length -lt 500MB -and
        [Text.Encoding]::GetEncoding(28591).GetString([IO.File]::ReadAllBytes($file)).Contains(' Go buildinf:')) { return 'go' }
}

function Test-DotnetWorker($Target, $Process) {
    if ([EveryUp.ProcessReader]::Modules($Process.ProcessId) -like '*\coreclr.dll') { return $true }
    if ($null -eq $Target.Framework) {
        $Target.Framework = [bool] ($Target.Sites | ForEach-Object { Get-ChildItem -Path "$($_.Folder)\*" -Recurse -Include 'bin', 'Global.asax', '*.aspx', '*.ashx', '*.asmx', '*.svc', '*.cshtml' -ErrorAction SilentlyContinue } | Select-Object -First 1)
    }
    $Target.Framework
}

# The process that runs the chosen language: a service may start it through a wrapper or npm.
function Find-App($Target) {
    $other = $null
    foreach ($process in @(Get-TargetProcess $Target)) {
        $runs = Get-ProcessLanguage $process
        # The worker loads .NET Framework for sites without .NET too, and next to an ASP.NET Core app with a process of its own.
        if ($runs -eq 'dotnet' -and $process.Name -eq 'w3wp.exe' -and -not (Test-DotnetWorker $Target $process)) { continue }
        if ($runs -eq $Target.Language) { return $process }
        if (-not $other) { $other = $runs }
    }
    $Target.Other = $other
}

# Sentry's packages 8 to 10 for Node.js are built on OpenTelemetry. When another one starts first, requests at the
# same time share one user and one history in Sentry's reports. 7 and 11 do not.
function Test-Sentry($Name, $Folder) {
    for ($directory = $Folder; $directory; $directory = Split-Path $directory) {
        foreach ($package in -split 'node node-core nextjs nestjs remix react-router sveltekit nuxt astro solidstart tanstackstart-react aws-serverless google-cloud-serverless') {
            $file = Join-Path $directory "node_modules\@sentry\$package\package.json"
            if (-not (Test-Path -LiteralPath $file)) { continue }
            $release = ([IO.File]::ReadAllText($file) | ConvertFrom-Json).version
            if ($release -match '^(8|9|10)\.') { throw "$Name uses @sentry/$package $release. With OpenTelemetry added, its error reports would name the wrong user when requests overlap. Update Sentry to version 11 and run this command again. Nothing was changed." }
        }
    }
}

# Agents that follow requests, by what their files are called. Others, such as jmx_exporter, are no problem.
$tracingAgents = 'opentelemetry|scouter|pinpoint|whatap|jennifer|elastic-?apm|dd-java-agent|dd-trace|ddtrace|newrelic|skywalking|appdynamics|oneagent|applicationinsights|instana|glowroot'

function Test-NotInstrumented($Target, $App) {
    $advice = "$($Target.Name) already uses OpenTelemetry or another tracing agent ({0}). Nothing was changed. If it is OpenTelemetry, connect this app in EveryUp with the choice for apps that already use OpenTelemetry. If it is another agent, remove that one first: two of them in one app break each other."
    foreach ($process in @(Get-TargetProcess $Target)) {
        $variables = @(Get-ProcessEnvironment $process.ProcessId)
        if (-not ($variables -like 'EVERYUP_APP_ID=*')) {
            $found = $variables -match ('^OTEL_|^COR(ECLR)?_ENABLE_PROFILING=1|^(NODE_OPTIONS|PYTHONPATH|DOTNET_STARTUP_HOOKS)=.*(' + $tracingAgents + ')|^(JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS)=.*-javaagent:[^=]*(' + $tracingAgents + ')') | Select-Object -First 1
            if ($found) { throw ($advice -f "$(($found -split '=')[0]) is set") }
        }
        if ($process.CommandLine -match "-javaagent:[^=]*($tracingAgents)|@opentelemetry[/\\]|( |`"|--(require|import)=)(dd-trace|newrelic|elastic-apm-node)([/ `"]|$)") { throw ($advice -f 'it is in the start command') }
    }

    # An app that starts OpenTelemetry in its own code.
    foreach ($folder in @(Get-AppFolder $Target $App)) {
        switch ($Target.Language) {
            'dotnet' {
                foreach ($library in "$folder\OpenTelemetry.dll", "$folder\bin\OpenTelemetry.dll") { if (Test-Path -LiteralPath $library) { throw ($advice -f "$library is among its libraries") } }
            }
            'java' {
                # Tomcat's service program starts Java inside itself, with the options that its settings window shows.
                $options = Get-ItemProperty "HKLM:\SOFTWARE\WOW6432Node\Apache Software Foundation\Procrun 2.0\$($Target.Name)\Parameters\Java" -ErrorAction SilentlyContinue | ForEach-Object { $_.Options; $_.Options9 }
                if ($options -match "^-javaagent:[^=]*($tracingAgents)") { throw ($advice -f 'it is in the Java options of the service') }
                $library = Get-ChildItem -Path "$folder\webapps\*\WEB-INF\lib\opentelemetry-sdk-trace*.jar" -ErrorAction SilentlyContinue | Select-Object -First 1
                if ($library) { throw ($advice -f "$($library.FullName) is among its libraries") }
                Add-Type -AssemblyName System.IO.Compression.FileSystem
                foreach ($token in [regex]::Matches($App.CommandLine, '"([^"]+)"|\S+')) {
                    foreach ($path in ($token.Value.Trim('"') -split ';' -like '*.jar')) {
                        $jar = [IO.Path]::Combine($folder, $path)
                        if (-not [IO.File]::Exists($jar)) { continue }
                        $zip = [IO.Compression.ZipFile]::OpenRead($jar)
                        try { $has = $zip.Entries | Where-Object { $_.FullName -match 'opentelemetry-sdk-trace|^io/opentelemetry/sdk/trace/SdkTracerProvider' } | Select-Object -First 1 } finally { $zip.Dispose() }
                        if ($has) { throw ($advice -f "opentelemetry-sdk is among the libraries of $jar") }
                    }
                }
            }
            { $_ -in 'node', 'python' } {
                if ($_ -eq 'node') { Test-Sentry $Target.Name $folder }
                $pattern = if ($_ -eq 'node') { '@opentelemetry/(sdk-|auto-instrumentations-node)|@vercel/otel|[''"](dd-trace|newrelic|elastic-apm-node|skywalking-backend-js|pinpoint-node-agent|whatap)[''"/]' } else { 'opentelemetry\.sdk|(import|from) +(ddtrace|newrelic|elasticapm|scout_apm|whatap)|[''"]elasticapm\.' }
                $code = Get-ChildItem -LiteralPath $folder -Directory -Force -ErrorAction SilentlyContinue |
                    Where-Object { $_.Name -notin 'node_modules', 'Lib', 'site-packages' -and $_.Name -notmatch '^\.(?!next|output)' -and $_.FullName -ne $agentsDir -and -not (Test-Path -LiteralPath "$($_.FullName)\pyvenv.cfg") } |
                    Get-ChildItem -Recurse -File -Include *.js, *.cjs, *.mjs, *.ts, *.py -ErrorAction SilentlyContinue |
                    Where-Object { $_.FullName -notmatch '\\(node_modules|site-packages)\\' }
                $code = @($code) + @(Get-ChildItem -Path "$folder\*" -File -Include *.js, *.cjs, *.mjs, *.ts, *.py -ErrorAction SilentlyContinue)
                $found = $code | Where-Object { $_ } | Select-String -Pattern $pattern -List -ErrorAction SilentlyContinue | Select-Object -First 1
                if ($found) { throw ($advice -f "$($found.Path) starts it") }
            }
        }
    }
}

# The folders with the app's code: those of its sites in IIS, and otherwise the folder of the file it was started with.
function Get-AppFolder($Target, $App) {
    if ($Target.Pool) { return @($Target.Sites | ForEach-Object { $_.Folder }) }
    $current = [EveryUp.ProcessReader]::Folder($App.ProcessId).TrimEnd('\')
    foreach ($token in @([regex]::Matches([string] $App.CommandLine, '"([^"]+)"|\S+') | Select-Object -Skip 1)) {
        $file = $token.Value.Trim('"')
        if ($file -match '\.(js|cjs|mjs|py|dll)$' -and $file.IndexOfAny([IO.Path]::GetInvalidPathChars()) -lt 0) {
            $file = [IO.Path]::Combine("$current\", $file)
            # A package that starts the app, such as next or nest, has the app's code where it runs.
            if ($file -match '[\\/]node_modules[\\/]') { break }
            if ([IO.File]::Exists($file)) { return [IO.Path]::GetDirectoryName($file) }
        }
    }
    if ($App.Name -match '^tomcat\d*\.exe$') { return Split-Path (Split-Path $App.ExecutablePath) }
    if ($Target.Language -eq 'dotnet' -and $App.Name -ne 'dotnet.exe') { return Split-Path $App.ExecutablePath }
    # A service without a folder of its own starts in System32.
    if ($current -and $current -notlike "$env:windir*" -and $current.Length -gt 3) { $current }
}

# ---- OpenTelemetry for each language. Each returns the variables to set. ----

function New-AgentFolder($Target) {
    # A new folder each time: Windows does not replace files that the running app has open.
    $Target.Agent = Join-Path $agentsDir "$($Target.Language)\$($Target.Name -replace '[^A-Za-z0-9._-]', '_')\$(Get-Date -Format yyyyMMddHHmmss)"
    (New-Item -ItemType Directory -Force -Path $Target.Agent).FullName
}

function Get-Download([string] $Source, [string] $Checksum, [string] $Path) {
    try { Invoke-WebRequest -UseBasicParsing -Uri $Source -OutFile $Path } catch { throw "Could not download $Source. Nothing was changed. ($($_.Exception.Message))" }
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Checksum) {
        Remove-Item -LiteralPath $Path
        throw 'The downloaded file does not match its checksum. Nothing was changed.'
    }
}

function Join-Value([string] $Variable, [string[]] $Current, [string] $Addition, [string] $Separator) {
    $own = (Get-Value $Current $Variable) -replace $shared[$Variable]
    "$Variable=$(if ($own) { "$own$Separator" })$Addition"
}

function Install-NodeAgent($Target, $App, [string[]] $Current) {
    $node = $App.ExecutablePath
    $found = (Invoke-Tool $node '--version').Output
    if ($found -notmatch '^v(\d+)\.(\d+)') { throw "Could not run $node." }
    $major, $minor = [int] $Matches[1], [int] $Matches[2]
    # The newest release needs Node.js 22.15.
    if ($major -gt 22 -or ($major -eq 22 -and $minor -ge 15)) { $release = '0.85.0' }
    elseif ($major -gt 20 -or ($major -eq 20 -and $minor -ge 6) -or ($major -eq 18 -and $minor -ge 19)) { $release = '0.81.2' }
    else { throw "OpenTelemetry needs Node.js 18.19, 20.6 or later. $($Target.Name) runs $found. Nothing was changed." }
    $npm = Join-Path (Split-Path $node) 'node_modules\npm\bin\npm-cli.js'
    if (-not (Test-Path -LiteralPath $npm)) {
        $other = Get-Command npm.cmd -ErrorAction SilentlyContinue | Select-Object -First 1
        $npm = if ($other) { Join-Path (Split-Path $other.Source) 'node_modules\npm\bin\npm-cli.js' }
        if (-not $npm -or -not (Test-Path -LiteralPath $npm)) { throw "npm was not found next to $node. Install npm and run this command again. Nothing was changed." }
    }
    Write-Host 'Downloading OpenTelemetry for Node.js (about a minute)...'
    $folder = New-AgentFolder $Target
    $result = Invoke-Tool $node @($npm, 'install', '--prefix', $folder, '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel=error', '@opentelemetry/api@1', "@opentelemetry/auto-instrumentations-node@$release",
        "@opentelemetry/winston-transport@$(if ($release -eq '0.85.0') { '0.35.1' } else { '0.34.0' })") -Folder $folder
    if (-not $result.Ok) { throw "npm could not install OpenTelemetry. Nothing was changed.`n$($result.Error)" }
    [IO.File]::WriteAllText("$folder\register.cjs", @'
// Written by the EveryUp install command. Skips worker threads, and npm when it starts the app.
if (require('node:worker_threads').isMainThread && !/[\\/](npm|npx|pnpm|yarn|corepack)(-cli)?(\.[cm]?js)?$/.test(process.argv[1] || '')) {
  // Apps written as ES modules need this hook as well.
  const { pathToFileURL } = require('node:url');
  require('node:module').register(pathToFileURL(require.resolve('@opentelemetry/instrumentation/hook.mjs')));
  require('@opentelemetry/auto-instrumentations-node/register');
}
'@)
    # The default also asks cloud providers for the server's details, and writes a warning to the app's log elsewhere.
    'OTEL_NODE_RESOURCE_DETECTORS=env,host,os,process'
    # After a power cut Windows uses the same port numbers again, and where the old connection is still remembered the
    # new one may get no answer. Windows gives up on it after 21 seconds. The default of 10 then leaves no time to try
    # again, and the data is lost. The batches themselves end after 30.
    'OTEL_EXPORTER_OTLP_TIMEOUT=30000'
    Join-Value 'NODE_OPTIONS' $Current "--require `"$($folder.Replace('\', '/'))/register.cjs`"" ' '
}

function Install-PythonAgent($Target, $App, [string[]] $Current) {
    # A virtual environment's python.exe starts the real one, and a service of pywin32 runs in pythonservice.exe.
    $running = @(Get-TargetProcess $Target | Where-Object { (Get-ProcessLanguage $_) -eq 'python' } | ForEach-Object { Split-Path $_.ExecutablePath })
    $running += @([EveryUp.ProcessReader]::Modules($App.ProcessId) -match '\\python3\d+\.dll$' | Split-Path)
    $folders = @($running | ForEach-Object { $_; "$_\Scripts" } | Where-Object { Test-Path -LiteralPath "$_\python.exe" })
    $python = $folders | Where-Object { (Test-Path -LiteralPath "$_\pyvenv.cfg") -or (Test-Path -LiteralPath "$_\..\pyvenv.cfg") } | Select-Object -First 1
    if (-not $python) { $python = $folders | Select-Object -First 1 }
    if (-not $python) { throw "python.exe was not found for $($App.ExecutablePath). Nothing was changed." }
    $python = "$python\python.exe"
    if (-not (Invoke-Tool $python @('-c', 'import sys; sys.exit(sys.version_info < (3, 9))')).Ok) { throw "OpenTelemetry needs Python 3.9 or later. $($Target.Name) runs $((Invoke-Tool $python '--version').Output). Nothing was changed." }
    if (-not (Invoke-Tool $python @('-m', 'pip', '--version')).Ok) { throw "pip was not found for $python. Install pip there and run this command again. Nothing was changed." }

    Write-Host 'Downloading OpenTelemetry for Python...'
    $folder = New-AgentFolder $Target
    # The app's own packages keep their versions: they come first, and these must fit them.
    $own = @((Invoke-Tool $python @('-m', 'pip', 'freeze')).Output -split '\r?\n' -match '^[A-Za-z0-9._-]+==[^= ]+$')
    [IO.File]::WriteAllLines("$folder\constraints.txt", [string[]] $own)
    $pip = '-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '--no-warn-conflicts', '--no-cache-dir', '-c', "$folder\constraints.txt", '--target'
    $result = Invoke-Tool $python ($pip + "$folder\list", 'opentelemetry-instrumentation')
    if ($result.Ok) { $result = Invoke-Tool $python @('-c', 'from opentelemetry.instrumentation.bootstrap import run; run()') @{ PYTHONPATH = "$folder\list" } }
    if ($result.Ok) {
        [IO.File]::WriteAllText("$folder\requirements.txt", $result.Output)
        $result = Invoke-Tool $python ($pip + "$folder\packages", '-r', "$folder\requirements.txt", 'opentelemetry-distro', 'opentelemetry-exporter-otlp-proto-http')
    }
    if (-not $result.Ok) { throw "pip could not install OpenTelemetry. Nothing was changed.`n$($result.Error)" }
    Remove-Item -Recurse -Force -LiteralPath "$folder\list"
    $prefixes = (Invoke-Tool $python @('-c', 'import sys; print(ascii((sys.prefix, sys.base_prefix)))')).Output
    [IO.File]::WriteAllText("$folder\sitecustomize.py", "# Written by the EveryUp install command. Python runs this file when it starts.`nPREFIXES = $prefixes`n" + @'
import os
import sys

# Not in another Python that the app starts.
if sys.prefix in PREFIXES:
    # Last, so that the app's own packages come first.
    sys.path.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), "packages"))
    try:
        from opentelemetry.instrumentation.auto_instrumentation import initialize

        initialize()
    except Exception as error:
        print("EveryUp: OpenTelemetry did not start: %s" % error, file=sys.stderr)
'@)
    Join-Value 'PYTHONPATH' $Current $folder ';'
}

function Install-JavaAgent($Target, $App, [string[]] $Current) {
    $jar = "$agentsDir\java\$javaVersion\opentelemetry-javaagent.jar"
    if (-not (Test-Path -LiteralPath $jar)) {
        Write-Host 'Downloading OpenTelemetry for Java (about 27 MB)...'
        New-Item -ItemType Directory -Force -Path (Split-Path $jar) | Out-Null
        Get-Download "https://github.com/open-telemetry/opentelemetry-java-instrumentation/releases/download/v$javaVersion/opentelemetry-javaagent.jar" $javaChecksum "$jar.new"
        Move-Item -LiteralPath "$jar.new" $jar
    }
    Join-Value 'JAVA_TOOL_OPTIONS' $Current "`"-javaagent:$jar`"" ' '
}

function Install-DotnetAgent($Target, $App, [string[]] $Current) {
    if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { throw 'OpenTelemetry for .NET needs Windows on x64. Nothing was changed.' }
    $modules = @([EveryUp.ProcessReader]::Modules($App.ProcessId))
    $core = $modules -like '*\coreclr.dll' | Select-Object -First 1
    if ($core) {
        if ($core -notmatch '\\shared\\Microsoft\.NETCore\.App\\(\d+)\.') { throw "$($Target.Name) is published with its own .NET runtime (self-contained), which OpenTelemetry cannot be added to from outside. Publish it as framework-dependent, or add OpenTelemetry in its code. Nothing was changed." }
        if ([int] $Matches[1] -lt 8) { throw "OpenTelemetry needs .NET 8 or later. $($Target.Name) runs .NET $($Matches[1]). Nothing was changed." }
    }
    # 1.19.1 is the last release with .NET 8 and 9.
    $release, $checksum = if ($core -and [int] $Matches[1] -lt 10) { '1.19.1', 'edd886349d14894f3f11916c725e52f7306f6ba48885d4a36a4d411e27dfafbb' } else { '1.21.0', 'ba158d746e5144c9bf9b25ba1127750dff5b007990ad66aac741850af7e8a901' }
    $folder = "$agentsDir\dotnet\$release"
    if (-not (Test-Path -LiteralPath $folder)) {
        Write-Host 'Downloading OpenTelemetry for .NET (about 40 MB)...'
        New-Item -ItemType Directory -Force -Path "$agentsDir\dotnet" | Out-Null
        Remove-Item -Recurse -Force -LiteralPath "$folder.new" -ErrorAction SilentlyContinue
        Get-Download "https://github.com/open-telemetry/opentelemetry-dotnet-instrumentation/releases/download/v$release/opentelemetry-dotnet-instrumentation-windows.zip" $checksum "$folder.zip"
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory("$folder.zip", "$folder.new")
        Remove-Item -LiteralPath "$folder.zip"
        Move-Item -LiteralPath "$folder.new" $folder
    }
    $prefix = if ($core) { 'CORECLR' } else { 'COR' }
    "${prefix}_ENABLE_PROFILING=1"
    "${prefix}_PROFILER={918728DD-259F-4A6A-AC2B-B85E1B658318}"
    "${prefix}_PROFILER_PATH_32=$folder\win-x86\OpenTelemetry.AutoInstrumentation.Native.dll"
    "${prefix}_PROFILER_PATH_64=$folder\win-x64\OpenTelemetry.AutoInstrumentation.Native.dll"
    "OTEL_DOTNET_AUTO_HOME=$folder"
    if ($core) {
        Join-Value 'DOTNET_STARTUP_HOOKS' $Current "$folder\net\OpenTelemetry.AutoInstrumentation.StartupHook.dll" ';'
    }
    else {
        Register-FrameworkLibrary $folder
        # .NET Framework apps have no common logger. These two are the ones OpenTelemetry can read.
        'OTEL_DOTNET_AUTO_LOGS_ENABLE_LOG4NET_BRIDGE=true'
        'OTEL_DOTNET_AUTO_LOGS_ENABLE_NLOG_BRIDGE=true'
    }
}

# .NET Framework loads the libraries from the global assembly cache, as OpenTelemetry's own installer sets it up.
function Register-FrameworkLibrary([string] $Folder) {
    $release = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full').Release
    $target = if ($release -ge 461808) { 'net472' } elseif ($release -ge 461308) { 'net471' } elseif ($release -ge 460798) { 'net47' } elseif ($release -ge 394802) { 'net462' } else { throw 'OpenTelemetry needs .NET Framework 4.6.2 or later. Nothing was changed.' }
    # One is native code, which the cache does not take.
    $files = @(Get-ChildItem -Exclude 'grpc_csharp_ext*' -Path "$Folder\netfx\*.dll", "$Folder\netfx\$target\*.dll")
    foreach ($link in Get-ChildItem -Path "$Folder\netfx\$target\*.dll.link") { $files += Get-Item -LiteralPath "$Folder\netfx\$(([IO.File]::ReadAllText($link.FullName)).Trim())\$($link.BaseName)" }
    [void] [Reflection.Assembly]::Load('System.EnterpriseServices, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a')
    $publish = New-Object System.EnterpriseServices.Internal.Publish
    foreach ($file in $files) { $publish.GacInstall($file.FullName) }
}

# Go apps carry OpenTelemetry in their own code (the code step in EveryUp).
function Test-GoAgent($App) {
    if (-not [Text.Encoding]::GetEncoding(28591).GetString([IO.File]::ReadAllBytes($App.ExecutablePath)).Contains('go.opentelemetry.io/otel/sdk')) {
        throw "$($App.ExecutablePath) was built without OpenTelemetry. Add the code from EveryUp, deploy the new build, and run this command again. Nothing was changed."
    }
}

# ---- Restarting and checking ----

# The status code of the page a site answers with, or 0. It does not follow redirects or check certificates.
function Get-SiteStatus($Site) {
    $client = New-Object Net.Sockets.TcpClient
    try {
        $client.SendTimeout = $client.ReceiveTimeout = 60000
        $client.Connect($Site.Address, $Site.Port)
        $stream = $client.GetStream()
        if ($Site.Secure) {
            $stream = New-Object Net.Security.SslStream $stream, $false, ([Net.Security.RemoteCertificateValidationCallback] { $true })
            $stream.AuthenticateAsClient($Site.Host, $null, 'Tls12', $false)
        }
        $request = [Text.Encoding]::ASCII.GetBytes("GET $($Site.Path) HTTP/1.1`r`nHost: $($Site.Host)`r`nUser-Agent: EveryUp-install`r`nConnection: close`r`n`r`n")
        $stream.Write($request, 0, $request.Length)
        $line = (New-Object IO.StreamReader $stream).ReadLine()
        if ($line -match '^HTTP/\S+ (\d{3})') { [int] $Matches[1] } else { 0 }
    }
    catch { 0 }
    finally { $client.Close() }
}

function Get-IisSite($Manager, [string] $Pool) {
    foreach ($site in $Manager.Sites) {
        $binding = $site.Bindings | Where-Object Protocol -in 'http', 'https' | Select-Object -First 1
        foreach ($application in $site.Applications) {
            if ($application.ApplicationPoolName -ne $Pool) { continue }
            $address, $port, $hostName = '', '', ''
            if ($binding -and $binding.BindingInformation -match '^(.*):(\d+):([^:]*)$') { $address, $port, $hostName = $Matches[1], $Matches[2], $Matches[3] }
            [pscustomobject] @{
                Name = "$($site.Name)$(if ($application.Path -ne '/') { $application.Path })"
                Folder = [Environment]::ExpandEnvironmentVariables($application.VirtualDirectories['/'].PhysicalPath)
                Address = if ($address -in '', '*') { '127.0.0.1' } else { $address.Trim('[', ']') }
                Port = [int] "0$port"; Secure = "$($binding.Protocol)" -eq 'https'; Path = $application.Path.TrimEnd('/') + '/'
                Host = if ($hostName) { $hostName } else { 'localhost' }
            }
        }
    }
}

# The fixed ports the processes listen on. Ports from 49152 differ after every start.
function Get-ListeningPort([int[]] $Ids) {
    Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -in $Ids -and $_.LocalPort -lt 49152 } | ForEach-Object LocalPort | Sort-Object -Unique
}

function Get-Health($Target) {
    if ($Target.Pool) { return @($Target.Sites | ForEach-Object { Get-SiteStatus $_ }) }
    @(Get-ListeningPort @(Get-TargetProcess $Target | ForEach-Object ProcessId))
}

function Restart-Target($Target) {
    if ($Target.Pool) {
        # IIS starts a new worker by itself when the pool's variables change. The other pools keep running.
        $pool = (Get-IisManager).ApplicationPools[$Target.Name]
        for ($i = 0; $i -lt 10 -and "$($pool.State)" -eq 'Starting'; $i++) { Start-Sleep 1 }
        if ("$($pool.State)" -eq 'Stopped') { [void] $pool.Start() }
        return
    }
    $dependents = @(Get-Service $Target.Name | ForEach-Object DependentServices | Where-Object Status -eq 'Running')
    # Windows reports an error for an app that ends at once when it is told to stop, but it has stopped.
    try { Stop-Service $Target.Name -Force -WarningAction SilentlyContinue } catch { if ((Get-Service $Target.Name).Status -ne 'Stopped') { throw } }
    Start-Service $Target.Name -WarningAction SilentlyContinue
    $dependents | Start-Service
}

# A restart that succeeds proves little: apps die seconds later, and wrappers start them again. The same process
# must open the ports it had and stay up for ten seconds. In IIS every site must answer as it did.
function Test-AppStart($Target, $Before) {
    try { Restart-Target $Target } catch { return $false }
    # Large apps take minutes to answer. One that ends, starts over and over or answers with errors is not starting.
    $steady = $first = $last = $changes = $missing = 0
    $errors = $null
    $begin = Get-Date
    $end = $begin.AddSeconds(300)
    $told = $false
    while ((Get-Date) -lt $end) {
        Start-Sleep 2
        if ($Target.Pool) {
            $now = @(Get-Health $Target)
            $failed = @(for ($i = 0; $i -lt $now.Count; $i++) { if ($now[$i] -ne $Before[$i] -and ($now[$i] -eq 0 -or $now[$i] -ge 500)) { $i } })
            if (@($failed | Where-Object { $now[$_] -ge 500 }).Count) {
                if (-not $errors) { $errors = Get-Date }
                if ((Get-Date) -gt $errors.AddSeconds(120)) { return $false }
            }
            else { $errors = $null }
            $app = Find-App $Target
            $well = $failed.Count -eq 0 -and $app -and ((Get-ProcessEnvironment $app.ProcessId) -contains "EVERYUP_RUN=$($Target.Run)" -or -not $Target.Run)
        }
        else {
            if ((Get-Service $Target.Name).Status -ne 'Running') { return $false }
            $app = Find-App $Target
            $now = @(Get-Health $Target)
            $well = $app -and -not @($Before | Where-Object { $_ -notin $now })
        }
        if ($well -and $app.ProcessId -eq $first) { $steady++ } else { $steady = 0 }
        $first = if ($app) { $app.ProcessId } else { 0 }
        if ($steady -ge 5) { return $true }
        if ($app) {
            if ($last -and $last -ne $first) { $changes++ }
            $last = $first
            $missing = 0
        }
        elseif ($last) { $missing++ }
        if (-not $Target.Pool -and ($changes -ge 3 -or $missing -ge 15)) { return $false }
        if (-not $told -and -not $steady -and (Get-Date) -gt $begin.AddSeconds(15)) {
            $told = $true
            $closed = @($Before | Where-Object { $_ -notin $now }) -join ', '
            Write-Host "Waiting for $($Target.Name) to $(if ($Target.Pool) { 'answer' } elseif ($closed) { "open port $closed" } else { 'start' }), for up to 5 minutes..."
        }
    }
    $false
}

# The start script or wrapper of an app can set the same variable again.
function Test-Received($Target, [string[]] $Lines) {
    $received = @(Get-ProcessEnvironment (Find-App $Target).ProcessId)
    foreach ($line in $Lines) {
        $name, $value = $line -split '=', 2
        if (-not ($shared.ContainsKey($name) -or $name -eq 'OTEL_EXPORTER_OTLP_ENDPOINT')) { continue }
        if ((Get-Value $received $name) -ne $value) { throw "The app did not receive ${name}: the way $($Target.Name) starts it sets or clears that variable. Add this value there and run the command again: $value" }
    }
}

# What Windows recorded while the app failed to start.
function Get-AppError([datetime] $Since) {
    Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Level = 1, 2; StartTime = $Since } -MaxEvents 3 -ErrorAction SilentlyContinue |
        ForEach-Object { ($_.Message -split '\r?\n' | Where-Object { $_.Trim() } | Select-Object -First 8) -join "`n" }
}

# ---- The three commands ----

# Fills in the service or pool the command names, and stops when it is not what EveryUp was told.
function Resolve-Target($Target) {
    if ($Target.Pool) {
        $manager = Get-IisManager
        $pool = $manager.ApplicationPools[$Target.Name]
        if (-not $pool) { throw "IIS has no application pool named $($Target.Name). This server has: $(($manager.ApplicationPools | ForEach-Object Name) -join ', ')" }
        $Target.Name = $pool.Name
        $Target.Sites = @(Get-IisSite $manager $pool.Name)
        if (-not $Target.Sites) { throw "No site uses the application pool $($pool.Name). Check the site's Basic Settings in IIS Manager for its pool." }
        if ("$($pool.State)" -ne 'Started') { throw "The application pool $($pool.Name) is stopped. Start it, check that the site works, and run this command again." }
        # An idle pool has no process to look at. The first request starts it.
        $Target.Before = Get-Health $Target
        if (-not $Target.Undo -and -not @($Target.Before | Where-Object { $_ -gt 0 -and $_ -lt 500 })) { throw "The sites of $($pool.Name) do not work now (status $($Target.Before -join ', ')). Fix them first and run this command again. Nothing was changed." }
    }
    else {
        $found = Get-Service -Name ([Management.Automation.WildcardPattern]::Escape($Target.Name)) -ErrorAction SilentlyContinue
        if (-not $found) { $found = Get-Service -DisplayName ([Management.Automation.WildcardPattern]::Escape($Target.Name)) -ErrorAction SilentlyContinue }
        if (-not $found) { throw "This server has no Windows service named $($Target.Name). Run Get-Service to see the names." }
        $Target.Name = $found.Name
        if ($found.Status -ne 'Running') { throw "$($Target.Name) is not running. Start it, check that it works, and run this command again." }
        $Target.Before = Get-Health $Target
    }
    if ($Target.Undo) { return }
    if (-not $Target.Pool -and @(Get-TargetProcess $Target | Where-Object CommandLine -match '[\\/]pm2[\\/]lib[\\/]Daemon\.js')) { throw "$($Target.Name) runs PM2, which can run many apps. Choose 'PM2' in EveryUp and enter the name that 'pm2 list' shows for this app. Nothing was changed." }
    $app = Find-App $Target
    if ($app) { return $app }
    if ($Target.Other) { throw "$($Target.Name) runs $($languageNames[$Target.Other]), not $($languageNames[$Target.Language]). Choose $($languageNames[$Target.Other]) in EveryUp. Nothing was changed." }
    throw "$($Target.Name) does not run a $($languageNames[$Target.Language]) app. Check the name and the language in EveryUp. Nothing was changed."
}

# Applies the variables, restarts the app once and checks it. Anything else puts everything back.
function Set-AppEnvironment($Target, [string[]] $Lines) {
    $previous = @(Get-StoredEnvironment $Target)
    $since = Get-Date
    $done = $false
    Write-Host "Restarting $($Target.Name)..."
    try {
        if (-not $Target.Pool -and -not $Target.Undo) { Protect-ServiceKey $Target.Name }
        Set-StoredEnvironment $Target $Lines
        if (-not (Test-AppStart $Target $Target.Before)) { throw "$($Target.Name) did not stay running with this change.`n$((Get-AppError $since) -join "`n")" }
        if (-not $Target.Undo) { Test-Received $Target $Lines }
        elseif (-not $Target.Pool) { Unprotect-ServiceKey $Target.Name }
        $done = $true
    }
    # Runs on Ctrl+C too: a half-made change never stays.
    finally {
        if (-not $done) {
            Set-StoredEnvironment $Target $previous
            if (-not $Target.Pool -and -not ($previous -like 'EVERYUP_APP_ID=*')) { Unprotect-ServiceKey $Target.Name }
            $Target.Run = $null
            $running = Test-AppStart $Target $Target.Before
            if ($Target.Agent) { Remove-Item -Recurse -Force -LiteralPath $Target.Agent -ErrorAction SilentlyContinue }
            Write-Host "The change was undone$(if ($running) { " and $($Target.Name) is running as before." } else { ", but $($Target.Name) is not running as before. Check its own log." })"
        }
    }
    # Folders of earlier runs. The app no longer has them open.
    if ($Target.Agent) { Get-ChildItem -LiteralPath (Split-Path $Target.Agent) -Directory | Where-Object FullName -ne $Target.Agent | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }
}

function Get-ExporterOff { foreach ($signal in 'traces', 'logs', 'metrics') { if ($signal -notin ($Signals -split ',')) { "OTEL_$($signal.ToUpper())_EXPORTER=none" } } }

# The services and pools that an earlier command connected to this app.
function Get-ConnectedTarget {
    foreach ($key in Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Services' -ErrorAction SilentlyContinue) {
        $target = @{ Name = $key.PSChildName; Pool = $false }
        $lines = @(Get-StoredEnvironment $target)
        if ($lines -contains "EVERYUP_APP_ID=$App") { $target.Language = Get-Value $lines 'EVERYUP_LANGUAGE'; $target }
    }
    if (-not (Test-Path "$env:windir\System32\inetsrv\Microsoft.Web.Administration.dll")) { return }
    foreach ($pool in (Get-IisManager).ApplicationPools) {
        $target = @{ Name = $pool.Name; Pool = $true }
        $lines = @(Get-StoredEnvironment $target)
        if ($lines -contains "EVERYUP_APP_ID=$App") { $target.Language = Get-Value $lines 'EVERYUP_LANGUAGE'; $target }
    }
}

function Connect-App {
    if (-not (Test-Administrator)) { throw 'Right-click Windows PowerShell, choose "Run as administrator", and paste the command again. Nothing was changed.' }
    [void] (Get-Architecture)
    Add-ProcessReader
    $target = @{ Name = if ($PoolName) { $PoolName } else { $ServiceName }; Pool = [bool] $PoolName; Language = $Language; Undo = [bool] $Remove }
    # Tells the new worker of a pool from the old one.
    if ($PoolName) { $target.Run = [guid]::NewGuid().ToString('N') }

    if ($Remove) {
        [void] (Resolve-Target $target)
        $stored = @(Get-StoredEnvironment $target)
        if (-not ($stored -like 'EVERYUP_APP_ID=*')) { throw "$($target.Name) is not connected to EveryUp." }
        $target.Language = Get-Value $stored 'EVERYUP_LANGUAGE'
        $target.Run = $null
        Set-AppEnvironment $target @(Remove-OwnVariable $stored)
        Write-Host "Done. $($target.Name) no longer sends data to EveryUp."
        return
    }

    if (-not ($Signals -split ',' | Where-Object { $_ -in 'traces', 'logs', 'metrics' })) { throw 'Copy the whole command from EveryUp and paste it again.' }
    if ($Url -notmatch '^https?://[][A-Za-z0-9._~:/%-]+$') { throw "The EveryUp address must start with http:// or https:// and have no special characters: $Url" }
    if ($ApiKey -notmatch '^[A-Za-z0-9._-]*$') { throw 'Copy the whole command from EveryUp and paste it again.' }
    if ($ApiKey) { Clear-KeyFromHistory }
    if (-not $target.Name) {
        $connected = @(Get-ConnectedTarget)
        if (-not $connected) { throw 'No service or application pool on this server was connected to this app with an EveryUp command. Run this on the server where the app runs. If you set the environment variables yourself, choose the terminal in EveryUp.' }
        foreach ($target in $connected) {
            if ($target.Pool) { $target.Run = [guid]::NewGuid().ToString('N') }
            [void] (Resolve-Target $target)
            $lines = @(Get-StoredEnvironment $target) -notmatch '^(OTEL_[A-Z]+_EXPORTER|EVERYUP_RUN)='
            Set-AppEnvironment $target (@($lines) + @(if ($target.Run) { "EVERYUP_RUN=$($target.Run)" }) + @(Get-ExporterOff))
            Write-Host "Done. $($target.Name) now sends the data you chose to $Url."
        }
        return
    }

    if (-not $ApiKey -or -not $App -or -not $AppName -or -not $languageNames[$Language]) { throw 'The API key or another value is missing. Copy the whole command from EveryUp and paste it again.' }
    $process = Resolve-Target $target
    Test-NotInstrumented $target $process
    $main = @(Get-TargetProcess $target)[0]
    # NSSM does not have the variables of its list itself: it only gives them to the app.
    $current = @(Get-StoredEnvironment $target) + @(Get-ProcessEnvironment $main.ProcessId)
    New-Item -ItemType Directory -Force -Path $agentsDir | Out-Null
    $agent = @(switch ($Language) {
        'node' { Install-NodeAgent $target $process $current }
        'python' { Install-PythonAgent $target $process $current }
        'java' { Install-JavaAgent $target $process $current }
        'dotnet' { Install-DotnetAgent $target $process $current }
        'go' { Test-GoAgent $process }
    })
    $own = @(
        "EVERYUP_APP_ID=$App"
        "EVERYUP_LANGUAGE=$Language"
        if ($target.Run) { "EVERYUP_RUN=$($target.Run)" }
        "OTEL_SERVICE_NAME=$AppName"
        'OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf'
        "OTEL_EXPORTER_OTLP_ENDPOINT=$Url/api/v1/otlp"
        "OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20$ApiKey"
    ) + $agent + @(Get-ExporterOff)
    $replaced = $own | ForEach-Object { ($_ -split '=', 2)[0] }
    $kept = @(Remove-OwnVariable @(Get-StoredEnvironment $target) | Where-Object { ($_ -split '=', 2)[0] -notin $replaced })
    Set-AppEnvironment $target ($kept + $own)
    Write-Host ''
    Write-Host "Done. $($target.Name) now sends its data to $Url and keeps doing so after a restart."
    if ($target.Sites.Count -gt 1) { Write-Host "Every site of this pool sends its data to the same app: $(($target.Sites | ForEach-Object Name) -join ', ')" }
}

# No exit: the command runs inside the console it was pasted into.
try { if ($ServiceName -or $PoolName -or $Signals) { Connect-App } else { Install-Collector } } catch { Write-Host "Error: $($_.Exception.Message)" -ForegroundColor Red }
