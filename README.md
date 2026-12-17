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

환경 값을 채운 뒤 `npm run dev`로 열고 `npm test`와 `npm run build`로 변경을 검증합니다. PBL·CPX 감수 원자료는 GitHub 체크아웃과 별도로 준비하고, 아래의 OneDrive 경로는 해당 PC의 경로에 맞춥니다. 관리자 화면에서는 명단을 먼저 조회합니다. 명시적인 계정 변경 기능은 연결된 Firebase에 적용되므로 테스트 프로젝트 또는 모의 데이터로 검사합니다.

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
| `EMT_IMAGE_VALIDATION_SECRET` | EMT/EMT-L 이미지 검사 증명용 서버 전용 키(32바이트 이상). 로컬은 `.env.local`, 운영은 Secret Manager의 기존 운영 키를 `firebase.json`의 `frameworksBackend.secrets`로 연결 |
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
| `npm run lint` | 앱 소스의 전체 ESLint 검사 |
| `npm test` | `tests/`의 회귀 검사 실행 (Node.js 22.6 이상) |
| `npm run deploy` | Firebase Hosting 배포 |
| `npm run deploy:all` | Firebase 전체 배포 |

`package.json` 기준으로 Next.js 15.5.29, React 19.2.3, TypeScript 5.9.3을 사용합니다. 배포 대상은 `firebase.json`의 Hosting 사이트 `amcgi-bulletin`입니다. Next.js 서버 기능은 `asia-northeast3`의 Firebase frameworks backend로 연결되며 현재 메모리 2GiB, 시간 제한 540초로 설정되어 있습니다. 배포 전 `npm run build`로 빌드 결과를 확인하세요.

운영에 반영할 때는 배포 권한이 있는 Firebase CLI 계정과 작업 폴더를 확인합니다. 화면·Next.js API 변경은 `firebase deploy --only hosting --project amcgi-bulletin`으로 배포합니다. 로그 백업 경로처럼 `storage.rules`가 바뀐 경우에만 `firebase deploy --only storage --project amcgi-bulletin`을 별도로 실행합니다. 로컬 개발 서버와 빌드는 운영을 갱신하지 않습니다.

로그인 배경은 Hosting의 정적 파일 `public/login-background.webp`(1344×768)를 사용합니다. 배경 사진을 변경할 때 이 WebP 파일을 갱신하고 Hosting을 배포합니다.

