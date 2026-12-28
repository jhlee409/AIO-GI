# 여러 PC에서 개발·배포하기

## 명령어를 모르는 관리자의 첫 실행

프로젝트 루트의 **`AIO-GI 시작.cmd`를 더블클릭**한다. Windows 기본 PowerShell로 시작하므로 메뉴를 여는 데 Node.js나 PowerShell 7은 필요하지 않다. 폴더를 연 사람은 `처음 사용 안내.txt`에서도 같은 절차를 볼 수 있다. Markdown은 실행 파일이 아닌 설명 문서다.

- 일반 운영 관리자: 메뉴 1에서 운영 사이트를 열고 기존 관리자 계정으로 로그인한다. 개발 도구 설치는 필요하지 않다.
- 개발 담당자: 메뉴 2로 확인한 뒤 3에서 기존 고정 도구 준비·잠금 의존성 설치를 실행한다. Node.js18 이상이 없으면 공식 고정 버전 설치 페이지를 열고 설치 후 같은 메뉴를 다시 선택하도록 안내한다. 기존 도구의 전역 버전은 덮어쓰지 않는다.
- 메뉴 4는 기존 `.env.local`을 덮어쓰지 않고 열며, 없을 때만 확인 후 예시를 복사한다. 실제 설정·계정 권한은 기존 관리자에게 별도로 전달받는다. 운영 사이트 이용과 개발 환경 준비는 별개다.
- 메뉴 5는 사용자가 선택한 PC 백업 폴더에 대해 기존 유휴/소유권 보호를 적용한 뒤 도우미를 설치한다. PowerShell 7 미설치 시 안내한다. 메뉴 6은 고정 도구를 통한 로컬 개발 서버 실행이고 메뉴 7은 텍스트 안내다.

시작 메뉴에는 운영 배포나 실제 백업·복구·기록 삭제·교육주기 초기화 동작이 없다. 실행 정책은 해당 프로세스에만 지정하며 시스템 정책을 수정하지 않는다. 도우미 갱신 실패 시 오류를 표시하고 기존 학습 기록에 접근하지 않는다. 복사된 원본의 비공개 설정/자료는 자동 전송하지 않으며 새 PC의 인증·설정은 별도로 준비한다.

`powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\Start-AioGi.ps1 -CheckOnly`는 도구 유무·환경 파일 존재·PC 백업 경로·도우미 health만 JSON으로 조회한다. 환경 파일의 비밀값을 읽거나 표시하지 않는다. 고정 도구/의존성의 세부 검사는 메뉴 2 또는 기존 `npm run check:pc`로 수행한다.

## 고정 기준

로컬 개발/검사/배포: Node.js **22.18.0**, npm **10.9.3**, Firebase CLI **16.0.1**. `config/development-toolchain.json`, `.node-version`, `.nvmrc`, package/lock에 기준을 기록한다. Cloud Functions의 관리형 런타임은 major22이며 패치 관리는 Google 플랫폼의 영역이다. 여기의 로컬 패치는 검증 기준으로 고정한 버전이며 최신 버전이라는 뜻은 아니다.

`npm run dev`, `test`, `typecheck`, `lint`, `build`, `start`, `deploy`는 공통 도구 진입점을 사용한다. 전역 firebase 또는 PATH의 다른 Node로 바로 배포하지 않는다. 실행마다 실제 고정 Node/npm/CLI와 잠금 설치를 확인한다. 버전 기준을 바꿀 때는 기준 파일과 잠금 파일을 함께 검증한다.

## 처음 사용하는 PC / 새 체크아웃

1. 코드를 clone하거나 변경 사항을 보존한 뒤 `git pull --ff-only`한다. 아래 명령은 프로젝트 루트에서 실행한다. 준비 명령 실행에는 Node.js18 이상과 npm이 한 번 필요하다.
2. `npm run setup:pc` — 검증한 Node/npm/CLI를 준비한다. 기존 Node/npm이 정확히 맞으면 사용하고, 다르면 공식 Node 아카이브의 SHA256을 확인해 현재 사용자 도구 폴더에 설치한다. 다른 프로젝트의 전역 설치는 덮어쓰지 않는다.
3. `npm run setup:dependencies` — 별도 `.local` 폴더에서 잠금 설치/검증 후 실제 node_modules를 교체한다. 최초 설치에 사용할 수 있고, 기존 폴더는 삭제하지 않고 복구 위치에 보존한다. 실행 중인 서버/도우미를 발견하면 중단한다.
4. `.env.example`을 참고해 해당 PC의 `.env.local`과 Firebase 배포 계정/권한을 준비한다. 인증키·비밀번호·토큰·실제 환경 파일을 GitHub에 올리지 않는다. 필요할 때 `npm run firebase -- login`으로 이 PC에서 로그인한다.
5. `npm run check:pc`로 버전·잠금 설치·PC 백업 설정을 확인한다. 배포 시에는 환경의 Firebase 프로젝트 ID가 `amcgi-bulletin`인지도 검사한다. 개인 환경 파일과 Windows 예약 작업은 GitHub pull로 자동 이동하지 않는다.

