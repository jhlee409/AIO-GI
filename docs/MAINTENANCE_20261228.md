> 같은 날 추가 목표 유지보수 결과: 시청 체크포인트의 반복 문서 읽기를 2→1로 줄이고 경쟁 최초 요청의 기존 generation/duration 보존, 명단 별칭 조회 실패 우선순위 및 필드 projection, 중단된 CLI 설치의 검증 후 교체를 적용했다. 시작498/498 → 최종505/505, 타입·미사용·ESLint·빌드81/81, 로컬 HTTP14/14, Python 소스16개 구문 검사, 보호파일9/9 동일 및 도우미 유휴 확인. 실제 운영 재배포 및 실물 데이터 작업은 없다. 캐시14개/236,593바이트만 추가 정리했다. 상세 기록과 직전 복구본은 PROJECT_STATUS.md와 `.local/goal-maintenance-20261228/`에 있다.
> 같은 날 후속: 남은16건 경고를 모두 해소하고 전체/실행 audit0건·웹490개·빌드까지 검증했다. 현재 직전 소스/설치 위치는 dependency-remediation-20261228/previous이다. 아래 작업 당시 source ZIP은 최신본 검증 후 정리했고 다른 복구/원자료는 보존했다. [최신 의존성 결과](DEPENDENCY_SECURITY_20261228.md)를 따른다.

# AIO-GI 오류 점검·최적화·로컬 정리 — 2026-12-28

작업 시작 Git HEAD는 `812b787714a74bcaec17f922635f7d9b95f20969`이다. 현재 체크아웃의 소스·생성물·로컬 복구 자료만 유지보수했다. 운영 Hosting/Cloud Run/Firebase, 실제 학습·수료 기록 및 교육주기 학습성과 백업 폴더는 변경하지 않았다. 커밋·푸시는 이번 요청에서 수행하지 않았다.

## 리포트 집계 최적화

`lib/hooks/useCalculateAccumulatedWatchTime.ts`의 기록별·별칭별 중복 배열과 재순회를 없애고, 각 기록의 시청률을 한 번 계산하여 최댓값과 최신 저장 시각을 집계한다. 제목·분류·URL이 같은 강의의 별칭 해석은 해당 요청 안에서만 재사용한다. 기록·명단·권한을 요청 사이에 캐시하지 않는다.

첫 기록의 duration/category/videoUrl, 별칭의 순서와 대소문자, 최종 세션/elapsed 체크포인트, 0~100% 범위, 같은 영상의 반복 시청을 합산하지 않는 규칙, 최대 4개 병렬 조회와 30개 이메일 단위 조회를 유지한다. EMT/EMT-L 계산·이미지 규칙과 교육주기/월별 수료 기준은 변경하지 않았다.

합성 피교육자180명·저장 세션54,000건을 준비1회 뒤 동일 프로세스에서 전후9회 번갈아 측정했다. 집계 중앙값은 126.6123→77.3156ms(38.9% 감소), 함수 반환 직후 heap 증가량 중앙값은 16,960,096→8,230,240바이트(51.5% 감소)다. 모든 결과의 순서·내용 SHA256이 동일했다. 네트워크/Firestore 지연을 제외한 합성 집계 측정이며 전체 서비스 속도나 프로세스 최대 메모리 수치가 아니다. 원문은 `.local/maintenance-20261228/aggregation-benchmark.json`이다.

## 오류·기능 검사

| 항목 | 결과 |
| --- | --- |
| 작업 전 웹 회귀 | 479/479 통과 |
| 최종 웹 회귀 | 484/484 통과, 실패/건너뜀0 |
| Python EMT·EMT-L API 계약 | 16/16 통과, 모의 Storage 사용 |
| TypeScript / 전체 ESLint | 모두 통과 |
| 미사용 로컬 선언/매개변수 추가 진단 | 작업 전 오류0 |
| Production 빌드 | Next.js15.5.29 통과, 생성 단계86/86 |
| 설치 트리 | npm ls --all 전후 통과, package/lock 변경 없음 |
| 정리 후 로컬 HTTP | 6/6 통과 |
| PC 고정 도구 | Node22.18.0/npm10.9.3/CLI16.0.1, 준비 완료 |
| 기존 백업 도우미 | 프로토콜3/설정1, loopback·경로 일치·유휴, PID8084 유지 |

로컬 HTTP는 `/login`·`/courses/basic`·`/admin`의200, 인증 없는 `/api/admin/training-cycle`·`/api/admin/automatic-education`의401, GET을 제공하지 않는 `/api/instructor/generate-report`의405를 확인했다. 생성한 임시 서버와 포트3166은 종료했다. 실제 관리자 보고서 생성이나 로그인 후 화면 조작 검증은 수행하지 않았다.

