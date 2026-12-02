param(
    [string]$InstallRoot = "C:\Program Files\SPCstar",
    [int]$Port = 5000,
    [string]$LegacyTaskName = "SPC-Star Server",
    [string]$ServiceName = "SPC-Star"
)

$ErrorActionPreference = "Stop"

$PackageRoot = $PSScriptRoot
$SourceApp = Join-Path $PackageRoot "app"
$InstallApp = Join-Path $InstallRoot "app"
$DataRoot = Join-Path $InstallRoot "data"
$BackupRoot = Join-Path $InstallRoot "backups"
$LogRoot = Join-Path $InstallRoot "logs"
$ArchiveRoot = Join-Path $DataRoot "archives"
$QuarantineRoot = Join-Path $InstallRoot "quarantine"
$CompleteMarker = Join-Path $InstallRoot "UPDATE-COMPLETE.txt"
$AppLog = Join-Path $LogRoot "spcstar.log"

function Get-SpcStarStartupDiagnostics {
    param(
        [string]$ServiceName,
        [string]$AppLog,
        [int]$Port
    )

    $details = New-Object System.Collections.Generic.List[string]
    $details.Add("SPC-Star startup diagnostics:")

    try {
        $service = Get-Service -Name $ServiceName -ErrorAction Stop
        $details.Add("Windows service status: $($service.Status)")
    }
    catch {
        $details.Add("Windows service diagnostics unavailable: $($_.Exception.Message)")
    }

    try {
        $details.Add("Port $Port listeners:")
        $listeners = netstat -ano | Select-String ":$Port "
        if ($listeners) {
            $details.AddRange([string[]]($listeners | ForEach-Object { $_.Line.Trim() }))
        }
        else {
            $details.Add("No listener found on port $Port.")
        }
    }
    catch {
        $details.Add("Port diagnostics unavailable: $($_.Exception.Message)")
    }

    $process = Get-Process -Name "SPCStar.Api" -ErrorAction SilentlyContinue
    if ($process) {
        $details.Add("SPCStar.Api process is running. PID(s): $($process.Id -join ', ')")
    }
    else {
        $details.Add("SPCStar.Api process is not running.")
    }

    if (Test-Path -LiteralPath $AppLog) {
        $details.Add("Last SPC-Star log lines:")
        $details.AddRange([string[]](Get-Content -LiteralPath $AppLog -Tail 80))
    }
    else {
        $details.Add("SPC-Star log does not exist: $AppLog")
    }

    return ($details -join [Environment]::NewLine)
}

function Wait-SpcStarReady {
    param(
        [int]$Port,
        [string]$ServiceName,
        [string]$AppLog
    )

    $url = "http://localhost:$Port/health"
    for ($attempt = 1; $attempt -le 24; $attempt++) {
        try {
            Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 5 | Out-Null
            return
        }
        catch {
            Start-Sleep -Seconds 5
        }
    }

    $diagnostics = Get-SpcStarStartupDiagnostics -ServiceName $ServiceName -AppLog $AppLog -Port $Port
    throw "SPC-Star did not start on http://localhost:$Port.`n$diagnostics"
}

function Test-SpcStarUpdateTarget {
    param([string]$InstallApp, [string]$DataRoot, [string[]]$ServiceNames)
    $database = Join-Path $DataRoot 'spcstar.db'
    if (-not (Test-Path -LiteralPath $database -PathType Leaf)) {
        throw "Existing SPC-Star database not found at $database. Verify InstallRoot. Nothing has been stopped or changed."
    }
    $expectedExe = [IO.Path]::GetFullPath((Join-Path $InstallApp 'SPCStar.Api.exe'))
    foreach ($service in @(Get-CimInstance Win32_Service | Where-Object { $ServiceNames -contains $_.Name })) {
        $match = [regex]::Match($service.PathName, '^\s*(?:"(?<exe>[^"]+)"|(?<exe>\S+))')
        if (-not $match.Success -or -not [string]::Equals($match.Groups['exe'].Value, $expectedExe, [StringComparison]::OrdinalIgnoreCase)) {
            throw "Service $($service.Name) belongs to another installation. Nothing has been stopped or changed."
        }
    }
}

Write-Host "Updating SPC-Star."

if (-not (Test-Path -LiteralPath (Join-Path $SourceApp "SPCStar.Api.exe"))) {
    throw "Missing app package: $SourceApp"
}
$ConfigurationCorrection = Join-Path $PackageRoot 'maintenance\maintenance.exe'
if (-not (Test-Path -LiteralPath $ConfigurationCorrection -PathType Leaf)) {
    throw 'Missing approved configuration correction tool. Nothing has been stopped or changed.'
}
$ExpectedVersion = [Diagnostics.FileVersionInfo]::GetVersionInfo((Join-Path $SourceApp 'SPCStar.Api.dll')).ProductVersion
if (-not $ExpectedVersion) { throw 'The package software version is missing.' }

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Open PowerShell as Administrator and run the update script again."
}

$serviceNamesToRemove = @($ServiceName, "SPC-Star", "SPC-Star Server") | Select-Object -Unique
Test-SpcStarUpdateTarget -InstallApp $InstallApp -DataRoot $DataRoot -ServiceNames $serviceNamesToRemove
if (-not (Test-Path -LiteralPath (Join-Path $PackageRoot 'maintenance\corrections.json') -PathType Leaf)) {
    throw 'Missing correction manifest. Nothing has been stopped or changed.'
}
& $ConfigurationCorrection (Join-Path $DataRoot 'spcstar.db') $Port --check
if ($LASTEXITCODE -ne 0) { throw 'Configuration preflight failed. Nothing has been stopped or changed.' }
New-Item -ItemType Directory -Force -Path $BackupRoot, $LogRoot, $ArchiveRoot, $QuarantineRoot | Out-Null

