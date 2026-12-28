> 후속 완료: 이 보고서는 교정 전 상태다. 요청한 경로 재배포·PC 도우미 갱신과 연결 검증을 마쳤다. [완료 결과](TRAINING_CYCLE_PATH_RELEASE_20261228.md)를 따른다.

# 교육주기 초기화 운영 반영 확인 — 2026-12-28

## 결과

초기화 메뉴와 서버 API는 배포되었지만, 백업 경로는 이 대화에서 요청한 값과 다르다. 현재 PC 도우미의 연결 조건도 충족하지 못한다. 이번 작업에서는 앱 소스·설정·도우미 실행 상태·운영 자료를 변경하지 않았다.

| 항목 | 확인 결과 |
| --- | --- |
| 운영 관리자 페이지 | HTTP 200; 배포된 JavaScript에 교육주기 초기화 메뉴·확인 문구·연결 검사 포함 |
| 활성 SSR | `ssramcgibulletin-00191-qud`, 정상 활성, 트래픽 100% |
| 교육주기 API | 배포 아카이브의 실제 API 코드에 backupProtocolVersion 3 확인. 미인증 GET은 HTTP 401 |
| 운영 코드 백업 경로 | `C:\Users\jhlee\OneDrive - UOU\REA_products\AIO-GI관련\EGD_Lesions_Dx_용_파일\년도별학습성과백업` |
| 사용자 요청 경로 | `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\년도별학습성과백업` |
| 현재 PC 도우미 백업 경로 | `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\년도별학습성과백업` |
| 도우미 동작 상태 | version 2, busy=false. 경로는 요청과 일치하지만 운영 코드와 불일치 |
| 웹의 도우미 연결 판정 | service·version·destination의 동일성을 요구한다. destination 불일치로 false |
| 도우미 최신 응답 형식 | 현재 소스가 제공하는 backupProtocolVersion 3 및 apiOrigin 필드가 실행 중 health에 없다. 실행본 갱신/설정 확인이 필요 |

## 확인 방법

- 운영 `/admin?view=training-cycle` 페이지와 실제 참조하는 공개 관리자 JS를 GET으로 읽었다. JS 문자열을 TypeScript AST로 해석해 경로를 복원했으므로 단순 문자열 escape 차이로 판단한 것이 아니다.
- 운영 함수/Cloud Run 메타데이터를 읽어 활성 리비전·트래픽을 확인했다. 배포 소스 ZIP의 정확한 generation을 고정하고 범위 GET으로 서버 관리자 및 교육주기 API 코드 두 파일만 읽었다. ZIP 71,323,521바이트 중 코드/중앙목록 등 104,206바이트만 읽었으며 환경 파일·인증키·교육생 자료는 읽지 않았다.
- 현재 PC `127.0.0.1:3192/health`를 허용된 Origin으로 읽었다. 소스 설정에도 운영과 같은 jhlee/이전 하위 경로가 들어 있다. 이 PC의 도우미는 이전에 로드한 admin/새 경로로 대기 중이다.
- 웹의 실제 연결 조건은 `service === aio-gi-training-cycle`, `version === 2`, `destination === 배포된 백업 상수`다. 현재 응답으로는 false다. 관리자 실제 로그인 화면을 조작하거나 초기화 버튼을 누르지는 않았다.

## 하지 않은 작업

- `/reset` 또는 교육주기 POST, 취소/재개/리포트 생성 요청, 실제 백업/복구/삭제를 실행하지 않았다.
- 학습 기록·명단·Authentication·제출/강의 영상을 조회·복사·변경하지 않았다.
- 도우미 중지/재시작·예약 변경·코드 경로 교정·재배포를 하지 않았다. 목적지 폴더는 존재만 확인했으며 쓰기/검증 파일을 만들지 않았다.
- 실행 검증을 대신하는 전체 기능 테스트/빌드는 재실행하지 않았다. 이번 결과는 실제 배포 파일·서버 코드·health·인증 차단의 읽기 전용 대조다.

## 필요한 후속 수정

1. `lib/training-cycle-config.ts`의 사용자명과 폴더 구성을 요청한 경로로 교정한다.
2. 수정한 웹을 새로 빌드·배포하고 실제 운영 JS의 경로를 다시 대조한다.
3. 이 PC 도우미를 유휴 상태에서 최신 소스로 갱신해 동일 경로·프로토콜3·API Origin을 확인한다. 다른 PC는 해당 PC의 목적지와 도우미 설정을 별도로 확인한다.
4. 관리자 로그인 상태에서 메뉴의 경로·연결 표시를 읽기 전용으로 확인한다. 실제 초기화는 별도 관리자 작업이다.

증적: `.local/production-cycle-readonly-20261228/090700/HTTP_RESULT.json`, `BACKEND_RESULT.json`, `CHECK_RESULT.json`, 공개 관리자 HTML/JS 및 SHA. 환경값이나 토큰은 저장하지 않았다.
