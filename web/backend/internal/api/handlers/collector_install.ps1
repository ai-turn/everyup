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
# With -Database '<db-id>' and -Kind it adds a database to the Collector that is already here: the SQL Server, MySQL,
# MariaDB or PostgreSQL on this server, or with -Address '<host>[:<port>]' one that this server reaches. It never changes
# the database's settings or restarts it. With -Database and -Remove it undoes that.
#
# It runs as a script block, so no execution policy applies. Running the command again gives the same result.
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidUsingWriteHost', '', Justification = 'Pasted into a console')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', '', Justification = 'The functions below read them')]
param([string] $Url, [string] $ApiKey, [string] $App, [string[]] $LogFile, [string[]] $EventLog, [string] $Encoding = 'utf-8',
    [string] $ServiceName, [string] $PoolName, [string] $Language, [string] $AppName, [string] $Signals, [switch] $Remove,
    [string] $Database, [string] $Kind, [string] $Address)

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
$fileName = if ($App) { "everyup-logs-$App.yaml" } elseif ($Database) { "everyup-db-$Database.yaml" } else { 'everyup.yaml' }

function Test-Administrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    ([Security.Principal.WindowsPrincipal] $identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# PSReadLine 2 keeps lines with the word ApiKey out of its history file. The versions before it save every line.
function Clear-FromHistory([string] $Secret) {
    if (-not (Get-Command Get-PSReadLineOption -ErrorAction SilentlyContinue)) { return }
    $path = (Get-PSReadLineOption).HistorySavePath
    if (-not $path -or -not (Test-Path -LiteralPath $path)) { return }
    $lines = [IO.File]::ReadAllLines($path)
    $kept = @($lines | Where-Object { -not $_.Contains($Secret) })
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
function Initialize-StateDirectory([string] $directory = (Join-Path $installDir 'everyup-state')) {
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

# While a SQL Server is read, the Collector runs with GOGC=50. Every minute it reads the execution plans of the queries,
# and with Go's default the room they need for a moment stays taken: about 15 MB. A GOGC of the server's own stays.
# ponytail: exactly GOGC=50 counts as ours and goes with the last SQL Server.
function Set-CollectorMemory {
    $target = @{ Name = $service }
    $before = @(Get-StoredEnvironment $target)
    $lines = @($before -ne 'GOGC=50')
    if (-not ($lines -match '^GOGC=') -and (Get-ChildItem -Path (Join-Path $installDir 'everyup-db-*.yaml') | Select-String '^  sql_server/' -Quiet)) { $lines += 'GOGC=50' }
    if ("$lines" -ne "$before") { Set-StoredEnvironment $target $lines }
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
    Set-CollectorMemory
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

# Runs the service with every file of EveryUp that is there now, next to the server's own options.
function Start-NewConfig([string[]] $Others) {
    $package = Get-CollectorPackage | Where-Object Name -eq $service
    $exe = (Split-CommandLine (Get-CollectorService).PathName).Exe
    $files = Get-ChildItem -Path (Join-Path $installDir 'everyup*.yaml') | Sort-Object Name | ForEach-Object { "--config=`"$($_.FullName)`"" }
    # The list of extensions is the one thing the Collector replaces instead of merging.
    if ($App -and $Others -and $Others -notcontains $mergeLists) { $Others += $mergeLists }
    $options = (@($Others) + @($files)) -join ' '
    $problem = Get-ConfigError $exe $options
    if ($problem) { throw "The Collector$(if ($package) { " ($($package.Version))" }) rejected the configuration, so it was not applied. EveryUp uses version $version.`n$problem" }

    Set-CollectorMemory
    Edit-CollectorService "`"$exe`" $options" 'Automatic'
    $since = Get-Date
    if (-not (Test-CollectorStart)) { throw "The Collector did not stay running, so the change was not applied.`n$(Get-StartError $since)" }
}

function Install-Collector {
    if ($Url -notmatch '^https?://[][A-Za-z0-9._~:/%-]+$') { throw "The EveryUp address must start with http:// or https:// and have no special characters: $Url" }
    if ($ApiKey -notmatch '^[A-Za-z0-9._-]+$') { throw 'The API key is missing. Copy the whole command from EveryUp and paste it again.' }
    Clear-FromHistory $ApiKey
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

        Start-NewConfig $others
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
    if ($ApiKey) { Clear-FromHistory $ApiKey }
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

# ---- Databases ----
#
# One file per database, everyup-db-<id>.yaml, for the Collector that is already here, as in collector_install.sh. What
# is asked of a database is the same text in both scripts (TestDatabasesAreAskedTheSameOnWindows); why is written there.

$databases = @{
    mysql      = @{ Label = 'MySQL'; Port = 3306; Receiver = 'mysql'; Metrics = 'mysql'; First = 'mysql.uptime'; Second = 'db.query_stats' }
    mariadb    = @{ Label = 'MariaDB'; Port = 3306; Receiver = 'mysql'; Metrics = 'mysql'; First = 'mysql.uptime'; Second = 'db.query_stats' }
    postgresql = @{ Label = 'PostgreSQL'; Port = 5432; Receiver = 'postgresql'; Metrics = 'postgresql'; First = 'postgresql.backends'; Second = 'db.query_stats' }
    sqlserver  = @{ Label = 'SQL Server'; Port = 1433; Receiver = 'sql_server'; Metrics = 'sqlserver'; First = 'sqlserver.user.connection.count'; Second = 'db.uptime' }
    redis      = @{ Label = 'Redis'; Port = 6379; Receiver = 'redis'; Metrics = 'redis'; First = 'redis.uptime'; Second = 'redis.uptime' }
    oracle     = @{ Label = 'Oracle'; Port = 1521; Receiver = 'oracledb'; Metrics = 'oracledb'; First = 'oracledb.sessions.usage'; Second = 'db.uptime' }
    mongodb    = @{ Label = 'MongoDB'; Port = 27017; Receiver = 'mongodb'; Metrics = 'mongodb'; First = 'mongodb.uptime'; Second = 'mongodb.uptime' }
    elasticsearch = @{ Label = 'Elasticsearch'; Port = 9200; Receiver = 'elasticsearch'; Metrics = 'elasticsearch'; First = 'elasticsearch.node.http.connections'; Second = 'elasticsearch.node.http.connections' }
}
$notEncrypted = 'The database does not offer encryption, so the connection is not encrypted.'

# The addresses of the database: what the Collector connects to, and where it listens.
function Resolve-DatabaseAddress($Db, [string] $Text) {
    if ($Text -notmatch '^[A-Za-z0-9._:\[\]-]*$') { throw "The database address must be a host, or a host and a port: $Text" }
    $Db.Port = [string] $databases[$Db.Kind].Port
    if ($Text -match '^\[(.+)\](?::(.*))?$' -or $Text -match '^([^:]*):([^:]*)$') { $Db.HostName = $Matches[1]; if ($null -ne $Matches[2]) { $Db.Port = $Matches[2] } }
    else { $Db.HostName = $Text }
    if ($Db.Port -notmatch '^\d{1,5}$') { throw "The port of the database address is not a number: $Text" }
    $Db.Local = $Db.HostName -match '^(|localhost|127\..*|::1)$'
    if ($Db.Local) { $Db.HostName = '127.0.0.1' }
    $Db.Endpoint = $(if ($Db.HostName.Contains(':')) { "[$($Db.HostName)]:$($Db.Port)" } else { "$($Db.HostName):$($Db.Port)" })
    # A connection to Azure SQL Database sees one database only.
    $Db.Azure = $Db.Kind -eq 'sqlserver' -and $Db.HostName -match '\.database\.(windows\.net|.*azure\..*|.*cloudapi\..*)$'
}

# Whether EveryUp takes this database's data with this server's key. Otherwise the Collector would send for nothing.
function Test-DatabaseId {
    try {
        $null = Invoke-WebRequest -UseBasicParsing -Uri "$Url/api/v1/otlp/databases/$Database/v1/metrics" -Method Post -ContentType 'application/x-protobuf' -Headers @{ Authorization = "Bearer $ApiKey" } -TimeoutSec 20
        return
    }
    catch { $failure = $_ }
    switch ([int] $failure.Exception.Response.StatusCode) {
        0 { throw "Could not reach ${Url}: $($failure.Exception.Message)" }
        401 { throw "EveryUp does not accept this server's API key any more. Run the server's install command again, then this one." }
        403 { throw "This database was added to another server in EveryUp, or deleted. Copy the command from this server's DB tab." }
        default { throw "$Url does not take databases (HTTP $_). Check the address and the version of EveryUp." }
    }
}

# Opens a connection without logging in, and returns whether something answers, and what it says to $Text.
function Read-Greeting($Db, [string] $Text) {
    $client = New-Object Net.Sockets.TcpClient
    try {
        if (-not $client.ConnectAsync($Db.HostName, [int] $Db.Port).Wait(5000)) { return }
        $stream = $client.GetStream()
        $stream.ReadTimeout = 2000
        if ($Text) { $bytes = [Text.Encoding]::ASCII.GetBytes($Text); $stream.Write($bytes, 0, $bytes.Length) }
        $buffer = New-Object byte[] 512
        $count = try { $stream.Read($buffer, 0, 512) } catch { 0 }
        [pscustomobject] @{ Text = [Text.Encoding]::ASCII.GetString($buffer, 0, $count) }
    }
    catch { Write-Verbose $_.Exception.Message }
    finally { $client.Dispose() }
}

# Whether the database starts an encrypted connection, for those that answer nothing understandable when they do not.
function Test-Encryption($Db) {
    $client = New-Object Net.Sockets.TcpClient
    try {
        if (-not $client.ConnectAsync($Db.HostName, [int] $Db.Port).Wait(5000)) { return $false }
        $client.ReceiveTimeout = 5000
        $stream = New-Object Net.Security.SslStream $client.GetStream(), $false, ([Net.Security.RemoteCertificateValidationCallback] { $true })
        $stream.AuthenticateAsClient($Db.HostName, $null, 'Tls12', $false)
        $true
    }
    catch { Write-Verbose $_.Exception.Message; $false }
    finally { $client.Dispose() }
}

# MySQL and MariaDB greet first, with their version.
function Test-DatabasePort($Db) {
    $mysql = $Db.Kind -in 'mysql', 'mariadb'
    $greeting = Read-Greeting $Db
    if ($mysql -and $greeting.Text -match '(?:5\.5\.5-)?(\d+\.\d+\.\d+)[0-9A-Za-z.+~-]*') {
        $Db.Version = $Matches[1]
        $Db.Kind = $(if ($Matches[0] -match 'MariaDB') { 'mariadb' } else { 'mysql' })
    }
    [bool] $greeting
}

function Test-VersionFrom($Db, [string] $From) { -not $Db.Version -or [version] $Db.Version -ge [version] $From }

# ---- What is asked of a database

$mysqlValues = 'connections_max:db.connections.max size:db.size:By deadlocks:db.deadlocks disk_read:db.disk.read:By replicas:db.replicas query_stats:db.query_stats memory_limit:db.memory.limit:By'
$postgresqlValues = 'uptime:db.uptime:s active:db.connections.active longest:db.transaction.longest:s blocked:db.blocked replicas:db.replicas query_stats:db.query_stats'
$sqlserverValues = 'connections_max:db.connections.max uptime:db.uptime:s size:db.size:By disk_read:db.disk.read:By'
$oracleValues = 'uptime:db.uptime:s blocked:db.blocked longest:db.transaction.longest:s'
$oracleSql = @'
SELECT ROUND((SYSDATE - startup_time) * 86400) AS "uptime",
 (SELECT COUNT(*) FROM v$session WHERE blocking_session IS NOT NULL AND event LIKE 'enq%') AS "blocked",
 (SELECT COALESCE(ROUND((SYSDATE - MIN(start_date)) * 86400), 0) FROM v$transaction) AS "longest" FROM v$instance
'@
$oracleBlocksSql = @'
SELECT w.sid || ',' || w.serial# AS "waiting_session", COALESCE(w.username, ' ') AS "waiting_user", COALESCE(w.machine, ' ') AS "waiting_client",
 COALESCE(w.module, w.program, ' ') AS "waiting_app", SYS_CONTEXT('USERENV', 'CON_NAME') AS "waiting_database",
 COALESCE((SELECT MAX(REGEXP_REPLACE(q.sql_text, '/\*([^*]|\*+[^*/])*(\*+/|$)|--.*|[nN]?[qQ]''.*|''([^'']|'''')*(''|$)|(^|[^A-Za-z0-9_$#.:"''])[0-9][0-9A-Za-z_.]*', '\5?', 1, 0, 'n')) FROM v$sql q WHERE q.sql_id = w.sql_id), ' ') AS "waiting_query", TO_CHAR(w.seconds_in_wait) AS "waited_seconds",
 COALESCE(b.sid || ',' || NULLIF(TO_CHAR(b.serial#), ''), TO_CHAR(w.blocking_session)) AS "blocking_session", COALESCE(b.username, ' ') AS "blocking_user",
 COALESCE(b.machine, ' ') AS "blocking_client", COALESCE(b.module, b.program, ' ') AS "blocking_app", SYS_CONTEXT('USERENV', 'CON_NAME') AS "blocking_database",
 COALESCE((SELECT MAX(REGEXP_REPLACE(q.sql_text, '/\*([^*]|\*+[^*/])*(\*+/|$)|--.*|[nN]?[qQ]''.*|''([^'']|'''')*(''|$)|(^|[^A-Za-z0-9_$#.:"''])[0-9][0-9A-Za-z_.]*', '\5?', 1, 0, 'n')) FROM v$sql q WHERE q.sql_id = COALESCE(b.sql_id, b.prev_sql_id)), ' ') AS "blocking_query", CASE b.status WHEN 'INACTIVE' THEN '1' ELSE '0' END AS "blocking_idle",
 TO_CHAR(COALESCE(ROUND((SYSDATE - t.start_date) * 86400), 0)) AS "blocking_seconds",
 COALESCE((SELECT MAX(o.object_name) FROM dba_objects o WHERE o.object_id = w.row_wait_obj#), ' ') AS "object",
 DECODE(MOD(w.p1, 65536), 2, 'ROW SHARE', 3, 'ROW EXCLUSIVE', 4, 'SHARE', 5, 'SHARE ROW EXCLUSIVE', 6, 'EXCLUSIVE', ' ') AS "lock_mode"
FROM v$session w LEFT JOIN v$session b ON b.sid = w.blocking_session LEFT JOIN v$transaction t ON t.ses_addr = b.saddr
WHERE w.blocking_session IS NOT NULL AND w.event LIKE 'enq%' FETCH FIRST 200 ROWS ONLY
'@
$blockColumns = 'waiting_session waiting_user waiting_client waiting_app waiting_database waiting_query waited_seconds blocking_session blocking_user blocking_client blocking_app blocking_database blocking_query blocking_idle blocking_seconds object lock_mode'

function Get-MysqlSql($Db) {
    $tables = 'information_schema.INNODB_TABLESPACES'; $status = 'performance_schema.global_status'
    $deadlocks = "SELECT count FROM information_schema.INNODB_METRICS WHERE name = 'lock_deadlocks'"
    $replicas = "SELECT COUNT(*) FROM performance_schema.threads WHERE processlist_command LIKE 'Binlog Dump%'"
    if ($Db.Kind -eq 'mariadb') {
        $tables = 'information_schema.INNODB_SYS_TABLESPACES'; $status = 'information_schema.GLOBAL_STATUS'
        $deadlocks = "SELECT variable_value FROM information_schema.GLOBAL_STATUS WHERE variable_name = 'Innodb_deadlocks'"
        $replicas = "SELECT COUNT(*) FROM information_schema.PROCESSLIST WHERE command LIKE 'Binlog Dump%'"
    }
    elseif (-not (Test-VersionFrom $Db '8.0')) { $tables = 'information_schema.INNODB_SYS_TABLESPACES' }
    @"
SELECT SUBSTRING_INDEX(VERSION(), '-', 1) AS version, CAST(@@max_connections AS SIGNED) AS connections_max,
 CAST(COALESCE((SELECT SUM(file_size) FROM $tables WHERE name LIKE '%/%'), -1) AS SIGNED) AS size,
 CAST(COALESCE(($deadlocks), -1) AS SIGNED) AS deadlocks,
 CAST(COALESCE((SELECT variable_value FROM $status WHERE variable_name = 'Innodb_data_read'), -1) AS SIGNED) AS disk_read,
 CAST(COALESCE(($replicas), -1) AS SIGNED) AS replicas, CAST(@@performance_schema AS SIGNED) AS query_stats,
 CAST(@@innodb_buffer_pool_size AS SIGNED) AS memory_limit
"@
}

$replicationSql = @'
SELECT CAST(MIN(running) AS SIGNED) AS running FROM (
 SELECT service_state = 'ON' AS running FROM performance_schema.replication_connection_status WHERE channel_name NOT LIKE 'group_replication%'
 UNION ALL SELECT service_state = 'ON' FROM performance_schema.replication_applier_status WHERE channel_name NOT LIKE 'group_replication%'
) parts HAVING running IS NOT NULL
'@

function Get-PostgresqlSql($Db) {
    $stats = [int] $Db.Stats
    @"
SELECT extract(epoch FROM now() - pg_postmaster_start_time())::bigint AS uptime,
 count(*) FILTER (WHERE state = 'active' AND backend_type = 'client backend') AS active,
 coalesce(max(extract(epoch FROM now() - xact_start)) FILTER (WHERE backend_type = 'client backend'), 0)::bigint AS longest,
 count(*) FILTER (WHERE wait_event_type = 'Lock') AS blocked,
 (SELECT count(*) FROM pg_stat_replication) AS replicas, $stats AS query_stats
FROM pg_stat_activity WHERE pid <> pg_backend_pid()
"@
}

$sqlserverSql = @'
SELECT CAST(CASE WHEN SERVERPROPERTY('EngineEdition') = 5 THEN -1
  ELSE COALESCE((SELECT NULLIF(CAST(value_in_use AS int), 0) FROM sys.configurations WHERE name = 'user connections'), @@MAX_CONNECTIONS) END AS bigint) AS connections_max,
 (SELECT DATEDIFF(SECOND, sqlserver_start_time, GETDATE()) FROM sys.dm_os_sys_info) AS uptime, size, disk_read
FROM (SELECT COALESCE(SUM(CASE WHEN COALESCE(DB_NAME(database_id), '') NOT IN ('master', 'tempdb', 'model', 'msdb') THEN size_on_disk_bytes END), 0) AS size,
 COALESCE(SUM(num_of_bytes_read), 0) AS disk_read FROM sys.dm_io_virtual_file_stats(NULL, NULL)) files
'@

$mysqlBlocksSql = @'
SELECT STRAIGHT_JOIN CAST(r.trx_mysql_thread_id AS CHAR) AS waiting_session, COALESCE(rt.processlist_user, '') AS waiting_user,
 COALESCE(rt.processlist_host, '') AS waiting_client, '' AS waiting_app, COALESCE(rt.processlist_db, '') AS waiting_database,
 COALESCE(rs.digest_text, '') AS waiting_query, CAST(COALESCE(TIMESTAMPDIFF(SECOND, r.trx_wait_started, NOW()), 0) AS CHAR) AS waited_seconds,
 CAST(b.trx_mysql_thread_id AS CHAR) AS blocking_session, COALESCE(bt.processlist_user, '') AS blocking_user,
 COALESCE(bt.processlist_host, '') AS blocking_client, '' AS blocking_app, COALESCE(bt.processlist_db, '') AS blocking_database,
 COALESCE(bs.digest_text, '') AS blocking_query, IF(bt.processlist_command = 'Sleep', '1', '0') AS blocking_idle,
 CAST(TIMESTAMPDIFF(SECOND, b.trx_started, NOW()) AS CHAR) AS blocking_seconds, COALESCE(l.object_name, '') AS object, COALESCE(l.lock_mode, '') AS lock_mode
FROM performance_schema.data_lock_waits w
 JOIN information_schema.INNODB_TRX r ON r.trx_id = w.requesting_engine_transaction_id
 JOIN information_schema.INNODB_TRX b ON b.trx_id = w.blocking_engine_transaction_id
 LEFT JOIN performance_schema.data_locks l ON l.engine_lock_id = w.requesting_engine_lock_id
 LEFT JOIN performance_schema.threads rt ON rt.processlist_id = r.trx_mysql_thread_id
 LEFT JOIN performance_schema.threads bt ON bt.processlist_id = b.trx_mysql_thread_id
 LEFT JOIN performance_schema.events_statements_current rs ON rs.thread_id = rt.thread_id AND COALESCE(rs.nesting_event_type, '') <> 'STATEMENT'
 LEFT JOIN performance_schema.events_statements_current bs ON bs.thread_id = bt.thread_id AND COALESCE(bs.nesting_event_type, '') <> 'STATEMENT'
LIMIT 200
'@

function Get-OldMysqlBlocksSql($Db) {
    $waiting = $blocking = 'NULL'
    if ($Db.Kind -eq 'mariadb') {
        $values = @'
(?s)/[*].*?[*]/|(--|#)[^\n]*|''([^''\\\\]|''''|\\\\.)*''?|"([^"\\\\]|\\\\.)*"?|(?<![\\w`])[0-9][\\w.]*
'@
        $waiting = "REGEXP_REPLACE(r.trx_query, '$values', '?')"; $blocking = "REGEXP_REPLACE(b.trx_query, '$values', '?')"
    }
    function client([string] $Side) { "IF(LOCATE(':', $Side.host) > 0, LEFT($Side.host, CHAR_LENGTH($Side.host) - 1 - CHAR_LENGTH(SUBSTRING_INDEX($Side.host, ':', -1))), COALESCE($Side.host, ''))" }
    @"
SELECT CAST(r.trx_mysql_thread_id AS CHAR) AS waiting_session, COALESCE(rp.user, '') AS waiting_user,
 $(client rp) AS waiting_client, '' AS waiting_app, COALESCE(rp.db, '') AS waiting_database,
 COALESCE(rs.digest_text, $waiting, '') AS waiting_query, CAST(COALESCE(TIMESTAMPDIFF(SECOND, r.trx_wait_started, NOW()), 0) AS CHAR) AS waited_seconds,
 CAST(b.trx_mysql_thread_id AS CHAR) AS blocking_session, COALESCE(bp.user, '') AS blocking_user,
 $(client bp) AS blocking_client, '' AS blocking_app, COALESCE(bp.db, '') AS blocking_database,
 COALESCE(bs.digest_text, $blocking, '') AS blocking_query, IF(bp.command = 'Sleep', '1', '0') AS blocking_idle,
 CAST(TIMESTAMPDIFF(SECOND, b.trx_started, NOW()) AS CHAR) AS blocking_seconds, COALESCE(l.lock_table, '') AS object, COALESCE(l.lock_mode, '') AS lock_mode
FROM information_schema.INNODB_LOCK_WAITS w
 JOIN information_schema.INNODB_TRX r ON r.trx_id = w.requesting_trx_id
 JOIN information_schema.INNODB_TRX b ON b.trx_id = w.blocking_trx_id
 LEFT JOIN information_schema.INNODB_LOCKS l ON l.lock_id = w.requested_lock_id
 LEFT JOIN information_schema.PROCESSLIST rp ON rp.id = r.trx_mysql_thread_id
 LEFT JOIN information_schema.PROCESSLIST bp ON bp.id = b.trx_mysql_thread_id
 LEFT JOIN performance_schema.threads rt ON rt.processlist_id = r.trx_mysql_thread_id
 LEFT JOIN performance_schema.threads bt ON bt.processlist_id = b.trx_mysql_thread_id
 LEFT JOIN performance_schema.events_statements_current rs ON rs.thread_id = rt.thread_id AND COALESCE(rs.nesting_event_type, '') <> 'STATEMENT'
 LEFT JOIN performance_schema.events_statements_current bs ON bs.thread_id = bt.thread_id AND COALESCE(bs.nesting_event_type, '') <> 'STATEMENT'
LIMIT 200
"@
}

function Get-PostgresqlBlocksSql {
    $values = @'
/\*([^*]|\*+[^*/])*\*+/|--[^\n]*|\m[eE]''(\\.|[^''\\])*''?|''([^'']|'''')*''?|\$\$([^$]|\$[^$])*\$\$|\$[A-Za-z_]\w*\$.*|(?<![\w$.])[0-9][\w.]*
'@
    function text([string] $Side) { "coalesce(regexp_replace($Side.query, '$values', '?', 'g'), '')" }
    @"
SELECT w.pid::text AS waiting_session, coalesce(w.usename, '') AS waiting_user, coalesce(host(w.client_addr), '') AS waiting_client,
 coalesce(w.application_name, '') AS waiting_app, coalesce(w.datname, '') AS waiting_database, $(text w) AS waiting_query,
 coalesce(extract(epoch FROM now() - coalesce((to_jsonb(l) ->> 'waitstart')::timestamptz, w.query_start)), 0)::bigint::text AS waited_seconds,
 w.blocker::text AS blocking_session, coalesce(b.usename, '') AS blocking_user, coalesce(host(b.client_addr), '') AS blocking_client,
 coalesce(b.application_name, '') AS blocking_app, coalesce(b.datname, '') AS blocking_database, $(text b) AS blocking_query,
 CASE WHEN b.state LIKE 'idle in transaction%' THEN '1' ELSE '0' END AS blocking_idle,
 coalesce(extract(epoch FROM now() - b.xact_start), 0)::bigint::text AS blocking_seconds, '' AS object, coalesce(l.mode, '') AS lock_mode
FROM (SELECT *, unnest(pg_blocking_pids(pid)) AS blocker FROM pg_stat_activity WHERE wait_event_type = 'Lock') w
 LEFT JOIN pg_stat_activity b ON b.pid = w.blocker
 LEFT JOIN LATERAL (SELECT * FROM pg_locks WHERE pg_locks.pid = w.pid AND NOT granted LIMIT 1) l ON true
LIMIT 200
"@
}

$sqlserverBlocksSql = @'
SET NOCOUNT ON; SET DEADLOCK_PRIORITY LOW; SET LOCK_TIMEOUT 5000;
DECLARE @everyup_waits TABLE (waiter int, blocker int, seconds bigint, mode nvarchar(60));
DECLARE @everyup_sessions TABLE (id int PRIMARY KEY, idle bit, quoted bit, seconds int, login nvarchar(128), app nvarchar(128), db nvarchar(128), client nvarchar(48), raw nvarchar(max), query nvarchar(max));
INSERT INTO @everyup_waits SELECT TOP (100) session_id, blocking_session_id, wait_time / 1000, REPLACE(wait_type, 'LCK_M_', '') FROM sys.dm_exec_requests
 WHERE blocking_session_id > 0 AND blocking_session_id <> session_id AND wait_type LIKE 'LCK%' ORDER BY wait_time DESC;
INSERT INTO @everyup_sessions (id, idle, quoted, seconds, login, app, db, client, raw)
SELECT s.session_id, CASE WHEN r.session_id IS NULL THEN 1 ELSE 0 END, s.quoted_identifier,
 (SELECT MAX(DATEDIFF(SECOND, a.transaction_begin_time, GETDATE())) FROM sys.dm_tran_session_transactions t JOIN sys.dm_tran_active_transactions a ON a.transaction_id = t.transaction_id WHERE t.session_id = s.session_id),
 s.login_name, s.program_name, DB_NAME(COALESCE(r.database_id, s.database_id)), NULLIF(c.client_net_address, '<local machine>'),
 LEFT(CASE WHEN r.session_id IS NULL THEN q.text ELSE SUBSTRING(q.text, r.statement_start_offset / 2 + 1, CASE WHEN r.statement_end_offset <= 0 THEN 8000 ELSE (r.statement_end_offset - r.statement_start_offset) / 2 + 1 END) END, 8000)
FROM sys.dm_exec_sessions s
 OUTER APPLY (SELECT TOP (1) * FROM sys.dm_exec_requests WHERE session_id = s.session_id ORDER BY blocking_session_id DESC) r
 OUTER APPLY (SELECT TOP (1) client_net_address, most_recent_sql_handle FROM sys.dm_exec_connections WHERE session_id = s.session_id ORDER BY CASE WHEN most_recent_sql_handle IS NULL THEN 1 ELSE 0 END, last_read DESC) c
 OUTER APPLY sys.dm_exec_sql_text(COALESCE(r.sql_handle, c.most_recent_sql_handle)) q
WHERE s.session_id IN (SELECT waiter FROM @everyup_waits UNION SELECT blocker FROM @everyup_waits);
DECLARE @raw nvarchar(max), @rest nvarchar(max), @out nvarchar(max), @quoted bit, @at int, @end int, @depth int, @this nchar(1), @next nchar(1), @before nchar(1), @close nchar(1), @until datetime = DATEADD(SECOND, 3, GETDATE());
WHILE GETDATE() < @until
BEGIN
 SET @raw = NULL;
 SELECT TOP (1) @raw = raw, @quoted = quoted FROM @everyup_sessions WHERE query IS NULL AND raw IS NOT NULL;
 IF @raw IS NULL BREAK;
 SELECT @rest = @raw, @out = N'', @before = N' ', @depth = 1, @end = 1;
 IF @rest LIKE N'(@%'
 BEGIN
  WHILE @depth > 0
  BEGIN
   SET @at = PATINDEX(N'%[()]%', SUBSTRING(@rest, @end + 1, 8000));
   IF @at = 0 BREAK;
   SET @end = @end + @at;
   SET @depth = @depth + CASE SUBSTRING(@rest, @end, 1) WHEN N'(' THEN 1 ELSE -1 END;
  END;
  IF @depth = 0 SET @rest = SUBSTRING(@rest, @end + 1, 8000);
 END;
 WHILE DATALENGTH(@rest) > 0
 BEGIN
  SET @at = PATINDEX(N'%[''"/0-9[-]%' COLLATE Latin1_General_BIN, @rest COLLATE Latin1_General_BIN);
  IF @at = 0 BEGIN SET @out = @out + @rest; BREAK; END;
  IF @at > 1 SET @before = SUBSTRING(@rest, @at - 1, 1);
  SELECT @out = @out + LEFT(@rest, @at - 1), @this = SUBSTRING(@rest, @at, 1), @next = SUBSTRING(@rest, @at + 1, 1), @end = @at;
  IF @this IN (N'''', N'"', N'[')
  BEGIN
   SET @close = CASE @this WHEN N'[' THEN N']' ELSE @this END;
   SET @end = CHARINDEX(@close, @rest, @at + 1);
   WHILE @end > 0 AND SUBSTRING(@rest, @end + 1, 1) = @close SET @end = CHARINDEX(@close, @rest, @end + 2);
   IF @end = 0 SELECT @out = @out + N'?', @end = 8000;
   ELSE SET @out = @out + CASE WHEN @this = N'[' OR @this = N'"' AND @quoted = 1 THEN SUBSTRING(@rest, @at, @end - @at + 1) ELSE N'?' END;
  END
  ELSE IF @this = N'/' AND @next = N'*'
  BEGIN
   SET @end = CHARINDEX(N'*/', @rest, @at + 2) + 1;
   IF @end = 1 OR CHARINDEX(N'/*', SUBSTRING(@rest, @at + 2, @end - @at - 2)) > 0 SET @end = 8000;
   SET @out = @out + N' ';
  END
  ELSE IF @this = N'-' AND @next = N'-'
  BEGIN
   SET @end = CHARINDEX(NCHAR(10), @rest, @at);
   IF @end = 0 SET @end = 8000;
   SET @out = @out + N' ';
  END
  ELSE IF @this LIKE N'[0-9]'
  BEGIN
   SET @end = PATINDEX(N'%[^0-9A-Za-z_.]%' COLLATE Latin1_General_BIN, SUBSTRING(@rest, @at, 8000) COLLATE Latin1_General_BIN) + @at - 2;
   IF @end < @at SET @end = 8000;
   SET @out = @out + CASE WHEN @before LIKE N'[0-9A-Za-z_@#]' COLLATE Latin1_General_BIN OR UNICODE(@before) > 127 THEN SUBSTRING(@rest, @at, @end - @at + 1) ELSE N'?' END;
  END
  ELSE SET @out = @out + @this;
  SELECT @before = SUBSTRING(@rest, @end, 1), @rest = SUBSTRING(@rest, @end + 1, 8000);
 END;
 UPDATE @everyup_sessions SET query = LEFT(@out, 4000) WHERE raw = @raw AND quoted = @quoted;
END;
SELECT CAST(w.waiter AS varchar(11)) AS waiting_session, COALESCE(a.login, '') AS waiting_user, COALESCE(a.client, '') AS waiting_client, COALESCE(a.app, '') AS waiting_app,
 COALESCE(a.db, '') AS waiting_database, COALESCE(a.query, '') AS waiting_query, CAST(w.seconds AS varchar(20)) AS waited_seconds,
 CAST(w.blocker AS varchar(11)) AS blocking_session, COALESCE(b.login, '') AS blocking_user, COALESCE(b.client, '') AS blocking_client, COALESCE(b.app, '') AS blocking_app,
 COALESCE(b.db, '') AS blocking_database, COALESCE(b.query, '') AS blocking_query, CAST(COALESCE(b.idle, 0) AS char(1)) AS blocking_idle,
 CAST(COALESCE(b.seconds, 0) AS varchar(11)) AS blocking_seconds, '' AS object, w.mode AS lock_mode
FROM @everyup_waits w LEFT JOIN @everyup_sessions a ON a.id = w.waiter LEFT JOIN @everyup_sessions b ON b.id = w.blocker
'@

# ---- The Collector's configuration

function Format-Sql([string] $Sql) { "      - sql: $(ConvertTo-YamlString ($Sql -replace '\r?\n', ' '))`n" }

# One question with the values it measures: pairs of column and metric, with the unit.
function Format-SqlMetric([string] $Sql, [string] $Values, [string] $Attributes) {
    $text = (Format-Sql $Sql) + "        metrics:`n"
    foreach ($value in $Values -split ' ') {
        $column, $metric, $unit = $value -split ':'
        $text += "          - {metric_name: $metric, value_column: $column$(if ($unit) { ", unit: $unit" })$(if ($Attributes) { ", attribute_columns: [$Attributes]" })}`n"
        $Attributes = ''
    }
    $text
}

function Format-ReceiverMetric($Db, [string] $On, [string] $Off) {
    $prefix = $databases[$Db.Kind].Metrics
    "    metrics:`n" + (($On -split ' ' -ne '' | ForEach-Object { "      $prefix.${_}: {enabled: true}`n" }) -join '') + (($Off -split ' ' | ForEach-Object { "      $prefix.${_}: {enabled: false}`n" }) -join '')
}

function Get-DatabaseConfig($Db, [switch] $Trial) {
    $id = "everyup-db-$Database"
    $receiver = "$($databases[$Db.Kind].Receiver)/$id"
    # PostgreSQL's receiver does not check the certificate unless it is told to.
    $tls = switch ($Db.Tls) {
        'verify' { @{ Receiver = '{insecure: false, insecure_skip_verify: false}'; Mysql = '&tls=true'; Postgresql = 'verify-full'; Sqlserver = 'encrypt=true&trustservercertificate=false'; Oracle = '&SSL=true&SSL+VERIFY=true' } }
        'unchecked' { @{ Receiver = '{insecure: false, insecure_skip_verify: true}'; Mysql = '&tls=skip-verify'; Postgresql = 'require'; Sqlserver = 'encrypt=true&trustservercertificate=true'; Oracle = '&SSL=true&SSL+VERIFY=false' } }
        default { @{ Receiver = '{insecure: true}'; Mysql = ''; Postgresql = 'disable'; Sqlserver = 'encrypt=disable'; Oracle = '' } }
    }
    $settings = @(
        "   endpoint: $(ConvertTo-YamlString $Db.Endpoint)"
        "   username: $(ConvertTo-YamlString $Db.User)"
        "   password: $(ConvertTo-YamlString $Db.Password)"
    )
    $text = "# Written by the EveryUp install command. Running the command again replaces this file.`n# account: $($Db.Account)`n"
    if ($Db.Instance) { $text += "# instance: $($Db.Instance)`n" }
    if ($Db.Kind -in 'sqlserver', 'oracle', 'mongodb', 'elasticsearch') { $text += ($settings | ForEach-Object { "#$_`n" }) -join '' }
    if ($Db.Kind -eq 'oracle') {
        $source = ConvertTo-YamlString "oracle://$($Db.User):$($Db.Password)@$($Db.Endpoint)?CONNECTION+TIMEOUT=10$($tls.Oracle)"
        $text += "receivers:`n  ${receiver}:`n    datasource: $source`n    collection_interval: 30s`n"
    }
    elseif ($Db.Kind -in 'mongodb', 'elasticsearch') {
        # Only this MongoDB: the other members of a replica set are databases of their own. Without the two limits, the
        # Collector takes a minute to stop while MongoDB does not answer.
        $target = if ($Db.Kind -eq 'mongodb') { "    hosts: [{endpoint: $(ConvertTo-YamlString "$($Db.Endpoint)/?serverSelectionTimeoutMS=5000")}]`n    direct_connection: true`n    timeout: 10s`n" }
        else { "    endpoint: $(ConvertTo-YamlString "$(if ($Db.Tls -eq 'off') { 'http' } else { 'https' })://$($Db.Endpoint)")`n" }
        $text += "receivers:`n  ${receiver}:`n$target" + (($settings | Select-Object -Skip 1 | ForEach-Object { " $_`n" }) -join '') + "    tls: $($tls.Receiver)`n    collection_interval: 30s`n"
    }
    elseif ($Db.Kind -eq 'sqlserver') {
        # Only this form says how to encrypt. TCP is named because a receiver that cannot use a protocol stops the Collector.
        # Without a user, Windows tells SQL Server which account the Collector runs as.
        $address, $name = $Db.Endpoint -split '/', 2
        $login = if ($Db.User) { "$($Db.User):$($Db.Password)@" }
        $source = ConvertTo-YamlString "sqlserver://$login${address}?protocol=tcp&app+name=EveryUp&dial+timeout=10&$($tls.Sqlserver)$(if ($name) { "&database=$([Uri]::EscapeDataString($name))" })"
        $text += "receivers:`n  ${receiver}:`n    datasource: $source`n    collection_interval: 30s`n"
    }
    else { $text += "receivers:`n  ${receiver}:`n" + (($settings | ForEach-Object { " $_`n" }) -join '') + "    transport: tcp`n    tls: $($tls.Receiver)`n    collection_interval: 30s`n" }
    $questions = ''
    switch ($Db.Kind) {
        { $_ -in 'mysql', 'mariadb' } {
            $ownReplication = $Db.Kind -eq 'mysql' -and $Db.Version -and (Test-VersionFrom $Db '8.0.22')
            $text += Format-ReceiverMetric $Db "query.count query.execution.time innodb.transaction.active.duration.max innodb.row_lock.wait.count$(if (-not $ownReplication) { ' replica.time_behind_source replica.thread.running' })" 'buffer_pool.data_pages buffer_pool.page_flushes buffer_pool.pages double_writes handlers index.io.wait.count index.io.wait.time locks log_operations mysqlx_connections opened_resources operations page_operations prepared_statements row_locks row_operations sorts table.io.wait.count table.io.wait.time tmp_resources'
            $text += @"
    resource_attributes: {db.system.name: {enabled: true}}
    events: {db.server.top_query: {enabled: true}}
    top_query_collection: {collection_interval: 60s, top_query_count: 50}

"@
            $driver = 'mysql'
            $source = ConvertTo-YamlString "$($Db.User):$($Db.Password)@tcp($($Db.Endpoint))/?timeout=10s$($tls.Mysql)"
            $questions = Format-SqlMetric (Get-MysqlSql $Db) $mysqlValues 'version'
            if ($ownReplication) { $questions += (Format-SqlMetric $replicationSql 'running:db.replication.running') + (Format-SqlMetric 'SHOW REPLICA STATUS' 'Seconds_Behind_Source:db.replication.lag:s') }
            $blocks = if ($Db.Kind -eq 'mysql' -and (Test-VersionFrom $Db '8.0')) { $mysqlBlocksSql } else { Get-OldMysqlBlocksSql $Db }
        }
        'postgresql' {
            $text += Format-ReceiverMetric $Db "blks_hit blks_read deadlocks wal.delay$(if ($Db.Stats) { ' query.execution.time' })" 'bgwriter.buffers.allocated bgwriter.buffers.writes bgwriter.checkpoint.count bgwriter.duration bgwriter.maxwritten blocks_read commits database.count index.scans index.size operations replication.data_delay rollbacks rows table.count table.size table.vacuum.count wal.age wal.lag'
            # An EXPLAIN of each query would leave errors in the database's log, and its result is not stored.
            $text += @"
    resource_attributes: {db.system.version: {enabled: true}}
    exclude_databases: [rdsadmin, azure_maintenance, azure_sys, cloudsqladmin, alloydbadmin, alloydbmetadata]
    events: $(if ($Db.Stats) { '{db.server.top_query: {enabled: true}}' } else { '{}' })
    top_query_collection: {collection_interval: 60s, top_n_query: 50, max_explain_each_interval: 0}

"@
            $driver = 'postgres'
            $source = ConvertTo-YamlString "host='$($Db.HostName)' port=$($Db.Port) user='$($Db.User)' password='$($Db.Password)' dbname=postgres sslmode=$($tls.Postgresql) connect_timeout=10"
            $questions = Format-SqlMetric (Get-PostgresqlSql $Db) $postgresqlValues
            if ($Db.Stats) { $questions += Format-SqlMetric 'SELECT coalesce(sum(calls), 0)::bigint AS calls FROM pg_stat_statements(false)' 'calls:db.queries' }
            $blocks = Get-PostgresqlBlocksSql
        }
        'sqlserver' {
            $text += Format-ReceiverMetric $Db "batch.request.rate deadlock.rate memory.usage processes.blocked transaction.longest_running_time$(if (-not $Db.Azure) { ' availability_group.database_replica.secondary_lag' })" 'batch.sql_compilation.rate batch.sql_recompilation.rate lock.wait.rate lock.wait_time.avg page.checkpoint.flush.rate page.lazy_write.rate page.life_expectancy page.operation.rate page.split.rate transaction.rate transaction.write.rate transaction_log.flush.data.rate transaction_log.flush.rate transaction_log.flush.wait.rate transaction_log.growth.count transaction_log.shrink.count transaction_log.usage'
            $text += @"
    resource_attributes: {db.system.version: {enabled: true}}
    events: {db.server.top_query: {enabled: true}}
    top_query_collection: {collection_interval: 60s, top_query_count: 50}

"@
            $driver = 'sqlserver'
            $questions = Format-SqlMetric $sqlserverSql $sqlserverValues
            $blocks = $sqlserverBlocksSql
        }
        'redis' { $text += Format-ReceiverMetric $Db 'cmd.usec cmd.calls maxmemory' 'clients.max_input_buffer clients.max_output_buffer commands connections.received connections.rejected cpu.time db.avg_ttl db.expires latest_fork memory.fragmentation_ratio memory.lua memory.peak memory.rss net.input net.output rdb.changes_since_last_save replication.backlog_first_byte_offset replication.offset' }
        'oracle' {
            $text += Format-ReceiverMetric $Db 'sql_service.response.duration buffer_cache.utilization sga.usage' 'cpu_time dml_locks.limit dml_locks.usage enqueue_locks.limit enqueue_locks.usage enqueue_resources.limit enqueue_resources.usage exchange_deadlocks hard_parses logical_reads parse_calls processes.limit processes.usage tablespace_size.limit transactions.limit transactions.usage user_commits user_rollbacks'
            $text += @"
    events: {db.server.top_query: {enabled: true}}
    top_query_collection: {collection_interval: 60s, top_query_count: 50}

"@
            $driver = 'oracle'
            $questions = Format-SqlMetric $oracleSql $oracleValues
            $blocks = $oracleBlocksSql
        }
        'mongodb' {
            $text += Format-ReceiverMetric $Db 'operation.latency.count operation.latency.time wtcache.bytes.read lock.deadlock.count replica_set.lag uptime global_lock.queue.count' 'collection.count cursor.count cursor.timeout.count data.size database.count document.operation.count extent.count global_lock.time index.access.count index.count index.size network.io.receive network.io.transmit network.request.count object.count operation.count operation.time session.count'
            $text += @"
    resource_attributes: {db.system.version: {enabled: true}}
    events: {db.server.top_query: {enabled: true}}
    top_query_collection: {collection_interval: 60s, top_query_count: 50, max_explain_each_interval: 0}

"@
        }
        'elasticsearch' {
            $text += Format-ReceiverMetric $Db '' 'breaker.memory.estimated breaker.memory.limit breaker.tripped indexing_pressure.memory.limit indexing_pressure.memory.total.primary_rejections indexing_pressure.memory.total.replica_rejections memory.indexing_pressure node.cache.count node.cache.evictions node.cache.memory.usage node.cluster.connections node.cluster.io node.disk.io.write node.documents node.fs.disk.available node.fs.disk.free node.fs.disk.total node.ingest.documents node.ingest.documents.current node.ingest.operations.failed node.open_files node.pipeline.ingest.documents.current node.pipeline.ingest.documents.preprocessed node.pipeline.ingest.operations.failed node.script.cache_evictions node.script.compilation_limit_triggered node.script.compilations node.shards.data_set.size node.shards.reserved.size node.thread_pool.tasks.finished node.thread_pool.tasks.queued node.thread_pool.threads node.translog.operations node.translog.size node.translog.uncommitted.size os.cpu.load_avg.15m os.cpu.load_avg.1m os.cpu.load_avg.5m os.cpu.usage os.memory'
            $text += (('classes.loaded gc.collections.count gc.collections.elapsed memory.heap.committed memory.nonheap.committed memory.nonheap.used memory.pool.max memory.pool.used threads.count' -split ' ' | ForEach-Object { "      jvm.${_}: {enabled: false}`n" }) -join '') + "    skip_cluster_metrics: true`n    indices: []`n"
        }
    }
    $receivers = $receiver
    $filters = ''
    $sendsQueries = $Db.Kind -notin 'redis', 'elasticsearch'
    if ($questions) {
        $receivers += ", sql_query/$id"
        $text += @"
  sql_query/${id}:
    driver: $driver
    datasource: $source
    collection_interval: 30s
    timeout: 10s
    max_open_conn: 1
    queries:

"@ + $questions + (Format-Sql $blocks) + @"
        logs: [{body_column: waiting_session, attribute_columns: [$($blockColumns -replace ' ', ', ')]}]

"@
    }
    if ($sendsQueries) {
        $text += @"
processors:
  transform/${id}:
    error_mode: ignore
    log_statements:
      - delete_key(log.attributes, "mysql.query_plan")
      - delete_key(log.attributes, "postgresql.query_plan")
      - delete_key(log.attributes, "sqlserver.query_plan")
      - delete_key(log.attributes, "oracledb.query_plan")
      - delete_key(log.attributes, "mongodb.explain_plan.text")
      - delete_key(log.attributes, "mongodb.operation.comment")

"@
        # On Windows this receiver adds the performance counters of the SQL Server on this computer, whichever one it
        # was told to ask, and even when that one does not answer. Only what it asked for has the address.
        if ($Db.Kind -eq 'sqlserver') {
            $filters = "`n      processors: [filter/$id]"
            $text += @"
  filter/${id}:
    error_mode: ignore
    metric_conditions: ['resource.attributes["service.instance.id"] != nil and resource.attributes["server.address"] == nil']

"@
        }
    }
    if ($Trial) { $exporter = 'debug'; $text += "exporters:`n  debug: {verbosity: detailed, sampling_initial: 100000}`n" }
    else {
        $exporter = "otlp_http/$id"
        $text += @"
exporters:
  ${exporter}:
    endpoint: "$Url/api/v1/otlp/databases/$Database"
    headers:
      Authorization: "Bearer $ApiKey"

"@
    }
    $text += @"
service:
  pipelines:
    metrics/${id}:
      receivers: [$receivers]$filters
      exporters: [$exporter]

"@
    if ($sendsQueries) {
        $text += @"
    logs/${id}:
      receivers: [$receivers]
      processors: [transform/$id]
      exporters: [$exporter]

"@
    }
    if ($Trial) { $text += "  telemetry:`n    metrics:`n      level: none`n" }
    $text -replace "`r"
}

# ---- Connecting

$trialTask = 'EveryUp database trial'
function Get-TrialFolder { Join-Path $installDir 'everyup-trial' }

function Remove-Trial {
    if (Get-ScheduledTask -TaskName $trialTask -ErrorAction SilentlyContinue) {
        Stop-ScheduledTask -TaskName $trialTask -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName $trialTask -Confirm:$false -ErrorAction SilentlyContinue
    }
    $folder = Get-TrialFolder
    Get-CimInstance Win32_Process -Filter "Name='$service.exe'" | Where-Object { "$($_.CommandLine)".Contains($folder) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    for ($i = 0; $i -lt 10 -and (Test-Path -LiteralPath $folder); $i++) {
        Remove-Item -Recurse -Force -LiteralPath $folder -ErrorAction SilentlyContinue
        if (Test-Path -LiteralPath $folder) { Start-Sleep -Milliseconds 500 }
    }
}

# Starts a second Collector with this configuration as SYSTEM, which the service runs as, and returns its output so far
# each time it is called.
function Start-Trial([string] $Config) {
    Remove-Trial
    $folder = Get-TrialFolder
    Initialize-StateDirectory $folder | Out-Null
    Write-ProtectedFile "$folder\trial.yaml" $Config
    $exe = (Split-CommandLine (Get-CollectorService).PathName).Exe
    $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\cmd.exe" -Argument "/d /s /c `"`"$exe`" `"--config=$folder\trial.yaml`" > `"$folder\output.txt`" 2>&1`""
    $system = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
    $limits = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 1)
    $null = Register-ScheduledTask -TaskName $trialTask -Action $action -Principal $system -Settings $limits -Force
    Start-ScheduledTask -TaskName $trialTask
}

function Read-Trial {
    $path = "$(Get-TrialFolder)\output.txt"
    if (-not (Test-Path -LiteralPath $path)) { return '' }
    $stream = New-Object IO.FileStream $path, 'Open', 'Read', 'ReadWrite, Delete'
    try { (New-Object IO.StreamReader $stream).ReadToEnd() } finally { $stream.Dispose() }
}

# The errors in the database's words. EXPLAIN is what the account is not allowed on purpose.
function Get-TrialError($Db) {
    $found = foreach ($line in $Db.Output -split '\r?\n') {
        if ($line -notmatch "`t(error|warn|fatal)`t|^Error: |^[0-9/]+ .* error" -or $line -match 'explain|version could not be detected') { continue }
        $text = if ($line -match '"error": "((?:[^"\\]|\\.)*)"') { $Matches[1] } elseif ($line -match '^Error: (.*)') { $Matches[1] } elseif ($line -match 'finished with error: (.*)') { $Matches[1] } else { continue }
        $text = $text.Replace('\"', '"') -replace '^scraper: ' -replace '^getTopQuery failed getting log rows: ' -replace '; Error .*'
        $text.Substring(0, [Math]::Min(300, $text.Length))
    }
    @($found | Sort-Object -Unique)
}

function Get-TrialValue($Db, [string] $Name) { if ($Db.Output -match "Name: $([regex]::Escape($Name))\r?\n(?:.*\n){0,12}?Value: (\S+)") { $Matches[1] } }

# Runs the Collector for some seconds with exactly the settings that are about to be used. Nothing is sent.
function Test-Database($Db) {
    $first, $second = $databases[$Db.Kind].First, $databases[$Db.Kind].Second
    try {
        Start-Trial (Get-DatabaseConfig $Db -Trial)
        for ($waited = 0; $waited -lt 30; $waited++) {
            Start-Sleep 1
            $Db.Output = Read-Trial
            if ($Db.Output -match "Name: $([regex]::Escape($first))\r?\n" -and $Db.Output -match "Name: $([regex]::Escape($second))\r?\n") { break }
            if ($waited -ge 6 -and (Get-TrialError $Db)) { break }
        }
        # The other values of the same round.
        Start-Sleep 1
        $Db.Output = Read-Trial
    }
    finally { Remove-Trial }
    $Db.Output -match "Name: $([regex]::Escape($first))\r?\n"
}

# Why it did not work: password, encryption, permission or address.
function Set-Reason($Db) {
    $errors = @(Get-TrialError $Db)
    $who = if ($Db.User) { "the user $($Db.User) with " }
    $Db.Reason, $text = switch -Regex ($errors -join "`n") {
        'Access denied for user|password authentication failed|WRONGPASS|NOAUTH|invalid password|invalid username-password|no password is set|does not exist|Login failed|Cannot open database|ORA-01017|ORA-28000|AuthenticationFailed|requires authentication|status 401' {
            'password'; if ($Db.WindowsLogin) { "SQL Server does not let $($Db.WindowsLogin) log in, which the Collector runs as." } else { "The database did not accept ${who}this password." }; break
        }
        'no pg_hba\.conf entry|is not allowed to connect|is blocked because' { 'refused'; "The database does not let this server log in. Allow $($Db.User) from this server's address (PostgreSQL: pg_hba.conf)."; break }
        'ORA-12514|ORA-12505' { 'address'; "This Oracle has no service with the name $(($Db.Endpoint -split '/', 2)[1]). Run the command again with another name."; break }
        'x509|certificate' { 'certificate'; 'The certificate of the database could not be checked.'; break }
        'does not support TLS|SSL is not enabled|server does not support encryption|does not look like a TLS handshake|cannot read handshake packet|EOF|connection reset|forcibly closed' { 'plain'; 'The encrypted connection could not be set up.'; break }
        'no such host|server misbehaving' { 'address'; "There is no server with the name $($Db.HostName)."; break }
        'connection refused|actively refused|unable to open tcp connection|timeout|deadline exceeded|no route|unreachable|bad connection' { 'address'; "Nothing answers at $($Db.Endpoint). Check that the database is running, and the address, port and firewall."; break }
        'denied|NOPERM|privilege|permission|not authorized|ORA-00942|status 403' { 'permission'; 'The account lacks a permission.'; break }
        default { 'other'; 'The connection did not work.' }
    }
    $Db.Text = (@($text) + @($errors | Select-Object -First 3 | ForEach-Object { "  $_" })) -join "`n"
}

# With encryption and a checked certificate if the database has it, otherwise with less, and says so.
function Connect-WithEncryption($Db) {
    $Db.Tls = 'verify'
    $Db.Note = ''
    if ($Db.Local) { $Db.Tls = 'off' }
    # Redis without encryption does not answer the start of an encrypted connection at all, but this it does.
    elseif ($Db.Kind -eq 'redis' -and (Read-Greeting $Db "PING`r`n").Text -cmatch '^(\+PONG|-[A-Z]+ )') { $Db.Tls = 'off'; $Db.Note = $notEncrypted }
    if ($Db.Kind -in 'oracle', 'mongodb', 'elasticsearch') {
        # On this server, the certificate it made itself is fine.
        if (Test-Encryption $Db) { if ($Db.Local) { $Db.Tls = 'unchecked' } }
        elseif (-not $Db.Local) { $Db.Tls = 'off'; $Db.Note = $notEncrypted }
    }
    while (-not (Test-Database $Db)) {
        Set-Reason $Db
        switch ("$($Db.Reason) $($Db.Tls)") {
            'certificate verify' {
                $Db.Note = 'The connection is encrypted, but this server cannot check the certificate of the database. To have it checked, add the certificate authority of the database to the trusted root certificates of this server and run this command again.'
                $Db.Tls = 'unchecked'
            }
            # A SQL Server that encrypts every connection hangs up. On this server, the certificate it made itself is fine.
            { $_ -in 'certificate off', 'plain off' -and $Db.Kind -eq 'sqlserver' -and $Db.Local } { $Db.Tls = 'unchecked'; break }
            { $_ -in 'plain verify', 'plain unchecked' -and -not $Db.Local } { $Db.Note = $notEncrypted; $Db.Tls = 'off' }
            default { return $false }
        }
    }
    $true
}

function Read-Answer([string] $Question, [switch] $Hidden) {
    $answer = try { Read-Host $Question -AsSecureString:$Hidden } catch [Management.Automation.PSInvalidOperationException] { Write-Verbose $_.Exception.Message }
    # Nobody is there to answer.
    if ($null -eq $answer) { throw 'This database needs an answer. Run the command in a PowerShell window. Nothing was changed.' }
    if ($Hidden) { (New-Object Net.NetworkCredential '', $answer).Password } else { $answer }
}

# It has what a password policy may ask for, and nothing that SQL, YAML or a connection string reads differently.
# Oracle takes up to 30 characters before version 23.
function New-DatabasePassword {
    $bytes = New-Object byte[] 12
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    $random.GetBytes($bytes)
    $random.Dispose()
    (($bytes | ForEach-Object { $_.ToString('x2') }) -join '') + 'Aa1-'
}

# ---- SQL Server on this server

function Get-SqlInstance {
    $root = 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server'
    $names = Get-Item -LiteralPath "$root\Instance Names\SQL" -ErrorAction SilentlyContinue
    if (-not $names) { return }
    foreach ($name in $names.GetValueNames() | Sort-Object) {
        $id = [string] $names.GetValue($name)
        [pscustomobject] @{ Name = $name; Id = $id; Service = $(if ($name -eq 'MSSQLSERVER') { $name } else { "MSSQL`$$name" }); Registry = "$root\$id\MSSQLServer\SuperSocketNetLib" }
    }
}

# What the running instance listens to, without the port for administrators only. Nothing while TCP is off.
function Get-SqlListener($Instance) {
    $id = (Get-CimInstance Win32_Service -Filter "Name='$($Instance.Service)'").ProcessId
    if (-not $id) { throw "$($Instance.Service) is not running. Start it (Start-Service '$($Instance.Service)') and run this command again. Nothing was changed." }
    $admin = (Get-ItemProperty -LiteralPath "$($Instance.Registry)\AdminConnection\Tcp" -ErrorAction SilentlyContinue).TcpDynamicPorts
    $listeners = @(Get-NetTCPConnection -State Listen -OwningProcess $id -ErrorAction SilentlyContinue | Where-Object { "$($_.LocalPort)" -ne $admin })
    # Every address, then this server's own, then another one. Other ports are those of mirroring and availability groups.
    $settings = @(Get-ChildItem -LiteralPath "$($Instance.Registry)\Tcp" -ErrorAction SilentlyContinue | ForEach-Object { $_.GetValue('TcpPort'); $_.GetValue('TcpDynamicPorts') }) -split '[, ]+'
    $listeners | Where-Object { "$($_.LocalPort)" -in $settings } | Sort-Object { switch -Regex ($_.LocalAddress) { '^0\.0\.0\.0$' { 0 } '^::$' { 1 } '^127\.|^::1$' { 2 } default { 3 } } }, LocalPort | Select-Object -First 1
}

function Select-SqlInstance($Db, [string] $Known) {
    $all = @(Get-SqlInstance)
    if (-not $all) { throw 'This server has no SQL Server. If it is on another server, enter its address in EveryUp. Nothing was changed.' }
    $taken = @(Get-OtherDatabase | Where-Object { $_ -match '(?m)^# instance: (.+?)\r?$' } | ForEach-Object { $Matches[1] })
    $free = @($all | Where-Object Name -notin $taken)
    if (-not $free) { throw "Every SQL Server of this server is connected to EveryUp already: $($taken -join ', '). Nothing was changed." }
    $instance = $free | Where-Object Name -eq $Known
    if (-not $instance -and $free.Count -eq 1) { $instance = $free[0] }
    if (-not $instance) {
        Write-Host 'This server has more than one SQL Server:'
        for ($i = 0; $i -lt $free.Count; $i++) { Write-Host "  $($i + 1). $($free[$i].Name)$(if ($free[$i].Name -eq 'MSSQLSERVER') { ' (the default instance)' })" }
        do { $answer = Read-Answer "Which one is this? (1-$($free.Count))" } until ($answer -match '^\d{1,2}$' -and [int] $answer -ge 1 -and [int] $answer -le $free.Count)
        $instance = $free[[int] $answer - 1]
    }
    $listener = Get-SqlListener $instance
    if (-not $listener) {
        $major = [regex]::Match($instance.Id, '^MSSQL(\d+)').Groups[1].Value
        throw @"
$($instance.Name) does not accept TCP connections, which the Collector needs. SQL Server Express and Developer are installed this way.

1. Turn TCP on:

   Get-CimInstance -Namespace root\Microsoft\SqlServer\ComputerManagement$major -ClassName ServerNetworkProtocol -Filter "InstanceName='$($instance.Name)' AND ProtocolName='Tcp'" | Invoke-CimMethod -MethodName SetEnable

   (Or in SQL Server Configuration Manager: SQL Server Network Configuration > Protocols for $($instance.Name) > TCP/IP > Enable)

2. Restart SQL Server, at a time when its apps can lose their connections for a moment:

   Restart-Service '$($instance.Service)' -Force

3. Run this command again.

Nothing was changed.
"@
    }
    $Db.Instance = $instance.Name
    $Db.Port = [string] $listener.LocalPort
    $Db.HostName = switch -Regex ($listener.LocalAddress) { '^(0\.0\.0\.0|::)$' { '127.0.0.1' } default { $_ -replace '%.*' } }
    $Db.Endpoint = $(if ($Db.HostName.Contains(':')) { "[$($Db.HostName)]:$($Db.Port)" } else { "$($Db.HostName):$($Db.Port)" })
}

# Runs SQL as the person at this console. Returns the first row.
function Invoke-SqlAsMe($Db, [string] $Sql) {
    $server = $Db.Endpoint -replace ':(\d+)$', ',$1' -replace '[\[\]]'
    $connection = New-Object Data.SqlClient.SqlConnection "Server=tcp:$server;Integrated Security=true;TrustServerCertificate=true;Connect Timeout=10;Application Name=EveryUp"
    try {
        $connection.Open()
        $command = $connection.CreateCommand()
        $command.CommandText = $Sql
        $reader = $command.ExecuteReader()
        if ($reader.Read()) { @(for ($i = 0; $i -lt $reader.FieldCount; $i++) { $reader.GetValue($i) }) }
    }
    finally { $connection.Dispose() }
}

# The Collector logs in as the Windows account of its service, so there is no password. Returns whether the account is ready.
function Initialize-WindowsLogin($Db) {
    $login = $Db.WindowsLogin
    try {
        $version, $exists, $granted = Invoke-SqlAsMe $Db @"
DECLARE @major int = CAST(PARSENAME(CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(20)), 4) AS int);
SELECT @major, CASE WHEN SUSER_ID(N'$login') IS NULL THEN 0 ELSE 1 END, (SELECT COUNT(*) FROM sys.server_permissions
 WHERE grantee_principal_id = SUSER_ID(N'$login') AND state IN ('G', 'W') AND (permission_name IN ('VIEW SERVER STATE', 'CONTROL SERVER') OR @major >= 16 AND permission_name = 'VIEW SERVER PERFORMANCE STATE'))
"@
        $permission = if ($version -ge 16) { 'VIEW SERVER PERFORMANCE STATE' } else { 'VIEW SERVER STATE' }
        if (-not $exists) {
            $null = Invoke-SqlAsMe $Db "CREATE LOGIN [$login] FROM WINDOWS"
            $Db.Account = $Db.Created = 'windows login'
        }
        if (-not $granted) {
            $null = Invoke-SqlAsMe $Db "GRANT $permission TO [$login]"
            if (-not $Db.Created) { $Db.Account = $Db.Created = "windows permission $permission" }
            Write-Host "Allowed $login, which the Collector runs as, to read the statistics of SQL Server. It cannot read the data of your apps."
        }
        $true
    }
    catch { Write-Verbose $_.Exception.Message; $false }
}

function Get-AccountUndoSql($Db, [string] $Account) {
    if ($Account -eq 'windows login') { "DROP LOGIN [$($Db.WindowsLogin)];" }
    elseif ($Account -match '^windows permission (.+)$') { "REVOKE $($Matches[1]) TO [$($Db.WindowsLogin)];" }
}

function Get-SystemAccount { (New-Object Security.Principal.SecurityIdentifier 'S-1-5-18').Translate([Security.Principal.NTAccount]).Value }

# ---- The account by hand: shows what to run, and goes on when it works.

function Get-AccountSql($Db) {
    $user = $Db.User; $password = $Db.Password
    $administrator = "Run this in $($databases[$Db.Kind].Label) as an administrator"
    switch ($Db.Kind) {
        { $_ -in 'mysql', 'mariadb' } {
            $role = if ($Db.Kind -eq 'mariadb' -and (Test-VersionFrom $Db '10.5')) { 'PROCESS, SLAVE MONITOR' } else { 'PROCESS, REPLICATION CLIENT' }
            @"
$administrator. If this is a read-only replica, run it on its source:

CREATE USER IF NOT EXISTS '$user'@'%' IDENTIFIED BY '$password';
ALTER USER '$user'@'%' IDENTIFIED BY '$password' WITH MAX_USER_CONNECTIONS 20;
GRANT $role ON *.* TO '$user'@'%';
GRANT SELECT ON performance_schema.* TO '$user'@'%';
"@
        }
        'postgresql' {
            @"
$administrator, in the database postgres. If this is a standby, run it on its primary.

-- It is fine if this says that the role already exists.
CREATE ROLE $user LOGIN CONNECTION LIMIT 20;
ALTER ROLE $user PASSWORD '$password';
GRANT pg_monitor TO $user;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
"@
        }
        'sqlserver' {
            $name = if ($Db.WindowsLogin) { $Db.WindowsLogin } else { $user }
            $create = if ($Db.WindowsLogin) { "IF SUSER_ID('$name') IS NULL CREATE LOGIN [$name] FROM WINDOWS;" } else { "IF SUSER_ID('$name') IS NULL CREATE LOGIN [$name] WITH PASSWORD = '$password';`nELSE ALTER LOGIN [$name] WITH PASSWORD = '$password';" }
            if ($Db.Azure) {
                @"
Run this in SQL Server as the server's administrator, in the database master:

$create
ALTER SERVER ROLE [##MS_ServerStateReader##] ADD MEMBER [$name];

Then this in the database $(($Db.Endpoint -split '/', 2)[1]):

IF USER_ID('$name') IS NULL CREATE USER [$name] FOR LOGIN [$name];
"@
                return
            }
            @"
${administrator}:

$create
DECLARE @grant nvarchar(200) = 'GRANT VIEW SERVER ' + CASE WHEN CAST(PARSENAME(CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(20)), 4) AS int) >= 16 THEN 'PERFORMANCE ' ELSE '' END + 'STATE TO [$name]';
EXEC (@grant);
"@
            if (-not $Db.WindowsLogin) { "`nIt has to allow logins with a password (SQL Server and Windows Authentication mode)." }
        }
        'redis' {
            @"
Redis asks for a password. Run this in redis-cli, which makes an account that can only read statistics:

ACL SETUSER $user reset on >$password +info +ping
ACL SAVE        (or CONFIG REWRITE, if Redis has no ACL file)

If Redis is older than 6, or the cloud service has no such accounts, type its password below instead.
"@
        }
        'oracle' {
            # Amazon's administrator cannot give these away itself.
            $grants = foreach ($view in 'V_$SESSION V_$SYSSTAT V_$SYSMETRIC V_$CON_SYSMETRIC V_$RESOURCE_LIMIT V_$OSSTAT V_$SGAINFO V_$INSTANCE V_$DATABASE V_$CONTAINERS V_$SQL V_$SQL_PLAN_STATISTICS_ALL V_$LOCK V_$PROCESS V_$PARAMETER V_$TRANSACTION DBA_OBJECTS DBA_PROCEDURES DBA_TABLESPACES DBA_DATA_FILES DBA_TABLESPACE_USAGE_METRICS' -split ' ') {
                if ($Db.HostName -like '*.rds.amazonaws.com*') { "EXEC rdsadmin.rdsadmin_util.grant_sys_object('$view', UPPER('$user'), 'SELECT');" } else { "GRANT SELECT ON SYS.$view TO $user;" }
            }
            @"
$administrator. If it has several databases, go to the one with the service $(($Db.Endpoint -split '/', 2)[1]) first (ALTER SESSION SET CONTAINER = <name>;). It is fine if it says that the profile or the user already exists:

CREATE PROFILE $user LIMIT PASSWORD_LIFE_TIME UNLIMITED;
CREATE USER $user IDENTIFIED BY "$password" PROFILE $user;
ALTER USER $user IDENTIFIED BY "$password";
GRANT CREATE SESSION TO $user;
$($grants -join "`n")
"@
        }
        'mongodb' {
            @"
Run this in mongosh as an administrator. If this is a secondary, run it on the primary:

try { db.getSiblingDB('admin').dropUser('$user') } catch (e) {}; db.getSiblingDB('admin').createUser({user: '$user', pwd: '$password', roles: ['clusterMonitor']})
"@
        }
        'elasticsearch' {
            $address = "$(if ($Db.Tls -eq 'off') { 'http' } else { 'https' })://$($Db.Endpoint)/_security"
            $unchecked = if ($Db.Tls -eq 'unchecked') { ' -k' }
            $put = "curl.exe$unchecked -u elastic -X PUT -H 'Content-Type: application/json' -d '@-' '$address"
            @"
Run this in another Windows PowerShell window. It makes a role that can only read statistics and a user with it. Each of the two asks for the password of the user elastic:

'{"cluster": ["monitor"]}' | $put/role/$user'
'{"password": "$password", "roles": ["$user"]}' | $put/user/$user'
"@
        }
    }
}

function Connect-ByHand($Db) {
    $own = "everyup_$($Database.Replace('-', '').ToLower().PadRight(8).Substring(0, 8).Trim())"
    $Db.Account = 'hand'
    if ($Db.WindowsLogin) { $Db.Account = 'windows hand'; $Db.User = $Db.Password = '' } else { $Db.User = $own }
    if (-not (Test-DatabasePort $Db)) { throw "Nothing answers at $($Db.Endpoint). Check that $($databases[$Db.Kind].Label) is running, and the address, port and firewall. Nothing was changed." }
    # Oracle refuses a wrong service name before it asks who it is.
    if ($Db.Kind -eq 'oracle' -and -not (Connect-WithEncryption $Db) -and $Db.Reason -eq 'address') { throw "$($Db.Text)`nNothing was changed." }
    Write-Host "`n$((Get-AccountSql $Db) -join "`n")`n"
    $made = $Db.Password
    while ($true) {
        if ($Db.Kind -eq 'redis') {
            $answer = Read-Answer 'Press Enter when it is done, or type the password of Redis' -Hidden
            $Db.User = $own; $Db.Password = $made
            if ($answer) { $Db.User = ''; $Db.Password = $answer }
        }
        else { [void] (Read-Answer 'Press Enter when it is done (Ctrl+C to stop)') }
        Write-Host 'Checking the connection...'
        if (Connect-WithEncryption $Db) { return }
        Write-Host $Db.Text
    }
}

# The files of the other databases.
function Get-OtherDatabase {
    Get-ChildItem -Path (Join-Path $installDir 'everyup-db-*.yaml') -ErrorAction SilentlyContinue | Where-Object Name -ne "everyup-db-$Database.yaml" | ForEach-Object { [IO.File]::ReadAllText($_.FullName) }
}

function Read-Setting([string] $Text, [string] $Name) { if ($Text -match "(?m)^[# ]   ${Name}: '(.*)'\r?`$") { $Matches[1].Replace("''", "'").Replace('$$', '$') } }

function Test-DatabaseCommand {
    if ($Url -notmatch '^https?://[][A-Za-z0-9._~:/%-]+$') { throw "The EveryUp address must start with http:// or https:// and have no special characters: $Url" }
    if ($Database -notmatch '^[A-Za-z0-9-]+$') { throw "The database ID has characters that are not allowed: $Database" }
    if (-not (Test-Administrator)) { throw 'Right-click Windows PowerShell, choose "Run as administrator", and paste the command again. Nothing was changed.' }
    [void] (Get-Architecture)
}

# The one exception to "nothing was changed" is an account, which goes away with the rest when something fails.
function Connect-Database {
    Test-DatabaseCommand
    if (-not $databases[$Kind]) { throw "EveryUp cannot connect this kind of database here: $Kind. Use mysql, mariadb, postgresql, sqlserver, redis, oracle, mongodb or elasticsearch." }
    $previous = Save-Collector
    $main = $previous.Files[(Join-Path $installDir 'everyup.yaml')]
    if (-not $previous.Service -or $main -notmatch '(?m)^ *Authorization: "Bearer (.+)"\r?$') {
        throw "This server does not send its own status to EveryUp yet. Run its install command first (the server's Infrastructure tab in EveryUp), then this one. Nothing was changed."
    }
    $ApiKey = $Matches[1]
    $db = @{ Kind = $Kind; Stats = $true; User = ''; Password = ''; Account = 'none' }
    Resolve-DatabaseAddress $db $Address
    Test-DatabaseId

    # A second run keeps the password: the configuration that is there goes on working if this run fails.
    $known = [string] $previous.Files[(Join-Path $installDir $fileName)]
    $knownEndpoint = Read-Setting $known 'endpoint'
    $knownAccount = if ($known -match '(?m)^# account: (.+?)\r?$') { $Matches[1] }
    $made = Read-Setting $known 'password'
    if (-not $made) { $made = New-DatabasePassword }
    if ($db.Azure -or $db.Kind -eq 'oracle') {
        $name = if ("$knownEndpoint".StartsWith("$($db.Endpoint)/")) { ($knownEndpoint -split '/', 2)[1] } elseif ($db.Azure) { Read-Answer 'Azure SQL Database shows one database at a time. Name of the database' } else { Read-Answer 'Oracle shows one database at a time. Service name that your apps connect to, such as FREEPDB1' }
        if ($name -notmatch '^[A-Za-z0-9._ -]+$') { throw 'The name of the database must have only letters, digits, spaces and . _ -. Nothing was changed.' }
        $db.Endpoint += "/$name"
    }
    if ($db.Kind -eq 'sqlserver' -and $db.Local) {
        if (-not $Address) { Select-SqlInstance $db $(if ($known -match '(?m)^# instance: (.+?)\r?$') { $Matches[1] }) }
        if ($previous.Service.StartName -in $null, '', 'LocalSystem') { $db.WindowsLogin = Get-SystemAccount }
    }
    $label = $databases[$db.Kind].Label
    foreach ($other in Get-OtherDatabase) {
        if ((Read-Setting $other 'endpoint') -eq $db.Endpoint) { throw "This database is connected to EveryUp already, as $([regex]::Match($other, '/everyup-db-([A-Za-z0-9-]+):').Groups[1].Value). Nothing was changed." }
    }

    $done = $false
    try {
        Write-Host "Connecting to $label$(if ($db.Instance) { " ($($db.Instance), port $($db.Port))" })..."
        $connected = $false
        if ($db.WindowsLogin) {
            if (Initialize-WindowsLogin $db) {
                # What an earlier run was allowed is taken back when the database is disconnected.
                if (-not $db.Created -and $knownAccount -like 'windows *') { $db.Account = $knownAccount }
                if (-not (Connect-WithEncryption $db)) { throw "$($db.Text)`nNothing was changed." }
                $connected = $true
            }
            # SQL Server lets SYSTEM read its statistics unless an administrator took that away.
            else {
                if ($knownAccount -like 'windows *') { $db.Account = $knownAccount }
                $connected = Connect-WithEncryption $db
            }
        }
        elseif ($db.Kind -in 'redis', 'mongodb', 'elasticsearch') {
            # One without a password needs no account.
            $connected = Connect-WithEncryption $db
            if (-not $connected -and $db.Reason -ne 'password') { throw "$($db.Text)`nNothing was changed." }
        }
        if (-not $connected) { [void] (Test-DatabasePort $db); $label = $databases[$db.Kind].Label }
        if (-not $connected -and $knownEndpoint -eq $db.Endpoint) {
            $db.Account = $knownAccount
            $db.User = Read-Setting $known 'username'
            $db.Password = Read-Setting $known 'password'
            $connected = Connect-WithEncryption $db
            if (-not $connected) { Write-Host $db.Text }
        }
        if (-not $connected) { $db.Password = $made; Connect-ByHand $db }

        # What is missing, and how to get it.
        if ($db.Kind -eq 'postgresql' -and (Get-TrialError $db) -match 'pg_stat_statements') {
            $db.Stats = $false
            if (-not (Connect-WithEncryption $db)) { throw "$($db.Text)`nNothing was changed." }
        }
        Write-Host "Connected$(if ($db.Version) { " to $label $($db.Version)" })."
        if ($db.Note) { Write-Host "Note: $($db.Note)" }
        if (-not $db.Stats) {
            Write-Host 'Note: pg_stat_statements is off, so queries, queries per second and the response time are missing. To turn it on, add it to shared_preload_libraries in postgresql.conf, restart PostgreSQL, run CREATE EXTENSION pg_stat_statements in the database postgres, and run this command again.'
        }
        elseif ((Get-TrialValue $db 'db.query_stats') -eq '0') {
            Write-Host "Note: performance_schema is off, so slow queries and the response time are missing. To turn it on, put performance_schema=ON under [mysqld] in the configuration of $label and restart it. This command does not have to run again."
        }
        if ($db.Azure) { Write-Host 'Note: the maximum number of connections is missing, because Azure SQL Database does not tell it. Other databases of the same server need a command of their own.' }
        # The Oracle receiver guesses the cloud from these two, and no value needs it.
        $lacking = @(Get-TrialError $db) -match 'denied|privilege|permission|NOPERM|not authorized|ORA-00942' -notmatch 'V_\$(DATAFILE|PDBS)' | Select-Object -First 3
        if ($lacking) { Write-Host "Note: some values are missing because the account lacks a permission:`n$(($lacking | ForEach-Object { "  $_" }) -join "`n")" }

        $written = $true
        Write-ProtectedFile (Join-Path $installDir $fileName) (Get-DatabaseConfig $db)
        Start-NewConfig @(Select-OtherOption (Split-CommandLine $previous.Service.PathName).Options)
        $done = $true
    }
    # Runs on Ctrl+C too: a half-made change never stays.
    finally {
        if (-not $done) {
            Remove-Trial
            if ($db.Created) { try { [void] (Invoke-SqlAsMe $db (Get-AccountUndoSql $db $db.Created)) } catch { Write-Host "Could not take back what SQL Server was told. Run this in it: $(Get-AccountUndoSql $db $db.Created)" } }
            if ($written) { Restore-Collector $previous }
        }
        if ($db.Password) { Clear-FromHistory $db.Password }
    }
    Write-Host ''
    Write-Host "Done. The status of $label goes to $Url and keeps doing so after a restart. The database was not restarted."
    if ($db.Instance -and $db.Instance -ne 'MSSQLSERVER') { Write-Host "$($db.Instance) answers on port $($db.Port) now. If that changes, run this command again." }
    Write-Host "To disconnect it: & ([scriptblock]::Create((irm '$Url/api/v1/collector/install.ps1'))) -Url '$Url' -Database '$Database' -Remove"
}

function Disconnect-Database {
    Test-DatabaseCommand
    $previous = Save-Collector
    $file = Join-Path $installDir $fileName
    $text = [string] $previous.Files[$file]
    if (-not $text) { throw "No database with this ID is connected on this server: $Database. Nothing was changed." }
    $done = $false
    try {
        Remove-Item -LiteralPath $file
        Start-NewConfig @(Select-OtherOption (Split-CommandLine $previous.Service.PathName).Options)
        $done = $true
    }
    finally { if (-not $done) { Restore-Collector $previous } }
    Write-Host 'Done. This database is no longer collected.'

    $account = if ($text -match '(?m)^# account: (.+?)\r?$') { $Matches[1] }
    $user = Read-Setting $text 'username'
    $db = @{ Endpoint = Read-Setting $text 'endpoint'; WindowsLogin = Get-SystemAccount }
    $undo = Get-AccountUndoSql $db $account
    if ($undo) {
        try { [void] (Invoke-SqlAsMe $db $undo); Write-Host "What EveryUp was allowed in SQL Server was taken back." }
        catch { Write-Host "SQL Server still has what EveryUp was allowed, because you could not log in as an administrator. Run this in it: $undo" }
    }
    elseif ($account -eq 'windows hand') { Write-Host "If nothing else needs it, take back what you allowed in SQL Server: REVOKE VIEW SERVER STATE TO [$($db.WindowsLogin)]; (2022 and later: VIEW SERVER PERFORMANCE STATE)" }
    elseif ($account -eq 'hand' -and $user) {
        switch -Regex ($text) {
            '(?m)^  mysql/' { Write-Host "Delete the account in the database: DROP USER '$user'@'%';" }
            '(?m)^  postgresql/' { Write-Host "Delete the account in the database: DROP ROLE $user;" }
            '(?m)^  sql_server/' { Write-Host "Delete the account in the database: DROP LOGIN [$user];" }
            '(?m)^  redis/' { Write-Host "Delete the account in Redis: ACL DELUSER $user" }
            '(?m)^  oracledb/' { Write-Host "Delete the account in the database: DROP USER $user CASCADE; DROP PROFILE $user CASCADE;" }
            '(?m)^  mongodb/' { Write-Host "Delete the account in the database: db.getSiblingDB('admin').dropUser('$user')" }
            '(?m)^  elasticsearch/' { Write-Host "Delete the account in the database: DELETE /_security/user/$user and DELETE /_security/role/$user" }
        }
    }
}

# No exit: the command runs inside the console it was pasted into.
try { if ($Database) { if ($Remove) { Disconnect-Database } else { Connect-Database } } elseif ($ServiceName -or $PoolName -or $Signals) { Connect-App } else { Install-Collector } } catch { Write-Host "Error: $($_.Exception.Message)" -ForegroundColor Red }
