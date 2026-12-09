# EMT 새 P95 기준 운영 반영 — 2026-12-10

EMT 독립판의 고정 기준을 AIO-GI·Firebase·공용 Cloud Run에 반영했다. EMT는 **영상 면내 회전 절대각속도 P95 ≥18.410575358114013°/초이면 PASS**, 점수=P95−기준이다. EMT-L은 기존 전체시야60Hz목표·공간1px·50°빈도≤3.58회/유효 이동100px를 유지한다.

| 구분 | EMT | EMT-L |
|---|---|---|
| 프로필 | emt-roll-p95-60hz-v1 | emtl-turn50-60hz-v1 |
| 서버 경로 | /analyze | /analyze-emtl |
| 판정 모듈 | local_roll_evaluation.py | local_turn_evaluation.py |
| 영상 점수 | P95−18.410575358114013 | 3.58−50°빈도 |
| 제출 조건 | 사진62–66장·영상300–330초 | 사진42–48장·영상190–210초 |
| 독립 EXE | 1.1.0 유지 | 1.1.1 유지 |

## 실제 배포

| 항목 | 값 |
|---|---|
| 프로젝트·리전·분석 서비스 | amcgi-bulletin · asia-northeast3 · emt-video-analysis |
| 운영 분석 리비전 | emt-video-analysis-emt-roll-p95-v1-1210 |
| 분석 트래픽 | 100% |
| 이미지 | gcr.io/amcgi-bulletin/emt-video-analysis@sha256:3bd45768bffcd678724d3682b894e2ebc9c29feebc6a81dc663811b54263a70f |
| Cloud Build | 080d5229-31fa-4ef5-9fe8-832921585c94 |
| 분석 기본 URL | https://emt-video-analysis-zgt3jh5alq-du.a.run.app |
| 실제 AIO 설정 URL | https://emt-video-analysis-481900880726.asia-northeast3.run.app |
| Firebase Hosting 버전 | 308b8888b5a3e324 |
| Firebase Hosting 릴리스 | 1796859196780000 |
| Firebase SSR 리비전 | ssramcgibulletin-00110-qav |
| SSR 소스 세대 | 1796859070495518 |

배포 시각과 원시 식별자·검증 수치는 같은 이름의 릴리스 JSON을 정본으로 삼는다. 다음 작업 전에는 실제 서비스 설정·트래픽·health를 다시 확인한다.

## 배포 중 조치

- The first Firebase attempt stopped during the local default10-second discovery check before API promotion.
- The successful retry used process-only FUNCTIONS_DISCOVERY_TIMEOUT=120; deployed analysis timeout stays300seconds.
- New SSR readiness triggered promotion of the already-tested immutable API revision.
- No commit/push performed; credential-free source patch and manifest are supplied for the next PC.

## 코드와 데이터 흐름

- 서버의 새 EMT 모듈은 독립판1.1.0과 바이트가 같다. 전체시야 Shi–Tomasi→양방향LK→RANSAC 유사변환으로 인접 프레임 쌍을 추적한다. 목표60Hz, 실제60fps미만은 원본 간격을 사용하고 프레임을 복제하지 않는다.
- link의5열이 모두 유한한 쌍에서 정지쌍을 포함해 `abs(roll_degrees)/(1/hz)`의 NumPy linear P95를 구한다. 누락 구간을 연결하지 않는다. 영상 면내 회전이며 실제3차원 내시경 선단의 꺾임 각도가 아니다.
- /analyze는 영상만 내려받는다. 이전 CSV·SVM 및 요청으로 주입한 기준·Hz·프로필은 사용하지 않는다. 기존 입력 CSV·원본 영상·사진·수료 기록을 재학습이나 점수 변경을 위해 덮어쓰지 않는다.
- 웹은 서버의 프로필·고정 기준·유한한P95/점수를 확인하고 구형SVM 응답을 거절한다. P95·기준·프로필·실제Hz·유효 추적쌍을 작업 결과에 저장하고 화면·평가서·완료 로그에 전달한다. 새 EMT에 가짜Mean/StdG를 만들지 않는다.
- EMT-L 판정 모듈·API 함수·공통 추적기5개는 변경하지 않았다. Cloud Run의 EMT-L 병렬 실행 래퍼와 독립판의 실행 형태는 다를 수 있으나 판정 수학과 동일 배열의 결과는 같다. 공용 서버에는 두API를 함께 유지한다.

