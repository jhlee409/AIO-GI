## 실행 계정 분리 운영 적용 (2026-12-26)

운영 Python 서비스는 `aio-gi-analysis-runtime@amcgi-bulletin.iam.gserviceaccount.com`을 사용한다. 검증된 EMT/EMT-L 제출 영상의 객체별 읽기 ACL만 받으며 프로젝트/학습 버킷 데이터 권한은 없다. 기존 Python 이미지와 평가 기준은 유지했다.

```powershell
# 프로젝트 루트에서 Cloud Build와 배포를 한 명령으로 실행
.\python-server\deploy.ps1 -CloudBuild
```

`cloudbuild.yaml`은 빌드·회귀 시험·이미지 업로드만 하며 직접 서비스 배포를 하지 않는다. `deploy.ps1 -CloudBuild`가 빌드 성공을 기다린 다음 실제 로그인한 배포 주체로 선정된 계정을 적용한다. 로컬 Docker를 사용할 때는 `python-server`에서 기존 `.\deploy.ps1` 또는 `./deploy.sh`를 사용한다. [권한 및 복구 문서](../docs/RUNTIME_IDENTITIES.md)를 따른다.

---

# EMT / EMT-L 분석 서버

<!-- EMT_ROLL_P95_RELEASE_20261210:BEGIN -->
최신 운영 반영은 2026-12-10의 [EMT P95 배포·복구 기록](../docs/EMT_ROLL_P95_RELEASE_20261210.md)을 따른다. 현재 두 프로필과 실제 리비전·확인 범위는 해당 기록을 먼저 확인한다. Windows Firebase CLI의SSR 검색 초기화만 오래 걸리면 현재 PowerShell에서 `$env:FUNCTIONS_DISCOVERY_TIMEOUT = '120'`을 설정한다. CLI의초단위 검색 제한이며 이 서버의300초 분석 제한과는 별개다.
<!-- EMT_ROLL_P95_RELEASE_20261210:END -->

`app.py`는 Firebase Storage의 제출 영상을 내려받아 두 개의 고정 프로필로 평가하는 Flask 서비스다. 웹은 `EMT_ANALYSIS_SERVICE_URL`을 기준 URL로 사용한다.

| API | 필수 요청 | 영상 PASS |
|---|---|---|
| `GET /health` | 없음 | `emtPolicy`와 `emtlPolicy`로 현재 프로필 확인 |
| `POST /analyze` | `bucketName`, `videoPath` | 영상 면내 회전 절대각속도 P95 ≥18.410575358114013°/초 |
| `POST /analyze-emtl` | `bucketName`, `videoPath` | 50° 이상 꺾임 ≤3.58회/유효 이동100px |

## EMT 프로필

`local_roll_evaluation.py`는 독립 EMT1.1.0과 바이트가 같은 판정 모듈이다. 프로필은 `emt-roll-p95-60hz-v1`이다. 전체시야 Shi–Tomasi→양방향 LK→RANSAC 유사변환으로 인접 프레임 쌍의 면내 회전을 측정한다. 목표60Hz이며60fps 미만은 실제 원본 간격으로 분석하고 프레임을 복제하지 않는다.

유효쌍은 link의5열이 모두 유한한 행이다. 정지쌍을 포함한 유효쌍 전체에서 `abs(roll_degrees)/(1/hz)`의 NumPy `linear` P95를 계산한다. 추적 누락 구간을 이어 붙이지 않는다. 점수는 `P95−18.410575358114013`이며0이상PASS다. 실제3차원 내시경 선단 꺾임을 측정한 각도가 아니다.

일반 요청에는300–330초(양 끝 포함)를 적용한다. 기존 `isAdmin: true`의 길이 검사 우회는 유지한다. 웹의 사진62–66장 제출 조건은 별도다. 기준CSV는 내려받거나 학습에 사용하지 않는다. 예전 클라이언트가 보내는 `xTrainPath`, `version`, `createVisualization` 및 임계값·Hz·프로필 변경 필드는 판정에 영향을 주지 않는다.

응답에는 기존 `passed`, `score`, `message`, `duration`, `failureReason`, `detectedFrames`, `totalFrames`와 다음 수치를 포함한다.

- `method: roll_abs_rate_p95`, `analysisProfileId: emt-roll-p95-60hz-v1`
- `rollAbsRateP95`, `rollAbsRateP95MinDegPerSecond`
- `analysisHz`, `targetAnalysisHz`, `trackingMethod`
- `trackedLinks`, `totalLinks`, `validTrackingFraction`
- `quantileMethod: linear`, `includesStillPairs: true`

