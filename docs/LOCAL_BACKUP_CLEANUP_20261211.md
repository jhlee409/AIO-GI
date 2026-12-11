# AIO-GI 관련 로컬 백업 정리와 오류 점검 — 2026-12-11

사용자가 정상 작동을 확인한 뒤 요청한 로컬 백업 정리다. 범위는 `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련`와 `C:\Users\admin\Documents\large_project\AIO-GI`이며 다른 프로젝트·C:\REA 운영 환경을 삭제하지 않았다.

## 정리 결과

- 이전 EXE·소스·배포 복구본과 오래된 인계 ZIP **1,300개**, 사용 중이 아닌 Excel 소유자 잠금 기록 **1개**를 삭제했다. 합계 **1,301개 / 2,520,108,065 논리 바이트**다. 실제 디스크 확보 공간을 측정한 값은 아니다.
- 기본 실행 코드에서 과거 복구 경로를 읽지 않음을 확인하고 파일별 SHA-256·크기·링크·프로세스 사용 여부와 절대 경계를 대조했다. 삭제한 파일의 하드링크는 0개였고 실행 중인 백업 프로세스는 없었다. 권한 ACL을 바꾸거나 사용자 창을 강제로 종료하지 않았다.
- 현재 EXE·실행 소스·사진·문서·관리자료·학습 입력/전문가 영상·설정/인증·정상 공유 엔진과 Git은 보존했다. 런타임의 저장/복구 기록과 삭제 증례 보관함도 유지했다.
- 보호 파일 **4,193개** 중 **4,192개가 같은 해시**이며, 개발용 검사 스크립트 **1개**만 의도한 보정이다. 실행 프로그램 소스나 EXE는 재빌드/변경하지 않았다.
- 원래 사용자 요청으로 이전 개발 백업을 정리했으므로 현재 로컬 이전 버전 복구본은 없다. 향후 프로그램을 바꾸는 작업에서는 그때의 복구 입력을 새로 준비한다. 응용 프로그램의 원자 저장/실패 복구 기능을 끄지는 않았다.

| 삭제 범위 | 파일 수 | 논리 바이트 |
|---|---:|---:|
| `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\내시경영상처리\개발자용자료\recovery` | 117 | 6,079,277 |
| `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\내시경이미지관리\개발자용자료\recovery` | 597 | 1,983,678,365 |
| `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\선택된이미지편집\개발자용자료\recovery` | 90 | 2,393,704 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\.playwright-mcp` | 15 | 61,692 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\AIO-GI-annotation-admin-work` | 6 | 706,270 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\AIO-GI-annotation-work` | 9 | 873,645 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\AIO-GI-egd-navigation-work` | 9 | 703,556 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\aio-maintenance-20261208` | 26 | 3,153,587 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\aio-security-20261208` | 45 | 4,293,138 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\emt-demo-20261210` | 40 | 110,889,552 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\emt-image-rules-20261210` | 59 | 42,855,892 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\emt-title-20261210` | 29 | 41,653,360 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\EMTL_turn50_release_20261209` | 59 | 642,740 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\EMT_AIO_roll_release_20261210` | 112 | 109,232,724 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\firebase-deploy-audit-20261209` | 2 | 105,350,085 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\maintenance-three-20261210` | 62 | 16,270,498 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\rea-root-cleanup-20261210` | 14 | 8,911,209 |
| `C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\selected-image-web-20261210` | 7 | 1,139,084 |
| `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\EGD_Lesions_Dx_용_파일\이전작업_복구자료_20261210.zip` | 1 | 379,510 |
| `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\PBL증례\PBL_amc_F2_11_Bayes_theorem\~$PBL_amc_F2_10_MALTIE1longterm.xlsx` | 1 | 165 |
| `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\내시경이미지관리\개발자용자료\인계\내시경이미지관리_필요이미지계획_인계_20261210.zip` | 1 | 80,840,012 |

이전 공유 작업 공간의 `_cleanup-record` 및 `output`은 다른 프로그램의 고유 정리 기록이 있어 유지했다. 오래된 날짜의 문서에 남은 recovery 절대경로는 당시 기록이며 현재 존재하는 복구 경로가 아니다. 예전 정리/배포 스크립트를 그대로 재실행하지 않는다.

## 검사