OneDrive나 백업 기능이 없는 개발 전용 PC도 도구 준비와 개발·배포가 가능하다. 이때 백업 설정은 미지정으로 표시되고 도우미 사용 전에 따로 설정한다. 인터넷·배포 권한·Windows 정책·OneDrive 동기화는 각 PC 환경에서 별도로 확인할 항목이다.

## 기존 PC에서 잠금 파일이 바뀐 경우

사용 중인 개발 서버를 정상 종료한다. 설치된 PC 도우미는 다음의 소유권·유휴 검사를 거쳐 정지한다. 다른 프로젝트의 프로세스는 종료하지 않는다.

```powershell
pwsh -NoProfile -File .\scripts\Stop-TrainingCycleHelper.ps1 -ForMaintenance
npm run setup:pc
npm run setup:dependencies
npm run check:pc
pwsh -NoProfile -File .\scripts\Install-TrainingCycleHelper.ps1
```

도우미가 실제 초기화 중이면 정지 명령은 거부한다. 의존성 설치 실패 시 기존 트리를 유지하고, 도우미를 쓰려면 정식 설치 명령으로 자동 대기를 복원한다. 준비/설치/로그인/자동 재시작은 학습 기록의 초기화·백업·삭제를 실행하지 않는다.

## PC별 백업 경로

`%LOCALAPPDATA%\AIO-GI\training-cycle.json`은 해당 사용자 PC에만 저장한다. 공용 소스와 웹 배포에는 사용자명이나 백업 절대 경로가 들어가지 않는다. 웹은 현재 PC의 loopback 도우미 health가 알려주는 실제 경로를 표시한다. 도우미의 service/version/백업프로토콜3/로컬설정버전1/허용된 API와 Origin을 확인하며 다른 PC와 동일한 경로를 요구하지 않는다. 웹 요청으로 백업 폴더를 바꾸지 않는다.

```powershell
npm run backup:configure -- --destination '이 PC의 백업 폴더 전체 경로'
npm run backup:configure -- --show
pwsh -NoProfile -File .\scripts\Install-TrainingCycleHelper.ps1
```

경로 변경 전 도우미가 동작 중이면 위 정지 명령을 사용한다. 최초 OneDrive 후보가 하나일 때만 기본 위치를 탐지한다. 후보가 여러 개면 임의로 연결하지 않는다. 경로를 저장해도 대상 폴더를 생성하거나 실제 학습 데이터를 복사하지 않는다. 기존 설정 변경 전 원본 설정을 보존한다. 설정 변경은 다음 도우미 재등록/재시작에서 적용된다.

현재 검증한 PC는 기존 `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\년도별학습성과백업`을 유지한다. 다른 PC의 OneDrive 경로가 달라도 공유 코드를 고치지 않는다.

## 평소 배포 명령

```powershell
npm run deploy -- --project amcgi-bulletin
```

오류 조사에만 `--debug`를 추가한다. 위 명령은 해당 프로젝트 잠금 설치의 Firebase CLI16.0.1과 고정 Node를 사용하고 Hosting/SSR만 배포한다. 배포 대상이 다르거나 버전/직접 의존성이 다르면 네트워크 배포 전에 중단한다. `deploy:all`은 명시적으로 전체 Firebase 설정을 배포해야 할 때만 사용한다. 초기화 기능 검증에 실제 reset/삭제 API를 사용하지 않는다.

## PC에만 남는 것 / GitHub에 공유하는 것

- 공유: 소스, 기준 버전 파일, package/lock, 준비·검사·배포 스크립트, 안내 문서.
- PC별: LocalAppData의 도구 위치와 백업 설정, `.env.local`, 인증 상태, 도우미 예약 작업, 실제 백업/원자료. 이 값들은 공유 코드에 커밋하지 않는다.
- 도구 기준 변경 후에는 각 PC에서 준비와 잠금 설치 검사를 다시 한다. 다른 물리 PC는 이 문서대로 최초 준비 후 실제 확인해야 하며, 현재 PC 검증과 합성 두 PC 검사가 모든 물리 PC를 시험한 뜻은 아니다.

진행 중인 교육주기 초기화의 재개는 최초 검증 백업이 있는 원래 PC에서 한다. 다른 PC의 경로로 최초 백업 앵커를 임의 변경하지 않는다.

## 다른 PC의 Codex에 요청할 문구

문서 이름은 `docs/MULTI_PC_WORKFLOW.md`이다. 최신 main을 받은 뒤 다음과 같이 요청한다.

> AIO-GI의 docs/MULTI_PC_WORKFLOW.md를 읽고 이 PC에서 개발·배포할 수 있도록 준비해줘. 기존 작업과 설정을 보존하고, 고정 도구·잠금 설치·이 PC의 백업 위치와 도우미 연결을 확인해줘. 인증 자료는 GitHub에 올리지 말고, 실제 학습 기록의 초기화·백업·복구·삭제와 운영 재배포는 하지 말아줘. 준비와 읽기 전용 확인까지만 진행해줘.

이후 실제 배포가 필요할 때 별도로 요청한다. 원격 코드와 PC별 환경/도우미 설치는 구분한다.