## 검증 결과

- Python API 16개 통과. 고정 프로필·PASS/FAIL·길이 경계·기존 관리자 처리·CSV 미사용·오류/임시파일 정리·양쪽health를 검사했다.
- 저장 배열 재계산: EMT13편과 EMT-L7편의 기존 수치·판정이 일치했다. 원본 전체를 클라우드에서 다시 추적한 결과로 표현하지 않는다.
- 웹 자동검사 173개, 타입검사·빌드 통과. 린트는 210오류·61경고이며 기존 문제를 모두 해결했다고 기록하지 않는다.
- 무트래픽 후보의 정상 길이 합성 검증 4건을 확인하고 운영health의 두 프로필을 확인했다. 합성 결과와 처리 시간은 다음과 같다.

```json
[
  {
    "route": "/analyze",
    "expected": true,
    "passed": true,
    "seconds": 130.3534306000074,
    "profile": "emt-roll-p95-60hz-v1",
    "value": 22.884530564250984,
    "score": 4.473955206136971
  },
  {
    "route": "/analyze",
    "expected": false,
    "passed": false,
    "seconds": 123.40257029999339,
    "profile": "emt-roll-p95-60hz-v1",
    "value": 2.866390543385493,
    "score": -15.54418481472852
  },
  {
    "route": "/analyze-emtl",
    "expected": true,
    "passed": true,
    "seconds": 45.31709490000503,
    "profile": "emtl-turn50-60hz-v1",
    "value": 0.0,
    "score": 3.58
  },
  {
    "route": "/analyze-emtl",
    "expected": false,
    "passed": false,
    "seconds": 47.51863169998978,
    "profile": "emtl-turn50-60hz-v1",
    "value": 4.063926940639269,
    "score": -0.483926940639269
  }
]
```

현재 엄선본 재현과 내부 제외 검증은 미지 영상100% 정확도의 증거가 아니다. 새 시행자의 독립 정답 자료를 사용한 외부 검증은 다음 과제다.

## 정리와 확인 범위

```json
{
  "objectsRemoved": [
    {
      "object": "qa/emt-roll-p95-20261210-e96204c13e/emt-pass.avi",
      "generation": "1796857722201331",
      "removed": true
    },
    {
      "object": "qa/emt-roll-p95-20261210-e96204c13e/emt-fail.avi",
      "generation": "1796857892827226",
      "removed": true
    },
    {
      "object": "qa/emt-roll-p95-20261210-e96204c13e/emtl-pass.avi",
      "generation": "1796857988644870",
      "removed": true
    },
    {
      "object": "qa/emt-roll-p95-20261210-e96204c13e/emtl-fail.avi",
      "generation": "1796858027619777",
      "removed": true
    }
  ],
  "tagRemoved": true,
  "scope": "Only four SHA-verified procedural fixture objects from this release"
}
```

- 기준 EMT13편·EMT-L7편은 저장 추적배열로 점수·판정을 재계산했다. 실제 교육 영상을 클라우드에 업로드하지 않았다.
- 클라우드 후보4건과 운영1건은 모두 생성한 합성 영상이다. 실제 제출·수료기록·메일 쓰기 및 수강자 계정의 수동 화면 검사는 수행하지 않았다.
- 전체 린트210오류·61경고는 기존 문제로 남아 있다. 이번 변경의 새 미사용 인자 경고는 제거했다.
- 엄선 표본내13/13·7/7 재현은 외부 미지 영상100% 정확도를 뜻하지 않는다.

## 다른 PC에서 후속 작업