과거G특징을 새 지표로 오인하지 않도록 EMT 응답에서 `meanG`·`stdG`를 만들지 않는다. `visualizationUrls`는 빈 배열이다. 구형 SVM 함수는 app.py에 비교용으로만 보존돼 있으며 어느 활성 분석 경로도 호출하지 않는다.

## EMT-L 프로필

`local_turn_evaluation.py`의 `emtl-turn50-60hz-v1`을 유지한다. 전체시야 목표60Hz·공간1px, 촬영 정지와 추적 단절을 제외한 유효 이동100px당50°이상 꺾임3.58회 이하가PASS다. 점수는3.58−빈도다. 실제60fps 미만 영상의 프레임을 복제하지 않는다.

일반 요청은190–210초(양 끝 포함), 기존 관리자 우회는 유지한다. 웹의 사진42–48장 조건은 별도다. 응답의 `turn50Per100Px`, `turn50MaxPer100Px`, `turn90Per100Px`, `lineDeviationP75` 및 프로필·Hz 메타를 유지한다. 예전CSV·전처리·임계값 요청 필드는 판정에 영향을 주지 않는다.

두 제품의 shared tracker5개는 같은 구현이다. EMT-L 판정 모듈과 추적 소스는 이번 EMT 반영에서 변경하지 않았다. 같은 입력의 신호·수치가 달라지면 변수 이름만 비교하지 말고ROI·시간축·프레임 처리·유효쌍·분모를 확인한다.

## 오류와 제출 처리

JSON/필수 필드, 영상 메타데이터, 길이, 판정 가능한 추적 부족은HTTP400과 `error`를 반환한다. Storage 또는 예상하지 못한 실행 실패는HTTP500이다. 분석하지 않은 오류 응답에는 `passed`나 가짜 점수를 넣지 않는다. 내려받은 임시 영상은 성공·오류 후 제거한다.

웹 제출·수료 연결은 `lib/emt-analysis.ts`, `lib/emt-processor.ts`를 참조한다. 현행 프로필과 유한한 지표·점수를 웹에서 확인하고 과거SVM 응답을 새 결과로 받아들이지 않는다. 실제 교육자료·메일·학습기록 쓰기로 배포시험을 하지 않는다.

## 실행·검사

Python3.11 환경에서 이 폴더의 `requirements.txt`를 설치한다. Storage 자격증명은 실행 환경에서 별도 제공하며 소스에 넣지 않는다.

```bash
cd python-server
python -m venv .venv
./.venv/bin/python -m pip install -r requirements.txt
./.venv/bin/python app.py
```

Windows에서는 Python 경로를 `.venv\Scripts\python.exe`로 바꾼다. 기본 포트8080이며 `PORT`로 바꿀 수 있다. 프로젝트 루트에서 모의Storage API 계약을 함께 검사한다.

```bash
python -m unittest discover -s python-server -p 'test_*_route.py'
```

엄선본13편·EMT-L7편의 저장 배열 재계산과 추적 소스 해시 비교는 배포 증빙에 보존한다. 현재 표본 재현은 미지 영상의100% 정확도를 뜻하지 않는다. 독립판 원본·CSV·배열을 바꾸지 않는다.

## 컨테이너·운영 배포

Dockerfile은 Python3.11, 고정 의존성, 두 판정 모듈과 추적 의존성을 함께 포함한다. 공용 서비스는 `/analyze`와 `/analyze-emtl` 두 경로가 모두 있어야 한다. 한 제품의 구형 app.py만 단독 배포하지 않는다.

```bash
docker build -t aio-gi-emt .
docker run --rm -p 8080:8080 aio-gi-emt
```

Cloud Run 설정은4vCPU·요청 동시성1·요청 제한300초다. EMT 모듈은 독립판과 같이 추적2작업을 사용한다. EMT-L은 `EMTL_TRACKING_WORKERS=4`로 추적하고 시간순으로 합친다. 무트래픽 후보에서 각 프로필의 정상 길이 합성PASS/FAIL과health 정책을 확인한 뒤 운영 트래픽을 전환한다.

`deploy.ps1`, `deploy.sh`, `cloudbuild.yaml`에는 프로젝트·리전·서비스가 지정돼 있으므로 실제 대상과 현재트래픽·이전리비전을 확인한다. 웹 변경 배포는 Firebase Hosting/SSR과 분석 Cloud Run을 구분해 검사한다. 배포 리비전·이미지해시·실제 서비스URL·검증결과·복구 명령은 해당 릴리스 기록에 남긴다.
