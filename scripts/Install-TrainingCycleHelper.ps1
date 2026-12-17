param([string]$AppOrigin = 'https://amcgi-bulletin.web.app')
$ErrorActionPreference = 'Stop'
if ($AppOrigin -notmatch '^https://amcgi-bulletin\.(web\.app|firebaseapp\.com)$' -and $AppOrigin -notmatch '^http://(127\.0\.0\.1|localhost):\d+$') { throw 'Unapproved application origin.' }
$projectRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$powershellPath = (Get-Command pwsh -ErrorAction Stop).Source
$scriptPath = Join-Path $projectRoot 'scripts\Start-TrainingCycleHelper.ps1'
$arguments = '-NoProfile -WindowStyle Hidden -File "' + $scriptPath + '" -AppOrigin "' + $AppOrigin + '"'
$existing = Get-ScheduledTask -TaskName 'AIO-GI-Training-Cycle-Helper' -ErrorAction SilentlyContinue
if ($existing -and @($existing.Actions | Where-Object { $_.Arguments -notlike ('*' + $scriptPath + '*') }).Count -gt 0) { throw 'A different task already uses this name.' }
if ($existing -and $existing.State -eq 'Running') { throw 'The helper is already running. Do not restart it during an active reset.' }
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute $powershellPath -Argument $arguments -WorkingDirectory $projectRoot
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'AIO-GI-Training-Cycle-Helper' -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
    -Description 'Loopback helper: backs up and verifies a training cycle only after an authenticated administrator presses reset.' -Force | Out-Null
Start-ScheduledTask -TaskName 'AIO-GI-Training-Cycle-Helper'
'Installed per-user loopback helper. Startup does not export data or reset records.'
