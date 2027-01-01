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
    $state = @{ Service = $null; Packages = @(); Environment = @(); Calls = @(); Admin = $true; Reject = $false; Crash = $false; History = Join-Path $installDir 'history.txt' }

    function Test-Administrator { $state.Admin }
    function Get-Architecture { 'x64' }
    function Get-CollectorPackage { $state.Packages }
    function Get-CollectorService { if ($state.Service) { [pscustomobject] $state.Service } }
    function Get-StoredEnvironment { $state.Environment }
    function Set-StoredEnvironment($Target, $Lines) { $state.Environment = @($Lines) }
    function Edit-CollectorService($CommandLine, $StartMode) { $state.Service.PathName = $CommandLine; $state.Service.StartMode = $StartMode -replace 'matic' }
    function Install-CollectorPackage {
        $state.Calls += 'install'
        $state.Service = @{ PathName = "`"C:\c\otelcol-contrib.exe`" $own"; State = 'Running'; StartMode = 'Auto' }
        $state.Packages = @([pscustomobject] @{ Name = 'otelcol-contrib'; Version = $version })
    }
    function Write-ProtectedFile($Path, $Text) { [IO.File]::WriteAllText($Path, $Text) }
    function Initialize-StateDirectory { 'C:\state' }
    function Get-WinEvent([string] $ListLog) { if ($ListLog -ne 'Nope') { $ListLog } }
    function Get-ConfigError { if ($state.Reject) { 'line 3: bad' } }
    function Test-CollectorStart { $state.Calls += 'restart'; -not $state.Crash }
    function Get-StartError { 'port in use' }
    function Invoke-RestMethod { if ($state.NoVersions) { throw 'not found' }; 'param($Install, $Url, $ApiKey); $state.Versions = "$Url $ApiKey"' }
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
        try { if (-not $Database) { Install-Collector } elseif ($Remove) { Disconnect-Database } else { Connect-Database } } catch { $state.Output += "Error: $($_.Exception.Message)" }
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
    $state.Versions -eq 'http://everyup:3001 key_1'
}
Test-Installer 'the list of programs cannot be sent' { $state.NoVersions = $true } {
    $state.Service.State -eq 'Running'
    $state.Output -match 'could not be sent: not found'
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
Test-Installer 'a new event log starts at the connection, and a second run keeps the time' {
    $logsFile = Join-Path $installDir 'everyup-logs-app-1.yaml'
    $line = "query: '<QueryList><Query Id=`"0`"><Select Path=`"{0}`">*[System[TimeCreated[@SystemTime&gt;=`"{1}`"]]]</Select></Query></QueryList>'"
    Install-Collector
    $first = Get-Setting 'everyup-logs-app-1.yaml'
    Write-ProtectedFile $logsFile ($first -replace '(Path="Application">.*gt;=")[^"]+', '${1}2026-01-02T03:04:05Z')
} {
    $first -match 'gt;="([^"]+\.000Z)"' -and [Math]::Abs(([DateTime]::UtcNow - [DateTime]::Parse($Matches[1]).ToUniversalTime()).TotalMinutes) -lt 5
    $text = Get-Setting 'everyup-logs-app-1.yaml'
    $text.Contains(($line -f 'Application', '2026-01-02T03:04:05Z'))
    $text.Contains(($line -f 'A &amp; B&apos;s/$$1', [regex]::Match($first, 'B&apos;s.*gt;="([^"]+)').Groups[1].Value))
    ($text -split 'start_at: beginning').Count -eq 3 -and
    ($text -split 'exclude_providers: \[otelcol-contrib\]').Count -eq 3 -and $text.Contains('string(body.event_data[#])), "\n"))')
} -Logs @{ App = 'app-1'; EventLog = 'Application', 'A & B''s/$1' }
foreach ($case in @(
        @{ Logs = @{ LogFile = 'app.log' }; Says = 'full path' }
        @{ Logs = @{ EventLog = 'Nope' }; Says = 'no event log named Nope' }
        @{ Logs = @{}; Says = 'at least one' })) {
    $case.Logs.App = 'app-1'
    Test-Installer $case.Says {} { -not $state.Calls; $state.Output -match $case.Says } -Logs $case.Logs
}
# Databases. The stand-ins are a trial that answers with $state.Trial, and a SQL Server that lets its administrator in.
function Use-Database {
    Set-Running $own
    $dbFile = Join-Path $installDir 'everyup-db-db-1.yaml'
    Write-ProtectedFile (Join-Path $installDir 'everyup.yaml') "      Authorization: `"Bearer key_1`"`n"
    $state.Works = { param($Config) $true }; $state.Error = 'password authentication failed'; $state.Sql = @(); $state.Login = 0; $state.Answers = @()
    $state.Instances = @([pscustomobject] @{ Name = 'MSSQLSERVER'; Service = 'MSSQLSERVER'; Id = 'MSSQL16.MSSQLSERVER' }); $state.Port = 1433
    function Start-Sleep { }
    function Get-SystemAccount { 'NT AUTHORITY\SYSTEM' }
    function Invoke-WebRequest($Uri, $Headers) { $state.Asked = "$Uri $($Headers.Authorization)" }
    function Remove-Trial { }
    function Start-Trial($Config) {
        $state.Trial = $Config
        $values = @($databases.Values | ForEach-Object { $_.First; $_.Second } | ForEach-Object { "     -> Name: $_`nValue: $(if ($state.Off) { 0 } else { 1 })" })
        $state.TrialOutput = $(if (& $state.Works $Config) { $values -join "`n" } else { "2027-01-01T00:00:00Z`terror`tscraper`t{`"error`": `"$($state.Error)`"}" })
    }
    function Read-Trial { $state.TrialOutput }
    function Test-DatabasePort($Db) { $Db.Version = '8.4.3'; -not $state.Down }
    function Read-Answer($Question) { $state.Output += "$Question`n"; if (-not $state.Answers.Count) { throw 'no more answers' }; $answer = $state.Answers[0]; $state.Answers = @($state.Answers | Select-Object -Skip 1); $answer }
    function Test-Encryption { $state.Encrypted }
    function Get-SqlInstance { $state.Instances }
    function Get-SqlListener { if ($state.Port) { [pscustomobject] @{ LocalAddress = '0.0.0.0'; LocalPort = $state.Port } } }
    function Invoke-SqlAsMe($Db, $Sql) { if ($state.NoAdministrator) { throw 'Login failed' }; $state.Sql += $Sql; if ($Sql -match '^DECLARE') { 16; $state.Login; $state.Login } }
}
$sql = @{ Database = 'db-1'; Kind = 'sqlserver' }
Test-Installer 'a database before the server is connected' { . Use-Database; Remove-Item (Join-Path $installDir 'everyup.yaml') } { -not $state.Calls; $state.Output -match 'Run its install command first' } -Logs $sql
Test-Installer 'SQL Server on this server' { . Use-Database } {
    $state.Output -match 'Done\.'
    $state.Asked -eq 'http://everyup:3001/api/v1/otlp/databases/db-1/v1/metrics Bearer key_1'
    $text = [IO.File]::ReadAllText($dbFile)
    $text.Contains("datasource: 'sqlserver://127.0.0.1:1433?protocol=tcp&")
    $text.Contains('processors: [filter/everyup-db-db-1]') -and $state.Trial.Contains('processors: [filter/everyup-db-db-1]')   # not this computer's own counters
    $text.Contains('# account: windows login') -and $text.Contains('# instance: MSSQLSERVER') -and $text.Contains('Bearer key_1') -and $text.Contains('level: none') -eq $false
    $state.Sql -contains 'CREATE LOGIN [NT AUTHORITY\SYSTEM] FROM WINDOWS' -and $state.Sql -contains 'GRANT VIEW SERVER PERFORMANCE STATE TO [NT AUTHORITY\SYSTEM]'
    $state.Service.PathName.Contains("--config=`"$dbFile`"") -and $state.Service.PathName.Contains($own)
    "$($state.Environment)" -eq 'GOGC=50'
    $state.Login = 1
    Connect-Database
    [IO.File]::ReadAllText($dbFile) -eq $text -and "$($state.Environment)" -eq 'GOGC=50'
    $state.Sql = @()
    Disconnect-Database
    "$($state.Sql)" -eq 'DROP LOGIN [NT AUTHORITY\SYSTEM];'
    -not (Test-Path $dbFile) -and $state.Service.PathName.EndsWith($own) -and -not $state.Environment
} -Logs $sql
Test-Installer 'a GOGC of the server itself stays' { . Use-Database; $state.Environment = 'A=b', 'GOGC=80' } {
    "$($state.Environment)" -eq 'A=b GOGC=80'
    Disconnect-Database
    "$($state.Environment)" -eq 'A=b GOGC=80'
} -Logs $sql
Test-Installer 'a login that was there is not ours' { . Use-Database; $state.Login = 1 } { [IO.File]::ReadAllText($dbFile).Contains('# account: none'); -not ($state.Sql -match '^(CREATE|GRANT)') } -Logs $sql
Test-Installer 'the login goes when the Collector refuses' { . Use-Database; $before = $state.Service.PathName; $state.Reject = $true } {
    $state.Sql[-1] -eq 'DROP LOGIN [NT AUTHORITY\SYSTEM];'
    -not (Test-Path $dbFile) -and $state.Service.PathName -eq $before -and $state.Output -match 'line 3: bad' -and -not $state.Environment
} -Logs $sql
Test-Installer 'SQL Server without TCP' { . Use-Database; $state.Port = 0; $state.Instances[0].Name = 'SQLEXPRESS'; $state.Instances[0].Service = 'MSSQL$SQLEXPRESS' } {
    -not $state.Calls -and -not $state.Sql
    $state.Output -match "ComputerManagement16 .*InstanceName='SQLEXPRESS'" -and $state.Output.Contains("Restart-Service 'MSSQL`$SQLEXPRESS' -Force")
} -Logs $sql
Test-Installer 'one of several instances' {
    . Use-Database; $state.Port = 50123; $state.Answers = @('3', '2')
    $state.Instances += [pscustomobject] @{ Name = 'SHOP'; Service = 'MSSQL$SHOP'; Id = 'MSSQL15.SHOP' }
} { $text = [IO.File]::ReadAllText($dbFile); $text.Contains('# instance: SHOP') -and $text.Contains('127.0.0.1:50123'); $state.Output -match 'on port 50123 now'; Connect-Database; [IO.File]::ReadAllText($dbFile) -eq $text } -Logs $sql
Test-Installer 'no administrator of SQL Server' { . Use-Database; $state.NoAdministrator = $true; $state.Answers = @(''); $state.Error = 'Login failed for user'; $state.Tries = 0; $state.Works = { $state.Tries++; $state.Tries -gt 1 } } {
    $state.Output -match "CREATE LOGIN \[NT AUTHORITY\\SYSTEM\] FROM WINDOWS" -and $state.Output -match 'Done\.'
    [IO.File]::ReadAllText($dbFile).Contains('# account: windows hand')
} -Logs $sql
Test-Installer 'no administrator, but the Collector may read already' { . Use-Database; $state.NoAdministrator = $true } {
    $state.Output -match 'Done\.' -and $state.Output -notmatch 'CREATE LOGIN'
    [IO.File]::ReadAllText($dbFile).Contains('# account: none')
} -Logs $sql
Test-Installer 'SQL Server that encrypts every connection' { . Use-Database; $state.Error = 'TLS Handshake failed: cannot read handshake packet: read tcp: wsarecv: An established connection was aborted'; $state.Works = { param($Config) $Config.Contains('trustservercertificate=true') } } {
    $state.Output -match 'Done\.' -and $state.Output -notmatch 'Note:'
} -Logs $sql
Test-Installer 'SQL Server whose encryption does not work either' { . Use-Database; $state.Error = 'TLS Handshake failed: cannot read handshake packet: EOF'; $state.Works = { $false } } {
    $state.Output -match 'encrypted connection could not be set up' -and $state.Output -notmatch 'Done\.'
} -Logs $sql
Test-Installer 'MySQL, and its password leaves the command history' {
    . Use-Database; $state.Answers = @('', ''); $state.Tries = 0; $state.Works = { $state.Tries++; $state.Tries -gt 1 }
    function New-DatabasePassword { 'made-password' }
    [IO.File]::WriteAllLines($state.History, [string[]] @('dir', "CREATE USER x IDENTIFIED BY 'made-password'"))
} {
    $state.Output -match "CREATE USER IF NOT EXISTS 'everyup_db1'@'%' IDENTIFIED BY 'made-password'" -and $state.Output -match 'did not accept' -and $state.Output -match 'Done\.'
    [IO.File]::ReadAllText($dbFile).Contains("username: 'everyup_db1'")
    ([IO.File]::ReadAllLines($state.History) -join ',') -eq 'dir'
    Connect-Database   # asks nothing
    $state.Output -notmatch 'no more answers'
} -Logs @{ Database = 'db-1'; Kind = 'mysql' }
Test-Installer 'PostgreSQL on another server, with a certificate nobody here knows' {
    . Use-Database; $state.Answers = @(''); $state.Error = 'x509: certificate signed by unknown authority'; $state.Works = { param($Config) $Config.Contains('sslmode=require') }
} { $state.Output -match 'cannot check the certificate' -and $state.Output -match 'Done\.'; [IO.File]::ReadAllText($dbFile).Contains("endpoint: 'db.internal:5433'") } -Logs @{ Database = 'db-1'; Kind = 'postgresql'; Address = 'db.internal:5433' }
Test-Installer 'Azure SQL Database' { . Use-Database; $state.Answers = @('shop', '') } {
    $text = [IO.File]::ReadAllText($dbFile)
    $text.Contains('encrypt=true&trustservercertificate=false&database=shop') -and -not $text.Contains('secondary_lag')
    $state.Output -match 'MS_ServerStateReader' -and $state.Output -match 'maximum number of connections is missing'
} -Logs @{ Database = 'db-1'; Kind = 'sqlserver'; Address = 'shop.database.windows.net' }
Test-Installer 'MongoDB with an account made by hand' { . Use-Database; $state.Answers = @('', ''); $state.Error = '(Unauthorized) Command serverStatus requires authentication'; $state.Tries = 0; $state.Works = { $state.Tries++; $state.Tries -gt 1 } } {
    $text = [IO.File]::ReadAllText($dbFile)
    $state.Output -match "createUser\(\{user: 'everyup_db1'.*roles: \['clusterMonitor'\]" -and $state.Output -match 'Done\.'
    $text.Contains("hosts: [{endpoint: '127.0.0.1:27017/?serverSelectionTimeoutMS=5000'}]") -and $text.Contains('delete_key(log.attributes, "mongodb.operation.comment")') -and -not $text.Contains('sql_query')
    Disconnect-Database
    $state.Output -match "dropUser\('everyup_db1'\)"
} -Logs @{ Database = 'db-1'; Kind = 'mongodb' }
Test-Installer 'Elasticsearch on another server, with a certificate nobody here knows' {
    . Use-Database; $state.Encrypted = $true; $state.Error = 'x509: certificate signed by unknown authority'; $state.Works = { param($Config) $Config.Contains('insecure_skip_verify: true') }
} { $state.Output -match 'cannot check the certificate' -and $state.Output -match 'Done\.'; [IO.File]::ReadAllText($dbFile).Contains("endpoint: 'https://es.internal:9200'") } -Logs @{ Database = 'db-1'; Kind = 'elasticsearch'; Address = 'es.internal' }
Test-Installer 'Oracle' { . Use-Database; $state.Answers = @('SHOP', '', '') } {
    $text = [IO.File]::ReadAllText($dbFile)
    $state.Output -match 'CREATE PROFILE everyup_db1 LIMIT' -and $state.Output -match 'not encrypted'
    $text.Contains('@10.0.0.9:1521/SHOP?CONNECTION+TIMEOUT=10''') -and $text.Contains('delete_key(log.attributes, "oracledb.query_plan")')
} -Logs @{ Database = 'db-1'; Kind = 'oracle'; Address = '10.0.0.9' }
Test-Installer 'Oracle without this service' { . Use-Database; $state.Answers = @('nosuch'); $state.Error = 'ORA-12514: TNS: no listener'; $state.Works = { $false } } {
    $state.Output -match 'no service with the name nosuch' -and $state.Output -notmatch 'CREATE USER'
} -Logs @{ Database = 'db-1'; Kind = 'oracle'; Address = '10.0.0.9' }
foreach ($case in @{ Says = 'cannot connect this kind'; Kind = 'cassandra' }, @{ Says = 'must be a host'; Kind = 'mysql'; Address = "a'b" }, @{ Says = 'not a number'; Kind = 'mysql'; Address = 'db:port' }, @{ Says = 'Nothing answers'; Kind = 'mysql'; Address = '10.0.0.9' }) {
    $wrong = @{ Database = 'db-1'; Kind = $case.Kind; Address = $case.Address }
    Test-Installer "database: $($case.Says)" { . Use-Database; $state.Down = $true } { -not $state.Calls; $state.Output -match $case.Says; -not (Test-Path $dbFile) } -Logs $wrong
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

# Apps of a Windows service. The service here is NSSM's: it keeps the app's variables in a list, which it does not have itself.
function Test-AppCommand([string] $Name, [scriptblock] $Arrange, [scriptblock] $Assert, [hashtable] $With = @{}) {
    $programFiles = $env:ProgramFiles
    $env:ProgramFiles = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid())
    $values = @{ Url = 'http://everyup:3001/'; ApiKey = 'key_1'; App = 'app-1'; ServiceName = 'orders'; Language = 'node'; AppName = 'Orders 1'; Signals = 'traces,logs' }
    foreach ($key in $With.Keys) { $values[$key] = $With[$key] }
    $source = [IO.File]::ReadAllText($Installer).TrimEnd()
    . ([scriptblock]::Create($source.Substring(0, $source.LastIndexOf("`n")))) @values
    $state = @{ Stored = @('PORT=8080', 'NODE_OPTIONS=--no-warnings'); Runs = 'node'; Status = 'Running'; Crash = $false; Calls = @(); Protected = $false }

    function Test-Administrator { $true }
    function Get-Architecture { 'x64' }
    function Add-ProcessReader {}
    function Clear-KeyFromHistory {}
    function Get-Service($Name) { if ($Name -eq 'orders') { [pscustomobject] @{ Name = 'orders'; Status = $state.Status } } }
    function Get-Health { 8080 }
    function Get-TargetProcess { [pscustomobject] @{ ProcessId = 1; Name = 'nssm.exe'; CommandLine = 'nssm.exe' }; [pscustomobject] @{ ProcessId = 2; Name = 'app.exe'; CommandLine = 'app.exe' } }
    function Get-ProcessLanguage($Process) { if ($Process.ProcessId -eq 2) { $state.Runs } }
    function Get-ProcessEnvironment($Id) { if ($Id -eq 2) { $state.Stored } }
    function Get-AppFolder {}
    function Get-StoredEnvironment { $state.Stored }
    function Set-StoredEnvironment($Target, $Lines) { $state.Stored = @($Lines) }
    function Get-ConnectedTarget { if ($state.Stored -contains "EVERYUP_APP_ID=$App") { @{ Name = 'orders'; Pool = $false; Language = 'node' } } }
    function Protect-ServiceKey { $state.Protected = $true }
    function Unprotect-ServiceKey { $state.Protected = $false }
    function Install-NodeAgent($Target, $App, $Current) { Join-Value 'NODE_OPTIONS' $Current "--require `"$($agentsDir.Replace('\', '/'))/node/orders/1/register.cjs`"" ' ' }
    function Test-AppStart { $state.Calls += 'restart'; -not $state.Crash -or $state.Calls.Count -gt 1 }
    function Get-AppError {}
    function Write-Host($Object) { $state.Output += "$Object`n" }

    try {
        . $Arrange
        $before = $state.Stored -join "`n"
        try { Connect-App } catch { $state.Output += "Error: $($_.Exception.Message)" }
        foreach ($check in & $Assert) {
            if (-not $check) { $script:failed++; [Console]::WriteLine("FAIL $Name`n$($state.Output)`n$($state.Stored -join "`n")"); break }
        }
    }
    finally { Remove-Item -Recurse -Force $env:ProgramFiles -ErrorAction SilentlyContinue; $env:ProgramFiles = $programFiles }
}

Test-AppCommand 'an app keeps its own variables' {} {
    $state.Stored[0] -eq 'PORT=8080'
    ($state.Stored -like 'NODE_OPTIONS=*') -like 'NODE_OPTIONS=--no-warnings --require "*/EveryUp/node/orders/1/register.cjs"'
    $state.Stored -contains 'OTEL_SERVICE_NAME=Orders 1'
    $state.Stored -contains 'OTEL_EXPORTER_OTLP_ENDPOINT=http://everyup:3001/api/v1/otlp'
    $state.Stored -contains 'OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20key_1'
    $state.Stored -contains 'OTEL_METRICS_EXPORTER=none'
    $state.Protected
    "$($state.Calls)" -eq 'restart'
    -not $state.Output.Contains('key_1')
    # A second run, more data without a key, and the way back.
    $first = $state.Stored -join "`n"
    Connect-App
    ($state.Stored -join "`n") -eq $first
    $ServiceName = $ApiKey = ''; $Signals = 'traces,logs,metrics'
    Connect-App
    ($state.Stored -join "`n") -eq ($first -replace "`nOTEL_METRICS_EXPORTER=none")
    $ServiceName = 'orders'; $Remove = $true
    Connect-App
    ($state.Stored -join "`n") -eq $before
    -not $state.Protected
}
Test-AppCommand "EveryUp's own folder below the folder of the app is not the app's code" {
    function Get-AppFolder { $env:ProgramFiles }
    # The way this system writes paths: the tests run on Linux too.
    $agentsDir = Join-Path $env:ProgramFiles 'EveryUp'
    New-Item -ItemType Directory -Force "$agentsDir\node\other" | Out-Null
    Set-Content "$agentsDir\node\other\register.cjs" "require('@opentelemetry/sdk-node')"
} { "$($state.Calls)" -eq 'restart' }
Test-AppCommand 'an app that does not stay up is undone' { $state.Crash = $true } {
    ($state.Stored -join "`n") -eq $before
    -not $state.Protected
    "$($state.Calls)" -eq 'restart restart'
    $state.Output -match 'undone and orders is running as before'
}
foreach ($case in @(
        @{ Says = 'orders runs Java, not Node\.js'; Arrange = { $state.Runs = 'java' } }
        @{ Says = 'orders is not running'; Arrange = { $state.Status = 'Stopped' } }
        @{ Says = 'already uses OpenTelemetry'; Arrange = { $state.Stored += 'OTEL_EXPORTER_OTLP_ENDPOINT=http://other:4318' } }
        @{ Says = 'another tracing agent \(JAVA_TOOL_OPTIONS'; Arrange = { $state.Stored += 'JAVA_TOOL_OPTIONS=-javaagent:C:\scouter\scouter.agent.jar' } }
        @{ Says = 'another tracing agent \(it is in the start'; Arrange = { function Get-TargetProcess { [pscustomobject] @{ ProcessId = 2; Name = 'app.exe'; CommandLine = 'java "-javaagent:C:\Program Files\whatap\whatap.agent.jar" -jar app.jar' } } } }
        @{ Says = "Choose 'PM2'"; Arrange = { function Get-TargetProcess { [pscustomobject] @{ ProcessId = 2; Name = 'node.exe'; CommandLine = 'node C:\npm\node_modules\pm2\lib\Daemon.js' } } } }
        @{ Says = 'no Windows service named nope'; With = @{ ServiceName = 'nope' } }
        @{ Says = 'API key or another value is missing'; With = @{ ApiKey = '' } }
        @{ Says = 'No service or application pool'; With = @{ ApiKey = ''; ServiceName = '' } })) {
    Test-AppCommand $case.Says $(if ($case.Arrange) { $case.Arrange } else { {} }) { -not $state.Calls; ($state.Stored -join "`n") -eq $before; $state.Output -match $case.Says } -With $(if ($case.With) { $case.With } else { @{} })
}

# A pool with one site: it works only when that site answers as it did.
foreach ($case in @{ Status = 200; Works = $true; Within = 20 }, @{ Status = 500; Works = $false; Within = 130 }, @{ Status = 0; Works = $false; Within = 310 }) {
    Test-Installer "one site that answers $($case.Status)" {} {
        $clock = @{ Now = Get-Date; Passed = 0 }
        function Get-Date { $clock.Now }
        function Start-Sleep($Seconds) { $clock.Now = $clock.Now.AddSeconds($Seconds); $clock.Passed += $Seconds }
        function Write-Host {}
        function Restart-Target {}
        function Get-Health { $case.Status }
        function Find-App { [pscustomobject] @{ ProcessId = 7 } }
        function Get-ProcessEnvironment { 'EVERYUP_RUN=new' }
        (Test-AppStart @{ Pool = $true; Run = 'new' } @(200)) -eq $case.Works
        $clock.Passed -le $case.Within
    }
}
# A service: it works when it opens the port it had, however long that takes, and fails at once when it keeps ending.
foreach ($case in @{ Slow = 250; Pids = { 7 }; Works = $true; Within = 280 }, @{ Slow = 400; Pids = { 7 }; Works = $false; Within = 310 },
    @{ Slow = 400; Pids = { [int] (100 + $clock.Passed / 10) }; Works = $false; Within = 60 }, @{ Slow = 400; Pids = { if ($clock.Passed -lt 10) { 7 } }; Works = $false; Within = 60 }) {
    Test-Installer "a service whose port opens after $($case.Slow) seconds" {} {
        $clock = @{ Now = Get-Date; Passed = 0 }
        function Get-Date { $clock.Now }
        function Start-Sleep($Seconds) { $clock.Now = $clock.Now.AddSeconds($Seconds); $clock.Passed += $Seconds }
        function Restart-Target {}
        function Get-Service { @{ Status = 'Running' } }
        function Write-Host {}
        function Get-Health { if ($clock.Passed -gt $case.Slow) { 8080 } }
        function Find-App { $id = & $case.Pids; if ($id) { [pscustomobject] @{ ProcessId = $id } } }
        (Test-AppStart @{ Name = 'orders' } @(8080)) -eq $case.Works
        $clock.Passed -le $case.Within
    }
}
# The worker of a pool loads .NET Framework for a site without .NET as well.
Add-Type 'namespace EveryUp { public static class ProcessReader { public static string[] Modules(int id) { return new[] { @"C:\Windows\clr.dll" }; } public static string Folder(int id) { return @"C:\shop\"; } } }'
# Next.js and NestJS start from a package. The app's own code is where it runs.
Test-Installer 'an app that a package starts' {} {
    $env:windir = 'C:\Windows'
    $start = Join-Path $installDir 'node_modules/next/start.js'
    New-Item -Force $start | Out-Null
    (Get-AppFolder @{ Language = 'node' } @{ ProcessId = 7; Name = 'node.exe'; CommandLine = "node `"$start`" start" }) -eq 'C:\shop'
}
foreach ($case in @{ File = 'index.html'; Runs = $false }, @{ File = 'default.aspx'; Runs = $true }) {
    Test-Installer "a site with $($case.File)" {} {
        $folder = Join-Path $installDir 'site'
        New-Item -ItemType Directory -Force $folder | Out-Null
        [IO.File]::WriteAllText((Join-Path $folder $case.File), '')
        (Test-DotnetWorker @{ Sites = @(@{ Folder = $folder }) } @{ ProcessId = 7 }) -eq $case.Runs
    }
}

if ($failed) { exit 1 }
[Console]::WriteLine('ok')