Python 검사는 기존 Python3.13 환경에 검사 전용 Flask3.0.0/Flask-Cors4.0.0을 격리 준비하여 수행했고, 검사 후 그 설치 폴더를 삭제했다. 기존 NumPy/OpenCV와 전역 Python 환경을 변경하지 않았다. Cloud Run의 Python3.11 컨테이너 전체 재빌드·실제 영상 분석·운영 배포 검증과 구분한다.

## 정리한 파일과 보존 범위

실행/테스트 참조와 프로세스를 대조하고 절대 경계·reparse point·실제 파일 링크 수·크기/mtime·SHA256을 검증했다. AIO-GI 내부29개 경로, **112,024개 파일 / 3,779,971,546바이트(약3.78GB 논리 크기)**를 삭제했으며 모든 대상 경로가 사라진 것을 확인했다.

- 오래된 `.firebase` 배포 staging 및 정지된 `.next-dev`.
- 이전 의존성 복구 트리, 이전 배포용 격리 CLI, 검사 전용 Python 설치와 Chrome 프로필.
- 과거 코드 스냅샷9개 및 이전 안내/문서 사본, 폐기된 달력 초기화 프로토타입과 완료된 초안.
- 이전 증례 게시 복구본2개와 작업용 코드화/전체 증례 사본, 오래된 SSR ZIP3개.

원자료 `data/`·`output/`·`expert_videos/`·인증/환경/Firebase 설정 등 최초 보호31개와 PC 설정2개의 SHA/크기가 같다. 현재 `node_modules`·정상 production `.next`와 유효한 빌드 캐시·Git 이력·기존 도우미는 보존했다. 유일한 REA 복구 원자료와 과거 검사·삭제 이력은 중복 백업으로 취급하지 않았다. 명단·Authentication·강의 영상·수강생 제출 자료 및 교육주기 학습성과 백업 폴더에는 삭제를 적용하지 않았다.

### 종류별 직전 복구 입력

| 종류 | 보존 위치와 확인 |
| --- | --- |
| 이번 작업 직전 소스 | `.local/maintenance-20261228/previous/source-before.zip`, 추적 파일473개, CRC/SHA 검증 |
| 보관 중인 최신 SSR ZIP | `.local/egd-cross-check-20261215/previous-ssr-00123.zip`, CRC/SHA 검증 |
| 최신 로컬 증례 복구본 | `.local/egd-december-only-20261221/gcs-recovery/20261221-152741-a98ae9ba`, 이전675개·새57개 SHA 검증 |

SSR ZIP00123은 로컬에 남아 있는 아카이브 가운데 가장 최신이며 현재 운영 리비전의 직전본임을 뜻하지 않는다. 실제 운영 롤백에는 별도의 배포 리비전 대조가 필요하다. 이번 소스와 패키지 잠금 파일은 작업 시작 시점 그대로 복구할 수 있다. 삭제한 과거 경로가 과거 문서에 나타나면 당시 이력이며, 현재 복구 위치는 위 표와 `previous/README.md`를 따른다. 실제 학습 기록 백업은 수행하지 않았다.

삭제 목록은 `cleanup-files.json.gz`(파일별 SHA), `cleanup-plan.json`, 삭제 결과는 `cleanup-result.json`에 있다. 처음 삭제 전 검사에서 Windows DirEntry.stat의 링크 수0을 실제 변경으로 잘못 판정해 중단했으며, 해당 파일의 SHA/mtime/크기가 같음을 확인하고 lstat의 실제 링크 수로 재검증한 뒤 진행했다. 최초 진단은 `cleanup-validation-first-failed.json`에 보존했다. 최종 검증에서 링크·예상 밖 파일은0이었다.

## 남은 의존성 경고와 다음 작업

실제 npm audit 전체는 치명0·높음0·중간15·낮음1(총16), 실행 의존성만은 중간12·낮음1(총13)이다. 경고를 없애기 위한 강제 major 업데이트는 하지 않았다. 일부 해결안은 firebase-admin14 계열 변경을 요구하므로 별도 호환 검증 후 처리한다. 경고0이나 취약점 부재를 주장하지 않는다. 원문은 `npm-audit-before.json`·`npm-audit-runtime.json`이다.

다음 작업은 남은 의존성의 호환 업데이트 검증과, 필요 시 별도로 요청한 운영 배포다. 실제 로그인 제출·SMTP·명단/Auth 변경·교육주기 초기화, 다른 물리 PC와 Cloud Run 전체 컨테이너는 이번 검증 범위 밖이다. 요약 및 보호 검증 결과는 `.local/maintenance-20261228/RESULT.json`에 있다.
