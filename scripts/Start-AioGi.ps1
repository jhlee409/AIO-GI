param([switch]$CheckOnly, [switch]$PrepareDevelopment, [switch]$Development, [ValidateRange(1,65535)][int]$DevelopmentPort = 3000)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$OutputEncoding = [Console]::OutputEncoding
$projectRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$toolchain = Join-Path $projectRoot 'scripts\toolchain.mjs'
$versions = Get-Content -LiteralPath (Join-Path $projectRoot 'config\development-toolchain.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$site = 'https://amcgi-bulletin.web.app'
$api = 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app'

function Get-PortableNodeName {
    $architecture = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    $arch = switch ($architecture) {
        'AMD64' { 'x64' }
        'ARM64' { 'arm64' }
        default { throw 'Windows x64 또는 ARM64에서만 고정 Node.js를 자동 준비할 수 있습니다.' }
    }
    if ($versions.node -notmatch '^\d+\.\d+\.\d+$') { throw '고정 Node.js 버전 설정을 확인하세요.' }
    return "node-v$($versions.node)-win-$arch"
}

function Find-Node {
    $candidates = @()
    if ($env:LOCALAPPDATA) {
        $stateFile = Join-Path $env:LOCALAPPDATA 'AIO-GI\toolchains\current.json'
        if (Test-Path -LiteralPath $stateFile -PathType Leaf) {
            try { $candidates += (Get-Content -LiteralPath $stateFile -Raw -Encoding UTF8 | ConvertFrom-Json).nodePath } catch { }
        }
        try { $candidates += (Join-Path (Join-Path (Join-Path $env:LOCALAPPDATA 'AIO-GI\toolchains') (Get-PortableNodeName)) 'node.exe') } catch { }
    }
    $command = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { $candidates += $command.Source }
    if ($env:ProgramFiles) { $candidates += (Join-Path $env:ProgramFiles 'nodejs\node.exe') }
    foreach ($candidate in $candidates) {
        if ($candidate -isnot [string] -or [string]::IsNullOrWhiteSpace($candidate)) { continue }
        try {
            if (!(Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
            $actual = (& $candidate --version 2>$null | Out-String).Trim()
            if ($LASTEXITCODE -eq 0 -and $actual -match '^v(\d+)\.' -and [int]$Matches[1] -ge 18) { return $candidate }
        } catch { }
    }
    return $null
}

function Require-Node {
    $node = Find-Node
    if (!$node) {
        throw 'Node.js가 아직 준비되지 않았습니다. 시작 메뉴의 개발 PC 준비를 실행하세요.'
    }
    return $node
}

function Install-PortableNode([string]$ToolRoot) {
    $name = Get-PortableNodeName
    $archiveName = "$name.zip"
    $baseUri = "https://nodejs.org/dist/v$($versions.node)/"
    $destination = Join-Path $ToolRoot $name
    $stage = Join-Path $ToolRoot ('bootstrap-' + [Guid]::NewGuid().ToString('N'))
    $null = New-Item -ItemType Directory -Path $stage
    $archive = Join-Path $stage $archiveName
    $checksumFile = Join-Path $stage 'SHASUMS256.txt'
    $oldProgress = $ProgressPreference
    $oldTls = [Net.ServicePointManager]::SecurityProtocol
    try {
        $ProgressPreference = 'SilentlyContinue'
        [Net.ServicePointManager]::SecurityProtocol = $oldTls -bor [Net.SecurityProtocolType]::Tls12
        Write-Host ('설치된 Node.js가 없어 공식 고정 버전을 준비합니다: ' + $versions.node)
        Invoke-WebRequest -Uri ($baseUri + 'SHASUMS256.txt') -UseBasicParsing -OutFile $checksumFile -TimeoutSec 60
        $pattern = '^([a-fA-F0-9]{64})\s+\*?' + [regex]::Escape($archiveName) + '$'
        $checksumLines = @(Get-Content -LiteralPath $checksumFile | Where-Object { [regex]::IsMatch($_, $pattern) })
        if ($checksumLines.Count -ne 1) { throw '공식 Node.js SHA256 항목을 찾지 못했습니다.' }
        $expected = [regex]::Match($checksumLines[0], $pattern).Groups[1].Value
        Invoke-WebRequest -Uri ($baseUri + $archiveName) -UseBasicParsing -OutFile $archive -TimeoutSec 300
        $sha = [Security.Cryptography.SHA256]::Create()
        $stream = [IO.File]::OpenRead($archive)
        try { $actualHash = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '') }
        finally { $stream.Dispose(); $sha.Dispose() }
        if ($actualHash -ne $expected) { throw 'Node.js 아카이브 SHA256 검증 실패. 설치하지 않았습니다.' }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory($archive, $stage)
        $extracted = Join-Path $stage $name
        $node = Join-Path $extracted 'node.exe'
        $npmCli = Join-Path $extracted 'node_modules\npm\bin\npm-cli.js'
        if (!(Test-Path -LiteralPath $node -PathType Leaf) -or !(Test-Path -LiteralPath $npmCli -PathType Leaf)) { throw '공식 Node.js/npm 아카이브의 구성이 올바르지 않습니다.' }
        $actualNode = (& $node --version | Out-String).Trim()
        if ($LASTEXITCODE -ne 0 -or $actualNode -ne ('v' + $versions.node)) { throw 'Node.js 고정 버전 검증 실패.' }
        $actualNpm = (& $node $npmCli --version | Out-String).Trim()
        if ($LASTEXITCODE -ne 0 -or $actualNpm -ne $versions.npm) { throw 'npm 고정 버전 검증 실패.' }
        $recovery = $null
        if (Test-Path -LiteralPath $destination) {
            $recovery = $destination + '-previous-' + [Guid]::NewGuid().ToString('N')
            [IO.Directory]::Move($destination, $recovery)
        }
        try { [IO.Directory]::Move($extracted, $destination) }
        catch { if ($recovery) { [IO.Directory]::Move($recovery, $destination) }; throw }
        Write-Host ('공식 SHA256 및 버전 검증 완료: Node.js ' + $versions.node + ' / npm ' + $versions.npm) -ForegroundColor Green
        return (Join-Path $destination 'node.exe')
    } finally {
        $ProgressPreference = $oldProgress
        [Net.ServicePointManager]::SecurityProtocol = $oldTls
        if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
    }
}

function Invoke-Toolchain([string]$Node, [string[]]$Arguments) {
    & $Node $toolchain @Arguments
    if ($LASTEXITCODE -ne 0) { throw '작업이 완료되지 않았습니다. 위 메시지를 확인하세요. 다음 단계는 실행하지 않았습니다.' }
}

function Get-DevelopmentReadiness([string]$Node) {
    $stateFile = Join-Path $env:LOCALAPPDATA 'AIO-GI\toolchains\current.json'
    if ($Node) {
        try {
            $json = (& $Node $toolchain status | Out-String).Trim()
            if ($LASTEXITCODE -ne 0) { throw 'Status failed' }
            $value = $json | ConvertFrom-Json
            if ($value.schemaVersion -ne 1 -or $value.needsSetup -isnot [bool] -or $value.toolsReady -isnot [bool] -or $value.dependenciesReady -isnot [bool]) { throw 'Invalid status' }
            return $value
        } catch { }
    }
    [PSCustomObject]@{
        schemaVersion = 1
        firstUse = !(Test-Path -LiteralPath $stateFile -PathType Leaf)
        toolsReady = $false
        dependenciesReady = $false
        needsSetup = $true
        expected = [PSCustomObject]@{ node = $versions.node; npm = $versions.npm; firebase = $versions.firebase }
        actual = [PSCustomObject]@{ node = $null; npm = $null; firebase = $null }
        issues = @($(if ($Node) { 'tools.status-failed' } else { 'tools.node-unavailable' }))
        dependencyMismatches = @()
    }
}

function Get-PCStatus {
    $node = Find-Node
    $settingsPath = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'AIO-GI\training-cycle.json' } else { $null }
    $destination = $null
    $settingsState = '미설정'
    if ($settingsPath -and (Test-Path -LiteralPath $settingsPath -PathType Leaf)) {
        try {
            $settings = Get-Content -LiteralPath $settingsPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($settings.schemaVersion -ne 1 -or $settings.destination -notmatch '^(?:[A-Za-z]:[\\/]|\\\\)' -or $settings.destination -match '[\x00-\x1f]') { throw 'Invalid settings' }
            $destination = $settings.destination
            $settingsState = '설정됨'
        } catch { $settingsState = '설정 확인 필요' }
    }
    $helperState = '연결 안 됨'
    try {
        $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3192/health' -Headers @{ Origin = $site } -TimeoutSec 2
        if ($health.service -eq 'aio-gi-training-cycle' -and $health.version -eq 2 -and $health.backupProtocolVersion -eq 4 -and $health.archiveCsvVersion -eq 1 -and $health.archiveJoiningVersion -eq 1 -and $health.localSettingsVersion -eq 1 -and $health.appOrigin -eq $site -and $health.apiOrigin -eq $api -and $destination -and $health.destination -eq $destination) {
            if ($health.busy -eq $true) { $helperState = '연결됨 / 작업 진행 중' }
            elseif ($health.busy -eq $false) { $helperState = '연결됨 / 대기 중' }
            else { $helperState = '연결 정보 확인 필요' }
        } else { $helperState = '연결 정보 확인 필요' }
    } catch { }
    $envState = if (Test-Path -LiteralPath (Join-Path $projectRoot '.env.local') -PathType Leaf) { '있음 (설정값 검증은 별도)' } else { '없음 (개발 전에 설정 필요)' }
    $pwsh = Get-Command pwsh.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    [PSCustomObject][ordered]@{
        projectRoot = $projectRoot
        nodeAvailable = [bool]$node
        nodePath = $node
        requiredNode = $versions.node
        development = Get-DevelopmentReadiness -Node $node
        environment = $envState
        backupSettings = $settingsState
        backupDestination = $destination
        helper = $helperState
        powerShell7Available = [bool]$pwsh
        recordsChanged = $false
    }
}

function Show-PCStatus {
    $status = Get-PCStatus
    Write-Host ('프로젝트: ' + $status.projectRoot)
    Write-Host ('Node.js: ' + $(if ($status.nodeAvailable) { '사용 가능 / 고정 도구 검사는 아래 결과 참조' } else { '미설치 / 시작 시 자동 준비 안내' }))
    Write-Host ('개발 환경 파일: ' + $status.environment)
    Write-Host ('백업 폴더: ' + $(if ($status.backupDestination) { $status.backupDestination } else { $status.backupSettings }))
    Write-Host ('백업 도우미: ' + $status.helper)
    if ($status.nodeAvailable) {
        Write-Host ''
        Write-Host '고정 버전·설치 상태 검사 (설정값이나 학습 기록을 변경하지 않습니다):'
        Invoke-Toolchain -Node $status.nodePath -Arguments @('check')
    }
}

function Initialize-DevelopmentPC([switch]$Confirmed) {
    Write-Host '고정 개발 도구와 필요한 프로젝트 의존성을 인터넷에서 준비합니다.'
    Write-Host '실행 중인 개발 서버는 먼저 정상 종료하세요. 확인된 유휴 백업 도우미만 필요 시 잠시 중지·복원합니다.'
    if (!$Confirmed -and (Read-Host '준비할까요? [Y/N]') -notmatch '^[yY]$') { return }
    # A per-user exclusive file handle also serializes automatic and menu preparation.
    $lockRoot = Join-Path $env:LOCALAPPDATA 'AIO-GI\toolchains'
    New-Item -ItemType Directory -Path $lockRoot -Force | Out-Null
    try {
        $lease = [IO.File]::Open((Join-Path $lockRoot 'development-preparation.lock'), [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
    } catch { throw '이 PC의 다른 환경 준비 작업이 진행 중입니다. 완료 후 다시 실행하세요.' }
    $restoreHelper = $false
    $pwsh = $null
    $helperAppOrigin = $site
    $helperApiOrigin = $api
    $oldPath = $env:PATH
    try {
        $node = Find-Node
        if (!$node) { $node = Install-PortableNode -ToolRoot $lockRoot }
        $before = Get-DevelopmentReadiness -Node $node
        if (!$before.needsSetup) { Write-Host '고정 도구와 라이브러리가 이미 준비되어 있습니다.'; return }
        $installDependencies = !$before.dependenciesReady
        $previousNode = $node
        if (!$before.toolsReady) { Invoke-Toolchain -Node $node -Arguments @('setup') }
        $node = Require-Node
        $env:PATH = (Split-Path -Parent $node) + ';' + $oldPath
        if ($installDependencies -or $node -ne $previousNode) {
            $task = Get-ScheduledTask -TaskName 'AIO-GI-Training-Cycle-Helper' -ErrorAction SilentlyContinue
            if ($task -and $task.State -ne 'Disabled') {
                $pwsh = Get-Command pwsh.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
                if (!$pwsh) { throw '기존 백업 도우미를 보호하기 위해 준비를 중단했습니다. PowerShell 7 설치 후 다시 실행하세요.' }
                # Preserve the installed helper's approved origin pair, including local-development mode.
                $action = @($task.Actions) | Select-Object -First 1
                if ($action -and $action.Arguments) {
                    $arguments = @([regex]::Matches([string]$action.Arguments, '"([^"]*)"') | ForEach-Object { $_.Groups[1].Value })
                    if ($arguments.Count -eq 5 -and $arguments[1] -eq (Join-Path $projectRoot 'scripts\Start-TrainingCycleHelper.ps1')) {
                        $helperAppOrigin = $arguments[2]
                        $helperApiOrigin = $arguments[3]
                    }
                }
                & $pwsh.Source -NoProfile -ExecutionPolicy Bypass -File (Join-Path $projectRoot 'scripts\Stop-TrainingCycleHelper.ps1') -ForMaintenance -AppOrigin $helperAppOrigin
                if ($LASTEXITCODE -ne 0) { throw '진행 중이거나 다른 설치의 도우미가 있어 준비를 중단했습니다. 기존 설정과 기록은 유지됩니다.' }
                $restoreHelper = $true
            }
        }
        if ($installDependencies) { Invoke-Toolchain -Node $node -Arguments @('install-dependencies') }
        Invoke-Toolchain -Node $node -Arguments @('check')
        $after = Get-DevelopmentReadiness -Node $node
        if ($after.needsSetup -and @($after.issues | Where-Object { $_ -match '^tools\.(?:firebase-unavailable|node-unavailable|npm-unavailable|status-failed)$' }).Count -gt 0) {
            Write-Host '도구 실행 상태를 한 번 더 확인합니다. 설치는 반복하지 않습니다.'
            Start-Sleep -Seconds 2
            $after = Get-DevelopmentReadiness -Node $node
        }
        if ($after.needsSetup) { throw ('준비 후 버전 또는 설치 상태 확인 실패: ' + ($after.issues -join ', ') + '. 문제를 확인한 후 다시 실행하세요.') }
        Write-Host '개발 도구와 프로젝트 라이브러리 준비 완료.' -ForegroundColor Green
    } finally {
        try {
            if ($restoreHelper) {
                & $pwsh.Source -NoProfile -ExecutionPolicy Bypass -File (Join-Path $projectRoot 'scripts\Install-TrainingCycleHelper.ps1') -AppOrigin $helperAppOrigin -ApiOrigin $helperApiOrigin
                if ($LASTEXITCODE -ne 0) { throw '백업 도우미 자동 대기를 복원하지 못했습니다. 도우미 상태를 확인하세요.' }
            }
        } finally { $env:PATH = $oldPath; $lease.Dispose() }
    }
}

function Start-LocalDevelopment([string[]]$Arguments = @()) {
    if (!(Find-Node)) { Initialize-DevelopmentPC -Confirmed }
    Invoke-Toolchain -Node (Require-Node) -Arguments (@('task', 'dev') + $Arguments)
}

function Show-DevelopmentSummary($Readiness) {
    foreach ($entry in @(@('Node.js', 'node'), @('npm', 'npm'), @('Firebase CLI', 'firebase'))) {
        $name = $entry[0]
        $key = $entry[1]
        $actual = $Readiness.actual.$key
        if (!$actual) { $actual = '미준비/확인 필요' }
        Write-Host ('  ' + $name + ': ' + $actual + ' / 기준 ' + $Readiness.expected.$key)
    }
    Write-Host ('  프로젝트 라이브러리: ' + $(if ($Readiness.dependenciesReady) { '잠금 파일과 일치' } else { '설치 또는 갱신 필요' }))
}

function Start-ReadinessGuide {
    Write-Host ''
    Write-Host 'AIO-GI: 이 PC의 첫 사용 여부와 개발 버전을 자동 점검합니다...' -ForegroundColor Cyan
    $status = Get-PCStatus
    $readiness = $status.development
    if ($readiness.firstUse) { Write-Host '이 사용자 PC에는 AIO-GI 개발 도구 준비 기록이 없습니다.' -ForegroundColor Yellow }
    elseif ($readiness.needsSetup) { Write-Host '이 PC의 개발 도구 또는 라이브러리에 준비가 필요합니다.' -ForegroundColor Yellow }
    else { Write-Host '개발 도구와 라이브러리 버전이 일치합니다. 재설치가 필요하지 않습니다.' -ForegroundColor Green }
    Show-DevelopmentSummary $readiness
    if ($readiness.needsSetup) {
        Write-Host '개발·배포를 담당하면 준비를 진행하세요. 일반 운영 사이트만 이용할 수도 있습니다.'
        $answer = Read-Host '지금 필요한 준비를 진행할까요? [Y=준비 / S=운영 사이트만 / N=나중에]'
        if ($answer -match '^[sS]$') { Start-Process $site | Out-Null; return }
        if ($answer -notmatch '^[yY]$') { Write-Host '준비를 건너뛰었습니다. 다음 실행 때 다시 자동 점검합니다.'; return }
        try { Initialize-DevelopmentPC -Confirmed }
        catch {
            Write-Host $_.Exception.Message -ForegroundColor Red
            Write-Host '안내된 문제를 해결한 뒤 AIO-GI 시작.cmd를 다시 실행하세요. 자동 점검부터 이어집니다.'
            return
        }
        $status = Get-PCStatus
        if ($status.development.needsSetup) { Write-Host '아직 준비가 필요합니다. 위 안내를 확인하세요.'; return }
    }
    if (!(Test-Path -LiteralPath (Join-Path $projectRoot '.env.local') -PathType Leaf)) {
        Write-Host '개발용 환경 파일이 없습니다. 실제 설정은 기존 관리자에게 전달받아야 합니다.' -ForegroundColor Yellow
        if ((Read-Host '지금 환경 파일 준비 안내를 열까요? [Y/N]') -match '^[yY]$') { Open-EnvironmentFile }
    } else { Write-Host '기존 개발 환경 파일을 유지합니다. 설정값과 계정 권한의 유효성 확인은 별도입니다.' }
    Write-Host ('백업 도우미: ' + $status.helper)
    if ($status.helper -notlike '연결됨*') {
        Write-Host '이 PC에서 교육주기 백업을 담당할 때만 도우미가 필요합니다.'
        if ((Read-Host '백업 폴더 선택과 도우미 설치를 진행할까요? [Y/N]') -match '^[yY]$') { Install-BackupHelper }
    }
    Write-Host '자동 점검 완료. 아래에서 사용할 기능을 선택하세요.' -ForegroundColor Green
}

function Open-EnvironmentFile {
    $target = Join-Path $projectRoot '.env.local'
    if (!(Test-Path -LiteralPath $target -PathType Leaf)) {
        if ((Read-Host '개발용 설정 예시를 .env.local로 복사할까요? [Y/N]') -notmatch '^[yY]$') { return }
        [IO.File]::Copy((Join-Path $projectRoot '.env.example'), $target, $false)
    }
    Write-Host '이 PC에서 사용할 설정값은 기존 관리자에게 전달받으세요. 파일을 GitHub에 올리지 마세요.'
    Start-Process notepad.exe -ArgumentList ('"' + $target + '"') | Out-Null
}

function Install-BackupHelper {
    $node = Require-Node
    $pwsh = Get-Command pwsh.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (!$pwsh) {
        Write-Host '백업 도우미에는 PowerShell 7이 필요합니다. 설치 안내를 열겠습니다.' -ForegroundColor Yellow
        Start-Process 'https://learn.microsoft.com/powershell/scripting/install/installing-powershell-on-windows' | Out-Null
        return
    }
    # Verify the existing pinned toolchain before changing any PC setting.
    Invoke-Toolchain -Node $node -Arguments @('check')
    Write-Host '이 PC에 저장할 백업 폴더를 선택한 뒤 도우미를 설치합니다. 실제 백업·초기화는 실행하지 않습니다.'
    if ((Read-Host '계속할까요? [Y/N]') -notmatch '^[yY]$') { return }
    Add-Type -AssemblyName System.Windows.Forms
    $picker = New-Object System.Windows.Forms.FolderBrowserDialog
    $picker.Description = '이 PC의 학습성과 백업 폴더를 선택하세요.'
    $picker.ShowNewFolderButton = $true
    try {
        if ($picker.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { return }
        $destination = $picker.SelectedPath
    } finally { $picker.Dispose() }
    # Reject active or unrecognized helpers before changing their on-disk setting.
    $task = Get-ScheduledTask -TaskName 'AIO-GI-Training-Cycle-Helper' -ErrorAction SilentlyContinue
    $listeners = @(Get-NetTCPConnection -LocalPort 3192 -State Listen -ErrorAction SilentlyContinue)
    if ($listeners.Count -gt 0 -and !$task) { throw '다른 설치의 도우미가 연결되어 있습니다. 담당자 확인 후 다시 설정하세요.' }
    & $pwsh.Source -NoProfile -ExecutionPolicy Bypass -File (Join-Path $projectRoot 'scripts\Stop-TrainingCycleHelper.ps1') -ForMaintenance
    if ($LASTEXITCODE -ne 0) { throw '도우미를 안전하게 중지하지 못했습니다. 백업 폴더 설정을 변경하지 않았습니다.' }
    $oldPath = $env:PATH
    try {
        $env:PATH = (Split-Path -Parent $node) + ';' + $oldPath
        & $node (Join-Path $projectRoot 'scripts\workstation-settings.mjs') --destination $destination
        if ($LASTEXITCODE -ne 0) { throw '백업 폴더를 저장하지 못했습니다. 도우미 재설치가 필요합니다.' }
        & $pwsh.Source -NoProfile -ExecutionPolicy Bypass -File (Join-Path $projectRoot 'scripts\Install-TrainingCycleHelper.ps1')
        if ($LASTEXITCODE -ne 0) { throw '도우미 설치가 완료되지 않았습니다. 위 오류를 확인하고 메뉴 5를 다시 실행하세요.' }
    } finally { $env:PATH = $oldPath }
    Show-PCStatus
}

if ($CheckOnly) {
    Get-PCStatus | ConvertTo-Json -Depth 4
    exit 0
}

if ($PrepareDevelopment) {
    Set-Location -LiteralPath $projectRoot
    Initialize-DevelopmentPC -Confirmed
    exit 0
}

if ($Development) {
    Set-Location -LiteralPath $projectRoot
    Start-LocalDevelopment -Arguments @('--hostname', '127.0.0.1', '--port', [string]$DevelopmentPort)
    exit 0
}

$originalLocation = Get-Location
try {
    Set-Location -LiteralPath $projectRoot
    try { Start-ReadinessGuide } catch { Write-Host ('자동 준비 안내: ' + $_.Exception.Message) -ForegroundColor Red }
    while ($true) {
        Write-Host ''
        Write-Host '============ AIO-GI 시작 ============' -ForegroundColor Cyan
        Write-Host '일반 운영 관리: 1번으로 접속한 뒤 관리자 계정으로 로그인하세요.'
        Write-Host 'PC 준비는 실행 직후 자동으로 안내합니다. 필요하면 3번으로 다시 확인할 수 있습니다.'
        Write-Host '이 메뉴는 교육주기 초기화·기록 삭제·운영 배포를 실행하지 않습니다.'
        Write-Host ''
        Write-Host '1. AIO-GI 운영 사이트 열기'
        Write-Host '2. 이 PC 상태와 백업 도우미 연결 확인'
        Write-Host '3. 개발 PC 처음 준비 / 도구·의존성 갱신'
        Write-Host '4. 개발용 환경 설정 파일 열기'
        Write-Host '5. 백업 폴더 선택 및 도우미 설치'
        Write-Host '6. 로컬 개발 서버 실행 (종료: Ctrl+C)'
        Write-Host '7. 자세한 사용 안내 보기'
        Write-Host '0. 종료'
        $choice = Read-Host '번호 선택'
        if ($null -eq $choice -or $choice -eq '0') { break }
        try {
            switch ($choice) {
                '1' { Start-Process $site | Out-Null }
                '2' { Show-PCStatus }
                '3' { Start-ReadinessGuide }
                '4' { Open-EnvironmentFile }
                '5' { Install-BackupHelper }
                '6' {
                    Start-LocalDevelopment
                }
                '7' { Start-Process notepad.exe -ArgumentList ('"' + (Join-Path $projectRoot '처음 사용 안내.txt') + '"') | Out-Null }
                default { Write-Host '0~7 중에서 선택하세요.' -ForegroundColor Yellow }
            }
        } catch {
            Write-Host $_.Exception.Message -ForegroundColor Red
            Write-Host '실제 기록의 초기화·삭제는 요청하지 않았습니다. 도움이 필요하면 이 메시지를 담당자에게 전달하세요.'
        }
    }
} finally { Set-Location -LiteralPath $originalLocation.Path }
