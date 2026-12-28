param([switch]$ForMaintenance, [string]$AppOrigin = 'https://amcgi-bulletin.web.app')
$ErrorActionPreference = 'Stop'
if ($AppOrigin -notmatch '^https://amcgi-bulletin\.(web\.app|firebaseapp\.com)$' -and $AppOrigin -notmatch '^http://(127\.0\.0\.1|localhost):\d+$') { throw 'Unapproved application origin.' }
$root = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$name = 'AIO-GI-Training-Cycle-Helper'
$task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if (!$task) { return }
$script = Join-Path $root 'scripts\Start-TrainingCycleHelper.ps1'
if (@($task.Actions | Where-Object { $_.Arguments -notlike ('*' + $script + '*') }).Count) { throw 'Another checkout owns this helper. Do not stop it.' }
$health = $null
try { $health = Invoke-RestMethod 'http://127.0.0.1:3192/health' -Headers @{Origin=$AppOrigin} -TimeoutSec 3 } catch { }
$listener = @(Get-NetTCPConnection -LocalPort 3192 -State Listen -ErrorAction SilentlyContinue)
if ($listener.Count) {
    if (!$health -or $health.service -ne 'aio-gi-training-cycle' -or $health.busy -or $listener.Count -ne 1 -or $listener[0].LocalAddress -ne '127.0.0.1') { throw 'The helper is busy or the listener is unknown.' }
    $process = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $listener[0].OwningProcess)
    if ($process.Name -ne 'node.exe' -or $process.CommandLine -notlike ('*' + (Join-Path $root 'scripts\training-cycle-helper.mjs') + '*')) { throw 'Unexpected helper process.' }
}
if ($ForMaintenance) { Disable-ScheduledTask -TaskName $name | Out-Null }
Stop-ScheduledTask -TaskName $name
if ($listener.Count -and (Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue)) {
    & taskkill.exe /PID $process.ProcessId /T /F | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not stop the verified idle helper.' }
}
'Only the verified idle backup helper was stopped. Reinstall it after maintenance.'
