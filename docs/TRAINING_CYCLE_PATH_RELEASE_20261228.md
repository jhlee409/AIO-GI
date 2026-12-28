# 교육주기 백업 경로 교정·운영 재배포·PC 도우미 갱신 — 2026-12-28

## 완료 결과

- 요청 경로: `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\년도별학습성과백업`.
- 운영 공개 관리자 JS에서 실제 상수를 AST로 해석해 위 경로와의 일치를 확인했다. 이전 jhlee/EGD 하위 경로를 사용하는 배포 코드를 교체했다. 운영 JS SHA는 이번 로컬 Hosting 패키지와 일치한다.
- 활성 SSR: `ssramcgibulletin-00192-yop`, 정상 활성, 트래픽 100%. 이전 `ssramcgibulletin-00191-qud`에서 교체됐다. Hosting 및 연결된 SSR만 배포했으며 Storage/Firestore 규칙·분석 Python 서비스는 배포하지 않았다.
- PC 도우미: service aio-gi-training-cycle / version2 / backupProtocolVersion3 / busy=false. appOrigin은 운영 Hosting, apiOrigin은 현재 정식 SSR URI이며 위 목적지를 사용한다.
- 웹의 service/version/destination 연결 판정이 true다. 실제 Origin을 넣은 health200, 로컬 연결 OPTIONS204·허용 Origin/Private-Network 헤더, 미인증 status401을 확인했다. 관리자 실제 로그인 화면 조작은 하지 않았다.
- 전체 HTTP 검증 8/8: 관리자/로그인200, 운영/직접 SSR 초기화 API401, 도우미 health200·OPTIONS204·미인증 status401 등. 도우미는 별도 검사에서 잘못된 Origin403도 확인했다.

## 운영 설정 보존

기존 환경 키의 값 지문과 secret 연결은 모두 유지됐다. 실행 계정·메모리·CPU·요청 제한·두 secret 버전 설정도 이전과 일치한다. 전체 환경 집합에는 비밀값이 아닌 `FUNCTION_REGION=asia-northeast3` 한 항목이 추가되어, 전체 환경이 완전히 같다고 기록하지 않는다. Firebase 기본 설정인 __FIREBASE_DEFAULTS__도 보존됐다. 환경값·키·토큰 원문은 증적에 저장하지 않았다.

## 소스와 도구

- `lib/training-cycle-config.ts`: 사용자명 admin과 상위 AIO-GI관련/년도별학습성과백업으로 교정.
- `tests/training-cycle-reset.test.mjs`: 기존 목적지 회귀 조건을 사용자 지정 경로로 교정.
- AGENTS·README·교육주기 운영 문서: 현재 경로와 과거 백업 보존 안내를 맞춤. 과거 검사 보고서의 잘못된 경로 표기는 당시 사실로 보존하고 후속 완료 링크를 추가.
- 도우미 설치/실행/복원 검증 소스는 이미 있던 최신 코드 그대로 사용했다. 소유권과 유휴 상태를 확인한 구 실행본만 종료한 뒤 정식 설치 스크립트로 갱신했다. 콘솔 없는 GUI launcher와 현재 사용자 로그인/5분 재시작 트리거2개를 설치했다. 시작/자동 재시작은 대기만 하며 초기화나 중단된 삭제를 자동 재개하지 않는다.
- 프로젝트 선언/잠금 CLI16.0.1을 비공개 별도 tools 폴더에 설치해 배포했다. 기존 프로젝트 node_modules·package/lock은 변경하지 않았다. 배포에는 기존 120초·파일 기반 discovery 설정을 적용했다.

## 검증과 한계

- TypeScript·수정 설정 모듈 ESLint·production build86페이지 통과. Firebase 배포 과정의 production build도 통과.
- 기본 npm test는449개 중448개 통과, Windows PowerShell5의 실행 정책으로 기존 오프라인 provisioning 검사1개가 막혔다. 시스템 정책을 바꾸지 않고, 비공개 검증 어댑터가 해당 한 호출만 실제 설치된 PowerShell7로 선택하게 한 뒤 기존 모든 검증을 그대로 실행하여 **449/449 통과**했다. 정식 검사 로직과 오프라인/비적용 조건은 변경하지 않았다.
- 공용 project_paths.py 전후 읽기 전용 점검 ok=true, 설정 수리/남은 소스 참조0. 실제 폴더 이동·이름 변경이나 기존 백업 이동·삭제는 하지 않았다.
- 실제 교육주기 초기화·백업·복구·학습 기록/리포트/제출 영상 삭제를 실행하지 않았다. 명단·Authentication·교육 자료를 읽거나 바꾸지 않았다. 실제 관리자 로그인 상태의 버튼/상태 표시와 브라우저 로컬 네트워크 권한 UI, 실제 OneDrive 쓰기/원격 동기화·재해 복구는 미검증이다.

## 다음 사용

운영 관리자 화면을 새로고침해 최신 메뉴를 사용한다. 브라우저의 로컬 네트워크 권한이 필요한 경우에는 사용자 환경에서 확인한다. 이 PC 도우미의 경로·프로토콜·API·대기 상태는 이번 검사에서 확인했으며 실제 초기화는 종료할 기수에 대한 별도 관리자 작업이다. 다른 PC의 사용자명/경로/도우미 설치는 별도 확인한다.

증적: Git 제외 `.local/cycle-path-release-20261228/`. `PRODUCTION_AFTER.json`, `production-before.json`, `environment-final-comparison.json`, `helper-after.json`, `helper-connection.json`, 전후 task XML, tests/build/deploy 로그와 공개 배포 파일 SHA를 보존했다.