1. 두 제품 폴더 전체를 OneDrive에서 로컬 동기화하고 AGENTS·PROJECT_STATUS·DECISIONS·README·INTEGRATION을 읽는다. AIO-GI 저장소는 별도로 가져오며 현재 커밋/작업트리와 배포 소스 해시를 최종 검증 기록으로 대조한다. 이번 작업은commit/push를 포함하지 않으므로 GitHub main만 가져온 것을 최신 운영 소스 확보로 간주하지 않는다. 두 제품 개발자용자료/reports의 AIO_GI_EMT_ROLL_P95_PATCH_20261210.zip과 AIO_SOURCE_PATCH_MANIFEST_20261210.json의 안내·패치·소스·manifest를 사용한다.
2. 독립판 현행 모듈은 EMT의 src/local_roll_evaluation.py, EMT-L의 src/local_turn_evaluation.py다. AIO-GI python-server의 대응 모듈과 추적 의존성을 비교한다. 작업 전후 같은 저장 배열과 실제 입력의 단위·Hz·유효쌍·점수·판정을 검사한다.
3. tools/integrate_aio.py는 여전히 이전SVM 전용이며 --legacy-svm을 명시해야 실행된다. 현행P95 또는50°를 반영하는 도구가 아니다. 제품의 src/app.py·Dockerfile도 이전SVM 보존본이며 공용 서버의 배포 입력으로 사용하지 않는다.
4. Python 두API 계약, 관련 웹 시험, 타입·빌드를 검사하고 공용 python-server 전체를 후보로 검증한다. 웹을 바꾸면 Firebase Hosting/SSR도 별도로 확인한다. 실제 서비스URL과health의 두 정책을 확인한 뒤 배포를 완료했다고 기록한다.
5. 환경파일·인증자료는 다른PC에서 별도로 준비한다. private SSR소스ZIP·.env·서비스계정 파일을 제품 OneDrive 폴더에 넣지 않는다. 배포 소스 해시·비공개 복구본은 배포 작업의 최종 검증 기록에서 관리한다.

Windows Firebase CLI에서 큰SSR의 초기화·함수검색이 기본10초 제한으로 끝나는 경우, 배포를 실행할 현재 PowerShell 프로세스에 다음 값을 설정한 뒤 검증한 배포 명령을 다시 실행한다.

```powershell
$env:FUNCTIONS_DISCOVERY_TIMEOUT = '120'
```

이 값의 단위는초이며 CLI 초기화/검색에만 적용된다. .env나 운영 서비스 설정에 저장하지 않는다. Cloud Run 영상 분석 요청 제한300초와 판정 수학은 바꾸지 않는다. 최초 시도와 재시도 결과는 릴리스 JSON의 deploymentNotes에 기록하며, 재시도 성공 후 첫 실패를 미해결 운영 장애로 남기지 않는다.

## 복구

- 분석 서버 이전 리비전: `emt-video-analysis-emtl-turn50-v1-1209`. 문제 시 해당 리비전으로 트래픽을 되돌리고 두API를 확인한다.
- Firebase 이전 Hosting 버전: `9e9b0b374f10e2b7`. 이전 SSR 리비전: `ssramcgibulletin-00109-zos`, 소스 세대: `1796800829854781`.
- Hosting 버전과SSR 함수는 함께 확인한다. Hosting만 되돌린 것을SSR 코드 복구로 간주하지 않는다. 기존 SSR소스의 저장 위치·세대와 복구본은 릴리스JSON 및 비공개 배포 복구 기록을 따른다.
- 독립판 EXE는 이번 운영 반영에서 변경하지 않았다. EMT1.1.0 SHA-256 `25c45ea5fc4901cf34c3711cb4921fe5b9a01b7ad0d1e3d7c65cc4e774f52d52`, EMT-L1.1.1 SHA-256 `292325e52593b2ad1bcd6d591bfc39888b1b01921f4b3452472cc63d43116e11`를 유지한다.
- 기존12/9 인계서·연구·배포 이력의 당시 수치와 판정은 보존했다. 그 안의 '일반EMT 운영은 SVM/미반영'은 작성 당시 상태이며 최신 운영 기준은 이12/10 기록을 따른다.
