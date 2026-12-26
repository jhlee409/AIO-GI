param([string]$AppOrigin = 'https://amcgi-bulletin.web.app', [string]$ApiOrigin = '', [string]$NodePath = '')
$ErrorActionPreference = 'Stop'
if ($AppOrigin -notmatch '^https://amcgi-bulletin\.(web\.app|firebaseapp\.com)$' -and $AppOrigin -notmatch '^http://(127\.0\.0\.1|localhost):\d+$') { throw 'Unapproved application origin.' }
if (!$ApiOrigin) { $ApiOrigin = if ($AppOrigin.StartsWith('http://')) { $AppOrigin } else { 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app' } }
if (($AppOrigin.StartsWith('http://') -and $ApiOrigin -notmatch '^http://(127\.0\.0\.1|localhost):\d+$') -or (!$AppOrigin.StartsWith('http://') -and $ApiOrigin -ne 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app')) { throw 'Unapproved API origin.' }
$projectRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
if (!$NodePath) { $NodePath = (Get-Command node -ErrorAction Stop).Source }
if (!(Test-Path -LiteralPath $NodePath -PathType Leaf)) { throw 'Node executable not found.' }
$scriptPath = Join-Path $projectRoot 'scripts\training-cycle-helper.mjs'
$health = $null
try { $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3192/health' -Headers @{Origin=$AppOrigin} -TimeoutSec 2 } catch { }
if ($health) {
    if ($health.service -eq 'aio-gi-training-cycle' -and $health.backupProtocolVersion -eq 3 -and $health.apiOrigin -eq $ApiOrigin -and $health.appOrigin -eq $AppOrigin) { exit 0 }
    throw 'An older or unrecognized helper occupies the local port. Use the installer after confirming it is idle.'
}
$logRoot = Join-Path $projectRoot '.local\training-cycle-helper'
New-Item -ItemType Directory -Path $logRoot -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$arguments = '--experimental-strip-types "' + $scriptPath + '" --app-origin "' + $AppOrigin + '" --api-origin "' + $ApiOrigin + '"'
$process = Start-Process -FilePath $NodePath -ArgumentList $arguments -WorkingDirectory $projectRoot -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logRoot ('helper-output-' + $stamp + '.log')) -RedirectStandardError (Join-Path $logRoot ('helper-error-' + $stamp + '.log')) -PassThru -Wait
exit $process.ExitCode
