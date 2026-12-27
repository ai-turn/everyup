# Sends EveryUp the programs of a Windows server, with their versions: the system and its update number, the
# installed programs, IIS, .NET, SQL Server, and Java, Tomcat, Node.js, nginx and Apache that run without
# having been installed.
#
# collector_install.ps1 calls it with -Install (this text), -Url and -ApiKey: it stores the text and a
# scheduled task. The task runs it without parameters, which sends the whole list once.
#
# The task runs as SYSTEM, so this never starts a program it finds: it reads their files. Command lines are
# only searched for Tomcat's folder; neither they nor environment variables are sent.
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidUsingWriteHost', '', Justification = 'Pasted into a console')]
param([string] $Install, [string] $Url, [string] $ApiKey)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$taskName = 'EveryUp versions'
# Below Program Files only administrators can write. The folder's own rules also close the key to other readers.
$folder = "$env:ProgramFiles\EveryUp\versions"
$scriptFile = "$folder\versions.ps1"
$settingsFile = "$folder\settings.json"
$errorFile = "$folder\error.txt"

function Format-Item([string] $Kind, [string] $Name, [string] $Version) {
    (($Kind, $Name, $Version) | ForEach-Object { ($_ -replace '[\x00-\x1f]', ' ').Trim() }) -join "`t"
}

function Get-RegistryValue([string] $Path, [string] $Name) {
    $key = Get-Item -LiteralPath $Path -ErrorAction SilentlyContinue
    if ($key) { $key.GetValue($Name) }
}

function Get-SystemItem {
    $current = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
    $version = '{0}.{1}.{2}.{3}' -f (Get-RegistryValue $current 'CurrentMajorVersionNumber'), (Get-RegistryValue $current 'CurrentMinorVersionNumber'),
        (Get-RegistryValue $current 'CurrentBuildNumber'), (Get-RegistryValue $current 'UBR')
    Format-Item os ((Get-CimInstance Win32_OperatingSystem).Caption -replace '^Microsoft ') $version

    $iis = Get-RegistryValue 'HKLM:\SOFTWARE\Microsoft\InetStp' 'MajorVersion'
    if ($iis) { Format-Item program iis "$iis.$(Get-RegistryValue 'HKLM:\SOFTWARE\Microsoft\InetStp' 'MinorVersion')" }

    $framework = Get-RegistryValue 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full' 'Version'
    if ($framework) { Format-Item program dotnet-framework $framework }
    foreach ($base in $env:ProgramFiles, ${env:ProgramFiles(x86)}) {
        foreach ($runtime in 'Microsoft.NETCore.App', 'Microsoft.AspNetCore.App') {
            foreach ($version in Get-ChildItem -LiteralPath "$base\dotnet\shared\$runtime" -Directory -ErrorAction SilentlyContinue) { Format-Item program dotnet $version.Name }
        }
    }

    $sql = 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server'
    $instances = Get-Item -LiteralPath "$sql\Instance Names\SQL" -ErrorAction SilentlyContinue
    if ($instances) { foreach ($name in $instances.GetValueNames()) { Format-Item program sqlserver (Get-RegistryValue "$sql\$($instances.GetValue($name))\Setup" 'PatchLevel') } }
}

