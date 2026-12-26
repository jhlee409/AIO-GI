# AIO-GI 웹·Python 실행 계정 분리

## 운영 적용 완료 (2026-12-26)

초기 운영에서는 Firebase Hosting의 Next.js SSR `ssramcgibulletin`과 Python Cloud Run `emt-video-analysis`가 `481900880726-compute@developer.gserviceaccount.com`과 프로젝트 Editor를 공유했다. 전용 계정으로 순차 전환하고 기존 Compute 계정의 Editor를 19:58 KST 회수했다. 사용하지 않는 기존 런타임 직접 권한(두 비밀 접근, Python 호출, 신규 분석 계정 actAs)도 회수했다. 교육 기록에 포함된 기존 Storage 객체 ACL은 보존한다. 신규 제출은 최종 `separated` 프로필에서 필요한 새 계정만 ACL에 추가한다.

| 서버 | 운영 실행 계정 | 리비전 | 트래픽 |
| --- | --- | --- | --- |
| 웹 SSR | `aio-gi-web-runtime@amcgi-bulletin.iam.gserviceaccount.com` | `ssramcgibulletin-00183-qat` | 100% |
| Python 분석 | `aio-gi-analysis-runtime@amcgi-bulletin.iam.gserviceaccount.com` | `emt-video-analysis-00022-jsr` | 100% |

Python은 기존 이미지 digest `sha256:9cf21294a67b011c5cc0ec2c29b27603c0021392c84b9e1acf36722843c0925e`를 유지하여 실행 계정만 교체했다. 두 서버 모두 같은 평가·수료 기준을 사용하며 실제 운영 기록 변경 없이 검증했다.

## 계정과 권한

`config/runtime-identities.json`이 두 전용 계정과 권한 사양의 기준이다. 키 파일은 생성하지 않았으며 서비스는 Cloud Run의 실행 계정 ADC를 사용한다.

| 실행 계정 | 권한 범위 | 필요한 기능 |
| --- | --- | --- |
| 웹 | 프로젝트 사용자 정의 역할 `aioGiFirestoreData` | Firestore 문서 조회·생성·수정·삭제 및 트랜잭션. DB·인덱스·규칙 관리 권한 없음 |
| 웹 | 프로젝트 사용자 정의 역할 `aioGiRosterAuth` | Firebase Authentication 명단 조회·등록·수정·삭제 및 프로젝트 정보 조회 |
| 웹 | 프로젝트 사용자 정의 역할 `aioGiLegacyRealtime` | 기존 Auth 백업·복구용 Realtime Database 조회·갱신 |
| 웹 | 대상 학습 버킷의 `aioGiStorageObjects` | 콘텐츠·제출·로그·평가서 객체 CRUD·목록 및 객체 ACL. 버킷 정책 관리 권한 없음 |
| 웹 | 자신의 서비스 계정에만 `aioGiUrlSigner` | 콘텐츠·평가서·제출 영상의 인증된 다운로드 URL 서명(signBlob) |
| 웹 | EMT 큐에만 `aioGiTaskCreate` | `emt-analysis` Cloud Tasks 작업 생성 |
| 웹 | 기존 EMT 디스패처에만 `roles/iam.serviceAccountUser` | Cloud Tasks OIDC 호출 주체 지정 |
| 웹 | Python 서비스에만 `roles/run.invoker` | 비공개 분석·health 호출 |
| 웹 | 정확히 두 비밀에만 `roles/secretmanager.secretAccessor` | EMT_IMAGE_VALIDATION_SECRET, EGD_PATIENT_VAULT_MASTER_KEY |
| Python | 검증된 EMT 제출 객체의 정확한 generation에 READER ACL | 프로젝트 및 학습 버킷 IAM 역할 0개. 허가된 영상 다운로드만 가능 |

Realtime Database의 `firebasedatabase.instances.update`는 기존 백업·복구 기능에 필요한 Google IAM 권한 단위다. 데이터와 규칙 갱신을 나누려면 기존 복구 기능의 별도 이관이 필요하다. 학습 버킷은 객체별 ACL을 유지한다. Python 활성 API는 영상 다운로드와 HTTP 결과 반환만 수행하고 평가서 생성은 웹 서버에서 담당한다. 현재 웹 코드가 소유권·경로·generation·비공개를 검사하며 EMT/EMT-L 영상에만 분석 계정 읽기를 부여한다. 이전 대기 작업은 실행 직전에 검증 후 필요한 ACL을 보완하고, 체크포인트 이후에는 기존 분석을 반복하지 않는다.

## 실제 운영 검증

| 검사 | 결과 |
| --- | --- |
| 관리자 명단 | 55건 조회 |
| 과거 미종료 분석 | 기존 11건 조회 |
| AMC F1 기본과정 리포트 | 생성 성공, 약 7.8초 |
| 비공개 제출 영상 | signed URL 사용, 플레이어 readyState 4 / 오류 없음 |
| 최종 웹 로그인 및 보호 API | 200 / 비인증 관리자·업로드 401 |
| 비공개 분석 서버 | 인증 health 200, 비인증 403 |
| 허가하지 않은 시험 객체 | Python 내부 GCS GET 403 확인 |
| EMT 기존·신규 | P95 25.504071017517763°/초, 양쪽 PASS |
| EMT-L 기존·신규 | 2.085308056872038회/100px, 양쪽 PASS |
| 최종 SSR 로그 | ERROR 0, 20:08 KST 예약 상태 정상 |
| 로컬 전체 회귀 | 441/441 |
| Editor 없이 Python Cloud Build | 2a836eda-cd45-4169-a7a7-3dd45e3bfe25 SUCCESS, 16/16 테스트 및 이미지 Push 완료 |
| Editor 없이 Firebase Cloud Build | 35a2f23f-306a-45ac-ad39-4980c09b28a2 SUCCESS, Hosting 릴리스 완료 |