관리자 페이지는 `firebase.json`의 캐시 정책으로 배포된 HTML을 다시 요청합니다. 배포 당시부터 열린 탭에 이전 화면이 남아 있으면 해당 탭을 강력 새로고침합니다. 확인 대상은 [운영 사용자 관리](https://amcgi-bulletin.web.app/admin/users)와 현재 Hosting 릴리스입니다.

EMT/EMT-L 동영상 분석 서버는 별도 배포합니다. 로컬 실행, 요청 형식, 배포 스크립트는 [Python 서버 안내](python-server/README.md)를 참조하세요. 분석 결과의 시각화 파일은 `/api/cleanup-emt-visualization`에서 생성 후 3시간이 지난 파일을 정리할 수 있습니다. [Scheduler 설정 스크립트](scripts/setup-cloud-scheduler.ps1)는 이 API를 매시간 호출하는 작업을 만듭니다.

## 2026-12-08 점검 상태

보안 패치 후 자동 테스트 161개·타입·프로덕션 빌드와 로컬 HTTP 확인을 통과했습니다. 상위 Firebase SDK와 연결은 유지하면서 취약한 하위 의존성을 수정해 치명 경고를 6건에서 0건으로 줄였습니다. 다른 등급의 의존성 경고 61건과 기존 린트 211 오류·61 경고, EMT 저장·삭제 정책 문제는 남아 있습니다. 실제 계정·영상·외부 서비스 검증과 운영 배포는 별도입니다. [최신 보안 대응·검증 범위](docs/SECURITY_2026-12-08.md), [앞선 정리·오류 점검](docs/MAINTENANCE_2026-12-08.md)을 확인하세요.

## 로컬 프로젝트 용량 관리

- `npm run dev`는 `.next-dev/`, `npm run build`와 `npm start`는 `.next/`를 씁니다. 개발 서버를 열어 둔 상태에서도 별도로 배포용 빌드를 검사할 수 있습니다. 각 폴더의 캐시는 그 폴더를 쓰는 서버와 빌드가 멈춘 뒤 정리할 수 있습니다.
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
| EGD Lesion Dx | 현재 교육주기의 배정 월별 누적. 자료 교체·삭제와 1월1일에도 실적 유지. 관리자의 교육주기 초기화에서 검증된 백업 후 초기화 |
| PBL | 마지막 단계에 도달한 뒤 완료 로그 전송. 그 전에는 완료 로그를 보내지 않음 |
| CPX 및 시작 기록만 필요한 항목 | 항목 시작 기록을 사용하며 80% 동영상 기준을 적용하지 않음 |

시청률 판정과 지정 동영상 목록은 `lib/report-watch-time.ts`, 항목 이탈 확인은 `lib/learning-session.ts` 및 `components/LearningExitDialog.tsx`가 담당합니다. 자세한 동영상 기록 흐름은 [시청 기록 안내](lib/hooks/VIDEO_WATCH_ROUTINE.md)에 있습니다.

**F1 NVUGIB case 해설**은 증례 카드 16개에서 같은 이름의 DOCX, `_prevideo.mp4`, 본영상 `.mp4`를 Firebase Storage의 `EGD_Hemostasis_training/cases/`에서 가져옵니다. 왼쪽 증례 설명 아래 사전 영상이 음소거 상태로 자동 반복 재생됩니다. **진행**을 누르면 사전 영상 반복을 해제하고 일시정지한 뒤 오른쪽 본영상을 재생합니다. 사전 영상과 진행 전에는 수료 시청 시간을 집계하지 않으며 본영상에 기존 80% 기준을 적용합니다. 실제 영상의 비율에 따라 폭이 부족하면 증례를 보는 동안에만 외부 사이드바를 접습니다.

**F1 NVUGIB 총론 강의**의 두 카드도 동일한 학습 화면을 사용합니다. `NVUGIB_overview`의 DOCX와 사전 영상은 Storage의 `EGD_Hemostasis_training/lecture/`에서 읽습니다. 내과전공의용 강의는 같은 폴더의 새 `Fundamentals_of_NVUGIB_Management.docx`를 설명으로 표시합니다. 사전 영상이 추가되면 다른 강의·증례와 같이 진행 버튼을 누를 때까지 반복 재생합니다. 두 강의 모두 원래 강의 제목과 완료 로그 코드, 실제 본영상 80% 시청 기준을 유지합니다.


## 관리자 각 교육기관 연간 일정

관리자 패널의 사용자 관리 아래 **각 교육기관 연간 일정** 메뉴에서 연도와 교육기관을 선택하면 Firebase Storage `education_schedule/`의 해당 연도·기관 최신 XLSX 일정표를 확인할 수 있습니다.

- 실제 파일명 형식은 `연간일정_교육기관_연도_v버전.xlsx`입니다. 파일명에서 연도·교육기관·버전을 자동 판별합니다. 기존 파일이 있다면 더 높은 버전을 준비합니다.
- **일정표 가져오기·업데이트**에서 파일을 선택하면 빈 목록에서도 첫 기관·연도 일정을 등록합니다. 새 파일명으로 원본 XLSX 바이트를 저장하고 해당 연도·기관의 최신 표를 자동 선택합니다. 기존 버전은 Storage에 보관하며 중복 이름·동일/낮은 버전은 거절합니다.
- Excel의 값, 색상, 병합 셀을 표시하며 다중 시트는 상단 선택 메뉴에서 전환합니다. 제목 글자 크기와 표의 여백을 줄이고 원본 파일명 표시 및 하단 시트 탭을 생략하여 세로 공간을 확보합니다. 연간 일정은 월별 마지막 열에 굵은 구분선을 표시하고 실제 일정 셀의 글자 폭으로 열 너비를 자동 맞춥니다. 주석은 표의 너비 계산에서 제외합니다. 연간 일정의 실무·감독·대상·모듈은 가로 스크롤 시 고정합니다. 불필요한 빈 행은 웹 표시에서 생략하고 연간 일정표 하단의 별표 설명 및 프로그램 주소 안내 행은 표 아래 주석으로 표시합니다. 등록된 기관/연도가 없어도 가져오기를 통해 새로 추가할 수 있습니다.
- 10MB 이하의 유효한 XLSX 파일을 등록할 수 있습니다. 일정 조회와 등록 API 모두 관리자 인증이 필요합니다.

## 관리자 자동 관리 (AMC 시험 적용)

관리자 메뉴의 **자동 관리**에서 현재 교육주기의 AMC 최신 연간 일정표 및 실제 리포트를 읽습니다. 교육기간과 발송 유형(시작 안내, 중간 진도 안내, 마감 전 안내, 교육자 마감일 보고, 관리자 전 센터 종합)을 선택하고 해당 날짜에 발송할 모듈을 체크한 뒤 **발송 예정 메일 미리보기**를 누릅니다.

- 일정표의 연속된 반월 `x` 배정을 하나의 교육기간으로 계산합니다. 단기(한 반월)는 시작일과 마감 전날, 장기(두 반월 이상)는 시작일·기간 중간·마감 2일 전에 개인 안내를 예정합니다. EGD는 매월 별도 기간으로 계산합니다. 시작 안내는 전체 대상자, 이후 개인 안내는 확인된 미이수자에게만 작성합니다.
- 교육자는 모듈 마감일에 자기 기관의 전체 대상자 이수 결과를 받습니다. 관리자는 각 반월 마감일(15일/말일)에 전체 기관의 기간별 모듈 이수·미이수·확인 필요를 하나의 표로 받습니다. AMC 외 기관은 센터 종합 미리보기 범위에 포함됩니다.
- 일정 버전 변경 시 화면 진입, 포커스 복귀, 화면 표시 상태의 60초 간격 확인을 통해 새 발송일을 계산하고 이전 미리보기를 무효화합니다. 조회 전후에도 일정 버전과 교육주기를 확인합니다. 발송 예정일과 상태는 현재 조회한 학습 기록으로 시뮬레이션합니다.
- 기존 리포트의 `yes/no`, 동영상 80%, CPX 10개 증례, EMT/EMT-L 통합 합격 및 EGD 월별 고유 증례 개수를 사용합니다. EGD 목표는 현재 게시된 해당 월 증례 수로 판단하며 불명확하면 확인 필요로 표시합니다. 강의·실습 병기 모듈은 온라인 강의 판정 범위를 명시하고 실습·현장 일정은 별도 확인 대상으로 표시합니다.
- AMC 활성 피교육자에 직위별 일정을 배정합니다. AMC 소속 활성 교육자 중 `메일수신여부=yes`인 교육자가 수신 대상이며 관리자는 현재 관리자 목록을 사용합니다. 모든 문안에 자동 교육관리 시스템 및 기관별 일정 변경 가능성 안내를 포함합니다. 자동 관리의 활성화·비활성화 상태는 Firebase에 저장되어 관리자 간 공유됩니다. 초기 상태는 비활성화입니다. 활성화하면 관리자 패널에 오늘 발송 일정 알림이 표시됩니다. 관리자 확인 전에는 메일을 발송하지 않습니다.

- 발송하려면 **발송 예정 메일 미리보기 → 발송 승인 대상 → 메일 발송 → 확인창 승인** 순서로 진행합니다. 예정일이 도래한 메일만 승인 대상으로 표시하며 예정일이 지난 항목도 현재 수료 기록을 확인하고 직접 승인할 수 있습니다. 미래 일정은 미리보기에서 확인합니다.
- 승인 후 해당 수신자·문안·최신 일정과 활성화 상태를 서버에서 다시 검증합니다. 달라진 내용은 새 미리보기를 확인해야 합니다. 모듈별 수신·예정일·유형의 발송 시도 기록을 Firebase에 보존하고 발송 여부가 불확실할 때는 확인 필요로 표시합니다. 비활성화하면 추가 발송이 중단되며 이미 SMTP 전달을 시작한 메일은 완료될 수 있습니다. 기존 Gmail 서버 환경 설정을 사용합니다.
- 당분간 관리자 패널 접속 상태에서 예정 알림과 발송 검토를 지원합니다. 백그라운드 무승인 예약 발송은 구현하지 않았습니다.

## 관리자 사용자 관리

- 인증된 관리자만 관리자 패널을 조회·편집할 수 있습니다. **관리자 관리**에서 모든 관리자가 같은 권한으로 다른 관리자를 임명·해촉하거나 자진 해촉할 수 있습니다. 관리자는 최대 두 명이며 세 번째 임명 전에 한 명의 권한을 해제해야 합니다. 최소 한 명은 유지합니다. 해촉된 관리자는 일반 사용자가 되며 Firebase Auth 계정은 유지됩니다.
- Firestore `admin_jobs/administrator_roles`가 권한 정본입니다. 최초 관리자를 인식하고 첫 권한 변경 시 정본을 저장합니다. 관리자 권한을 해제한 후 명단 변경 및 Auth 계정 정리가 가능합니다.
- 사용자 등록 버튼 행 오른쪽 끝의 **교육연도** 선택 메뉴에서 현재 관리 명단 및 진행 중/종료된 교육연도의 사용자 이력을 조회합니다. 연도별 이력은 읽기 전용이며 삭제된 사용자도 포함해 마지막 비고 열에 한국 시간 기준 추가·삭제 날짜를 표시합니다. 초기화 전 해당 교육연도 명단과 이력을 Firestore에 보관하며 비밀번호는 제외합니다.
- **사용자 등록**은 엑셀 첫 번째 시트의 새 이메일을 명단에 추가하고, 새로 추가한 행을 Firebase Auth에 등록합니다. **사용자 한 줄 추가**도 한 명을 같은 방법으로 등록합니다. 명단에서 **수정**을 누르면 화면 중앙에 해당 사용자 입력 창이 열립니다. 기존 사용자 ID로 수정 사항을 저장하며 저장 실패 사유는 입력 창에 표시합니다. Auth 변경은 기존 사용자 정보 미러링으로 반영합니다.
- 활성상태·교육자·메일수신여부는 사용자 표 제목과 개별 셀 및 등록·수정 폼에 커서를 올리면 각 항목의 설명이 나타납니다.
- **메일수신여부**는 소속 교육기관 피교육자의 미이수 여부와 월별 교육 이수 결과를 메일로 받을 교육자를 지정하는 열입니다. 향후 발송은 교육자 여부와 메일수신여부가 모두 yes이고 소속 교육기관이 일치하는 범위에 한정합니다. 이전 명단의 대표여부 값도 읽을 수 있습니다. 현재 관리자들은 전체 교육기관의 진행 상황을 정리한 통합 표를 메일로 전달받을 예정입니다. 실제 발송 기능과 구체적인 발송 조건·일정·표 항목은 추후 정의합니다.
- **사용자 정보 미러링**은 명단을 읽어 이메일 계정을 생성·갱신하고 명단 밖의 이메일 계정을 삭제합니다. 등록된 관리자 및 이메일 없는 계정은 보호하며, 명단 변경과 잘못된 이메일을 발견하면 명단 밖 계정의 일괄 삭제를 건너뜁니다.
- **중복 미리보기**는 이메일, 이름, 병원, 년도, 직위가 같은 명단 행을 확인하며 삭제 버튼으로 확인한 행만 정리합니다.
- **선택 교육생 자료 정리**의 선택 로그 백업·삭제와 선택 제출 동영상 삭제는 교육기 중 특정 학습자를 선택해 기록 또는 제출 영상을 정리할 때 사용합니다. 전체 학습성과 초기화는 왼쪽 교육주기 초기화에서 수행합니다. 관리자 화면에서 버튼에 커서를 올리면 각 기능 설명을 확인할 수 있습니다.

## 교육주기 누적과 관리자 초기화

교육주기는 2월 말부터 다음 해 2월까지 이어지며, 13월·14월 실적도 같은 주기에 남습니다. 1월1일 자동 초기화는 없습니다. 다음 달 자료를 게시하거나 이전 사진·문서를 삭제해도 완료 수는 유지됩니다.

관리자 메뉴의 **교육주기 초기화**는 확인 문구 입력 후 최종 경고 창에서 확인해야 시작합니다. 취소하면 확인 문구를 지우고 초기화 요청을 전송하지 않습니다. 종료 교육연도의 명단과 변경 이력을 Firebase에 보관한 뒤 PC 도우미를 통해 지정 OneDrive 폴더에 전체 리포트·원본 완료 로그·시청 기록·EMT/EMT-L 결과와 평가서를 저장하고 재검증한 뒤 그 버전의 기록만 삭제합니다. 초기화 후에는 사용자 관리에서 새 명단을 준비하고 **사용자 정보 미러링**을 완료한 뒤 **명단 교체 후 새 교육주기 학습 시작**을 누릅니다. 남은 피교육자 제출 영상과 분석 시각화 영상은 **백업 없이 삭제**합니다. 강의·시범 영상, 교육 콘텐츠, 기준 자료와 명단·계정은 유지합니다.

백업 위치는 `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\년도별학습성과백업`입니다. 모든 이수 기록과 제출 결과 폴더의 평가서·리포트·첨부 결과를 검증한 뒤 운영본을 삭제하므로 새 기수의 리포트는 이전 실적을 포함하지 않습니다. 이전 교육주기 전체 리포트(Excel·CSV·JSON)는 백업 폴더에 남습니다.

로그인 시 대기하는 PC 도우미를 설치했으며 시작만으로 백업/삭제하지 않습니다. 운영 사이트 배포와 실제 초기화는 아직 수행하지 않았습니다. [설치·전체 절차·백업 범위·실패 시 처리·오프라인 검증](docs/TRAINING_CYCLE_RESET_20261217.md)을 확인합니다.

## EGD Lesion Dx 증례 이동

F1·F2에서 증례를 열면 상단 왼쪽 **이전**, 오른쪽 **다음** 화살표로 목록 순서의 앞뒤 증례를 바로 엽니다. 가운데에는 현재 증례 이름과 전체 목록에서의 위치를 표시합니다. 처음 증례의 이전 버튼과 마지막 증례의 다음 버튼은 비활성화됩니다. **마침**으로 목록에 돌아갈 수도 있습니다.

화살표와 마침은 기존 학습 완료 확인을 동일하게 거칩니다. 미완료 또는 완료 기록 전송이 확인되지 않으면 기존 안내창이 열립니다. **학습 계속하기**를 누르면 현재 증례를 유지하고, **그래도 나가기**를 누르면 선택한 방향으로 이동합니다. 완료 기록이 서버에서 확인된 경우에는 바로 이동합니다. 이동 자체로 완료 기록을 만들지 않으며, 새로 연 증례와 다시 방문한 증례는 해당 화면의 **진행** 버튼을 눌러야 합니다. 이전 증례의 사진·답변·확대 창은 새 증례에 이어 표시하지 않습니다.

## EGD Lesion Dx 사진과 문서 보기

왼쪽 사이드바 오른쪽 위의 아이콘을 누르면 사이드바와 상단 배너가 함께 접혀 본문이 넓어집니다. 본문 왼쪽 위에 남은 아이콘을 누르면 두 영역이 다시 열립니다.

왼쪽 사진에 그린 마커는 질문 DOCX와 사진을 게시한 뒤 F1·F2 증례 사진 오른쪽 위의 **마커 보이기**로 열고 **마커 숨기기**로 닫습니다. **답변 마커 그리기**에서 작성한 마커는 **진행** 후 답변 사진에 나옵니다. 두 마커는 증례 등록과 선택된이미지편집에서 각각 작성합니다.

F1에서 사진을 클릭하면 포인터를 따라 움직이는 **2배 확대경**이 열립니다. 다시 클릭하거나 `Esc`를 눌러 닫습니다. F2에서 사진을 클릭하면 큰 원본 사진을 엽니다.

**진행**으로 답변을 연 다음 답변 오른쪽 위의 **질문창 숨기기**를 누르면 답변 영역이 넓어집니다. **질문 다시보기**를 누르면 질문이 답변 위에 다시 열립니다.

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

F1/F2의 질문·대답은 DOCX의 표·내장 그림·http(s)/mailto 링크를 표시한다. Windows 편집기에 저장한 도형은 질문 DOCX의 customXml 표시와 원본 사진 SHA가 일치해야 표시된다. 기존 내시경이미지관리의 세 파일 전송 형식을 사용한다. 기능과 검증은 docs/EGD_SELECTED_EDITOR_20261210.md 및 PROJECT_STATUS.md를 참조한다.

## 2026-12-11 로컬 백업 정리와 재검증

사용자 요청으로 과거 로컬 배포/개발 백업을 정리했습니다. 실행 소스·데이터·환경/인증·Git과 정상 `.next` production build를 유지하며 기존 개발 서버는 `.next-dev`에서 계속 동작합니다. 웹 200개·API16개·타입/빌드·로컬 HTTP 검사를 통과했습니다. 기존 lint204오류·61경고와 audit74개는 남아 있습니다. 현재 정리 범위와 과거 복구 경로의 상태는 [상세 기록](docs/LOCAL_BACKUP_CLEANUP_20261211.md)을 확인하세요.