foreach ($name in $serviceNamesToRemove) {
    if (-not (Get-Service -Name $name -ErrorAction SilentlyContinue)) {
        continue
    }

    Stop-Service -Name $name -ErrorAction SilentlyContinue
    for ($attempt = 1; $attempt -le 20; $attempt++) {
        $service = Get-Service -Name $name -ErrorAction SilentlyContinue
        if (-not $service -or $service.Status -eq "Stopped") {
            break
        }
        Start-Sleep -Seconds 1
    }

    & sc.exe delete $name | Out-Null
    for ($attempt = 1; $attempt -le 20; $attempt++) {
        if (-not (Get-Service -Name $name -ErrorAction SilentlyContinue)) {
            break
        }
        Start-Sleep -Seconds 1
    }
}

if (Get-ScheduledTask -TaskName $LegacyTaskName -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $LegacyTaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $LegacyTaskName -Confirm:$false -ErrorAction SilentlyContinue
}
$targetExe = [IO.Path]::GetFullPath((Join-Path $InstallApp 'SPCStar.Api.exe'))
Get-CimInstance Win32_Process -Filter "Name='SPCStar.Api.exe'" |
    Where-Object { [string]::Equals($_.ExecutablePath, $targetExe, [StringComparison]::OrdinalIgnoreCase) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Seconds 2
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    throw "Port $Port is still in use. Stop SPC-Star before applying this update. No database update was attempted."
}

$stamp = Get-Date -Format "MMddyy HHmmss"
$preUpdateBackup = Join-Path $BackupRoot "Pre Update $stamp"
New-Item -ItemType Directory -Force -Path $preUpdateBackup | Out-Null
if (Test-Path -LiteralPath $InstallApp -PathType Container) {
    Copy-Item -LiteralPath $InstallApp -Destination (Join-Path $preUpdateBackup 'app') -Recurse -Force
}
if (Test-Path -LiteralPath $CompleteMarker) {
    Move-Item -LiteralPath $CompleteMarker -Destination (Join-Path $preUpdateBackup 'PREVIOUS-UPDATE-COMPLETE.txt')
}

foreach ($file in @(
    (Join-Path $DataRoot "spcstar.db"),
    (Join-Path $DataRoot "spcstar.db-shm"),
    (Join-Path $DataRoot "spcstar.db-wal"),
    (Join-Path $DataRoot "spcstar.sessions.db"),
    (Join-Path $DataRoot "spcstar.sessions.db-shm"),
    (Join-Path $DataRoot "spcstar.sessions.db-wal"),
    (Join-Path $DataRoot "spcstar-data.json")
)) {
    if (Test-Path -LiteralPath $file) {
        Copy-Item -LiteralPath $file -Destination $preUpdateBackup -Force
    }
}

robocopy $SourceApp $InstallApp /MIR /NFL /NDL /NP /R:2 /W:2
$copyCode = $LASTEXITCODE
if ($copyCode -gt 7) {
    throw "App copy failed with robocopy exit code $copyCode."
}

$installedExe = Join-Path $InstallApp "SPCStar.Api.exe"


function Quote-ServiceArgument {
    param([string]$Value)
    return '"' + ($Value -replace '"', '\"') + '"'
}

$serviceArguments = @(
    "--urls", "http://0.0.0.0:$Port",
    "--SPCStar:DatabasePath", (Join-Path $DataRoot "spcstar.db"),
    "--SPCStar:DataPath", (Join-Path $DataRoot "spcstar-data.json"),
    "--SPCStar:ArchivePath", $ArchiveRoot,
    "--SPCStar:BackupPath", $BackupRoot,
    "--SPCStar:QuarantinePath", $QuarantineRoot
)
$binaryPath = (Quote-ServiceArgument $installedExe) + " " + (($serviceArguments | ForEach-Object { Quote-ServiceArgument $_ }) -join " ")

$ruleName = "SPC-Star TCP $Port"
if (-not (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port | Out-Null
}

New-Service -Name $ServiceName -DisplayName "SPC-Star" -BinaryPathName $binaryPath -StartupType Automatic | Out-Null
& sc.exe failure $ServiceName reset= 60 actions= restart/60000/restart/60000/restart/60000 | Out-Null

& $ConfigurationCorrection (Join-Path $DataRoot 'spcstar.db') $Port
if ($LASTEXITCODE -ne 0) {
    throw 'Approved configuration correction failed. Retain the error and pre-update backup; the service has not been started.'
}
Start-Service -Name $ServiceName
Wait-SpcStarReady -Port $Port -ServiceName $ServiceName -AppLog $AppLog
$runningVersion = (Invoke-RestMethod -Uri "http://localhost:$Port/health").version
if ($runningVersion -ne $ExpectedVersion) {
    throw "Installed version mismatch. Expected $ExpectedVersion; running $runningVersion."
}

@"
SPC-Star update completed.
Version: $runningVersion
Completed: $(Get-Date -Format s)
App: $InstallApp
Data preserved: $DataRoot
Backup: $preUpdateBackup
Setup workbook imported: False. Targeted 1.4.8 configuration corrections applied.
Users, passwords, machines and history preserved. Only approved configuration corrections applied; see IT-READ-ME.txt.
Server URL: http://localhost:$Port/
Windows service: $ServiceName
"@ | Set-Content -LiteralPath $CompleteMarker -Encoding ASCII

Write-Host "SPC-Star update complete."
Write-Host "Installed version: $runningVersion"
