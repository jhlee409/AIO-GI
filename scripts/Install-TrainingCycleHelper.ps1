param([string]$AppOrigin = 'https://amcgi-bulletin.web.app', [string]$ApiOrigin = '')
$ErrorActionPreference = 'Stop'
if ($AppOrigin -notmatch '^https://amcgi-bulletin\.(web\.app|firebaseapp\.com)$' -and $AppOrigin -notmatch '^http://(127\.0\.0\.1|localhost):\d+$') { throw 'Unapproved application origin.' }
if (!$ApiOrigin) { $ApiOrigin = if ($AppOrigin.StartsWith('http://')) { $AppOrigin } else { 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app' } }
if (($AppOrigin.StartsWith('http://') -and $ApiOrigin -notmatch '^http://(127\.0\.0\.1|localhost):\d+$') -or (!$AppOrigin.StartsWith('http://') -and $ApiOrigin -ne 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app')) { throw 'Unapproved API origin.' }
$projectRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$powershellPath = Join-Path $env:ProgramFiles 'PowerShell\7\pwsh.exe'
if (!(Test-Path -LiteralPath $powershellPath -PathType Leaf)) { $powershellPath = (Get-Command pwsh -ErrorAction Stop).Source }
$scriptPath = Join-Path $projectRoot 'scripts\Start-TrainingCycleHelper.ps1'
$nodePath = (& (Get-Command node -ErrorAction Stop).Source (Join-Path $projectRoot 'scripts\toolchain.mjs') node-path-base64 | Select-Object -Last 1)
if ($LASTEXITCODE -ne 0 -or !$nodePath) { throw 'Run npm run setup:pc before installing the helper.' }
$NodePath = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($NodePath.Trim()))
$launcherSource = Join-Path $projectRoot 'scripts\TrainingCycleHelperLauncher.cs'
$launcherId = (Get-FileHash -LiteralPath $launcherSource -Algorithm SHA256).Hash.ToLowerInvariant()
$launcherDirectory = Join-Path $env:LOCALAPPDATA ('AIO-GI\TrainingCycleHelper\' + $launcherId)
$launcherPath = Join-Path $launcherDirectory 'TrainingCycleHelperLauncher.exe'
if (!(Test-Path -LiteralPath $launcherPath -PathType Leaf)) {
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    if (!(Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'Windows .NET Framework compiler not found.' }
    New-Item -ItemType Directory -Path $launcherDirectory -Force | Out-Null
    $candidate = Join-Path $launcherDirectory ('launcher-' + [guid]::NewGuid().ToString('N') + '.exe')
    try {
        & $compiler /nologo /target:winexe /platform:x64 /optimize+ /utf8output ("/out:" + $candidate) $launcherSource
        if ($LASTEXITCODE -ne 0) { throw 'Could not compile the console-free helper launcher.' }
        Move-Item -LiteralPath $candidate -Destination $launcherPath -ErrorAction Stop
    } finally {
        if (Test-Path -LiteralPath $candidate) { Remove-Item -LiteralPath $candidate -Force }
    }
}
$arguments = (@($powershellPath, $scriptPath, $AppOrigin, $ApiOrigin, $nodePath) | ForEach-Object { '"' + $_ + '"' }) -join ' '
$pcSettingsJson = & $nodePath (Join-Path $projectRoot 'scripts\workstation-settings.mjs') --show-base64
if ($LASTEXITCODE -ne 0) { throw 'Configure this PC with npm run backup:configure before installing the helper.' }
$pcSettings = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(($pcSettingsJson -join "").Trim())) | ConvertFrom-Json
$existing = Get-ScheduledTask -TaskName 'AIO-GI-Training-Cycle-Helper' -ErrorAction SilentlyContinue
if ($existing -and @($existing.Actions | Where-Object { $_.Arguments -notlike ('*' + $scriptPath + '*') }).Count -gt 0) { throw 'A different task already uses this name.' }
$existingHealth = $null
try { $existingHealth = Invoke-RestMethod -Uri 'http://127.0.0.1:3192/health' -Headers @{Origin=$AppOrigin} -TimeoutSec 2 } catch { }
if ($existingHealth) {
    if ($existingHealth.service -ne 'aio-gi-training-cycle' -or $existingHealth.busy -ne $false) { throw 'The helper is busy or the listener is unknown. Do not restart it.' }
    if ($existingHealth.backupProtocolVersion -eq 4 -and $existingHealth.archiveCsvVersion -eq 1 -and $existingHealth.archiveJoiningVersion -eq 1 -and $existingHealth.localSettingsVersion -eq 1 -and $existingHealth.destination -eq $pcSettings.destination -and $existingHealth.apiOrigin -eq $ApiOrigin -and $existing -and @($existing.Triggers).Count -ge 2 -and $existing.Actions.Execute -eq $launcherPath -and $existing.Actions.Arguments -eq $arguments) {
        'The current helper and automatic startup are already verified.'
        exit 0
    }
    $listeners = @(Get-NetTCPConnection -LocalPort 3192 -State Listen -ErrorAction Stop)
    if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne '127.0.0.1') { throw 'Unexpected backup helper listener.' }
    $helperProcess = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $listeners[0].OwningProcess)
    $expectedScript = Join-Path $projectRoot 'scripts\training-cycle-helper.mjs'
    if ($helperProcess.Name -ne 'node.exe' -or !$helperProcess.CommandLine.Contains($expectedScript)) { throw 'The listener is not the installed AIO-GI backup helper.' }
    Stop-ScheduledTask -TaskName 'AIO-GI-Training-Cycle-Helper' -ErrorAction Stop
    if (Get-Process -Id $helperProcess.ProcessId -ErrorAction SilentLyContinue) { Stop-Process -Id $helperProcess.ProcessId -ErrorAction Stop }
    $existing = Get-ScheduledTask -TaskName 'AIO-GI-Training-Cycle-Helper' -ErrorAction SilentlyContinue
}
if ($existing -and $existing.State -eq 'Running') { throw 'The helper is starting or busy. Do not replace a running task.' }
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute $launcherPath -Argument $arguments -WorkingDirectory $projectRoot
$trigger = @((New-ScheduledTaskTrigger -AtLogOn -User $identity), (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)))
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'AIO-GI-Training-Cycle-Helper' -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
    -Description 'Loopback helper: backs up and verifies a training cycle only after an authenticated administrator presses reset.' -Force | Out-Null
Enable-ScheduledTask -TaskName 'AIO-GI-Training-Cycle-Helper' | Out-Null
Start-ScheduledTask -TaskName 'AIO-GI-Training-Cycle-Helper'
for ($attempt = 0; $attempt -lt 20; $attempt++) {
    try {
        $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3192/health' -Headers @{Origin=$AppOrigin} -TimeoutSec 2
        if ($health.service -eq 'aio-gi-training-cycle' -and $health.backupProtocolVersion -eq 4 -and $health.archiveCsvVersion -eq 1 -and $health.archiveJoiningVersion -eq 1 -and $health.localSettingsVersion -eq 1 -and $health.destination -eq $pcSettings.destination -and $health.appOrigin -eq $AppOrigin -and $health.apiOrigin -eq $ApiOrigin) {
            'Installed and verified per-user loopback helper. Startup does not export data or reset records.'
            exit 0
        }
    } catch { Start-Sleep -Milliseconds 500 }
}
throw 'Helper was registered but its local health check failed. Inspect the helper logs before using reset.'
