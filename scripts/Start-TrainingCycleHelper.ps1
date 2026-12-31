param([string]$AppOrigin = 'https://amcgi-bulletin.web.app', [string]$ApiOrigin = '', [string]$NodePath = '')
$ErrorActionPreference = 'Stop'
if ($AppOrigin -notmatch '^https://amcgi-bulletin\.(web\.app|firebaseapp\.com)$' -and $AppOrigin -notmatch '^http://(127\.0\.0\.1|localhost):\d+$') { throw 'Unapproved application origin.' }
if (!$ApiOrigin) { $ApiOrigin = if ($AppOrigin.StartsWith('http://')) { $AppOrigin } else { 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app' } }
if (($AppOrigin.StartsWith('http://') -and $ApiOrigin -notmatch '^http://(127\.0\.0\.1|localhost):\d+$') -or (!$AppOrigin.StartsWith('http://') -and $ApiOrigin -ne 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app')) { throw 'Unapproved API origin.' }
$projectRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
if (!$NodePath) { $NodePath = (& (Get-Command node -ErrorAction Stop).Source (Join-Path $projectRoot 'scripts\toolchain.mjs') node-path-base64 | Select-Object -Last 1)
if ($LASTEXITCODE -ne 0 -or !$NodePath) { throw 'Run npm run setup:pc before installing the helper.' }
$NodePath = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($NodePath.Trim())) }
if (!(Test-Path -LiteralPath $NodePath -PathType Leaf)) { throw 'Node executable not found.' }
$requiredNode = (Get-Content -LiteralPath (Join-Path $projectRoot 'config\development-toolchain.json') -Raw | ConvertFrom-Json).node
if ((& $NodePath --version) -ne ('v' + $requiredNode)) { throw 'Run npm run setup:pc and reinstall the helper for the pinned Node version.' }
$scriptPath = Join-Path $projectRoot 'scripts\training-cycle-helper.mjs'
$pcSettingsJson = & $nodePath (Join-Path $projectRoot 'scripts\workstation-settings.mjs') --show-base64
if ($LASTEXITCODE -ne 0) { throw 'Configure this PC with npm run backup:configure before installing the helper.' }
$pcSettings = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(($pcSettingsJson -join "").Trim())) | ConvertFrom-Json
$health = $null
try { $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3192/health' -Headers @{Origin=$AppOrigin} -TimeoutSec 2 } catch { }
if ($health) {
    if ($health.service -eq 'aio-gi-training-cycle' -and $health.backupProtocolVersion -eq 4 -and $health.archiveCsvVersion -eq 1 -and $health.archiveJoiningVersion -eq 1 -and $health.localSettingsVersion -eq 1 -and $health.destination -eq $pcSettings.destination -and $health.apiOrigin -eq $ApiOrigin -and $health.appOrigin -eq $AppOrigin) { exit 0 }
    throw 'An older or unrecognized helper occupies the local port. Use the installer after confirming it is idle.'
}
$logRoot = Join-Path $projectRoot '.local\training-cycle-helper'
New-Item -ItemType Directory -Path $logRoot -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$startInfo = [System.Diagnostics.ProcessStartInfo]::new($NodePath)
$startInfo.WorkingDirectory = $projectRoot
$startInfo.UseShellExecute = $false
$startInfo.CreateNoWindow = $true
$startInfo.RedirectStandardOutput = $true
$startInfo.RedirectStandardError = $true
foreach ($argument in @('--experimental-strip-types', $scriptPath, '--app-origin', $AppOrigin, '--api-origin', $ApiOrigin)) {
    $startInfo.ArgumentList.Add($argument)
}
$outputLog = [System.IO.File]::Create((Join-Path $logRoot ('helper-output-' + $stamp + '.log')))
$errorLog = $null
$process = $null
try {
    $errorLog = [System.IO.File]::Create((Join-Path $logRoot ('helper-error-' + $stamp + '.log')))
    $process = [System.Diagnostics.Process]::Start($startInfo)
    $outputCopy = $process.StandardOutput.BaseStream.CopyToAsync($outputLog)
    $errorCopy = $process.StandardError.BaseStream.CopyToAsync($errorLog)
    $process.WaitForExit()
    $outputCopy.GetAwaiter().GetResult()
    $errorCopy.GetAwaiter().GetResult()
    $exitCode = $process.ExitCode
} finally {
    if ($process) { $process.Dispose() }
    if ($errorLog) { $errorLog.Dispose() }
    $outputLog.Dispose()
}
exit $exitCode
