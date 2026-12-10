# AIO-GI

<!-- REA_WORKSPACE_CLEANUP_20261210 -->
## 공유 작업 자료 위치

완료된 REA 작업 사본을 정리했다. 정식 실행 방법은 유지하며, 이전 검증·복구 자료의 현재 위치는 [정리 기록](docs/REA_WORKSPACE_CLEANUP_20261210.md)을 확인한다.

<!-- MAINTENANCE_20261210 -->
## 2026-12-10 유지보수 상태

[세 프로젝트 정리·최적화·검사 기록](docs/MAINTENANCE_20261210.md)에 변경·성능·복구와 미검증 범위를 정리했다. 웹200/API16·typecheck·production build는 통과했고, 치명 의존성 경고는0건이다. 기존 타입/보안 경고는 일부 남는다. 이번 소스 변경은 아직 운영에 배포하지 않았다.

<!-- EMT_ROLL_P95_RELEASE_20261210:BEGIN -->
## 2026-12-10 — EMT P95 기준 운영 반영 완료

EMT는 **영상 회전속도 P95≥18.410575358114013°/초**·점수=P95−기준으로 AIO-GI/Firebase/Cloud Run에 반영했다. EMT-L의 전체시야60Hz목표·50°1px빈도≤3.58은 유지한다. 독립 EXE는 EMT1.1.0·EMT-L1.1.1로 변경하지 않았다.

운영 분석 리비전은 `emt-video-analysis-emt-roll-p95-v1-1210`(100%), Firebase Hosting `308b8888b5a3e324`·SSR `ssramcgibulletin-00110-qav`다. API16·웹173개, 타입·빌드를 통과하고 EMT13+EMT-L7개 배열을 재현했다. 린트210오류·61경고 및 실제 확인 범위의 한계는 [배포·복구 기록](docs/EMT_ROLL_P95_RELEASE_20261210.md)을 따른다. 아래의 이전 날짜별 기록은 당시 상태다. 이번 작업은commit/push를 포함하지 않으므로 다른PC에서는 제품 reports의 AIO_GI_EMT_ROLL_P95_PATCH_20261210.zip과manifest로 최신 소스를 확인한다.

Windows Firebase CLI의SSR 초기화/함수검색이 기본10초로 끝나면 현재 PowerShell에서 `$env:FUNCTIONS_DISCOVERY_TIMEOUT = '120'`을 설정하고 같은 배포 명령을 재시도한다. 초단위의CLI 초기화 설정이며 운영 영상 분석 제한300초를 바꾸는 설정이 아니다. 조치·재시도 결과는 배포 기록의deploymentNotes를 따른다.
<!-- EMT_ROLL_P95_RELEASE_20261210:END -->

EMT-L 최신배포:기존전체시야60Hz목표·50°빈도·3.58이하PASS를유지한다. 독립판1.1.1과AIO/Firebase/CloudRun반영을완료했다. [검증·복구기록](docs/EMTL_TURN50_RELEASE_20261209.md)

소화기 내시경 교육을 위한 웹 애플리케이션입니다. 교육생 과정(R3, F1, F2), 동영상 학습, PBL, EGD Lesion Dx, CPX, 시뮬레이터 동영상 제출과 강사용 모니터링을 제공합니다.

## 시작하기

### 준비물

- Node.js 22.13 이상인 22.x 또는 24 이상, npm
- Firebase 프로젝트의 Authentication, Firestore, Storage
- CPX를 사용할 경우 OpenAI API 키
- EMT 동영상 분석을 사용할 경우 별도의 Python 분석 서비스

```powershell
# Windows
./setup.ps1
```

```bash
# macOS / Linux
./setup.sh
```

설치 스크립트는 npm 패키지를 설치하고 `.env.local`이 없으면 `.env.example`을 복사합니다. 수동으로 설치하려면 다음 명령을 사용합니다.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Windows에서 수동으로 복사할 때는 `Copy-Item .env.example .env.local`을 사용합니다. `.env.local`의 예시 값을 실제 프로젝트 값으로 바꾼 뒤 `http://localhost:3000`에서 접속합니다.

### 다른 PC에서 이어서 작업

