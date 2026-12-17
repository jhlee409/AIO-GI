param([string]$AppOrigin = 'https://amcgi-bulletin.web.app')
$ErrorActionPreference = 'Stop'
if ($AppOrigin -notmatch '^https://amcgi-bulletin\.(web\.app|firebaseapp\.com)$' -and $AppOrigin -notmatch '^http://(127\.0\.0\.1|localhost):\d+$') { throw 'Unapproved application origin.' }
$projectRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$nodePath = (Get-Command node -ErrorAction Stop).Source
$scriptPath = Join-Path $projectRoot 'scripts\training-cycle-helper.mjs'
$logRoot = Join-Path $projectRoot '.local\training-cycle-helper'
New-Item -ItemType Directory -Path $logRoot -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$arguments = '--experimental-strip-types "' + $scriptPath + '" --app-origin "' + $AppOrigin + '"'
$process = Start-Process -FilePath $nodePath -ArgumentList $arguments -WorkingDirectory $projectRoot -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logRoot ('helper-output-' + $stamp + '.log')) -RedirectStandardError (Join-Path $logRoot ('helper-error-' + $stamp + '.log')) -PassThru -Wait
exit $process.ExitCode
