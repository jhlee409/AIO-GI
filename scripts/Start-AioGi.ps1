param([switch]$CheckOnly)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$OutputEncoding = [Console]::OutputEncoding
$projectRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$toolchain = Join-Path $projectRoot 'scripts\toolchain.mjs'
$versions = Get-Content -LiteralPath (Join-Path $projectRoot 'config\development-toolchain.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$site = 'https://amcgi-bulletin.web.app'
$api = 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app'

function Find-Node {
    $candidates = @()
    if ($env:LOCALAPPDATA) {
        $stateFile = Join-Path $env:LOCALAPPDATA 'AIO-GI\toolchains\current.json'
        if (Test-Path -LiteralPath $stateFile -PathType Leaf) {
            try { $candidates += (Get-Content -LiteralPath $stateFile -Raw -Encoding UTF8 | ConvertFrom-Json).nodePath } catch { }
        }
    }
    $command = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { $candidates += $command.Source }
    if ($env:ProgramFiles) { $candidates += (Join-Path $env:ProgramFiles 'nodejs\node.exe') }
    foreach ($candidate in $candidates) {
        if (!$candidate -or !(Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
        try {
            $actual = (& $candidate --version 2>$null | Out-String).Trim()
            if ($LASTEXITCODE -eq 0 -and $actual -match '^v(\d+)\.' -and [int]$Matches[1] -ge 18) { return $candidate }
        } catch { }
    }
    return $null
}

function Require-Node {
    $node = Find-Node
    if (!$node) {
        Write-Host '처음 준비에 필요한 Node.js가 없습니다. 설치 페이지를 열겠습니다.' -ForegroundColor Yellow
        Write-Host 'Windows 설치 파일(.msi)을 설치한 뒤 이 창에서 같은 메뉴를 다시 선택하세요.'
        Start-Process ('https://nodejs.org/dist/v' + $versions.node + '/') | Out-Null
        throw 'Node.js 설치가 끝나지 않아 준비를 중단했습니다. 기존 파일은 유지됩니다.'
    }
    return $node
}

function Invoke-Toolchain([string]$Node, [string[]]$Arguments) {
    & $Node $toolchain @Arguments
    if ($LASTEXITCODE -ne 0) { throw '작업이 완료되지 않았습니다. 위 메시지를 확인하세요. 다음 단계는 실행하지 않았습니다.' }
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
        if ($health.service -eq 'aio-gi-training-cycle' -and $health.version -eq 2 -and $health.backupProtocolVersion -eq 3 -and $health.localSettingsVersion -eq 1 -and $health.appOrigin -eq $site -and $health.apiOrigin -eq $api -and $destination -and $health.destination -eq $destination) {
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
    Write-Host ('Node.js: ' + $(if ($status.nodeAvailable) { '사용 가능 / 고정 도구 검사는 아래 결과 참조' } else { '미설치 / 메뉴 3에서 설치 안내' }))
    Write-Host ('개발 환경 파일: ' + $status.environment)
    Write-Host ('백업 폴더: ' + $(if ($status.backupDestination) { $status.backupDestination } else { $status.backupSettings }))
    Write-Host ('백업 도우미: ' + $status.helper)
    if ($status.nodeAvailable) {
        Write-Host ''
        Write-Host '고정 버전·설치 상태 검사 (설정값이나 학습 기록을 변경하지 않습니다):'
        Invoke-Toolchain -Node $status.nodePath -Arguments @('check')
    }
}

function Initialize-DevelopmentPC {
    Write-Host '고정 개발 도구와 프로젝트 의존성을 인터넷에서 설치합니다.'
    Write-Host '개발 서버와 백업 도우미가 실행 중이면 먼저 정상 종료해야 합니다.'
    if ((Read-Host '준비할까요? [Y/N]') -notmatch '^[yY]$') { return }
    $node = Require-Node
    Invoke-Toolchain -Node $node -Arguments @('setup')
    $node = Require-Node
    Invoke-Toolchain -Node $node -Arguments @('install-dependencies')
    Invoke-Toolchain -Node $node -Arguments @('check')
    Write-Host '도구 준비 완료. 개발 환경 파일은 메뉴 4, 백업 도우미는 메뉴 5에서 준비하세요.' -ForegroundColor Green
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

$originalLocation = Get-Location
try {
    Set-Location -LiteralPath $projectRoot
    while ($true) {
        Write-Host ''
        Write-Host '============ AIO-GI 시작 ============' -ForegroundColor Cyan
        Write-Host '일반 운영 관리: 1번으로 접속한 뒤 관리자 계정으로 로그인하세요.'
        Write-Host '개발·배포를 맡은 PC: 2번 확인 후 3 → 4 순서로 준비하세요.'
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
                '3' { Initialize-DevelopmentPC }
                '4' { Open-EnvironmentFile }
                '5' { Install-BackupHelper }
                '6' {
                    if (!(Test-Path -LiteralPath (Join-Path $projectRoot '.env.local') -PathType Leaf)) { throw '메뉴 4에서 개발 환경을 먼저 설정하세요.' }
                    Invoke-Toolchain -Node (Require-Node) -Arguments @('task', 'dev')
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