영상은 원본을 건드리지 않고 임시 비공개 객체 두 개로 직접 분석 서버를 호출했으며 두 시험 객체만 저장된 generation으로 제거한 것을 확인했다. 실제 교육자 리포트와 제출 영상은 읽기 전용으로 확인했고 새로운 피교육자 완료 로그·평가서·메일 발송을 생성하지 않았다. 웹의 전체 제출 흐름은 로컬 회귀 검증, 분석 API는 운영 직접 검증 범위다.

## 기존 Compute 계정의 빌드 전용 권한

기존 Compute 계정은 여전히 Cloud Functions 빌드와 Python Cloud Build의 실제 빌드 주체다. 이 계정에 프로젝트 Editor와 Run 관리자 권한을 부여하지 않는다. 빌드와 실제 배포를 다음과 같이 분리했다.

| 리소스 | 기존 Compute 계정 권한 |
| --- | --- |
| 프로젝트 | `roles/logging.logWriter` |
| `gcf-v2-sources-481900880726-asia-northeast3` | `roles/storage.objectViewer` |
| `gcf-v2-uploads-481900880726.asia-northeast3.cloudfunctions.appspot.com` | `roles/storage.objectViewer` |
| `amcgi-bulletin_cloudbuild` | `roles/storage.objectViewer` |
| asia-northeast3 `gcf-artifacts` 및 `emt-video-analysis` | 각 저장소의 `roles/artifactregistry.writer` |

기존 Compute의 개별 이전 영상 ACL은 기존 자료 보존을 위해 일괄 제거하지 않았다. 실제 두 배포자는 자신의 대상 전용 런타임 계정에만 actAs 권한을 갖고, 공유 Compute 빌드 주체에는 전용 런타임 actAs를 부여하지 않는다. 계정 준비 도구에서도 이를 검증한다.

## 향후 배포 및 로컬 확인

프로젝트 루트에서 다음 명령을 사용한다.

```powershell
# 변경 없이 IAM 계획 출력
.\scripts\setup-runtime-identities.ps1
# 웹 Hosting 및 SSR
npm run deploy
# Python 빌드 및 정상 빌드 성공 후 직접 Cloud Run 배포
.\python-server\deploy.ps1 -CloudBuild
# 회귀 검사
npm test
npm run typecheck
```

`cloudbuild.yaml`은 이미지 빌드·EMT/EMT-L 회귀 시험·Artifact Registry 업로드만 수행한다. `deploy.ps1 -CloudBuild`는 실제 운영자 계정으로 Cloud Build 상태를 polling하고 성공한 고유 이미지 태그를 비공개 Cloud Run에 배포한다. 기존 `deploy.ps1`(로컬 Docker)과 `deploy.sh`는 전용 런타임 설정을 읽는 직접 배포 경로다. `gcloud builds submit --config cloudbuild.yaml` 단독 실행은 빌드 전용이다.

Windows Firebase CLI에서 선택적 esbuild 설치 및 번들 경고가 발생했으나 두 차례 Hosting/SSR 빌드 및 릴리스, 실제 UI/로그인 API가 확인됐다. 함수 비밀 연결 및 기존 Next.js 15.5.29 설정은 유지한다.

## 전환 및 복구 원칙

새 설치에서 별도 승인된 서비스 계정 준비가 필요할 때만 실제 배포 주체로 아래 명령을 사용한다. 기존 공유 Compute 계정을 배포자로 등록하지 않는다.

```powershell
.\scripts\setup-runtime-identities.ps1 -Apply -WebDeployer 'user:<실제 웹 배포자>' -AnalysisDeployer 'user:<실제 Python 배포자>'
```

현재 정본 프로필은 `separated`다. 최초 적용 시에는 계정·권한 준비 → transition 웹 배포 → Python 새 계정 전환 → 실제 사용자 기능과 분석 수치 확인 → 공유 Editor 및 불필요한 직접 런타임 역할 회수 → separated 웹 배포의 순서를 따른다. 기존 사용자 로그·평가서·수료 기록은 바꾸지 않는다.

과거 Firebase Hosting 버전에는 기존 공유 실행 계정의 리비전이 태그되어 있으므로 이전 리비전으로 무조건 돌리면 Editor 회수 이후 기능이 깨질 수 있다. 기능 또는 배포 장애가 생기면 최신 `separated` 계정 설정을 유지하며 검증된 소스 및 기존 Python 컨테이너 이미지를 재배포한다. 공유 Editor 재부여는 일반 복구 단계에 포함하지 않는다.

- [Cloud Run 서비스 실행 계정](https://docs.cloud.google.com/run/docs/configuring/services/service-identity)
- [Cloud Run functions 빌드 계정 권한](https://docs.cloud.google.com/functions/docs/building)
- [Cloud Storage 객체 ACL](https://docs.cloud.google.com/storage/docs/json_api/v1/objectAccessControls)
- [Firestore IAM](https://docs.cloud.google.com/firestore/native/docs/security/iam)
- [Firebase IAM 권한](https://firebase.google.com/docs/projects/iam/permissions/)
