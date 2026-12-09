# EMT/EMT-L 분석 서버

`app.py`는 Firebase Storage의 제출 영상을 내려받아 분석하는 Flask 서비스입니다. 웹 애플리케이션은 `EMT_ANALYSIS_SERVICE_URL`을 기준 URL로 사용합니다.

## 실행

Python 3.11 환경에서 이 디렉터리의 `requirements.txt`를 설치합니다.

```bash
cd python-server
python -m venv .venv
./.venv/bin/python -m pip install -r requirements.txt
./.venv/bin/python app.py
```

Windows에서는 위 마지막 두 명령의 `./.venv/bin/python`을 `.\.venv\Scripts\python.exe`로 바꿉니다. 기본 포트는 8080이며 `PORT` 환경 변수로 바꿀 수 있습니다. Storage 접근에 필요한 Google Cloud 자격 증명은 실행 환경에 별도로 제공해야 합니다.

```bash
curl http://localhost:8080/health
```

## API

| 메서드·경로 | 요청 |
| --- | --- |
| `GET /health` | 서비스 상태 확인 |
| `POST /analyze` | EMT 분석. JSON의 `bucketName`, `videoPath`, `xTrainPath` 필수 |
| `POST /analyze-emtl` | EMT-L 분석. JSON의 `bucketName`, `videoPath` 필수 |

두 POST 경로는 Firebase Storage 객체 이름을 받습니다. `/analyze`에는 `isAdmin`, `version`, `createVisualization`을 보낼 수 있습니다. `/analyze-emtl`은 현재 웹에서 보내는 이전 CSV·전처리 인자를 허용하고 동영상만 읽습니다. 관리자가 아닌 요청에는 동영상 190–210초 조건을 적용합니다.

EMT-L은 촬영 정지와 추적 단절을 제외한 뒤 `50° 이상 꺾임 / 유효 화면 이동 100px`를 계산합니다. 기준은 3.58회 이하입니다. 응답의 `passed`와 기존 웹 제출·리포트 연결을 유지하며, `method`, `turn50Per100Px`, `turn50MaxPer100Px`, `turn90Per100Px`, `lineDeviationP75`로 수치를 제공합니다. EMT-L의 `score`는 3.58에서 측정 빈도를 뺀 여유값입니다. 추적할 수 없는 영상은 오류로 반환합니다.

웹 요청과 제출·수료 처리의 연결은 [`lib/emt-analysis.ts`](../lib/emt-analysis.ts)와 [`lib/emt-processor.ts`](../lib/emt-processor.ts)를 참조하세요. API 계약을 로컬에서 검사하려면 프로젝트 루트에서 `python -m unittest discover -s python-server -p test_emtl_turn_route.py`를 실행합니다.

## 컨테이너와 배포

`Dockerfile`은 Python 3.11 이미지를 사용하고 Gunicorn을 `0.0.0.0:8080`에서 실행합니다. 이 폴더에서 컨테이너를 빌드합니다.

```bash
docker build -t aio-gi-emt .
docker run --rm -p 8080:8080 aio-gi-emt
```

Cloud Run에서는 4vCPU와 요청 동시성 1을 사용합니다. `EMTL_TRACKING_WORKERS=4`이면 프레임 쌍 추적을 병렬화하고 원래 순서로 합칩니다. 분석 요청 제한은 300초입니다. 후보 이미지에서 정상 길이의 PASS와 FAIL을 확인한 뒤 운영 트래픽을 옮깁니다.
배포용 [`deploy.ps1`](deploy.ps1), [`deploy.sh`](deploy.sh), [`cloudbuild.yaml`](cloudbuild.yaml)에는 프로젝트 ID, 리전, 서비스 이름이 지정되어 있습니다. 다른 Firebase/Google Cloud 프로젝트에 배포할 때 이 값을 먼저 확인하세요. 배포한 서비스의 URL은 웹 서버의 `EMT_ANALYSIS_SERVICE_URL`에 설정합니다.

## 확정 평가프로필

`GET /health`의`emtlPolicy`는`emtl-turn50-60hz-v1`·targetHz60·50°·pathStepPx1·maxPer100Px3.58을반환한다. EMT-L분석응답의`analysisProfileId`/`analysisHz`/`targetAnalysisHz`와빈도·기준을웹에서전달한다. 오래된CSV·전처리요청필드는필요없으며예전클라이언트필드는계속무시한다.