# The programs Windows lists for removal, 64-bit and 32-bit.
function Get-InstalledProgram {
    foreach ($view in 'HKLM:\SOFTWARE', 'HKLM:\SOFTWARE\WOW6432Node') {
        foreach ($key in Get-ChildItem -LiteralPath "$view\Microsoft\Windows\CurrentVersion\Uninstall" -ErrorAction SilentlyContinue) {
            # An entry with a parent is an update of that program.
            if (-not $key.GetValue('DisplayName') -or $key.GetValue('ParentKeyName')) { continue }
            [pscustomobject] @{ Name = $key.GetValue('DisplayName'); Version = $key.GetValue('DisplayVersion'); Folder = ([string] $key.GetValue('InstallLocation')).Trim('"').TrimEnd('\') }
        }
    }
}

# The first match of a pattern in a file, read as bytes because it may be a program. Nothing when it cannot be read.
function Find-InFile([string] $Path, [string] $Pattern) {
    try {
        $file = Get-Item -LiteralPath $Path
        if ($file.Length -gt 200MB) { return }
        $stream = New-Object IO.FileStream $file.FullName, 'Open', 'Read', 'ReadWrite, Delete'
        try { $text = (New-Object IO.StreamReader $stream, ([Text.Encoding]::GetEncoding(28591))).ReadToEnd() } finally { $stream.Dispose() }
        if ($text -match $Pattern) { $Matches[1] }
    }
    catch { Write-Verbose "$Path : $($_.Exception.Message)" }
}

function Get-JavaVersion([string] $JavaHome) {
    foreach ($directory in $JavaHome, (Split-Path $JavaHome)) { # Java 8 runs from the jre folder of a JDK
        foreach ($name in 'JAVA_RUNTIME_VERSION', 'JAVA_VERSION') {
            $found = Find-InFile "$directory\release" "(?m)^$name=`"([0-9][0-9A-Za-z.+_-]*)`""
            if ($found) { return $found }
        }
    }
}

# Programs that were unpacked instead of installed. One without a readable version is listed too, so that
# nobody takes it for absent.
function Get-RunningProgram([string[]] $InstalledFolders) {
    $found = @()
    foreach ($process in Get-CimInstance Win32_Process) {
        $exe = $process.ExecutablePath
        if (-not $exe -or $exe.StartsWith('\\')) { continue }
        $java = $tomcat = $null
        switch -Regex ($process.Name) {
            '^javaw?\.exe$' {
                $java = Split-Path (Split-Path $exe)
                if ($process.CommandLine -match '"-Dcatalina\.home=([^"]+)"|-Dcatalina\.home=(?:"([^"]+)"|(\S+))') { $tomcat = $Matches[1] + $Matches[2] + $Matches[3] }
            }
            '^tomcat\d*\.exe$' { # Tomcat's own service program, with Java inside
                $tomcat = Split-Path (Split-Path $exe)
                $jvm = try { (Get-Process -Id $process.ProcessId).Modules | Where-Object ModuleName -eq 'jvm.dll' | Select-Object -First 1 } catch { $null }
                if ($jvm) { $java = Split-Path (Split-Path (Split-Path $jvm.FileName)) }
            }
            '^nginx\.exe$' { $found += [pscustomobject] @{ Name = 'nginx'; Path = $exe; Kind = 'nginx' } }
            '^(httpd|node)\.exe$' { $found += [pscustomobject] @{ Name = $process.Name -replace '\.exe$'; Path = $exe; Kind = 'file' } }
        }
        if ($java) { $found += [pscustomobject] @{ Name = 'java'; Path = $java; Kind = 'java' } }
        if ($tomcat -and -not $tomcat.StartsWith('\\')) { $found += [pscustomobject] @{ Name = 'tomcat'; Path = $tomcat.TrimEnd('\'); Kind = 'tomcat' } }
    }
    foreach ($program in $found | Sort-Object Name, Path -Unique) {
        if ($InstalledFolders | Where-Object { "$($program.Path)\".StartsWith("$_\", 'OrdinalIgnoreCase') }) { continue }
        $version = switch ($program.Kind) {
            'nginx' { Find-InFile $program.Path 'nginx/([0-9]+\.[0-9.]*[0-9])' }
            'java' { Get-JavaVersion $program.Path }
            'tomcat' { Find-InFile "$($program.Path)\RELEASE-NOTES" 'Apache Tomcat Version ([0-9][0-9A-Za-z.-]*)' }
            'file' { $info = (Get-Item -LiteralPath $program.Path -ErrorAction SilentlyContinue).VersionInfo; if ($info.ProductVersion) { $info.ProductVersion } else { $info.FileVersion } }
        }
        if ($program.Kind -eq 'tomcat' -and -not $version) { $version = Get-TomcatJarVersion $program.Path }
        Format-Item program $program.Name $version
    }
}

function Get-TomcatJarVersion([string] $TomcatHome) {
    try {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $jar = [IO.Compression.ZipFile]::OpenRead("$TomcatHome\lib\catalina.jar")
        try {
            $reader = New-Object IO.StreamReader $jar.GetEntry('org/apache/catalina/util/ServerInfo.properties').Open()
            if ($reader.ReadToEnd() -match 'server\.info=Apache Tomcat/([0-9][0-9A-Za-z.-]*)') { $Matches[1] }
        }
        finally { $jar.Dispose() }
    }
    catch { Write-Verbose $_.Exception.Message }
}

function Get-VersionList {
    Get-SystemItem
    $installed = @(Get-InstalledProgram)
    $installed | ForEach-Object { Format-Item package $_.Name $_.Version }
    # A folder as short as C:\ would hide every program.
    Get-RunningProgram @($installed.Folder | Where-Object { $_ -and $_.Length -gt 3 })
}

function Send-VersionList {
    $settings = [IO.File]::ReadAllText($settingsFile) | ConvertFrom-Json
    $body = [Text.Encoding]::UTF8.GetBytes((@(Get-VersionList) -join "`n") + "`n")
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    # The proxy the Collector uses.
    $proxy = @{}
    if ($env:HTTPS_PROXY) { $proxy.Proxy = $env:HTTPS_PROXY }
    foreach ($wait in 5, 20, 0) {
        try {
            $null = Invoke-WebRequest -UseBasicParsing -Uri "$($settings.Url)/api/v1/inventory" -Method Post -Body $body -ContentType 'text/plain; charset=utf-8' -Headers @{ Authorization = "Bearer $($settings.ApiKey)" } -TimeoutSec 120 @proxy
            return
        }
        catch { if (-not $wait) { throw }; Start-Sleep $wait }
    }
}

function Restore-Previous($Previous) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    if ($Previous.Task) {
        [IO.File]::WriteAllText($scriptFile, $Previous.Script)
        [IO.File]::WriteAllText($settingsFile, $Previous.Settings)
        $null = Register-ScheduledTask -TaskName $taskName -Xml $Previous.Task
        return
    }
    Remove-Item -Recurse -Force -LiteralPath $folder -ErrorAction SilentlyContinue
    $parent = Split-Path $folder
    if ((Test-Path -LiteralPath $parent) -and -not (Get-ChildItem -LiteralPath $parent -Force)) { Remove-Item -LiteralPath $parent }
}

function Install-VersionTask {
    $previous = @{ Task = $null }
    if ((Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) -and (Test-Path -LiteralPath $scriptFile) -and (Test-Path -LiteralPath $settingsFile)) {
        $previous = @{ Task = Export-ScheduledTask -TaskName $taskName; Script = [IO.File]::ReadAllText($scriptFile); Settings = [IO.File]::ReadAllText($settingsFile) }
    }
    $done = $false
    try {
        # The rules first: the files inherit them, so the key is never open to others.
        New-Item -ItemType Directory -Force -Path $folder | Out-Null
        $acl = New-Object Security.AccessControl.DirectorySecurity
        $acl.SetSecurityDescriptorSddlForm('O:BAG:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)')
        Set-Acl -LiteralPath $folder -AclObject $acl
        Remove-Item -LiteralPath $scriptFile, $settingsFile, $errorFile -Force -ErrorAction SilentlyContinue
        [IO.File]::WriteAllText($scriptFile, $Install)
        [IO.File]::WriteAllText($settingsFile, (@{ Url = $Url; ApiKey = $ApiKey } | ConvertTo-Json))

        # As text, so no execution policy applies.
        $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument "-NoProfile -NonInteractive -Command `"& ([scriptblock]::Create([IO.File]::ReadAllText('$scriptFile')))`""
        $boot = New-ScheduledTaskTrigger -AtStartup
        $boot.Delay = 'PT2M'
        # Less than an hour, so that an update shows within one.
        $repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(50) -RepetitionInterval (New-TimeSpan -Minutes 50)
        $options = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
        $system = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
        $null = Register-ScheduledTask -TaskName $taskName -Description 'Sends the versions of installed programs to EveryUp.' -Action $action -Trigger $boot, $repeat -Settings $options -Principal $system -Force

        Start-ScheduledTask -TaskName $taskName
        $deadline = (Get-Date).AddMinutes(5)
        do {
            Start-Sleep 2
            # 0x41301 is running, 0x41303 has not run, 0x41325 is queued.
            $result = (Get-ScheduledTaskInfo -TaskName $taskName).LastTaskResult
        } while ($result -in 0x41301, 0x41303, 0x41325 -and (Get-Date) -lt $deadline)
        if ($result -ne 0) { throw "$(if (Test-Path -LiteralPath $errorFile) { [IO.File]::ReadAllText($errorFile) } else { "The scheduled task ended with code $result." })" }
        $done = $true
    }
    # Runs on Ctrl+C too: a half-made change never stays.
    finally { if (-not $done) { Restore-Previous $previous } }
}

if ($Install) { Install-VersionTask; return }
try {
    Send-VersionList
    Remove-Item -LiteralPath $errorFile -ErrorAction SilentlyContinue
}
catch {
    [IO.File]::WriteAllText($errorFile, $_.Exception.Message)
    throw
}