[GitHub 저장소](https://github.com/jhlee409/AIO-GI)의 `main`을 가져옵니다. AIO-GI 체크아웃 루트에서 현재 브랜치가 `main`이고 작업 트리가 깨끗한지 먼저 확인합니다.

```powershell
git status --short --branch
git pull --ff-only origin main
npm ci
```

기존 `.env.local`이 없으면 `.env.example`로 파일을 만들고 필요한 Firebase·CPX·EMT 설정을 해당 PC에서 채웁니다. 필요한 자격 증명은 승인된 경로로 받아 로컬에 둡니다. `.env.local`, `node_modules/`, `.next/`, `.firebase/`는 GitHub에서 내려오지 않습니다.

```powershell
if (-not (Test-Path -LiteralPath '.env.local')) {
    Copy-Item -LiteralPath '.env.example' -Destination '.env.local'
}
```

환경 값을 채운 뒤 `npm run dev`로 열고 `npm test`와 `npm run build`로 변경을 검증합니다. PBL·CPX 감수 원자료는 GitHub 체크아웃과 별도로 준비하고, 아래의 OneDrive 경로는 해당 PC의 경로에 맞춥니다. 운영 Firebase 값으로 실행한 로컬 관리자 화면에서도 자동 미러링이 연결된 Auth에 적용되므로, 계정 변경 없이 화면을 확인할 때는 테스트 프로젝트 또는 모의 데이터를 사용합니다.

현재 운영 버전과 이어서 확인할 항목은 [PROJECT_STATUS.md](PROJECT_STATUS.md)의 인수인계 항목을 읽습니다.

### F2 PBL 원자료와 공개 관리

원자료 기준 폴더는 `C:\Users\jhlee\OneDrive - UOU\REA_products\AIO-GI관련\PBL증례`입니다. 각 증례의 Sheet1을 Stretta 양식으로 작성하고, 자료 열에 같은 증례 폴더의 PNG 파일명을 적습니다.

```powershell
$env:PBL_F2_SOURCE_DIR = 'C:\Users\jhlee\OneDrive - UOU\REA_products\AIO-GI관련\PBL증례'
$env:PBL_F2_STATE_DIR = Join-Path $env:LOCALAPPDATA 'PBL-F2-Web'
npm run dev -- --hostname 127.0.0.1 --port 3013
```

[전체 F2 PBL 미리보기](http://127.0.0.1:3013/pbl-preview)의 **증례 관리**에서 작업을 선택합니다.

- **갱신**은 개별 또는 전체 체크박스로 고른 증례에 최신 원자료를 반영합니다. 웹에서 삭제한 증례도 다시 공개할 수 있습니다.
- **웹에서 삭제**는 개별 또는 전체 체크박스로 고른 증례를 학습 목록에서 내립니다. 원자료와 학습 기록은 보존됩니다.
- **새 증례 등록**은 미사용 번호의 원자료 한 건을 공개합니다. 예시로 PBL_amc_F2_15_증례명 폴더에 같은 번호의 XLSX와 PNG를 두고, Sheet1의 증례 ID를 PBL_F2_15로 작성합니다.

Firebase 환경에서는 Advanced course for F2의 PBL 관리자 화면에서 **PBL증례 폴더 선택**으로 PC의 원자료 폴더를 지정합니다. 선택한 증례의 문제지와 필요한 PNG를 확인한 뒤 게시합니다. [PBL 구성 및 진행 원칙](PBL구성및진행원칙.md)

예전 `pbl-f2-01`~`pbl-f2-14` 주소는 F2 PBL 공통 화면에서 해당 증례를 엽니다.

`AIO-GI관련` 폴더에는 전문가 감수용 `CPX증례`와 별도 Windows 프로그램인 `내시경이미지관리`, `내시경영상처리`도 있습니다. CPX 웹 과정의 증례 문서는 기존 Firebase Storage에서 읽습니다.

### Firebase 서버 인증

브라우저용 `NEXT_PUBLIC_FIREBASE_*` 값은 Firebase 프로젝트 설정에서 가져옵니다. 서버의 Firebase Admin SDK는 다음 중 하나로 인증합니다.

1. `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`를 함께 설정
2. 실행 환경의 Application Default Credentials(ADC) 사용

`secret/serviceAccountKey.json`을 놓는 것만으로는 서버가 파일을 읽지 않습니다. 서비스 계정 키와 `.env.local`은 Git에 올리지 마세요. Storage 버킷 이름은 프로젝트에 실제로 설정된 값을 `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`에 입력합니다.
ADC를 사용하는 경우 `.env.local`에 복사된 서버 인증 변수 3개의 예시 값은 제거하거나 주석 처리합니다.

### 주요 환경 변수

전체 예시는 [`.env.example`](.env.example)에 있습니다.

| 변수 | 쓰임 |
| --- | --- |
| `NEXT_PUBLIC_FIREBASE_*` | Firebase 클라이언트 앱 설정 |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | 서버 인증에 서비스 계정 값을 사용할 때 |
| `FIREBASE_DATABASE_URL` | Realtime Database가 필요한 기능을 사용할 때 |
| `OPENAI_API_KEY` | CPX 대화, 음성 인식·합성 |
| `CPX_CHAT_MAX_TOKENS` | CPX 대화의 출력 토큰 예산 (기본 2048) |
| `CPX_STT_MODEL` | 등록 증례가 없는 전사 요청의 모델 |
| `CPX_TTS_VOICE`, `CPX_TTS_SPEED` | 증례별 음성 설정이 없을 때 적용하는 기본 목소리와 속도 |
| `EMT_ANALYSIS_SERVICE_URL` | EMT/EMT-L Python 분석 서비스 기본 URL |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `ADMIN_EMAIL` | 이메일 전송 및 삭제 알림 수신 주소 |
| `EMT_IMAGE_VALIDATION_SECRET` | EMT/EMT-L 이미지 검사 증명용 서버 전용 무작위 키(32바이트 이상). 로컬·운영 각각 설정 |
| `CLEANUP_SECRET_TOKEN` | EMT 시각화 정리 API와 Cloud Scheduler에 필수인 동일한 Bearer 토큰 |

CPX 10개 증례의 환자 응답과 연습 피드백은 `gpt-6.2-sol`을 사용합니다. 면담을 마치면 `data/cpx-review/checklists.json`의 증례별 필수 문진과 피교육자의 실제 질문을 대조합니다. 연하곤란(`cpx_01`)의 한국어 전사는 `gpt-transcribe`, 환자 음성은 `gpt-realtime-2.1-mini`를 사용합니다. 다른 증례에는 기존 전사·음성 설정이 적용됩니다. `EMT_ANALYSIS_SERVICE_URL`을 설정하지 않으면 `lib/emt-analysis.ts`의 기본 서비스 URL을 사용합니다.

CPX 증례를 추가하거나 수정할 때는 [구성및대화원칙.md](구성및대화원칙.md)의 증례 작성 기준, 문진 순서와 단일 항목 대화 원칙을 따릅니다.

## 실행과 배포

| 명령 | 설명 |
| --- | --- |
| `npm run dev` | Next.js 개발 서버 |
| `npm run build` | 프로덕션 빌드 |
| `npm run start` | 빌드 결과 실행 |
| `npm run typecheck` | 증분 캐시를 만들지 않는 TypeScript 검사 |
| `npm run lint` | 앱 소스의 ESLint 검사; 남아 있는 오류도 보고 |
| `npm test` | `tests/`의 회귀 검사 실행 (Node.js 22.6 이상) |
| `npm run deploy` | Firebase Hosting 배포 |
| `npm run deploy:all` | Firebase 전체 배포 |

`package.json` 기준으로 Next.js 15.5.29, React 19.2.3, TypeScript 5.9.3을 사용합니다. 배포 대상은 `firebase.json`의 Hosting 사이트 `amcgi-bulletin`입니다. Next.js 서버 기능은 `asia-northeast3`의 Firebase frameworks backend로 연결되며 현재 메모리 2GiB, 시간 제한 540초로 설정되어 있습니다. 배포 전 `npm run build`로 빌드 결과를 확인하세요.

운영에 반영할 때는 배포 권한이 있는 Firebase CLI 계정과 작업 폴더를 확인합니다. 화면·Next.js API 변경은 `firebase deploy --only hosting --project amcgi-bulletin`으로 배포합니다. 로그 백업 경로처럼 `storage.rules`가 바뀐 경우에만 `firebase deploy --only storage --project amcgi-bulletin`을 별도로 실행합니다. 로컬 개발 서버와 빌드는 운영을 갱신하지 않습니다.

관리자 페이지는 `firebase.json`의 캐시 정책으로 배포된 HTML을 다시 요청합니다. 배포 당시부터 열린 탭에 이전 화면이 남아 있으면 해당 탭을 강력 새로고침합니다. 확인 대상은 [운영 사용자 관리](https://amcgi-bulletin.web.app/admin/users)와 현재 Hosting 릴리스입니다.

EMT/EMT-L 동영상 분석 서버는 별도 배포합니다. 로컬 실행, 요청 형식, 배포 스크립트는 [Python 서버 안내](python-server/README.md)를 참조하세요. 분석 결과의 시각화 파일은 `/api/cleanup-emt-visualization`에서 생성 후 3시간이 지난 파일을 정리할 수 있습니다. [Scheduler 설정 스크립트](scripts/setup-cloud-scheduler.ps1)는 이 API를 매시간 호출하는 작업을 만듭니다.

## 2026-12-08 점검 상태

보안 패치 후 자동 테스트 161개·타입·프로덕션 빌드와 로컬 HTTP 확인을 통과했습니다. 상위 Firebase SDK와 연결은 유지하면서 취약한 하위 의존성을 수정해 치명 경고를 6건에서 0건으로 줄였습니다. 다른 등급의 의존성 경고 61건과 기존 린트 211 오류·61 경고, EMT 저장·삭제 정책 문제는 남아 있습니다. 실제 계정·영상·외부 서비스 검증과 운영 배포는 별도입니다. [최신 보안 대응·검증 범위](docs/SECURITY_2026-12-08.md), [앞선 정리·오류 점검](docs/MAINTENANCE_2026-12-08.md)을 확인하세요.

## 로컬 프로젝트 용량 관리

- `.next/`는 Next.js 개발·빌드 결과입니다. 서버를 종료한 뒤 정리할 수 있으며 다음 개발 실행이나 빌드에서 다시 생성됩니다. `npm start`에는 새 프로덕션 빌드가 필요합니다.
- `.firebase/`는 Firebase CLI가 배포를 준비하며 만드는 로컬 결과입니다. 배포 중이 아닐 때 이전 산출물을 정리할 수 있고 다음 배포에서 재생성됩니다. `.firebaserc`, `firebase.json`, `storage.rules`와 환경 설정은 프로젝트 루트에서 별도로 보존하세요.
- `mindvault-out/`는 실행에 쓰이지 않는 생성 지식 그래프·wiki·검색 인덱스입니다. 이번 점검에서 예전 경로의 출력물을 제거했습니다.
- `tsconfig.tsbuildinfo`와 `.next/cache/webpack/`은 재생성 가능한 컴파일 캐시입니다. `node_modules/`, `secret/`, `expert_videos/`, `data/`, `output/x_train_EMT-L.csv`는 같은 기준으로 일괄 삭제하지 않습니다.
- 다른 PC에서는 소스와 잠금 파일을 동기화하고 패키지는 해당 PC에서 `npm ci`로 설치할 수 있습니다. 로컬에만 필요한 생성물의 OneDrive 동기화까지 피하려면 OneDrive 밖의 Git 작업본을 사용합니다.

## 학습 기록과 완료 기준

완료 확인 대상인 학습 항목을 열고 완료하지 않은 상태에서 다른 항목으로 이동하거나 해당 항목을 닫으면, 그 항목의 완료 상태를 확인하는 선택창을 표시합니다. 단순히 로그인 후 둘러보다 로그아웃하는 경우에는 학습 미완료 경고를 띄우지 않습니다. 전송 실패도 별도로 확인합니다.

| 항목 | 완료 판정 |
| --- | --- |
| 교육 과정과 일반 콘텐츠의 동영상 | 실제 재생 시간이 전체 길이의 80% 이상이면 교육자 리포트에 `yes`를 표시하며, 그전에는 시청률을 표시 |
| 실습 시범 영상 | 해당 영상의 시청률을 별도 행에 표시. 실습 제출 완료는 기존 제출 기록으로 확인 |
| Basic orientation | 실제 재생 시간 80% 이상이 저장되면 리포트의 Sim 행에 완료 표시 |
| EMT | EMT와 EMT-L 중 어느 방식으로든 합격하면 EMT 행에 완료 표시 |
| EGD Lesion Dx | 진행 버튼으로 완료한 증례를 같은 계정에서 월별로 합산. 같은 증례는 한 건으로 표시 |
| PBL | 마지막 단계에 도달한 뒤 완료 로그 전송. 그 전에는 완료 로그를 보내지 않음 |
| CPX 및 시작 기록만 필요한 항목 | 항목 시작 기록을 사용하며 80% 동영상 기준을 적용하지 않음 |

시청률 판정과 지정 동영상 목록은 `lib/report-watch-time.ts`, 항목 이탈 확인은 `lib/learning-session.ts` 및 `components/LearningExitDialog.tsx`가 담당합니다. 자세한 동영상 기록 흐름은 [시청 기록 안내](lib/hooks/VIDEO_WATCH_ROUTINE.md)에 있습니다.

## EGD Lesion Dx 증례 이동

F1·F2에서 증례를 열면 상단 왼쪽 **이전**, 오른쪽 **다음** 화살표로 목록 순서의 앞뒤 증례를 바로 엽니다. 가운데에는 현재 증례 이름과 전체 목록에서의 위치를 표시합니다. 처음 증례의 이전 버튼과 마지막 증례의 다음 버튼은 비활성화됩니다. **마침**으로 목록에 돌아갈 수도 있습니다.

화살표와 마침은 기존 학습 완료 확인을 동일하게 거칩니다. 미완료 또는 완료 기록 전송이 확인되지 않으면 기존 안내창이 열립니다. **학습 계속하기**를 누르면 현재 증례를 유지하고, **그래도 나가기**를 누르면 선택한 방향으로 이동합니다. 완료 기록이 서버에서 확인된 경우에는 바로 이동합니다. 이동 자체로 완료 기록을 만들지 않으며, 새로 연 증례와 다시 방문한 증례는 해당 화면의 **진행** 버튼을 눌러야 합니다. 이전 증례의 사진·답변·확대 창은 새 증례에 이어 표시하지 않습니다.

## Advanced F1 EGD Lesion Dx 표시 편집

최고관리자 또는 최고관리자가 지정한 관리자 계정으로 **Advanced F1 → EGD Lesion Dx**에서 원하는 증례를 열고 사진 아래 **경계·도형 편집**을 누릅니다. 관리자 권한이 없는 일반 교육자와 학습자는 그리기·수정·삭제·저장을 할 수 없습니다. 관리자로 지정되면 교육자 여부와 관계없이 편집할 수 있으며, 권한이 해제되면 이미 연 편집 화면에서도 저장이 거부됩니다. 기존 시범 증례의 표시도 원본 사진이 확인되면 그대로 사용하거나 편집할 수 있습니다.

1. **경계 그리기**에서 병변 둘레에 점을 세 개 이상 찍습니다. **자유곡선**, **직선**, **화살표**, **타원**, **사각형**, **굵은 사각형**은 사진 위에서 드래그해 그립니다. 화살표의 머리와 사각형 꼬리 내부는 투명합니다.
2. **저장할 표시** 목록에서 도형 하나를 선택하면 선 굵기를 조절할 수 있습니다. 사각형과 타원은 위치, 가로·세로 길이와 회전도 조절할 수 있습니다.
3. 삭제하려는 표시를 각각 체크하거나 **전체 선택**을 누른 다음 **선택한 표시 지우기 → 저장**을 누릅니다. **경계 지우기 → 저장**으로 경계만 지울 수도 있습니다.

사진을 클릭하면 포인터 위치를 따라 움직이는 **지름 600px의 2배 확대경**이 켜집니다. 다시 클릭하거나 `Esc`로 닫습니다. 편집 중에는 **표시 선택** 도구에서 사진의 빈 부분을 클릭해 확대경을 켤 수 있습니다. 학습자에게 저장된 도형은 기존 **진행** 버튼으로 완료 기록을 보낸 뒤 답변과 함께 표시됩니다.

저장한 표시는 F1 이미지 파일 내용의 SHA-256으로 연결합니다. 같은 파일을 다른 이름·월·순서·업로드 버전으로 다시 게시해도 기존 표시를 불러옵니다. 같은 사진을 여러 증례에서 사용하면 표시도 공유합니다. 증례 풀에서 이미지를 제외하거나 Storage 사진을 삭제해도 Firestore의 표시 기록은 남습니다. 원본 사진은 별도로 보관해야 하며, 사진을 다시 올려야 표시도 볼 수 있습니다. 크롭·회전·재인코딩 등으로 파일 내용이 바뀌면 다른 이미지로 처리합니다. **표시 지우기 → 저장**으로 명시적으로 지운 도형은 재게시해도 다시 나타나지 않습니다.

기존 파일명 기반 표시를 처음 이전할 때는 원래 Storage 버전의 사진이 남아 있어야 합니다. 새 서버는 원본 일치가 확인된 기존 표시를 처음 조회할 때 자동으로 이전합니다. 원래 표시 문서는 삭제하지 않습니다. 첫 운영 반영 때는 새 서버 배포 후, 월별 사진을 교체하기 전에 다음 명령으로 전체 기존 기록도 점검하고 이전합니다.

```powershell
# 읽기 전용 미리보기
node --experimental-strip-types scripts/migrate-egd-annotations.mjs
# 프로젝트와 미리보기 결과를 확인한 뒤, 확인 가능한 표시만 추가 저장
node --experimental-strip-types scripts/migrate-egd-annotations.mjs --apply --project=amcgi-bulletin
```

원본 버전이 없거나 같은 사진에 서로 다른 구형 표시가 있으면 스크립트는 해당 기록을 변경하지 않고 보고하며 종료 코드 2를 반환합니다. 파일명만 같다는 이유로 현재 사진에 붙이지 않습니다. 이전 사진을 확인할 수 없는 경우 편집 화면에서도 보관 안내를 표시합니다. 개발 검사는 합성 사진과 모의 Firestore로 수행합니다.

## 구성과 기술

- **웹:** Next.js App Router, React, TypeScript, Tailwind CSS
- **인증·데이터·파일:** Firebase Authentication, Firestore, Storage; 일부 기능에서 Realtime Database
- **CPX:** OpenAI API를 통한 대화 및 음성 처리
- **분석 서버:** Python 3.11, Flask, OpenCV, scikit-learn; Cloud Run 배포용 Docker 구성
- **이메일:** Nodemailer와 Gmail SMTP

주요 폴더와 API, 데이터 흐름은 [프로젝트 구조](Project_structure.md)에 정리했습니다. 재사용 hook은 [hook 안내](lib/hooks/README.md), 동영상 업로드는 [업로드 hook 안내](lib/hooks/VIDEO_UPLOAD_HOOK_GUIDE.md)를 참조하세요.

## 운영 시 확인할 파일

| 파일 | 용도 |
| --- | --- |
| [`firebase.json`](firebase.json) | Hosting, 서버 리전 및 빌드 설정 |
| [`next.config.ts`](next.config.ts) | Next.js 설정 |
| [`.env.example`](.env.example) | 환경 변수 이름과 예시 |

로그인 및 강사·관리자 API는 Firebase ID 토큰과 서버의 권한 검사를 사용합니다. 권한 구현은 `lib/api-auth.ts`와 `lib/auth-server.ts`에서 확인할 수 있습니다.

## 선택된이미지편집 연동 (2026-12-10)

F1/F2의 질문·대답은 DOCX의 표·내장 그림·http(s)/mailto 링크를 표시한다. 독립 Windows 편집기에서 저장한 도형은 별도 표시보기로 켜고 끄며, 기존 진행 이후 표시와 구분한다. 질문DOCX의 customXml 표시와 원본사진 SHA가 일치해야 표시된다. 기존 내시경이미지관리의 세 파일 전송 형식을 그대로 사용한다. 기능과 검증은 docs/EGD_SELECTED_EDITOR_20261210.md 및 PROJECT_STATUS.md를 참조한다. 운영 반영 상태는 소스 구현과 별도로 확인한다.