| 항목 | 결과 |
|---|---|
| 웹 전체 테스트 | 200/200 |
| Python EMT·EMT-L API | 16/16 · 격리 Flask 시험 의존성 |
| 웹 타입 검사 / production build | 통과 / 통과 |
| 정리 후 로컬 HTTP | 화면 3개 200, 인증 없는 분석 API 2개 401 · 5/5 |
| 내시경영상처리 | 전체 240/240, 정리 후 설치 37/37 |
| 내시경이미지관리 | 설치본 539/539, 정리 후 EXE 도움말 진입 0 종료 코드 |
| 선택된이미지편집 | 자체 24/24, DOCX 19/19, 저장 안전성 6/6, HTTP 16/16 |
| 실제 DOCX/XLSX 구조 | 1,793개 통과 |
| 실제 이미지 구조 | 1,046개 통과 |
| 보존 확인 | 4,193개 기대 해시 일치 · 검사 도구 변경 1개 외 불변 |

문서 검사에서 BadZipFile로 보인 1개는 숨김 속성의 165바이트 `~$...xlsx` 소유자 기록이었다. 실제 문서가 아니며 Office 프로세스가 없고 독점 읽기가 가능한 것을 확인해 정리했다. 실제 문서를 고치거나 덮어쓰지 않았다.

영상 설치 확인의 첫 결과는 36/37이었다. 현재 EXE와 실제 빌드 소스는 일치했지만, 매번 생성되는 검사 JSON·화면 캡처의 해시를 과거 배포 해시와 비교하는 도구가 오탐했다. `tests/verify_release.py`에서 보고서 경로를 불변 프로그램 입력과 분리하고 현재 배포의 불변 파일 목록을 갱신했다. EXE·빌드 소스·불변 패키지 파일 검증은 유지하며 보정 후 37/37이다. 내용과 해시는 `expected-tool-changes.json`, `verifier-false-positive.json`에 있다.

## 남은 항목과 다음 작업

- 전체 lint: **오류 204개 / 경고 61개**. 기존 타입/스타일 항목이며 이번에 기준을 완화하거나 일괄 수정하지 않았다.
- npm audit: 치명 0, 높음 38, 중간 35, 낮음 1 · 총 74개. 정상 동작을 보존하고 의존성을 강제 주 버전 업그레이드하지 않았다. 기능별 호환성 검증과 함께 후속 정비한다.
- 기존 개발 서버는 `.next-dev`에서 유지하고 새 production build `.next`를 보존했다. 별도 점검 서버만 열었다가 종료했다.
- 실제 로그인·메일·학습 제출·수료·운영 Firebase 쓰기/배포·다른 물리 PC는 이번 검사 범위가 아니다.
- 실행 파일 SHA-256: {"내시경영상처리": "efcadd5c6bb698a6325fc3eee6c3f369178475ae8955d083e484b334ff7888f0", "내시경이미지관리": "c0b953af817f0e20b88036b6a570f26d835687d6cf0cf7174b46316181f28a23", "선택된이미지편집": "ce4b1fc7b38567a3a93fabeafa12024a460afc2f5c73ccb9ba9129b45d7e4f68"}.

## 상세 근거

`.local/backup-cleanup-20261211`에 삭제 계획·파일별 SHA/크기·보호 지문·검사 로그·보정 내역을 보관한다. 해당 폴더는 Git 제외다. 개인 이름이 있을 수 있는 원자료 경로 목록은 OneDrive의 공개 개발 보고서에 복제하지 않았다. 프로그램별 요약은 각 `개발자용자료/reports/backup-cleanup-20261211/cleanup-summary.json`이다.

## 이번 점검 생성물 정리

이번 실행이 만든 합성 시험·설치 확인 폴더, API 시험 의존성, 작업 공간 감사 스크립트 사본 **899개 / 650,367,861 논리 바이트**를 정리했다. 포함된 공유 엔진 하드링크는 해당 이름만 제거하고 바이트/속성을 바꾸지 않았다. 필요한 감사 스크립트와 지문/검사 결과는 .local의 이번 기록에 남겼다. 현재 이미지관리 매니페스트 97개와 영상 실제 빌드 입력 32개·불변 패키지 49개의 해시를 확인했다. 이전 임시 작업 폴더와 검사 의존성에 실행 의존성은 없다.
