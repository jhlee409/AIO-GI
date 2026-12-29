## 2026-12-29 · 전역 Codex 개발 지침 연계 정비

- 전역 지침을 자율 개발·안전 및 승인·작업 효율·검증 및 종료·최종 보고·개발 기록 원칙으로 통합함에 따라 AIO-GI AGENTS.md의 첫 문단에 적용 범위를 명시하고 로컬 백업의 공통 삭제 승인 문장은 전역 참조로 정리했다. 교육주기·환자 금고·인증/메일·운영 배포 승인·경로 감시·고정 도구 등 AIO-GI 고유 요구사항은 그대로 유지했다.
- 변경 파일은 AGENTS.md, PROJECT_STATUS.md, DECISIONS.md다. 기존 세 문서의 SHA-256 백업과 AGENTS.md 두 구절만 변경된 것을 확인했다. 전체 프로젝트 지침은 기본 32KiB 이내다. 전역 설정의 config.toml 및 시스템 권한은 변경하지 않았다.
- 이번 작업은 개발 지침/기록 정비이므로 앱 소스·운영 서비스·데이터 및 실제 기능 테스트는 변경하거나 실행하지 않았다. 복구 원본은 Git 제외 .local/codex-global-agents-20261229/original/에 보관했다. 별도 코드 작업 과제는 없다.

---

## 2026-12-29 · EGD Lesion Dx 현재 월 썸네일 통일 및 운영 배포 완료

- F1/F2 현재 교육월 및 새 04월 미리보기에서 이전 월과 동일한 이미지 카드·확대 미리보기를 제공한다. 현재 월에는 코드명과 코드 검색만, 이전 월/F1 참고에는 정식명과 정식명 검색을 제공한다. 별도 버튼 목록을 공통 EgdCaseIndex로 통합했다. 썸네일은 기존 인증과 게시연도·월·연차 열람 권한을 통과한 이미지의 고정 generation에서 480×360 이내 WebP로 제공한다.
- 변경 파일: EgdCaseIndex.tsx(공통 목록으로 통합), EgdReviewIndex.tsx(통합에 따른 제거), courses/[category]/page.tsx, egd-dx-image-url/route.ts, egd-review-policy.ts, egd-review.test.mjs, egd-f1-pilot.test.mjs 및 AGENTS.md/README.md/DECISIONS.md/교육주기 운영 문서. 코드 및 정식명 검색·현재/복습 썸네일·인증/권한 차단 회귀 테스트 포함 전체 514/514 통과, TypeScript 통과, Next.js production build 통과.
- Firebase Hosting 및 SSR 배포 성공. Cloud Run ssramcgibulletin-00202-dec 100% 트래픽, 전용 웹 서비스 계정 및 기존 두 Secret 참조 유지. 로그인 HTTP 200, 비인증 썸네일 HTTP 401. 운영 관리자 화면에서 F1 12월 13/13 코드명 사진, 코드 검색 1/13 및 증례 질문/이미지 열기, F1 11월 복습 11/11 정식명 사진, F2 12월 8/8 코드명 사진과 확대 이미지 로딩 확인. 관리자 수료 기록 제외 상태로 확인했다.
- 전후 기존 Storage log 1,074·EGD 로그 1,705, Firestore 시청 5,945·EMT 355·명단 55·patients 14·자동관리 발송 723·설정 1건의 지문 모두 동일(추가·변경·누락 0). 기존 게시 원본, 수료 기준과 운영 기록은 유지했다. 복구용 소스와 검사/배포 로그 및 보존 확인 요약은 .local/egd-current-thumbnails-20261229/에 보관했다. 기존 Firebase CLI의 firebase-functions 버전 안내 경고는 배포를 막지 않았다.

---

## 2026-12-29 · 운영 Hosting/SSR 배포 및 관리자 정보 편집·자동관리 검증 완료

- 사용자 승인에 따라 Git `153e908`(110)의 현재 배포 대상(관리자 일반 명단 편집·삭제/인증 보호·표 고정 헤더, 자동관리 PBL/Basic orientation/MT/EMT-L 명시 매핑, 분할 시청 비중복 합집합 80%·이어보기, 이전 리포트/EGD 정합성 변경)을 고정 Node22.18.0/npm10.9.3/Firebase CLI16.0.1, Next15.5.29 잠금 불일치 0 기준으로 배포했다. npm 배치 호출의 이 PC PATH 문제로 같은 공통 진입점 `node scripts/toolchain.mjs hosting --project amcgi-bulletin --non-interactive` 사용. 첫 시도는 하위 cmd가 node/npm/npx를 찾지 못해 운영 릴리스 이전 중단됐다. 임시 로컬 전용 셸 경로 보정으로 직접 및 cross-spawn의 고정 도구·esbuild 탐색을 검증한 뒤 재시도 성공, 시스템 PATH·잠금 파일·운영 구성/코드에 보정 모듈을 넣지 않았다. Next 빌드 81/81, Hosting 135파일, 연결 SSR 함수 업데이트 및 Hosting release complete(종료0). 기존 웹 `ssramcgibulletin-00198-kof`→`ssramcgibulletin-00200-nob`, ACTIVE·100% 트래픽. 기존 웹 서비스 계정·두 시크릿 바인딩 일치, 배포용 임시 쉘 환경 미포함. Python 분석 서버·IAM 및 Storage 규칙을 별도로 변경하지 않았다.
- 전체 회귀 최초 511/512에서 이어보기 추가 후 콜백 변경 테스트의 가상 `learning-session` import가 누락되어 실패하는 것을 확인했다. `tests/lint-refactor-hook-dependencies.test.mjs`에 오프라인 인증·GET 조회·누적 응답 stub 및 조회 1회 확인을 추가하여 실제 재생 코드와 수료 기준은 그대로 유지했다. 대상 8/8 및 최종 전체 512/512 통과. 이 차례의 소스 수정은 테스트 파일에만 국한된다.
- 운영 HTTP `/login` 200, 미인증 관리자 명단/자동관리 API 각401. 실제 로그인된 운영 관리자 Chrome에서 이진혁 관리자 1행의 `수정` 활성화, 삭제/선택 차단, 수정 창 일반정보 및 메일수신여부 선택, Auth 이메일 readOnly·관리자 비밀번호 disabled를 확인했다. 메일수신여부를 폼에서 변경했다가 저장하지 않고 닫아 실제 명단에는 쓰지 않았다. 실제 명단 55행, 표 스크롤 468→936px에서 헤더 y=160→160px(고정 유지).
- 운영 자동관리의 2026-12월 후반 EGD 마감 전 개인 안내 및 교육자 마감 보고/전체 센터 종합 미리보기를 시행했다. AMC 20명(2이수/18미이수), 세브란스 20명(0/20), 한림대성심병원 2명(F1/F2 해당 대상 0/2)이며 각 교육자 문안 20/20/2행과 관리자 종합 4행이 동일하게 반영됐다. 세브란스 현장 지혈술은 확인 필요로 표시된다. 자동관리 전 범위 비활성 상태에서 발송·발송 제외·설정 변경 버튼은 실행하지 않았다. 기존 일정·발송 승인·수료 80% 기준 유지.
- 배포 전 및 관리자 UI 검증 후 Storage `log/` 1,074개·`log_EGD_Lesion_Dx/` 1,705개, Firestore `video_watch_times` 5,945건·`emtJobs` 355건·`users` 55건·`patients` 14건·자동관리 발송 원장 723건 및 설정 문서 1건의 익명 ID와 generation/MD5/크기 또는 updateTime 지문 일치(누락/변경/추가 0). 실제 메일 발송·기존 교육기록/명단 수정·초기화 없음. 근거와 작업 이전 복구 사본은 `.local/deploy-20261229/`에 저장했다. 운영 검증 완료, 새 배포 불필요.

---
## 2026-12-29 · 동영상 분할 시청 합집합 인정 및 이어보기 구현 완료 (로컬 검증 완료·미배포)

- **분할 시청 인정 · 중복 구간 미합산 · 서버 실경과 시간 검증 유지:**
  - `lib/report-watch-time.ts`에 구간 정규화·합집합·총합·서버 벽시계 예산 제한(`clampWatchedSegmentsToBudget`)·이어보기 위치 계산(`resolveResumePosition`) 순수 유틸을 추가했다.
  - `app/api/video/watch-time/route.ts`에서 `POST`가 세션별 `watchedSegments`와 `lastPosition`을 서버 실경과 시간 상한 안에서 검증·저장하고, 단일 회차 80% 미만이어도 이전 세션과의 비중복 구간 합집합이 80% 이상이면 수료(`thresholdReached: true`) 및 `Video 80% Completed` 완료 로그를 생성하도록 확장했다. 구간 미전달 요청의 단일 트랜잭션 읽기 효율(2/3/4 reads)을 그대로 보존했다.
  - `app/api/video/watch-time/route.ts`에 인증 기반 `GET /api/video/watch-time`을 추가해 누적 시청 구간·누적 시청률·마지막 시청 위치(`resumePosition`, 시작 3초 미만/종료 5초 이내 제외, 0초 우발 열람으로 기존 위치 덮어쓰기 방지)를 반환하도록 구현했다.
  - `app/api/video/watch-time/save-on-logout/route.ts`가 로그아웃 시 `checking` 문서를 `final_`로 전환할 때 `watchedSegments`·`lastPosition`·증거 필드를 보존하도록 보완했다.
  - `lib/hooks/useCalculateAccumulatedWatchTime.ts`가 리포트 집계 시 세션 간 `watchedSegments` 합집합 시청률을 반영하고(동일 구간 반복 미합산), 구간 필드가 없는 과거 기록은 기존 최고 회차(`MAX`) 방식으로 100% 호환하도록 구현했다.
- **플레이어 이어보기 및 실시간 누적 시청률 표시:**
  - `lib/hooks/useVideoWatchTime.ts`·`lib/hooks/useSaveVideoWatchTime.ts`·`lib/learning-session.ts`에서 실제 재생 중 구간만 추적(탐색 점프 분리)하고, 이전 세션 누적과 합산한 누적 시청률을 종료 이탈 확인(`recordVideoProgress`) 및 80% 도달 판정에 반영했다.
  - `components/viewers/CustomVideoPlayer.tsx`에서 영상을 열 때 이전 시청 위치를 조회해 자동 이동(사용자 조작 전)하고 상단 이어보기 배너(*"이전 시청 위치(MM:SS · 누적 XX%)에서 이어봅니다."*, `[처음부터 보기]`, `[닫기]`)와 하단 실시간 누적 시청률(`누적 시청 XX%` / `이수 완료`)을 표시하도록 추가했다.
- **검증 및 문서 갱신:**
  - 신규 회귀 테스트 `tests/split-watch-time-resume.test.mjs` 포함 동영상·리포트·플레이어 회귀 **44/44 통과**, `tsc --noEmit` 오류 0건, 대상 파일 `eslint` 오류 0건, `next build` 통과(정적 페이지 **81/81**).
  - `각모듈수료기준.md`에 분할 시청 합집합 및 이어보기 기준을 반영했다. 운영 배포 및 Git 커밋은 미수행(사용자 직접 배포 예정).

---
## 2026-12-29 · 관리자 명단 정보 수정 허용 및 사용자 표 고정 헤더(로컬)

- 사용자 관리에서 등록된 관리자 행을 삭제 보호 대상으로 유지하면서 수정 버튼을 표시했다. 서버 `PATCH /api/admin/patients`에서 관리자 명단의 이름·병원·직위·년도·활성상태·교육자·메일수신여부 등 일반 정보를 저장할 수 있게 분리했다. 관리자 권한 목록·Auth UID·이메일·인증 비밀번호 및 삭제 보호를 유지하며 명단의 관리자 비밀번호 변경 요청은 403으로 거부하고 수정 창에서 해당 입력을 비활성화한다. 일반 사용자 비밀번호 변경·미러링 흐름은 유지한다. 관리자 명단 저장 시 Auth 미러링을 안내하지 않는다.
- `AdminUserTable.tsx`에서 가로·세로 스크롤을 같은 영역으로 처리하고 `thead`를 sticky로 고정했다. 현재 사용자 표와 읽기 전용 이전 교육연도 명단 모두 필드명, 체크박스, 정렬, 작업 열의 헤더가 유지된다.
- `admin-api-access`·`roster-sync-log-backup` 회귀 검사 25/25, TypeScript noEmit 통과. 실제 React 컴포넌트와 Tailwind CSS를 격리된 Chrome에 연결한 합성 명단 시험에서 관리자 수정 버튼/삭제 선택 차단, 메일수신여부 변경 및 폼 저장, 인증 입력 보호, 이전 교육연도 읽기 전용 확인. 스크롤 350px에서 헤더 화면 y=16px→16px, 본문 행 y=72.5px→-277.5px. 테스트 Firebase 요청을 차단했다.
- 수정 파일: `components/admin/AdminUserTable.tsx`, `components/admin/RosterEntryForm.tsx`, `app/(admin)/admin/users/page.tsx`, `app/api/admin/patients/route.ts`, `tests/admin-api-access.test.mjs`. `.local/admin-roster-edit-20261229/`에 수정 전 소스/문서와 익명 브라우저 결과·재현 스크립트 보존. 운영 명단, Auth, 교육 기록, 수료 기준, 설정 및 배포 변경 없음. 로컬 검증 완료.

---
## 2026-12-29 · 세 교육기관 자동관리 리포트·메일 미리보기 검증 및 F2 PBL 매핑 보완(로컬)

- 운영 Firebase의 최신 2026년 일정표 AMC v1.04, 세브란스 v1.02, 한림대성심병원 v1.04와 실제 활성 명단·Storage 로그·Firestore 시청/EMT 분석·EGD 목표 증례 자료를 읽기 전용으로 조회했다. 운영 자료를 로컬 실제 리포트 및 자동관리 API 소스에 연결하여 수료 판정과 수신자·문안의 일치를 검증했다. 읽기 전용 어댑터 및 메일/설정 변경 함수 차단을 사용했으며 현재 목표 기록도 변경을 요구하지 않았다(가상 목표 쓰기 0). 실제 운영 서버에서 발송 요청이나 미리보기 POST를 수행한 시험은 아니다.
- 활성 피교육자 46명(AMC 20, 세브란스 20, 한림대 6), 원천 리포트 120행·53명 중 자동관리 대상만 정확히 사용했다. 26개 반월의 전체 연간 예정 일정을 현재 기록 기준으로 재현하여 6,256건 판정 비교, 개인·교육자 미리보기 156개 그룹, 관리자 종합 26개 기간, 실제 소스 미리보기 경로 7개 표본을 모두 확인했다. 기관별 자동 판정 가능한 일정 모듈 15/9/18개, 현장 판정 필요 8/3/1개. 미이수자에게만 중간/마감 전 알림, 교육자에게 해당 기관·직위의 마감 종합표(비교 대상 총 932행), 관리자에게 전 센터 종합표를 작성하고 확인 필요는 개인 미이수 알림에서 제외했다. EGD 목표 수가 확인된 18개 연차·월; 미래 미게시 기간은 확인 필요로 보류한다. 과거/미래 일정 미리보기는 조회 당시 기록을 사용하며 해당 날짜 당시 확정 실적이나 실제 발송 건수가 아니다.
- AMC 활성 교육자 7명 중 메일수신여부 yes 3명; 세브란스·한림대성심병원은 각각 활성 교육자 1명이 있으나 yes 0명이다. 운영 명단 설정을 변경하지 않았으며 두 센터에는 실제 발송 예정 수신자가 없음이 정상 처리되었다. 시험 전용 메일 주소를 메일 문안 생성 함수의 입력에만 넣어 11/13개 마감 종합 미리보기와 해당 기관의 피교육자별 판정을 검증했다. 실제 발송·발송 제외·활성 상태 변경 없음.
- 세 기관의 현재 연간 일정에는 PBL 배정이 없다. `lib/automatic-education.ts`의 명시적 F2 PBL/PBL F2/PBL 매핑에 기존 `PBL F2` 리포트 14개 증례 완수 기준을 추가하고, Basic orientation/MT/EMT-L의 독립 일정 이름도 기존 `Sim`/`MT`/통합 `EMT` 행으로 연결했다. F2 외 PBL 지정은 확인 필요로 남기며 기존의 일정·코스 수료 기준·현장 교육 판정 범위는 유지한다. `tests/automatic-education.test.mjs`에 세 기관별 PBL 전량 완료·1건 미완료·항목 누락 및 시뮬레이터 경계 판정을 추가했다. 최종 관련 회귀 27/27, TypeScript noEmit 통과. 작업 중 별도로 변경된 리포트 및 EGD 관련 파일은 보존했다.
- `.local/automatic-education-audit-20261229/`에 수정 전 소스·문서, 익명화된 집계와 재현 입력을 보존했다. 실제 메일 발송 및 운영 교육 기록·설정·일정 변경 없이 검증 완료. PBL 등 신규 명시적 매핑은 로컬 변경이며 운영 배포는 별도 승인 후 진행한다.

---
## 2026-12-29 · 명단 표기·중복 불일치로 인한 EGD/리포트 누락 보완 완료 (로컬 검증 완료·미배포)

- 등록 사용자가 정상 학습했는데도 명단 표기나 중복 행 차이로 리포트·EGD에서 누락되는 3개 경로를 통일·보완했다.
  - **`lib/egd-review-server.ts`:** `egdContext`가 `requireUser`의 검증된 `user.profile`을 우선 재사용하고, 미전달 폴백 조회에서도 혼합 대소문자 이메일, `직위`/`직책`/`position`, 전체 비활성 표기(`no`/`inactive`/`false`/`0`/`비활성`/`아니오`)를 `lookupRosterMembership`과 동일하게 처리하도록 보완했다.
  - **`app/api/instructor/generate-report/route.ts`:** 직위 필터·정렬·헤더·3월 미근무 표시·로그 매칭 폴백·백업 컨텍스트 전 구간에서 `직위`/`직책`/`position`을 공통 헬퍼(`getUserPosition`)로 일관 해석하도록 통일했다.
  - **`lib/report-learners.ts`:** `getReportLearners`가 동일 이메일 중복 행을 병합할 때 비활성 행이 먼저 오더라도 활성 행을 우선 선택하도록 보완했다.
- **검증 결과:** `tsc --noEmit` 오류 0건, `eslint app components lib types` 오류 0건, EGD·리포트·명단·인증 회귀 테스트 **59/59 통과**(`tests/all-modules-completion-report-e2e.test.mjs` 신규 명단 일관성 검증 포함). 운영 배포 및 Git 커밋은 미수행.

---

## 2026-12-29 · 비동영상 실습·CPX·PBL·EGD Lesion Dx 리포트 운영 검증

- `각모듈수료기준.md`와 실제 서버의 수료 생성·리포트 집계 코드를 대조했다. 로컬 격리 회귀 검사(전체 모듈 연결, EMT 분석·이미지·수료, CPX 문진·종료, EGD 수료·월별 집계, 리포트 로그 매칭·실패 및 성능) 68/68 통과. 운영 SSR 최신 준비 리비전 `ssramcgibulletin-00198-kof`의 실제 교육자 인증 및 리포트 API를 시험 전용 기관·교육자 1명·피교육자 4명으로 검증했다.
- 대상 50행×4명(200셀) 모두 기대값 일치. MT/SHT/LHT는 제출 완료 로그 `yes`, 미제출 `no`; EMT는 `Result: Pass` 또는 EMT-L 단독 `analysisPassed: true`일 때 공통 EMT 행 `yes`, 양쪽 불합격·미제출 `no`. 합격 후 불합격 이력이 더 있어도 완료 유지. CPX 10증례는 정상 완료 `yes`, 미완료 `no`, 기존 `CPX Chat Started` 기록 인정. 로컬 서버 시험에서 유효 문진 10개·명시적 마무리·두 환자 질문에 답변해야 신규 완료 로그를 생성함을 확인했다. PBL 14증례는 마지막 단계 완료 로그 `yes`, 단순 열람 로그 `no`. EGD F1/F2 각각 04~14월 11행에서 완료 고유 개수 표시(미완료 0), 과거 UID/이메일 폴백·04월/4월·같은 증례의 재촬영·반복·타 과정 및 단순 열람 제외 확인. 최초 9.81초·기록 입력 후 1.87초 리포트 응답.
- 운영 리포트 검증은 합성 종결 증거 사용(실제 새 동영상 업로드·EMT 분석·CPX 면담·PBL 진행·EGD 증례 학습을 수행한 것은 아님). 시험용 Storage 로그 79개, 종결 EMT-L 문서 4개, 시험 명단 5개·교육자 Auth 1개만 생성 후 소유권·generation/updateTime을 확인하여 제거; 시험 자료 잔존 0. 기존 `log/` 1,074개와 `log_EGD_Lesion_Dx/` 1,705개 모두 generation·크기·MD5 동일, 누락·변경·신규 0. 실제 이메일 발송 API 호출·기존 기록 수정·새 배포 없음. 수료 기준 유지.
- 검증 결과와 명시적 운영 시험 승인 후에만 실행할 재현 스크립트는 `.local/report-modules-live-20261229/`에 보존했다. 현재 검사 범위 오류 없음, 추가 코드 수정 불필요.

---
## 2026-12-28 · 전체 교육과정 동영상 리포트 80% 경계 운영 확인

- 운영 SSR `ssramcgibulletin-00198-kof` ACTIVE·100% 트래픽에서 실제 Firebase 인증 및 교육자 권한, 실제 `/api/instructor/categories`와 `/api/instructor/generate-report`를 호출해 확인했다. 별도의 시험 기관과 시험 교육자 한 명, 피교육자 두 명으로 범위를 제한하고 실제 등록된 영상 경로·제목·generation에 대응하는 합성 시청 기록을 사용했다. 기존 피교육자나 기존 시청 기록에 쓰지 않았다.
- 최초 리포트 95행 중 동영상 91행(기타 수행 수료 4행)의 0% 기본 표시와 79.9%→`79%`, 80.0%→`yes`를 **91/91** 확인했다. Simulator Basic Course 7행(Basic orientation `Sim` 포함), Simulator Advanced Course 9행, Dx EGD 실전 강의 9행, EGD variation 44행, Emergency EGD 18행, EUS 3행, other lecture 1행. 동영상 항목 누락·오분류 0건. Basic orientation의 별도 낮은 재시청 기록 25% 추가 후에도 `yes` 유지. 실제 리포트 응답 6.60초(초기)·1.51초(시험 기록 입력 후). 실제 91개 영상 전체를 재생한 시험은 아니며 리포트 경계 표시를 검증했다.
- 시험 전용 Firestore 시청 기록 183건·명단 3건·교육자 Auth 1건만 소유권 검사 후 제거했고 잔존 0건을 확인했다. 기존 `log/` 객체 1,074개 모두 generation·MD5·크기 동일(누락·변경·추가 0). 수료 기준과 코드·운영 구성 및 기존 교육 기록 유지. 새 배포·메일 발송·기존 기록 수정 없음.
- 검증 상세는 `.local/report-threshold-live-20261228/`의 `live-report-verification.json`, `log-preservation.json`, `runtime.json`과 재현 스크립트다. 재현 스크립트는 명시적 운영 시험 승인 후에만 사용한다. 정상 작동 확인 완료, 추가 수정 없음.

---
## 2026-12-28 · 시청 기록·인증 개선본 운영 배포 및 80% 수료 검증

- 사용자 승인으로 현행 Git 2b74943(108)을 고정 Node22.18.0/npm10.9.3/Firebase CLI16.0.1의 `npm run deploy -- --project amcgi-bulletin --non-interactive`로 Hosting/웹 SSR에 배포했다. Next.js15.5.29 생성 81/81, Hosting135개, 배포 종료0. 운영 SSR `ssramcgibulletin-00196-gep → ssramcgibulletin-00198-kof` ACTIVE·100% 최신 트래픽, 기존 전용 웹 서비스 계정과 두 Secret Manager 연결 일치. Python 분석 서버와 IAM을 변경하지 않았다.
- 실제 운영 로그인 HTTP200, 고유 시험용 피교육자의 Firebase 비밀번호 로그인·등록 명단 인증·혼합 대소문자 레거시 Email 필드 인증·비활성 계정403·로그인 세션 생성/종료를 확인했다. 운영의 인증된 `/api/video-url`로 EGD variation J2 MP4를 받아 영상 데이터를 FFmpeg로 실시간 디코딩했다(서버 검증 길이 13.5333초, 재생 13.5초, 실제 13.45초, 정상 종료). 실제 운영 `/api/video/watch-time`의 0%,40%,79.9%에서 수료 false/기존 완료 로그 미생성, 80.0000%에 true 및 소유자가 일치하는 `Action: Video 80% Completed` 로그 생성, 최종99.7537%와 낮은 반복 요청에서도 최초 로그 generation·MD5 및 완료 상태 유지. Firestore 시청 증명 generation/재생 길이/시청량/완료 플래그 일치. 총 6개 체크포인트 정상(0.58~0.95초). 로그인 UI는 페이지 응답과 실제 로그인·세션 API 흐름으로 검증했고 브라우저에서 직접 버튼을 조작한 시험은 아니다.
- 시험 계정의 Auth, 명단, 로그인 세션, 시청 기록, 완료 로그만 정확한 ID·소유권·generation/수정 시각으로 정리 후 미존재 확인했다. 포함한 기존 `log/` 학습 로그 1,074/1,074개 객체 generation·MD5·크기 동일, 누락·변경·신규 0. 기존 교육 자료, 사용자 학습 기록 및 80% 수료 기준 유지. 실제 사용자 로그인이나 기존 학습 기록에 대한 수동 수정·메일 발송·초기화는 없었다. 이번 성과는 실제 운영 API와 영상 재생의 시험 전용 사용자 사례이며 다른 물리 PC 및 모든 영상의 개별 재생 시험을 의미하지 않는다.
- 근거는 `.local/watch-time-live-deploy-20261228/`의 운영 리비전, 선정 영상 헤더, 실제 시험·소유권 정리·기존 기록 비교 결과다. 재현 스크립트는 운영 검증이 명시적으로 승인됐을 때만 실행한다. 사용자 추가 작업 없이 운영 확인 완료.

---
## 2026-12-28 · 목표 기반 유지보수 — 시청 체크포인트·인증 안정성·자동 준비 복구

- 실제 코드 점검에서 반복 시청 체크포인트가 같은 Firestore 문서를 요청당 두 번 읽고 동시 최초 요청이 확정된 영상 generation/duration을 바꿀 수 있음을 재현했다. `app/api/video/watch-time/route.ts`에서 기존 시청 증명은 트랜잭션 안에서 한 번만 읽고 첫 요청의 Storage 재생 길이 검증은 트랜잭션 밖에서 수행한 후 재조회한다. 이미 확정한 증명은 우선한다. 반복 기록 문서 읽기 2→1, 최초 요청은 2회 유지. 서버 경과시간·단조 시청량·80% 기준·수료 로그·소유권을 유지한다.
- `lib/verified-user-profile.ts` 병렬 별칭 조회에서 우선순위가 낮은 실패 때문에 먼저 일치한 명단까지 거절되던 문제를 순서대로 평가하도록 교정했다. 먼저 필요한 조회가 실패하면 계속 안전하게 실패한다. 검증에 필요한 프로필·활성상태·이메일 필드만 Firestore projection으로 읽어 명단의 비밀번호·기타 열을 이 경로에서 가져오지 않는다. 기존 필드·대소문자·컬렉션 우선순위, 레거시 중복/비활성 및 관리자 권한 원칙을 유지한다. projection의 읽기 청구 수 감소나 실제 운영 응답 시간은 측정하지 않았다.
- `scripts/toolchain.mjs`는 같은 버전 명세가 남은 불완전한 Firebase CLI도 실제 실행으로 검증해 별도 설치·검증 후 교체한다. 실패 시 이전 설치를 유지하며 이전 폴더는 복구용으로 보존한다. 현재 고정 도구 Node22.18.0/npm10.9.3/CLI16.0.1와 package/lock은 그대로다. 사용 가능한 경우 재설치가 없다. 실제 PC 설치 및 운영 설정 변경 없이 합성 실행으로 실패·재시도·복구를 검증했다.
- 검사: 시작 전체 498/498. 새 합성 회귀에서 기존 문제 4개를 재현, 수정 후 대상 36/36, 전체 **505/505**, TypeScript 미사용 선언/매개변수 포함, ESLint, `npm ls --all`, Next.js15.5.29 빌드 정적 생성81/81 통과. 68개 API 경로 정적 인증 확인에서 직접 검사 구문이 없는 7개 위임 경로의 공통 인증 핸들러를 확인했다. 실제 로컬 production 서버 대표 페이지 및 미인증 API 14/14, F2 개발 전용 PBL 미리보기 404는 정상 차단이다(첫 시험의 예상 상태를 교정). Python 소스 16개 구문 검사 통과, Python 런타임은 변경 없이 직전 16개 계약 시험 기록을 유지하며 이 PC에 Flask가 없어 이번 실제 Python API 실행을 반복하지 않았다.
- 정리/보존: 원본이 확인된 비활성 Python 바이트코드 캐시14개·236,593바이트를 경계/링크/프로세스/지문 확인 후 삭제했다. 정상 production 빌드·유일한 직전 설치 복구본·기존 원자료와 검증 이력은 그대로다. 환경·잠금·규칙 등 보호 파일 9/9 SHA-256 동일, 실제 백업 도우미 프로토콜3/설정1/유휴 확인. 운영 데이터 쓰기·실제 기록 백업/복구/초기화/삭제·메일 발송·운영 재배포·Git 푸시 없음.
- 변경 파일: 시청 기록 API, verified-user-profile, toolchain 및 관련 3개 테스트, 프로젝트 상태/결정/README, docs/MAINTENANCE_20261228.md·MULTI_PC_WORKFLOW.md. 시작 시 작업 중이던 AGENTS/기록 문서 변경은 보존. `.local/goal-maintenance-20261228/before/`는 수정 전 소스·문서 무결성 확인 복구본이며 같은 폴더의 결과는 검사 및 삭제 지문 근거다. 현재 검증 범위 내 미해결 오류 없음. 실제 인증 사용자·운영 서비스 재배포 및 실물 영상/음성 검사는 별도 승인 범위다.

---
## 2026-12-28 · 전역 AGENTS.md 정합성 정리(문서 변경)

- 전역 지침과 중복되던 작업 시작·종료 공통 문구를 정리하고 AIO-GI의 실제 운영 계정·학습기록 쓰기, 외부 전송·이메일 발송, Firebase/Cloud Run 운영 배포 및 시스템·클라우드 설정 변경에 대한 사전 승인 경계를 명확히 했다.
- CPX·PBL 작성 원칙, EGD 월별 배정·연례 초기화·환자 금고, EMT·EMT-L 판정, 관리자 권한, 자동 교육관리, 격리 검증 및 고정 도구·자동 개발 준비 규칙을 유지했다. 변경 파일: AGENTS.md, PROJECT_STATUS.md, DECISIONS.md.
- 변경 전 세 문서를 백업하고 문구·SHA-256 및 Git 변경 범위를 확인했다. 코드와 실제 설정·Firebase·운영 자료는 변경하지 않았다. 문서만 갱신했으므로 프로그램 빌드·기능 회귀·운영 배포는 수행하지 않았다. 기존 시험 결과 및 미해결 사항은 아래 기록을 따른다.

---

## 2026-12-28 · 오류 점검·인증 조회 최적화·미사용 코드 및 이전 백업/캐시 정리

- **오류 점검 및 미사용 코드·파일 제거:**
  - TypeScript(`tsc --noEmit` 및 `--noUnusedLocals --noUnusedParameters`)와 전체 ESLint 진단 결과 오류·미사용 선언 0건을 확인했다.
  - 저장소 전체 참조가 0건인 구형 미사용 파일 7개를 삭제했다: `lib/log-utils.ts`, `scripts/notify-complete.ps1`, `app/api/login-background-url/route.ts`(구형 `makePublic()` 포함), `app/api/admin/delete-user/route.ts`, `app/api/admin/send-log-deletion-email/route.ts`, `app/api/instructor/lectures-by-category/route.ts`, `app/api/instructor/log-files/route.ts`.
- **성능 최적화 (`lib/verified-user-profile.ts`):**
  - 모든 인증 API가 호출하는 `lookupRosterMembership`에서 기본 `'이메일'` 정확 일치 빠른 경로(1 RTT)를 유지하면서, 불일치 시 나머지 이메일 필드·대소문자 후보 조회를 순차 반복 대신 `Promise.all` 병렬 조회로 전환해 최악 왕복 횟수를 줄였다(기존 우선순위·혼합 대소문자 레거시 폴백·요청 간 무캐시 원칙 유지).
- **이전 백업 및 비활성 캐시 정리 (직전 백업·보호 자료 보존):**
  - 18개 대상 경로 총 **30,702개 파일 / 1,271.19 MB(약 1.27 GB)**를 경계·reparse point 검증 후 삭제했다(`.firebase/` 1,108.88 MB, `.next-dev/` 152.11 MB, `.local/dependency-staging-0393bded-...` 0.53 MB, 직전 백업 이전의 구버전 롤백 사본 15건: `audit-phase*`, `eslint-cleanup-20261217`, 12월 26일 `before/` 사본 3건, `maintenance-20261211/before-*.md`).
  - **보존 확인:** 직전 소스 롤백 백업(`.local/cpx-completion-20261228/`), 유일한 직전 `node_modules` 복구 백업(`.local/dependency-recovery-3858d1ae-...`), 직전 Cloud Run 릴리스 스냅샷(`.local/cloudrun-release-20261226-emt/`), 직전 EGD 정책/시험 스냅샷(`.local/egd-cycle-final-20261228/`), 활성 PC 도우미 로그(`.local/training-cycle-helper/`), 기존 검사/검증 이력, 정상 production `.next/`, `data/`·`output/`·환경·규칙 보호 파일 10개(SHA-256 불일치 0건). 상세 증적: `.local/maintenance-20261228-cleanup-summary.json`.
- **검증 결과:** `next build` 통과(정적 페이지 **81/81**), `tsc --noEmit` 오류 0건, `eslint app components lib types` 오류 0건. 샌드박스 전체 회귀 테스트 **496/498 통과**(샌드박스 로컬호스트 네트워크 제약으로 `tests/private-upload.test.mjs:121` 1건 실패, 시스템 Node 22.17.1 환경으로 고정 Node 시험 1건 건너뜀). 운영 배포 및 Git 커밋은 수행하지 않았다.

---

## 2026-12-28 · Git pull 이후 dev/build 자동 환경 준비

- `npm run dev`와 `npm run build`의 공통 진입점에서 고정 Node/npm/Firebase CLI와 직접·하위 의존성 전체 설치 잠금 메타데이터를 자동 점검하고, 불일치 시 기존 PC 준비 절차를 호출해 검증 성공 후 원래 명령을 실행한다. 일치 시 설치를 생략한다. Windows 시작 메뉴와 동일한 무인 준비·PC별 배타 잠금·유휴 도우미 중지 및 기존 Origin/API 복원·격리 npm ci·기존 설치 보존·교체 직전 잠금 변경/활성 프로세스 재검사를 적용했다. 운영 배포와 다른 작업은 잠금 불일치 시 중단한다. Node 공식 SHA256 검증 ZIP 추출의 기존 Archive 모듈 오류도 우회하고 미완료 설치를 보존한다.
- 검증: 대상 38/38, 전체 498/498, ESLint 및 Next.js 15.5.29 생산 빌드 86/86 페이지, 실제 로컬 dev 로그인 HTTP200. 정상 PC에서 기존 설치 복구본 수 1→1 및 보호 환경·설치 파일 8/8 해시 유지, 도우미 프로토콜3·설정1·유휴 유지. 고립된 실제 npm ci 시험에서 하위 의존성 1.0.0→1.1.0 자동 갱신 및 기존 설치 보존, 두 번째 실행 설치 생략. 공식 검증 Node ZIP 고립 추출에서 Node22.18.0/npm10.9.3 및 이전 중단 설치 보존 확인. 준비 실패·바쁜 도우미 및 실패 후 복원 회귀 검증 포함.
- 변경: scripts/toolchain.mjs, scripts/Start-AioGi.ps1, tests/workstation.test.mjs, tests/startup.test.mjs, AGENTS.md, README.md, docs/MULTI_PC_WORKFLOW.md, DECISIONS.md, PROJECT_STATUS.md. 상세 증적 `.local/auto-preparation-20261228/`. 기존 PC 설정, 운영 자료 및 수료 기준 유지. 운영 배포나 실제 기록 백업·복구·초기화·삭제는 진행하지 않았다. 다른 PC에서 사용하려면 이 코드가 GitHub에 공유된 후 pull하면 된다. 이번 작업은 로컬 수정과 검증까지 완료했다.

---
## 2026-12-28 · 다른 PC 개발 환경 실제 준비 및 연결 검증

- 현재 PC에서 AGENTS.md·MULTI_PC_WORKFLOW.md의 고정 기준에 따라 사용자 전용 Node.js 22.18.0·npm 10.9.3·Firebase CLI 16.0.1을 설치했다. Windows PowerShell Archive 모듈 충돌 시 공식 SHA256으로 검증한 ZIP을 별도 위치에서 안전하게 추출하고 설치를 이어갔다. 기존 시스템 Node/npm(v22.17.1/10.3.0)과 전역 환경을 그대로 보존했다.
- 기존 설치 잠금 불일치를 확인하고 별도 `.local` 폴더에서 npm ci로 1,033개 패키지를 설치했다. 기존 node_modules는 직전 복구 폴더에 보존했다. `check:pc` 및 시작 메뉴 CheckOnly에서 도구/잠금 기준 일치, 의존성 불일치 0, 추가 준비 필요 없음. `npm ls --all`, 전체 테스트 490/490, TypeScript, ESLint 통과. 고정 도구의 실제 로컬 Next.js 개발 서버에서 로그인 200·익명 CPX 요청 401을 검증하고 시험 서버만 종료했다.
- 기존 PC 도우미가 사용하던 실제 백업 폴더를 LocalAppData의 PC별 설정(버전1)으로 유지했다. 동일 설치의 유휴 도우미만 정지·재설치했고 protocol3 / 설정1 / loopback 전용 / 대기 중 / 예약 작업 2개 트리거 / 폴더 존재 및 설정과 연결 일치를 확인했다. 두 후보 폴더가 있어 기존 도우미의 실제 사용 경로를 유지했다. Firebase CLI의 인증된 프로젝트 목록에서 대상 프로젝트 조회 성공. 환경 파일과 잠금·설정 파일 7개 해시 변화 0. 기존에 진행 중이던 Git rebase의 두 기록 문서 충돌은 양쪽 이력을 보존해 해결했다.
- 검증 증적 `.local/pc-setup-20261228-1819/`에 저장했다. PC별 절대 백업 경로·인증 자료는 공유 코드에 기록하지 않았다. 설치 및 읽기 전용 확인만 수행했고 실제 학습 기록 백업·복구·초기화·삭제 및 운영 배포는 수행하지 않았다. 현재 PC 개발 환경에 남은 준비 항목 없음.

---
## 2026-12-28 · 운영 EGD Lesion Dx F1·F2 배포 및 자료 확인

- 운영 Cloud Run ssramcgibulletin-00195-qog 실제 트래픽 100%. F1/F2 페이지와 로그인 HTTP 200, 양쪽 자료 API 미인증 401, 총 11/11. 공용 배포 JS 및 현재 로컬 빌드 SHA-256 일치. 기본 마커 감추기/보이기, 답변 번호 토글과 돋보기 구현 식별자를 실제 운영 JS에서 확인했다.
- 현행 코드화 보관본 F1 134개/F2 104개 증례의 PNG·질문·답변 714개와 운영 Storage의 크기·MD5 및 정식명 매칭 일치. 등록 분포표에는 240개 배정으로 확인되며 추가 등록의 코드화 및 게시 여부는 기존 수동 정책을 적용한다.
- 실제 게시본과 지문이 같은 로컬 교육 자료를 웹 변환기로 검사하여 F1/F2의 총 476개 질문/답변 문서 표시 및 마커 검증 오류 0건. F1 기본 마커 20 증례, 문장 번호 9 증례/10개 버튼. F2 기본 마커 5 증례, 문장 번호 1 증례/1개 버튼. 전체 재다운로드 별도 검사에서 Node의 미완료 Promise로 중단되어 전체 검증은 Storage 크기·MD5 대조 및 동일한 코드화 자료의 SHA·변환 검사로 완료했다. 대표 6개 증례는 실제 Firebase 원본을 직접 내려받아 검증했다.
- EGD 회귀 75/75, 합성 Chrome F1/F2 각각 15/15. 과거 F1 학습기록 53개 실제 저장 세대 및 바이트 보존. 이전에 변경된 6개 코드 중 현재 게시된 4개에서 원래 사진과 현재 사진의 SHA 및 완료 키가 분리되며 2개는 해당 코드로 현재 게시되지 않았다.
- **운영 로그인 실제 화면 검사 완료:** 관리자 권한으로 F1 현재 12월 13개·F2 12월 8개, 양쪽 실제 질문·답변 및 복습 정식명 검색/썸네일을 확인했다. F1 12월 및 08월, F2 06월 증례의 기본 마커 숨김/복원, 답변 공개 후 기본 마커 제거, 번호 마커 켜기/끄기 및 2배 돋보기·Esc를 실제 DOM에서 검증했다. F2 06월 썸네일 628.125px→1884.375px 확대 및 사진 클릭으로 증례 진입, F2의 F1 참고 04~14월 옵션과 13월 13개·다중 답변 마커 번호 전환/해제·다음 증례 초기화도 확인했다. 관리자 실적 제외 모드로 실제 수료 기록을 생성하지 않았다. 운영 교육 자료 및 배포는 그대로 유지했다. 증적 .local/egd-live-audit-20261228/summary.json 및 browser-live.json.

---

## 2026-12-28 · 관련 6개 프로그램 연계 전수 점검

추가 검사: Python 분석 API 합성 테스트 16/16, 설치된 관리자 Firebase 월별 전송 합성 테스트 123/123. 운영 서비스 쓰기 없이 완료했다.

독립 프로그램의 등록·선택 자료 편집·코드화 연계를 점검했다. AIO-GI 소스의 문서/마커 전송과 EMT·EMT-L 프로필/임계값을 대조하고 현재 웹 테스트 490/490을 통과했다. EMT·EMT-L 독립판 소스 검사 30/30 및 94/94, 설치 EXE의 엔진 진단 종료 코드 0. 독립 관리자/편집기 동시 저장 충돌을 로컬 공통 잠금 및 이미지 지문으로 보호했다. 웹 런타임 소스 수정 필요 사항은 발견되지 않았다. 실제 운영 게시·학습 기록 쓰기·재배포는 수행하지 않았다. 통합 기록은 REA_products/AIO-GI관련/2_내시경이미지관리/개발자용자료/reports/linked-system-audit-20261228/summary.json에 있다. (`linked-system-audit-20261228`).

---

## 2026-12-28 · 남은 의존성 보안 경고 16건 해소

- 완료: 전체/실행 의존성 audit 모두0건. Firebase Admin13.6.0과 기존 기능 패키지·Node/npm/CLI 기준은 유지하고 앱 uuid 패치 및 검증한 하위 버전을 반영했다. 일부 UUID·XML의 하위 주 버전 변경은 격리 SDK/API 호환 검사로 확인했다.
- 검사: 웹490/490(새 회귀6), 격리 호환15/15, 타입/전체린트/production 빌드/설치 트리 및 HTTP6/6 통과. 빌드 추적98개에 이전 설치 경로0. 검사 규칙 완화나 audit 필터링 없음.
- 보존: 기존 미커밋 집계 최적화·다른 소스와 보호 원자료/환경/PC설정31개 지문 유지. 확인된 유휴 도우미만 교체 시 중지한 뒤 같은 경로/Origin/API·프로토콜3으로 재시작하고 예약 작업/유휴를 확인했다. 기존 설치·직전 소스는 .local/dependency-remediation-20261228/previous에 보존한다. 임시 stage와 더 오래된 소스 ZIP은 최신본 검증 후 정리했다.
- 변경: package.json/package-lock.json, tests/dependency-patch-compat.test.mjs, docs/DEPENDENCY_SECURITY_20261228.md, 상태/결정/README/AGENTS/구조/다중PC 안내와 기존 유지보수 후속 기록. 상세 증적은 .local/dependency-remediation-20261228/RESULT.json.
- 남은 범위/다음: 이 요청의 미해결 audit 경고 없음. 실제 로그인 제출·운영 메일/학습 기록 쓰기·운영 재배포는 하지 않았다. Git 커밋/푸시도 하지 않았다. 운영 반영은 별도 요청 시 진행한다. [검증 기록](docs/DEPENDENCY_SECURITY_20261228.md).

---

## 2026-12-28 · 리포트 집계 최적화와 로컬 정리 완료

- 완료: 시청 기록별 중복 배열/재순회를 제거하고 제목·분류·URL 별칭을 요청 안에서 재사용했다. 시청률 최댓값·첫 메타데이터·최신 시각과 수료/교육주기 기준은 유지한다. 변경 런타임 소스는 lib/hooks/useCalculateAccumulatedWatchTime.ts 한 파일이다.
- 검사: 웹479→484/484(새 회귀5개), Python API16/16, 타입/전체린트/설치 트리/production 빌드 및 정리 후 HTTP6/6 통과. 고정 도구와 기존 도우미 PID8084·유휴/경로/프로토콜3 유지.
- 측정: 합성54,000건 전후9회 교차 중앙값 126.6→77.3ms(38.9% 감소), 반환 직후 heap 증가량 51.5% 감소. 출력 SHA 동일. 네트워크를 포함한 전체 응답속도 측정은 아니다.
- 정리/복구: 검증된29개 경로112,024개/3,779,971,546바이트 삭제. 직전 소스 ZIP과 종류별 최신 로컬 SSR/증례 복구본을 유지했다. 원자료/환경 보호31개·PC설정2개 및 유일한 REA 원자료 지문을 확인했다. 운영 학습성과 백업/기록·Auth·강의/제출 자료·Git/현재 설치와 production 빌드는 보존했다.
- 변경 파일: 집계 소스, tests/report-query-performance.test.mjs, docs/MAINTENANCE_20261228.md, README/AGENTS/Project_structure/DECISIONS/PROJECT_STATUS 및 MULTI_PC_RELEASE 후속 기록. 비공개 증적은 .local/maintenance-20261228/RESULT.json·cleanup-files.json.gz·previous/README.md다.
- 남은 문제/다음: audit 전체 중간15·낮음1(치명/높음0), 실행만 중간12·낮음1. major 강제 갱신 없이 별도 호환 검증한다. 운영 배포·Git 커밋/푸시·실제 학습 기록 백업/복구/초기화/삭제는 수행하지 않았다. Cloud Run 컨테이너 전체 및 로그인 후 실제 제출/메일은 별도 범위다. [상세 결과](docs/MAINTENANCE_20261228.md).

---

## 2026-12-28 · 준비된 현재 PC의 자동 환경 준비 요청 검증

- 완료: AGENTS.md와 MULTI_PC_WORKFLOW.md를 읽고 기존 준비 상태를 점검했다. 실제 Node22.18.0/npm10.9.3/Firebase CLI16.0.1 및 직접·하위 의존성 잠금 메타데이터가 일치하고 firstUse=false/needsSetup=false여서 설치·교체를 생략했다.
- 검사: toolchain status, Start-AioGi.ps1 -CheckOnly, npm run check:pc 통과. Firebase 프로젝트 ID와 필수 클라이언트/관리자 환경값 존재를 비밀값 출력 없이 로컬 확인했다. 실제 클라우드 권한·로그인 유효성·운영 배포는 시험하지 않았다.
- 기존 PC 백업 경로 및 실제 폴더 존재, helper 프로토콜3/설정1·CORS·허용 Origin/API·유휴 상태·127.0.0.1 리스너와 현재 체크아웃 소유 프로세스를 확인했다. 도우미 예약 작업은 활성/Running·트리거2개·현재 체크아웃 일치다.
- .env.local/기존 환경 파일·package/lock·설치 잠금·PC 백업 설정·도구 상태의 SHA가 점검 전후 동일하다. 코드/설정 변경, 재설치, 도우미 재시작, 실제 학습 기록 백업·복구·초기화·삭제 및 운영 재배포는 하지 않았다. 상태 기록만 갱신하며 이번 요청에서 Git 커밋/푸시는 하지 않는다.
- 증적: .local/pc-readiness-20261228-113704/RESULT.json. 남은 필수 준비 항목 및 사용자 입력 요청 없음. 실제 배포 시 계정·권한 확인은 별도다. 다음은 기존 npm run dev로 개발하며 고정 도구를 사용한다.

---

## 2026-12-28 · 처음 사용 안내에 Codex 환경 준비 요청문 추가

- 완료: 처음 사용 안내.txt의 첫 부분에 「Codex에게 환경 준비 요청 — 복사해서 사용」과 [복사 시작]/[복사 끝] 구간을 추가했다. 다른 PC에서 AIO-GI 폴더를 Codex 작업 폴더로 열어 문구만 복사하도록 안내한다.
- 직전 사용자에게 제시한 요청문을 그대로 넣었다. 고정 도구/잠금 설치·기존 코드/설정/자료 보존·PC 백업 폴더/도우미 확인 및 필요한 수동 로그인 안내를 포함한다. 실제 학습 기록 백업·복구·초기화·삭제·운영 재배포는 금지 범위로 명시한다.
- 변경 파일: 처음 사용 안내.txt, PROJECT_STATUS.md. 기존 직접 준비 설명은 모두 보존했고 UTF-8 BOM·CRLF를 유지했다. 요청문 정확 일치·중복 없음·기존 본문 보존·Git diff 형식을 확인했다. 문서만 변경하여 앱 검사/빌드/설치·도우미 재시작·운영 배포·실제 기록 작업은 수행하지 않았다.
- 다음: 문서 2개만 커밋·일반 push하고 원격/로컬HEAD·ahead/behind·작업 트리·원격 커밋의 요청문 포함을 확인한다. 다른 PC는 최신 main을 받은 뒤 안내 상단에서 복사한다. 미해결 기능 문제 없음. Git 증적은 .local/first-use-prompt-20261228/에 보관한다.

---

## 2026-12-28 · 시작 즉시 PC·버전 자동 점검과 준비 안내

- 완료: AIO-GI 시작.cmd가 호출하는 Start-AioGi.ps1에서 첫 사용자 PC 준비 기록, 실제 Node/npm/Firebase CLI 버전, 공유 기준과 설치 잠금 메타데이터·직접/하위 의존성 상태를 자동 확인한다. 새 PC/불일치에는 Y=준비·S=운영 사이트만·N=나중에를 바로 안내해 메뉴3을 알 필요가 없다.
- 준비된 PC는 재설치를 생략하고 필요한 경우에만 도구 준비 또는 잠금 설치를 진행한다. 최초 PC는 복사된 node_modules가 있어도 잠금 설치한다. 환경 파일 미존재와 필요한 백업 도우미 설치는 이어서 선택 안내하며 기존 환경·백업 경로를 보존한다. 미설치 Node/PowerShell7은 안내 후 시작 파일 재실행으로 이어진다.
- 의존성 설치 시에만 기존 소유권/유휴 보호 스크립트로 동일 설치 도우미를 중지하고 성공·실패 후 대기 복원을 시도한다. 진행 중/다른 설치의 도우미는 보호한다. 실제 학습 기록 백업·복구·초기화·삭제·운영 배포를 자동 안내에서 호출하지 않는다.
- 변경: scripts/Start-AioGi.ps1, scripts/toolchain.mjs, tests/workstation.test.mjs, 신규 tests/startup.test.mjs, README.md, docs/MULTI_PC_WORKFLOW.md, 처음 사용 안내.txt, AGENTS.md 및 상태·결정 기록. .cmd 진입점·기준 버전·웹 소스·package/lock은 유지했다.
- 검사: 최종 전체479/479 통과(건너뜀0). 준비 상태 회귀9개와 Windows 자동 안내 통합14개를 추가했다. WindowsPS5.1 실행/PS7 구문, 실제 현재 PC CMD 자동 시작·세 버전 표시·재설치 생략, .env.local/백업 설정/도구 상태 SHA 보존을 확인했다. 로그·원본 코드 복구·현재 PC 검증은 .local/auto-start-20261228/에 보관했다.
- 실제 PC 도구 설치·도우미 중지/재시작·학습 기록 백업/복구/삭제/초기화·운영 배포는 수행하지 않았다. 웹 런타임이 바뀌지 않아 웹 빌드·타입·린트를 반복하지 않았다. CLI 버전 조회와 loopback health만 운영 연결 확인에 사용했다.
- 남은 문제/다음: 다른 물리 PC의 실제 설치·수동 Node/PowerShell 설치·폴더 선택창은 별도 확인한다. 환경 파일 존재는 값/계정 권한 검증과 구분한다. GitHub 일반 push 후 원격·로컬HEAD·ahead/behind 및 작업 트리를 검증한다.

---

## 2026-12-28 · 문서 지식 없이 시작하는 관리자 진입점

- 완료: 프로젝트 루트의 `AIO-GI 시작.cmd` 더블클릭 메뉴와 `처음 사용 안내.txt`를 추가했다. 일반 운영 사이트 접속과 개발 PC 준비를 구분한다. Windows 기본 PowerShell로 메뉴를 열고 Node 미설치/PowerShell7 미설치에는 설치 안내를 제공한다.
- 메뉴: 운영 사이트, 읽기 전용 PC/도우미 확인, 기존 고정 도구 준비·잠금 설치, 기존 환경 파일 보존/확인 후 예시 복사, 폴더 선택·소유권/유휴 보호를 적용한 도우미 설치, 로컬 개발 서버, 텍스트 안내다. 학습 기록 백업·복구·초기화·삭제나 운영 배포를 메뉴에서 요청하지 않는다.
- 변경 파일: AIO-GI 시작.cmd, scripts/Start-AioGi.ps1, 처음 사용 안내.txt, README.md, docs/MULTI_PC_WORKFLOW.md, .gitattributes, AGENTS.md 및 이 상태·결정 기록. 준비 로직은 기존 toolchain.mjs와 도우미 스크립트를 호출하며 중복 구현하지 않는다.
- 검사: Windows PowerShell5.1/PowerShell7 구문 확인, 격리 첫 실행10검사 통과. Node 없는 메뉴, 잘못된 입력/취소, 한글·공백·& 경로의 실제 CMD 진입점, 모의 준비 순서/실패 중단, 읽기 전용 검사, 환경 파일 보존, 환경 미설정 개발 실행 차단을 확인했다. 현재 PC의 기존 경로·유휴 도우미 연결과 설정 SHA 유지도 확인했다. 증적은 .local/start-menu-20261228/verification.json 및 verify_start.py다.
- 실제 설치·도우미 중지/재시작·운영 배포·실기록 백업/복구/초기화/삭제는 수행하지 않았다. 웹 런타임 코드와 package/lock은 변경하지 않아 전체 웹 빌드/검사는 반복하지 않았다.
- 한계/다음: 다른 물리 PC, 대화형 폴더 선택 창, 수동 Node/PowerShell 설치 및 메뉴를 통한 실제 의존성 설치는 별도 확인한다. 환경 파일의 존재와 비밀값의 유효성 검증을 구분한다. GitHub main에 일반 push 후 원격/로컬 HEAD 및 작업 트리를 확인한다.

---

## 2026-12-28 · 여러 PC 준비 변경 GitHub 공유

- 사용자 요청으로 설치 스크립트·준비 문서·줄바꿈 속성·완료 기록의 남은 변경을 커밋해 GitHub main에 공유한다. 기능 핵심 파일은 이미 추적 중이며 원격 main을 먼저 fetch해 이력 차이0/0을 확인했다.
- docs/MULTI_PC_WORKFLOW.md에 다른 PC의 Codex에 전달할 정확한 문서명과 요청 문구를 추가했다. 준비/연결 확인과 실제 운영 배포·초기화/백업/삭제를 분리한다.
- 검증 근거: 선행 변경의 기본455검사·타입/lint/build·운영HTTP9개 및 실제 배포/도우미 연결 결과를 유지한다. 이번 추가는 문서이며 설치 스크립트 변경은 기존 PS/Bash 문법 검증과 대조했다. 실제 운영 초기화·자료 변경은 실행하지 않는다.
- .env.local·secret·node_modules·.local·실제 백업/PC 설정은 커밋에 넣지 않는다. 일반 push 후 원격 HEAD·로컬 HEAD·ahead/behind·미커밋 상태 및 필수 파일을 재조회한다. 최종 해시/결과는 Git 제외 .local/github-multi-pc-push-20261228/에 기록한다.
- 다음: 다른 PC는 최신 main을 받은 뒤 문서대로 PC별 도구·환경·도우미를 준비한다. 실제 다른 PC 검증과 운영 초기화는 이번 Git 공유와 별도다.

---

## 2026-12-28 · 여러 PC 경로·도구 분리 및 운영 반영 완료

- 개인 백업 상수를 제거하고 PC별 LocalAppData/training-cycle.json에서 읽게 했다. 웹은 도우미의 실제 경로를 표시하며 설정 계약1·프로토콜3과 Origin/API를 확인한다. 현재 PC의 기존 백업 위치는 그대로다.
- 로컬 Node22.18.0/npm10.9.3/CLI16.0.1, 관리형 서버Node22를 구분해 고정했다. 새PC 준비·잠금 의존성 설치·진단·개발/검사/배포가 공통 진입점을 사용한다. 잘못된 버전·직접 의존성·Firebase 프로젝트 ID/대상은 배포 전에 차단한다.
- 기존 실제 설치10개 불일치를 격리 잠금 설치로 교정하고 원본 트리를 .local에 보존했다. 전역 Node/CLI와 개인 환경 파일은 변경하지 않았다. helper 유지보수·설치/시작도 고정 Node와 한글/PC 설정을 검증한다. 로그인/5분 대기를 복원했다.
- 기본 검사455/455, 타입·전체 lint·86페이지 빌드·설치 스크립트 문법 통과. 두 합성 PC 및 도구/잠금/환경 검사6/6. 첫 Hosting API 전송 실패 후 재시도 완료: `ssramcgibulletin-00193-gex` ACTIVE/100%, 실제 JS 개인 경로0·로컬 SHA 일치·동적 helper 연결·운영HTTP9/9 확인. 기존 서버 환경/secret/실행 설정은 모두 일치한다.
- **실제 초기화·학습 기록 백업/복구/삭제·명단/Auth 변경은 하지 않았다.** 다른 물리 PC·실제 로그인 UI·OneDrive 쓰기/원격 동기화는 미검증이다. 도구 esbuild 버전 경고는 남지만 빌드/운영 검증은 통과했다.
- 변경: lib/components/helper scripts, PC 설정/toolchain/정지 스크립트, package/lock/버전 파일/셸 속성, setup.ps1/sh, tests, README·AGENTS·상태/결정/운영 문서. [완료 기록](docs/MULTI_PC_RELEASE_20261228.md), [다른 PC 준비](docs/MULTI_PC_WORKFLOW.md). 증적은 .local/multi-pc-20261228. 다음은 변경을 받은 다른 PC에서 준비 명령을 실행하고 인증·도우미 설치를 확인하는 것이다. 이 작업에서 Git commit/push는 실행하지 않았다.

---

## 2026-12-28 · 교육주기 백업 경로 교정·운영 재배포·도우미 갱신 완료

- 운영/PC 목적지를 `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\년도별학습성과백업`으로 일치시켰다. 소스·기존 목적지 검사·AGENTS/README/운영 안내를 교정했으며 기존 백업·다른 프로젝트의 경로는 변경하지 않았다.
- Hosting/SSR 재배포 완료: `ssramcgibulletin-00192-yop` ACTIVE·트래픽100%. 실제 공개 관리자 JS 경로가 요청과 같고 로컬 배포 패키지 SHA와 일치한다. 전체 운영 HTTP8/8과 웹 Origin→도우미 연결 조건 true를 확인했다.
- 최신 PC 도우미를 소유권/유휴 확인 후 갱신했다. version2·백업프로토콜3·정식 API Origin·요청 경로·busy=false 확인. 콘솔 없는 GUI launcher, 현재 사용자 로그인/5분 재시작 트리거2개로 대기한다. CORS204/Origin과 미인증401/잘못된Origin403을 확인했다.
- 기존 서버 환경값 지문·두 secret 연결·실행 계정/메모리/제한 설정은 모두 유지됐다. 새 지역 메타데이터 FUNCTION_REGION=asia-northeast3 한 개만 추가돼 전체 환경 집합 동일로 기록하지 않는다.
- 검사: PowerShell7 선택 검증 환경에서 전체449/449, 타입·수정 모듈 lint·production build86페이지·배포 빌드 통과. 기본 npm test의 Windows PowerShell5 실행정책1건은 비공개 어댑터로 해당 엔진만 교정해 모든 기존 검증을 통과했으며 시스템 정책·정식 검사 로직은 변경하지 않았다. 공용 경로 전후 점검도 통과했다.
- **실제 초기화·학습 기록/리포트/영상의 백업·복구·삭제·명단/Auth 변경은 하지 않았다.** 운영 Storage/Firestore 규칙·분석 서버도 재배포하지 않았다. 실제 로그인 UI 표시·브라우저 권한·OneDrive 쓰기/원격 동기화/다른PC는 미검증이다.
- 변경: 경로 상수·기존 목적지 검사·현재 운영 문서·완료 보고서·상태/결정 기록. 프로젝트 의존성 트리를 바꾸지 않고 별도 고정 CLI16.0.1로 배포했다. [완료 결과/검사 한계](docs/TRAINING_CYCLE_PATH_RELEASE_20261228.md). 증적은 `.local/cycle-path-release-20261228/`이다. 다음은 운영 화면 새로고침 후 관리자 환경에서 연결 표시 확인이며 실제 초기화는 별도 작업이다.

---

## 2026-12-28 · 교육주기 초기화 운영 반영 읽기 전용 확인 — 경로 불일치

- 운영 메뉴와 서버 API는 `ssramcgibulletin-00191-qud`(트래픽100%)에 배포되어 있다. 실제 공개 관리자 JS와 generation 고정 서버 소스에서 확인했으며 API 미인증 GET401도 확인했다.
- 운영 경로는 `C:\Users\jhlee\OneDrive - UOU\REA_products\AIO-GI관련\EGD_Lesions_Dx_용_파일\년도별학습성과백업`로, 사용자가 요청한 `C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\년도별학습성과백업`과 다르다. 현재 소스도 운영과 같은 잘못된 경로다. 현재 PC 도우미는 요청한 admin/새 경로·version2·busy=false로 실행 중이므로 웹의 destination 동일성 조건을 충족하지 못한다.
- 실행 중 도우미 health에는 최신 소스의 프로토콜3/apiOrigin 필드가 없어 실행본 갱신 확인도 필요하다. 현재 상태를 정상 반영 완료로 판정하지 않았다.
- 검사/범위: 운영 HTML·관리자 JS·실제 서버 코드 두 파일·Cloud Run 메타데이터·health·API 인증 차단만 읽었다. 초기화/삭제/백업/복구 POST나 학습 자료 조회, 소스/도우미/운영 설정 변경은 하지 않았다. 목적지 쓰기/관리자 로그인 UI 실행·전체 기능 테스트는 하지 않았다.
- 변경 파일: 확인 보고서·PROJECT_STATUS·DECISIONS 문서만. [실제 경로·검사·다음 작업](docs/TRAINING_CYCLE_PRODUCTION_CHECK_20261228.md). 다음은 요청 경로 교정 후 웹 재배포 및 유휴 도우미 최신 소스 반영·읽기 전용 재검증이다. 이번 작업에서는 실행하지 않았다.

---

## 2026-12-28 · Firebase 배포 ZIP 업로드 요청 실패 진단

- 사용자 로그의 실패 지점은 함수 소스 ZIP을 `gcf-v2-uploads` 임시 Storage URL에 업로드하는 요청이다. secretmanager API 확인 문구나 기존 함수 discovery 제한과 구분했다. 실제 설치 CLI에서 fetch 오류가 일반 메시지로 감싸지는 지점을 확인했다.
- 현재 PC 실제 네트워크에서 Google Storage DNS·HTTPS 연결과 Functions HTTPS 응답을 확인했다. HEAD 응답 400/404는 연결성만 확인하며 인증된 업로드 성공이나 과거 실패 원인을 증명하지 않는다. 샌드박스 ENOTFOUND는 실제 원인에서 제외했다. 루트에 이번 firebase-debug.log가 없어 실제 하위 코드·실패 당시 경로·ZIP 크기는 미확정이다.
- 사용자가 `firebase deploy` 직접 실행이라고 답했다. 정식 npm 스크립트와 `--project amcgi-bulletin --debug`를 사용한 재시도 및 하위 예외 확인 절차를 [배포 업로드 오류 문서](docs/DEPLOY_UPLOAD_TROUBLESHOOTING.md)에 추가하고 README에 연결했다. 실제 재배포는 실행하지 않았다.
- 선언/lock CLI16.0.1, 로컬 설치15.1.0, 전역15.14.0의 차이는 확인했으나 원인으로 단정하지 않았다. 의존성/애플리케이션 소스/설정/권한/secret/운영 자료를 변경하지 않았다. 문서 및 명령·설치 소스·연결 검증만 수행해 전체 테스트/빌드는 재실행하지 않았다.
- 다음: 오류가 난 PC에서 위 진단 명령으로 실행한 원래 fetch 오류 코드를 확인해 재시도/네트워크/DNS/HTTP 응답별 조치를 정한다. 의존성 교정이 필요하면 기존 트리를 직접 변경하지 않고 AGENTS의 격리 설치 규칙을 따른다. 비공개 증적은 `.local/deploy-upload-diagnostic-20261228/`에 있다.

---

## 2026-12-28 · CPX 문맥 피드백 운영 배포 및 토혈·연하곤란 실제 면담 검증

- 사용자 요청에 따라 Next.js 15.5.29로 Firebase Hosting 및 웹 SSR을 배포했다. 초기 Windows PATH 하위 명령 인식 실패를 배포 프로세스의 최소 PATH로 해결했다. 새 피드백 배포 `ssramcgibulletin-00185-luf → ssramcgibulletin-00187-jed`, 실제 운영 면담에서 발견한 진행 상태 시간 단위 오류를 수정하고 최종 `ssramcgibulletin-00189-tuj` ACTIVE·최신 리비전 트래픽을 확인했다. 최종 빌드 86/86, 배포 종료 0, 기존 웹 서비스 계정과 Secret Manager 두 연결 유지. Python 분석 서버와 운영 IAM을 변경하지 않았다.
- `lib/cpx-progress.ts`: Firestore Timestamp의 valueOf는 초 단위 문자열이므로 `toMillis()`로 우선 변환해 밀리초 만료 비교의 오류를 수정했다. 이전 운영 시험에서 유효 질문 수가 첫 질문 뒤 0으로 초기화됐으나 최종 운영 시험에서 토혈 12회·연하곤란 13회로 정상 누적됐다. 현행 유효 질문 10회 이상, 명시적 면담 마무리, 환자 질문 2개 답변 및 정상 종료 수료 기준을 유지하고 피드백 판단과 분리한다. `tests/cpx-completion-criteria.test.mjs`의 합성 저장소를 실제 Firestore Timestamp 직렬화에 맞춰 회귀를 방지했다. 대상 검사 7/7, 전체 검사 448/449 및 최소 PATH에서 생략된 PowerShell IAM 오프라인 검사 별도 통과(유효 전체 449/449), ESLint 및 Next.js 타입 검사 통과.
- 운영 사이트의 실제 `/api/cpx/chat`에 인증된 고유 시험용 피교육자로 한국어 텍스트 질문을 순차 전송했다. 실제 GPT-6.2 Sol 환자 응답·복합 질문 되묻기·문맥 질문·마무리 두 질문과 답변·완료 가능 응답·medium 피드백을 검증했다. 토혈(cpx_07) 필수 항목 15개: 확인 11, 물었으나 답변 미확인 1(토혈량), 실제 미질문 3(항응고제, 간염, 헬리코박터). 연하곤란(cpx_01) 필수 항목 17개: 확인 12, 물었으나 답변 미확인 1(처음 대비 진행), 실제 미질문 4(출혈, 속쓰림, 음식 섭취 변화, 음주). 질문한 25개 항목의 미문진 오판 0/25, 실제 누락 7/7, 답변 미확인 2/2, 판정 보류 0. 두 증례의 문진·수료 가능 상태 정상 종료. 피드백 각각 9.34초·10.41초, 최종 면담 전체 실제 API 호출 31회·원장 비용 $0.073787. 최초 진행 오류 재현 비용 $0.069905. 이 두 실제 면담 결과는 전체 실사용 오판율 0%를 보장하지 않는다.
- 운영 로그인 200, 익명 CPX API 401. 실제 완료 로그 API를 호출하지 않았고 시험 계정의 Auth·명단·진행 자료(2개)·비용 원장만 생성 후 삭제·미존재 확인했다. 두 번의 운영 검증 모두 시험 자료 정리 완료. 배포 전후 `log/`의 CPX 로그 136/136 객체 generation·MD5·크기 동일, 누락·변경·신규 0. 실제 피교육자 교육 기록이나 수료 기준을 변경하지 않았다. 실제 마이크·음성 재생 또는 브라우저 화면 조작은 이번 검증 대상에 포함되지 않았다.
- 검증 증적 및 재현 스크립트는 `.local/cpx-feedback-deploy-20261228/`에 보관했다. 스크립트는 실제 운영 API·시험 전용 계정·유료 모델 요청을 사용하므로 운영 시험이 승인된 경우에만 실행한다. 배포 상세 디버그 상태 출력 중 기존 OpenAI 키가 화면에 표시되어 사용자에게 알렸다. 키 자체는 기록에 복사하지 않았으며 운영 키 변경은 별도 작업이다. 다음은 실제 사용자 면담에서 문맥 피드백 오판이 남는 사례의 필요 시 재검토다.

---
## 2026-12-28 · CPX 전 10개 증례 문맥 재검토 및 미문진 오판 감소 (당시 로컬 검증 기록)


- `lib/cpx-interview-server.ts`: GPT-6.2 Sol 유지. 환자 개별 응답 및 마무리/수료 진행 함수는 기존 사본과 동일하고 환자 응답은 reasoning low 그대로다. 종료 후 피드백 요청만 medium으로 설정한다. 07번에만 적용됐던 명확한 복합 질문의 부분 확인 원칙을 전 10개 증례에 적용했다. 환자 답을 듣지 못한 질문은 asked(물었으나 추가 확인 필요), 문맥이 모호한 질문은 uncertain(판정 보류)이다. 의미·시점이 같은 재확인·생략·후속 질문과 원래 의사 발언 구절 및 답변 번호를 검증한다.
- 최초 missed 후보만 전체 면담 문맥과 독립적으로 재검토한다. 두 번째 평가에서도 명확히 missed일 때만 미문진 처리한다. 검토 실패·비용 한도·유효하지 않은 근거는 판정 보류로 처리한다. 최초에 미문진 후보가 없으면 추가 API 호출이 없다. 두 호출은 동일 사용자 비용 원장에 예약/정산하며 피드백 전체에 50초 제한을 적용한다. 피교육자의 유효 문진 10회, 면담 마무리 버튼, 환자 마지막 두 질문에 대한 응답, 기존 수료 기록을 유지했다.
- `app/(public)/cpx/page.tsx`, `components/CpxHematemesisFeedback.tsx`: 토혈과 나머지 증례에서 실제 미질문, 질문했으나 추가 확인 필요, 판정 보류를 분리해 표시한다. 기존 그룹·근거 표시와 마무리 안내를 유지한다.
- 실제 GPT-6.2 Sol 비교: 기존 2026-12-28 소스와 개선 소스를 같은 합성 한국어 면담으로 비교했다(각 증례 2개씩 총 20개, 일반 문답 및 문맥 생략/되묻기 확인, 총 328개 필수 항목/182개 질문·146개 실제 미질문). 기존 22/182(12.09%) 미문진 오판 → 개선 0/182. 실제 누락 식별 기존 146/146 → 개선 146/146. 답변까지 확인한 158개는 두 방식 모두 오판 0; 질문했으나 답을 못 들은 24개 중 기존 22개가 미문진으로 잘못 표시됐고 개선 후 모두 추가 확인 필요로 표시됐다. 이 결과는 합성 표본이며 일반 운영의 오류율 0%를 보증하지 않는다.
- 실제 공급자 토큰 사용량에 현행 프로젝트 요율을 적용한 피드백 비용: 기존 20회 $0.155788(평균 $0.0077894) → 개선 20회 $0.300488(평균 $0.0150244), 면담당 추가 $0.007235(1,000회 약 $7.24). 전체 시험 $0.456276, API 요청 20회+40회 성공, 피드백 시간 평균 6.15초→9.74초. 환자 모델·STT/TTS 및 대화 중 응답은 변경하지 않았다.
- 대상 자동 검사 37/37, 전체 449/449, TypeScript/ESLint 성공, Next.js 15.5.29 생산 빌드 86/86 성공. 교육생의 실제 문진 기록이나 운영 Firebase에 접근하지 않았으며 실제 마이크·신규 수료 로그를 시험하지 않았다. 운영 배포 없음.
- 변경 파일: `lib/cpx-interview-server.ts`, `app/(public)/cpx/page.tsx`, `components/CpxHematemesisFeedback.tsx`, `tests/cpx-interview.test.mjs`, 기록 문서. 합성 면담, 비교용 원본/개선 코드, 실제 공급자 사용량 및 검증 증적은 `.local/cpx-feedback-review-20261228/`에 보존. 재현 시 프로젝트 루트에서 `node .local/cpx-feedback-review-20261228/benchmark.mjs --live` 또는 `--live --contextual`을 명시한다(각 실행 시험 비용 2 USD 한도). 실제 기록·배포는 별도 승인 후 수행한다.

---

## 2026-12-28 · EGD Lesion Dx 월 전환·교육주기 초기화 최종 검증과 정리

- 관리자의 증례 검토·코드화·선택 범위 게시 수동 실행, AIO-GI의 매월 1일 자동 전환, 14월 종료 후 수동 초기화와 3월 31일 미리보기·4월 1일 활성 주기 수료의 역할 및 시점을 두 프로젝트의 동일 운영 기준으로 확정했다.
- 월 전환: 실제 Chrome 검사 8/8, 연례 초기화 34/34, 화면 36장. F1/F2 및 F2 과정의 교육자·관리자 권한, 초기화 전후 합성 Storage 객체 133개의 바이트·메타데이터 보존, 학습 시작 전후 수료 가능 여부 확인. 외부 요청·시험 수료 쓰기·브라우저 예외 0건. 실제 수료 제출은 시행하지 않았다.
- 기존 검증: AIO-GI 회귀 64/64, 월 경계 102/102, 내시경이미지관리 정본 EXE Firebase 123/123, 교육연도 경계 4/4. 현재 정본 코드와 EXE는 동일하며 수정·배포 사항은 없다.
- 최근 시험 세 경로의 파일 133개(9,636,877바이트)를 정리했다. 정본의 화면 36장·브라우저 보고서 2개·관리자 전송 검사 보고서는 해시 대조 후 보존했다. 재실행용 시험 소스·합성 입력과 문서 복구 사본은 검증된 ZIP에 보존했고 임시 브라우저 번들 2개를 제거했다. 이전 방식의 역사적 Firebase 전환·복구 시험 및 운영 복구 백업은 유지했다.
- 실제 Firebase와 운영 학습기록은 접근·변경하지 않았다. 대상 운영 원장 SHA-256, 원본·선택 자료, 코드파일저장·증례백업·학습성과백업 트리의 경로·크기·수정시각 지문, 관련 소스 및 정본 EXE 해시는 정리 전후 동일했다. 시험은 격리된 환경으로 한정하며 실제 운영 날짜 전환·초기화는 별도이다.

- 변경 문서 및 검증 기록: `AGENTS.md`, `README.md`, `docs/TRAINING_CYCLE_RESET_20261217.md`, `PROJECT_STATUS.md`, `DECISIONS.md`, `.local/egd-cycle-final-20261228/*`.

[운영 원칙 및 검증 상세](docs/TRAINING_CYCLE_RESET_20261217.md)

---

## 2026-12-28 · `각모듈수료기준.md` 작성 및 전 모듈 수료 판정→리포트 반영 격리 종단 검증 완료

- 전체 6개 모듈 계열(동영상 80% `MAX`, MT/SHT/LHT 검증 업로드, EMT/EMT-L 통합 행 및 판정 프로필, CPX 신규 10문진+`[면담 마무리]`+2응답 및 과거 기록 보존, F2 PBL 순차 진행 `-Completed`, EGD Lesion Dx 활성 교육주기 현재 월 사진 SHA-256), 리포트 표 셀 색상 규칙, 관리자·교육자 미리보기 보호 원칙을 최종 정리한 `각모듈수료기준.md`를 작성했다.
- 실제 운영 DB/Storage를 오염시키지 않는 격리 환경에서 실제 서버 API 라우트(`video/watch-time`, `mt/sht/lht-video-upload`+`simulator-upload-handler`, `log/create`, `log/egd-lesion-dx`)와 실제 `instructor/generate-report` 라우트를 종단 연결한 회귀 테스트(`tests/all-modules-completion-report-e2e.test.mjs`)를 추가하고 통과 확인했다.
  - 검증 항목: ① 동영상 79%(`79%`) vs 80%(`yes`) 및 미등록 관리자 `reviewOnly`, ② MT/SHT/LHT 미등록 관리자 403 vs 등록 계정 `yes`, ③ EMT Pass·EMT-L Pass 통합 `EMT` 행 `yes` vs EMT Fail `no`, ④ CPX 9문진 차단(409)·10문진+마무리 2응답 `yes`·과거 `CPX Chat Started` 호환 `yes`, ⑤ F2 PBL 미완료 차단(409)·순차 완료 `yes`·열람 전용 구로그 `no`, ⑥ EGD Lesion Dx 일반 F1 현재 월 `1` vs 관리자 미리보기 차단(403, `0`), ⑦ 관리자 계정의 전체 모듈 `generate-report` 조회 정상 동작.
- 실제 운영 사이트에서 관리자 본인 계정으로 브라우저 로그인 확인을 수행하려면 신규 CPX 수료 기준의 운영 Hosting SSR 배포 후 진행해야 한다(운영 데이터 보호상 실제 운영 DB에는 합성 테스트 수료 로그를 쓰지 않았다).
- 사용자 로컬 개발 서버(`http://localhost:3000/cpx`) 화면 확인 완료 후 개발 서버를 종료했고, 최종 `tsc --noEmit`·`eslint`·`next build`(**정적 페이지 86/86**) 통과를 확인했다(운영 배포는 사용자가 직접 수행 예정).

---

## 2026-12-28 · CPX 수료 기준 강화 구현 (유효 문진 10회 이상 + 면담 마무리 버튼 + 환자 질문 2개 응답, 로컬 검증 완료·미배포)

- 기존 Storage `log/`에 저장된 과거 CPX 수료 기록(`Action: CPX Chat Started`)과 리포트 집계 호환성을 그대로 보존하면서, 신규 CPX 수료 기준을 서버·화면·문서에 일관 적용했다.
  - **서버 측 CPX 진행 검증 (`lib/cpx-progress.ts`, `app/api/cpx/chat/route.ts`, `app/api/log/create/route.ts`):**
    - `admin_jobs/cpx_progress/cpx_interview_attempts/{sha256(uid, attemptId)}` 임시 7일 검증 레코드에 현재 교육주기·계정·증례별 유효 문진 수(`CPX_MIN_VALID_QUESTIONS = 10`, 동일 문구 반복 제외), `[면담 마무리]` 시작 여부, 마무리 질문 응답 수(2개), 최종 종료(`completed`)를 기록한다.
    - 복합 질문(“한 가지씩만 질문해 주세요. 여러 가지를 물으셔서요, 어느 것부터 말씀드리면 될까요?”)·광범위/모호/무관 질문 되묻기(`needsClarification`)·단순 맞장구·공감·주제 이탈은 유효 문진 카운트에서 제외한다(`lib/cpx-interview-server.ts`, `lib/cpx-interview.ts`).
    - 실제 API 호출(`requireExplicitClosing: true`)에서는 채팅 중 종료 표현만으로 자동 마무리되지 않고 10개 이상 문진 후 `[면담 마무리]` 버튼(`action: 'start_closing'`)으로만 마무리 단계에 진입하며, 10개 미만 시 HTTP 409(`CPX_MIN_QUESTIONS_REQUIRED`), 마무리 진행 중 재호출(질문 건너뛰기) 시 HTTP 400(`CPX_ANSWER_CLOSING_REQUIRED`)을 반환한다.
    - `POST /api/log/create`는 신규 `CPX_{번호}` 로그 저장 전 `hasCpxCompletionProgress`를 검증(미충족 시 409)하고 `Action: CPX Completed`, `Evidence Type: cpx-completed`, 유효 문진 수 및 마무리 응답 수를 기록한다.
  - **화면 안내 및 버튼 제어 (`app/(public)/cpx/page.tsx`):**
    - 채팅 진입 즉시 자동 수료 로그를 생성하던 `useEffect`를 제거했다.
    - 채팅 헤더 아래 수료 기준 안내 배너와 실시간 `유효 문진 N / 10`·`마무리 질문 응답 (1/2 · 2/2)`·`수료 기록 완료` 배지를 추가하고, 10개 미만에서는 `[면담 마무리]` 버튼을 비활성화했으며 마무리 2번 질문 건너뛰기 버튼을 제거했다.
    - 두 번째 마무리 질문 응답으로 면담이 정상 종료(`isEnded && completionEligible`)되면 연습용 피드백 성공 여부·문진 달성률과 무관하게 수료 로그를 저장하며, 일시 오류 시 재시도 버튼을 제공한다.
  - **문서 및 복구:** `구성및대화원칙.md`에 CPX 수료 기준을 반영했고, 변경 전 9개 원본 사본·`baseline.json`·`ROLLBACK.ps1`을 `.local/cpx-completion-20261228/`에 보존했다.
- **검증 결과:** TypeScript(`tsc --noEmit`) 오류 0건, ESLint 오류 0건, CPX·인증·기록무결성 전체 회귀 테스트 **58/58 통과**(신규 `tests/cpx-completion-criteria.test.mjs` 5개 포함), `ROLLBACK.ps1` 구문 오류 0건. 전체 스위트 샌드박스 실행 시 **445/446 통과**(무관한 `tests/private-upload.test.mjs:121`의 localhost Storage SDK `gaxios` 테스트 1건만 샌드박스 네트워크 환경에서 400 실패).
- **미배포/후속 범위:** 현재 변경분은 로컬 검증 완료·미배포 상태이며, 실제 운영 Hosting SSR 배포 후 로그인 브라우저에서 10문진 + `[면담 마무리]` + 환자 2질문 응답 → 리포트 `yes` 반영 확인이 필요하다.

---

## 2026-12-28 · 교육주기 초기화 후 03월 30일·31일·04월 1일 실제 Chrome 화면 시험

- 기존 회귀검사의 합성 Firebase fixture와 정본의 교육주기 초기화·백업 및 삭제 함수를 사용했다. 시험 학습기록 8건은 검증 백업 후 삭제했고 시험 제출 영상 1건을 정해진 절차로 삭제했다. 합성 EGD Storage 객체 133개는 파일 바이트·메타데이터까지 동일하게 보존했다. 새 교육연도 2027, 초기화 직후 awaiting_roster 상태를 확인했다.
- 3월 1일 이후 F1/F2의 새 04월 자료를 수동 게시한 상황을 합성 저장소에 재현했다. 3월 30일에는 네 권한 모두 본인 과정의 이전/현재 월이 비었고 F2·교육자·관리자의 F1 복습 11개월 선택이 유지됐다. 이전 연도 F1 14월 썸네일을 확인했다. 새 연도로 이미 교체한 F1 04월은 3월 31일 전까지 숨겼다.
- 3월 31일 00:00 KST에는 네 권한 모두 04월 코드 버튼과 미리보기 안내가 표시됐으며 수료가 비활성화됐다. 4월 1일에도 학습 시작 전에는 F1·F2 수료가 비활성화됐다. 실제 resumeTrainingCycle 함수를 시험 상태에서 실행한 이후에는 일반 F1·F2만 현재 월 수료 가능, 교육자·관리자와 모든 F1 참고 복습은 수료 제외였다. 상위 세 권한의 F1 04~14월 복습 그룹·새 04월/이전 14월 정식명과 썸네일을 확인했다.
- 정본 CoursePage와 EGD 화면 구성요소 및 서버 reviewCatalogue를 동일 방식으로 Chrome에 렌더링했다. 브라우저·초기화 검사 34/34 통과, 화면 30장; 외부 요청·브라우저 예외·학습기록 쓰기·미지원 API 요청은 모두 0건. 합성 수동 게시 후 EGD·학습로그 지문은 동일했다. 실제 제출/수료 기록은 생성하지 않고 화면·서버 수료 가능 여부를 확인했다.
- 검증 결과와 30개 화면은 `.local/egd-annual-reset-ui-20261228/`에 보존했다. 변경 문서는 PROJECT_STATUS.md이며 운영 계정 및 사이트·Firebase 운영 증례·학습기록·정본 소스는 변경하지 않았다. 실제 운영 교육주기 초기화는 별도로 시행하지 않았다.

---

## 2026-12-28 · 12월→13월 실제 Chrome 화면 전환 시험

- 정본의 CoursePage, EgdMonthPicker, EgdCaseIndex, EgdReviewIndex 및 서버 reviewCatalogue를 별도 loopback 시험 환경에서 실행했다. 인증·스토리지·시험 시각은 합성 adapter로 분리하고 기존 학습 기록 및 실제 Firebase에는 연결하지 않았다. 시스템 날짜는 변경하지 않았다.
- 2026-12-31 23:59:59 KST F1·F2의 12월 현재 코드 버튼과 자체 13월 미표시를 확인했다. 시험 시간을 2027-01-01 00:00:00 KST로 전환한 뒤 F1의 실제 60초 자동 조회에서 12월이 정식명·썸네일 복습으로 바뀌고 13월이 현재 월 옵션이 되는 것을 확인했다. 13월 선택 및 메뉴 재진입 기본값은 13월 코드 버튼이었다.
- F2에서도 13월 기본 코드 버튼, 12월 정식명 썸네일, F1 복습 11개월 유지, 본인 미래 14월 미표시를 확인했다. 브라우저 검사 8/8 통과. 외부 경로 요청·시험 학습기록 쓰기·브라우저 실행 예외·미지원 API 요청 모두 0건. 합성 기존 기록 동일.
- 화면 6장과 검증 JSON은 `.local/egd-rollover-ui-20261228/`에 보존했다. 변경 문서는 PROJECT_STATUS.md이며 이번 시험에서 코드·운영 사이트·증례·학습기록은 변경하지 않았다. 실제 운영 계정에서 날짜 경계가 도래한 상태의 검증은 별도이다.

---

## 2026-12-28 · EGD Lesion Dx 월별 전환·연례 초기화 운영 원칙 확인

- 합의된 수동 게시, 한국 시간 매월 1일의 자동 학습·복습 전환, 14월 마감과 수동 교육주기 초기화, 03월 31일 미리보기 및 04월 1일 활성 주기 수료 시작을 현행 문서에 명시했다. F2·교육자·관리자의 F1 04~14월 최신 게시 복습과 Firebase 증례 보존을 확인했다.
- 코드 검토: 내시경이미지관리 `src/firebase_view.py`, `src/firebase_sync.py`, `src/project_principles.py`; AIO-GI `lib/egd-review-policy.ts`, `lib/egd-review-server.ts`, `lib/egd-monthly-targets.ts`, `lib/training-cycle.ts`, `lib/training-cycle-backup.ts`, `components/admin/TrainingCyclePanel.tsx`, EGD 월 선택·복습 렌더링. 게시 자동 조회 및 실제 전송 분리, 교육연도 3월 1일 경계, 파일/학습로그 경로 분리, 역할별 권한, 기존 선택 유지와 메뉴 기본값을 대조했다.
- 시험: AIO-GI `egd-review`, `egd-completion`, `training-cycle-reset` 회귀검사 64/64 통과. 별도 실제 월 경계 정책 호출 102개 검증 통과(04→05부터 13→14, 14월 마감). 내시경이미지관리 정본 EXE 합성 Firebase 검사 123/123 통과, 코드의 교육연도 경계 4개 직접 검사 통과. 정본 EXE SHA-256은 기존 릴리스와 일치했다.
- 실제 게시·교육주기 초기화·Firebase 증례 삭제·학습기록 쓰기는 진행하지 않았다. 소스 코드·정본 실행 파일·운영 사이트는 기존 구현을 유지한다. 연도 전환 전에 새 04월을 게시할 때는 03월 1일 이후로 하고, 이전 F1 복습을 유지하려면 갱신하려는 범위만 선택한다. 실제 날짜가 된 운영 계정 화면 확인은 아직 시행하지 않았다.

- 변경 문서: `AGENTS.md`, `README.md`, `docs/TRAINING_CYCLE_RESET_20261217.md`, `PROJECT_STATUS.md`, `DECISIONS.md`.

[교육주기 운영 원칙 상세](docs/TRAINING_CYCLE_RESET_20261217.md)

---

## 2026-12-28 · 교육주기 PC 도우미의 자동 실행 창 제거

- 로그인 직후 열린 Windows Terminal PowerShell 창을 종료했다. 과거 프로세스 생성 로그가 없어 창의 직접 생성 주체는 확정할 수 없었다. 동일 시각 시작한 교육주기 도우미 예약 작업의 콘솔 실행 경로를 제거했다.
- 변경: scripts/TrainingCycleHelperLauncher.cs, scripts/Install-TrainingCycleHelper.ps1, scripts/Start-TrainingCycleHelper.ps1, AGENTS.md, DECISIONS.md, README.md, docs/TRAINING_CYCLE_RESET_20261217.md.
- 시험: GUI launcher를 컴파일하고 정상 코드 0 및 오류 코드 7의 실제 종료 코드·표준 출력/오류 로그·ConsoleHandle=0을 확인했다. 두 PowerShell 스크립트 구문 검사도 통과했다. 실제 PC 예약 작업을 교체한 뒤 127.0.0.1:3192 health 프로토콜 3, busy=false, 실행 상태 Running, 트리거 2개, launcher/pwsh/node 창 핸들 0, Windows Terminal 프로세스 0을 확인했다. 설치 재호출 때 동일 Node PID가 유지되었다.
- 현재 PC Windows Terminal의 PowerShell 관련 프로필 4개에 closeOnExit=always를 적용했다. 다른 설정 값은 동일함을 확인했다. 장시간 대기 도우미는 계속 정상 동작한다. 실제 재부팅 및 다른 PC에서 작업 재설치 확인은 아직 하지 않았다. 운영 증례·학습기록·Firebase·초기화/백업 데이터는 변경하지 않았다.

---

## 2026-12-27 · 월별분포표 → 로컬 코드 → Firebase → AIO-GI 운영 화면 최종 확인

이번 작업은 04월 F1·06월 F2·07월 F1·10월 F2의 현재 배정을 기준으로 한 수동 게시와 운영 검증이다. 최종 기준은 22개 월·연차의 배정 233건, Firebase PNG·DOCX 코드 699개, 정식명 매칭 233건이다.

| 월·연차 | 이전 → 현재 | 최종 코드 파일 | 변경·확인 |
|---|---:|---:|---|
| 04월 F1 | 13 → 14 | 42 | `eso_varix_02_L0.png` 추가, 위 증례 번호 순차 조정, 신규 증례 `04월_eso_05` 질문·답변 확인 |
| 06월 F2 | 10 → 11 | 33 | `eso_acanthosis_03_L2.png`를 `06월_eso_04`로 표시, 수정 질문·답변 및 화살표 확인 |
| 07월 F1 | 13 → 13 | 39 | `eso_polyp-papilloma_02_L0.png`의 `07월_eso_03` 질문 마커 반영, 답변 문구 보존, 붉은 타원 표시·감추기·재표시 확인 |
| 10월 F2 | 10 → 9 | 27 | 기존 `eso_acanthosis_02_L3.png` 증례가 06월로 이동, `eso_malignancy-melanoma_01_L3.png`의 새 코드 `10월_eso_03` 질문·답변 확인 |

- 06월 F2와 10월 F2의 acanthosis는 동일 PNG 바이트이며 이름·수준과 질문·답변을 변경하여 06월에 배정한 증례이다. 네 구간 47건의 로컬 `png`, `docx`, `png_code`, `docx_code`, `case-mapping.json`을 기존 코드화·저장 절차로 맞추고 변경·신규 85개 파일 저장, 기존 항목 79개 백업·교체, 동일 파일 197개 재사용을 확인했다. 22개 전체 로컬 매칭표와 코드 파일, 확정 서명이 일치했다.
- Firebase의 해당 월·연차 images·instructions만 차등 게시하여 104개를 업로드하고 기존 101개를 검증 백업 후 교체·삭제했으며 37개를 재사용했다. 전체 699개 파일의 이름·크기·서버 MD5·SHA-256 메타데이터, 233개 정식명 매칭이 일치했다. 게시 범위 밖 18개 월·연차 558개 증례 파일 및 전체 폴더 표식 78개는 전후 지문이 동일했다. 네 구간의 로컬 코드 복구 백업과 Firebase `증례백업` 기록을 보존했다.
- 실제 관리자 계정의 AIO-GI F2 과정 이전 월·F1 복습에서 네 구간 14/14·11/11·13/13·9/9 정식명 썸네일을 확인하고 표의 대표 네 증례에서 사진과 질문·답변을 열었다. 07월 식도 유두종은 질문 화면의 붉은 타원이 처음부터 나타났고 마커 감추기·보이기가 정상 작동했다. 모든 답변 열람은 수료 실적 제외 복습 경로로 진행했다.
- 게시 및 실제 복습 검증 각각의 전후 Storage EGD 학습 로그 1,670개, 일반 학습 로그 1,074개, 조회한 시뮬레이터 결과, Firestore 영상 시청 기록 5,937개·EMT 기록 355개·사용자 55개·월별 수료 목표 18개(마감 16개) 및 교육주기의 지문이 일치했다. 기존 수료 기록과 교육주기 유지, 별도 웹 배포 또는 교육주기 초기화 없음.
- 이번 최종 문서 정리에서 완료된 검증 세션의 중간 사본·임시 도구·스냅샷 30개(5.28MB)를 삭제했다. 고유 검증 보고서, 원본·선택 자료, 관리자료·코드·학습성과 백업, 로컬·Firebase 복구 백업 및 개발 복구 사본 4,267개를 전후 SHA-256으로 검증하여 모두 보존했다. 기존 원본 크롭 유사 후보 경고 2건은 사용자 결정대로 보존한다. 이 정리에는 추가 코드화·전송·운영 데이터 쓰기가 없다.

검증 기록은 연계 내시경이미지관리 프로젝트의 `개발자용자료/reports/publication-final-review-20261227/verification-summary.json`과 세 단계별 보고서에 보관한다.

---

## 운영 보안·오류 잔여 항목 재평가 (2026-12-26, 읽기 전용 의견)

- 최종 SSR 리비전 ssramcgibulletin-00183-qat의 실제 Functions 소스 ZIP 중앙 디렉터리에서 .env, .env.local, .env.production 포함을 확인했다. .env.local은 로컬 생성본과 크기 및 ZIP CRC가 일치했고, 로컬의 기존 Firebase Admin 개인키에서 도출한 공개키가 IAM에 등록된 4개 사용자 관리 키 중 활성 1개와 일치했다. 해당 계정에는 Firebase Auth·Realtime Database·Storage 관리자 및 Service Account Token Creator 등 광범위한 프로젝트 역할이 있다. 키 값·ID·원격 파일 본문을 출력하거나 키로 로그인하지 않았다. 외부 유출 여부는 확인 범위가 아니다. 신규 전용 런타임 권한의 효과를 보존하기 위해 이 문제를 최우선으로 개선한다.
- 현행 Cloud Run 웹의 OPENAI_API_KEY는 일반 런타임 환경 변수이고, 관리된 두 기존 비밀은 Secret Manager 참조다. 로컬/생성본 환경파일에 메일 인증 설정도 포함된다. 첫 작업은 로컬 ADC 전환, 앱·메일 비밀의 Secret Manager 이전, 배포 단계의 비밀 포함 자동 차단, 다른 PC와 기존 기능 확인 후 해당 키 폐기 및 과거 빌드 소스 점검이다. 피교육자 비밀번호 주기 재설정을 도입하는 방안은 아니다.
- 현재 잠금 파일 npm 감사 재실행: 전체 16건(중간 15, 낮음 1), 운영 전용 13건(중간 12, 낮음 1), 양쪽 모두 높음·치명 0. Python Dockerfile은 gunicorn 21.2.0 고정 사용으로 공식 CVE-2024-1135 및 CVE-2024-6827 영향 버전이다. 비공개 OIDC 접근과 실제 악용 가능성은 구분하며 Python/컨테이너 보안 감사 및 비평가 라이브러리부터 갱신하고 영상 수치 비교 후 별도 배포할 것을 제안한다.
- Cloud Monitoring 활성 정책 9개·등록/연결 알림 채널 0개를 운영에서 다시 확인했다. 알림 채널을 관리자에 연결하고 무발송 검증 및 별도 승인된 시험 경보를 진행하는 것이 운영 안정성 후속 과제다.
- 관리자 UI에서 제거된 기존 auth-deletion/auth-restore API와 RTDB 복구 권한이 남아 있고, 삭제 API는 RTDB 삭제기록 저장 실패 후에도 성공을 반환한다. 호출처 조사 후 기존 이력 보존 상태에서 구형 API를 정리하고 RTDB 권한을 회수할 것을 제안한다.
- 추가 보완: 관리자 조회를 유지하는 사용자 비밀번호 암호화·접근 감사, 기존 공유 계정의 과거 업로드 ACL만 선택적으로 확인·회수, CPX 전체 예산·사용량 보호, 일반 피교육자의 결과 및 수료 흐름 운영 검증, 약 5,841줄 교육과정 페이지 점진 분리. 이번 점검에서 보안 권한, 키, 운영 기록, 소스 또는 배포를 변경하지 않았다. 상태 문서만 갱신했다.

---

## 2026-12-26 · 서비스 계정 운영 분리 및 Editor 회수

- 2개 전용 런타임 계정에 사양대로 IAM을 적용했다. 웹은 3개 프로젝트 사용자 정의 데이터 역할, 대상 학습 버킷의 객체 전용 역할, 전용 서명·Cloud Tasks·Python 호출·기존 비밀 역할을 사용한다. Python의 프로젝트 및 학습 버킷 IAM 역할은 0개이며 검증된 EMT 제출 객체의 읽기 ACL만 허용한다.
- 웹은 transition 리비전 ssramcgibulletin-00181-cus를 먼저 배포하고 Python은 emt-video-analysis-00022-jsr로 계정만 변경했다. Python 기존 이미지 SHA-256 9cf21294a67b011c5cc0ec2c29b27603c0021392c84b9e1acf36722843c0925e 그대로, 100% 트래픽, 2개 계정 분리. 웹 최종 separated 리비전 ssramcgibulletin-00183-qat 배포 결과 성공.
- 기존과 신규 Python 실제 시험 쌍: EMT roll P95 25.504071017517763°/초 PASS, EMT-L turn50 2.085308056872038회/100px PASS, 두 결과 및 프로필 정확히 일치했다. Python 비인증 /health는 403, 인증 /health 200. 신규 계정 ACL 없는 시험 객체 접근에서 내부 GCS 403 확인. 시험용 두 객체만 generation 지정으로 삭제하고 원본·교육 이수·평가서·메일 기록을 변경하지 않았다.
- 운영 웹 관리자 명단 55건, 과거 미종료 분석 11건, 감시 상태 정상, AMC F1 기본과정 실제 리포트 작성 약 7.8초, 제출 동영상 플레이어 readyState=4 및 오류 없음, 사용자 인증 없는 관리자·업로드 API 401을 확인했다.
- 기존 Compute 공유 계정의 프로젝트 roles/editor를 19:58 KST 회수하고 실제 정책으로 부재를 확인했다. 해당 계정의 활성 서비스 사용처는 Cloud Build이므로 학습 버킷에 대한 IAM 역할 없이 프로젝트 로그 쓰기, 실제 빌드 소스 3개 버킷 읽기, gcf-artifacts·emt-video-analysis 두 저장소 쓰기만 별도 유지한다. Cloud Run 관리 권한 추가는 자동 승인 검토에서 차단되어 적용하지 않았고, 대신 Python 빌드와 배포 주체를 분리했다. 빌드 후 실제 운영자가 배포하는 `python-server/deploy.ps1 -CloudBuild`를 사용한다. 기존 Compute의 임시 Python actAs 권한은 삭제했다.
- Editor 회수 이후 Python 빌드 전용 2a836eda-cd45-4169-a7a7-3dd45e3bfe25 SUCCESS 및 16/16 회귀 테스트, 이미지 업로드 성공. 실제 분석 서비스의 이미지와 리비전은 검증에 사용한 기존 이미지를 유지했다. Editor 회수 이후 SSR Cloud Build 35a2f23f-306a-45ac-ad39-4980c09b28a2 SUCCESS. 최종 로그인 200, 관리자·업로드 비인증 API 401, Python 인증 200/비인증 403; 20:08 정상 예약업무 상태 갱신과 최종 SSR ERROR 0 확인.
- 구형 공유 계정의 과거 업로드 객체 ACL은 기존 원본 보존 범위에 해당하여 일괄 수정하지 않았다. 기존 Compute의 두 비밀 접근 및 Python Run 호출 직접 권한도 회수하고 새 웹 계정의 권한 유지 확인.
- 변경 및 관련 기록: `config/runtime-identities.json` separated, `firebase.json`, `python-server/cloudbuild.yaml`, `python-server/deploy.ps1`, `scripts/setup-runtime-identities.ps1`, 시험 및 운영 기록 문서. 대상 로컬 30/30, 전체 441/441 통과. 실제 분석 기준 및 수료 기록 유지. Firebase CLI는 Windows의 선택적 esbuild 설치 경고가 있었으나 배포 성공 및 운영 사이트 정상 작동을 확인했다. 다음 작업은 정상 감시를 계속 확인하고 기존 과거 객체 ACL의 별도 정리 여부를 결정하는 것이다.

---


## 2026-12-26 · 웹·Python 런타임 전용 계정 최소 권한 (로컬 준비 완료)

- 운영 설정의 읽기 전용 조회에서 SSR과 Python 분석이 동일 Compute 기본 계정(Editor)을 사용하는 것을 확인했다. 운영 버킷은 객체별 ACL 방식이다. 전용 `aio-gi-web-runtime`, `aio-gi-analysis-runtime`용 권한 목록을 `config/runtime-identities.json`에 작성했다. 분석 계정은 검증된 EMT 제출 객체의 정확한 generation에만 READER를 받고 프로젝트/버킷 역할을 받지 않는다. 웹 계정의 Firestore·Auth·기존 RTDB 역할은 필요한 작업 권한으로 한정하고, Storage 객체·Cloud Tasks 작업 생성·서명·Run 호출·비밀 접근은 개별 리소스에 한정한다. 관리자 보고·교육주기 백업 등 웹의 기존 기능을 반영했다.
- `scripts/setup-runtime-identities.ps1`는 기본 오프라인 dry-run, 나중에 별도 승인된 `-Apply`에서 실제 배포 주체와 리소스를 확인한 후 신규 계정·권한만 준비한다. `scripts/select-runtime-profile.mjs`는 legacy → transition → separated 순서로 Hosting 실행 계정·Python Cloud Build 실행 계정·업로드 ACL 설정을 함께 로컬 변경한다. 현재 프로필은 legacy. 대기 분석 재개 시 검증된 업로드만 새 Python 읽기 권한을 얻으며 체크포인트 이후 분석을 반복하지 않는다. 기존 공유 계정의 권한과 기존 ACL은 자동 회수하지 않는다.
- 변경 파일: `.gitignore`, `config/runtime-identities.json`, `lib/runtime-identities.ts`, `lib/private-upload.ts`, `lib/emt-job-worker.ts`, `python-server/cloudbuild.yaml`, `python-server/deploy.ps1`, `python-server/deploy.sh`, `scripts/setup-emt-task-queue.ps1`, `scripts/setup-runtime-identities.ps1`, `scripts/select-runtime-profile.mjs`, 테스트 3개 및 문서. Python 분석 소스·EMT/EMT-L 평가식·수료 기준 변경 없음.
- 로컬 검증: 웹 전체 441/441, 대상 30/30 통과. TypeScript, ESLint, Next.js 15.5.29 production build 성공. 초기 기본 Python 3.13에 의존성이 없어 별도의 동일 Python 3.11/고정 requirements 환경에서 다시 시험해 분석 회귀 16/16 통과. 독립 임시 폴더의 transition → separated → legacy 로컬 전환/복구 성공 및 legacy에서 separated 직접 전환 거부 확인. Firebase SDK 함수 매니페스트 실행 계정 필드와 기존 Hosting 비밀·Python 설정 유지 검증. 실제 IAM 적용, 운영 서버 권한 테스트, 배포, 운영 기록 변경 및 메일 발송은 없음.
- 다음: 별도 승인 후 [실행 계정 전환 안내](docs/RUNTIME_IDENTITIES.md)에 따라 계정·권한 생성, 웹 전환, Python 전환, 최종 ACL 전환을 순서대로 확인한다. 실제 IAM 권한 평가(상위 권한 상속 포함)와 기존 공유 Editor 사용 의존성 조사를 마친 뒤 회수를 별도로 진행한다.

---

## 2026-12-26 · Cloud Monitoring 활성화 및 자동 감시 운영 검증

- 사용자 배포 후 운영 SSR `ssramcgibulletin-00179-bep` 확인. 승인된 `node scripts/setup-operations-monitoring.mjs --apply`로 Cloud Logging 메트릭 9개 및 Cloud Monitoring 경보 정책 9개를 등록했고 실제 API 재조회로 모두 활성화(enabled=true), 알림 채널 0개를 확인했다. 기존 정책은 0개였으며 채널 생성·메일 발송·기존 운영 데이터 변경·재배포 없음.
- 운영 관리자 로그인 후 `운영장애 관리` 화면에서 자동 감시 5개 카드 확인. 2026-12-26 19:16 KST 기준 분석 대기열, 수행 결과 메일 처리, 메일 장애 점검 정상 및 각 대기·지연·오류·미해결 0건. 비공개 분석 서버는 19:08 점검 성공으로 정상 표시. 자동 정리는 배포 후 첫 예정 실행 대기(매시 정각 실행)로 정상 표시. 실제 정리나 분석·메일 처리를 강제 실행하지 않았다.
- Cloud Logging에서 19:08 이후 운영 리비전의 구조화 감시 success 로그를 읽기 전용으로 확인했다. 정책 활성화 후 EMT 대기열, 수행 메일, 교육관리 메일 점검의 Monitoring 시계열은 각각 1개·3개 점 확인(최종 19:17:57 KST). 분석 서버·자동 정리 결측 정책은 활성화 이후의 첫 자연 실행 신호를 기다리는 상태이며 현재 실제 시계열은 각각 0개. 예정된 실행을 강제하지 않았고, 결측 조건은 첫 신호 이후 감시를 시작한다.
- 과거 미종료 분석 실제 11건(pending 6, processing 5) 표시, 전체 선택 11/11, 별도 원본 보존 안내 확인, 검토 완료 확인창의 취소 및 전체 선택 해제 후 새로고침 정상. 원본 11건의 문서 ID·수정 시점·상태로 계산한 SHA-256 지문과 별도 검토 이력 0건이 전후 동일함을 Firestore 읽기 전용 집계로 검증했다. 실제 검토 완료·재처리·수료 변경 요청 없음.
- 운영 후속 확인: 분석 서버의 다음 15분 점검과 매시 자동 정리의 첫 신호가 자연 실행으로 들어오면 나머지 두 Monitoring 시계열도 관측된다. 관리자에게 이메일 또는 외부 알림을 전달하는 채널의 연결은 별도 승인 범위로 남긴다. 변경 파일은 개발 상태 문서와 운영 감시 안내이며 기존 학습·분석·메일 자료를 변경하지 않았다.

---

## 2026-12-26 · Firebase Hosting 배포의 로컬 SSR 함수 탐색 오류 대응

- 사용자의 배포는 Functions 코드베이스 소스 분석에서 `TypeError: fetch failed`로 중단되었다. `firebase-debug.log`에 `detectFromPort`의 `127.0.0.1` HTTP 탐색과 뒤늦은 `Serving at port 8829`가 기록되었다. 정확한 네트워크 오류 원인 코드는 로그에 없어 서버 초기화 시간 초과로 단정하지 않는다. 생성된 SDK는 `firebase-functions` 7.2.5이며 표시된 버전 경고는 이 탐색 오류와 구분한다.
- 잠금 파일의 Firebase CLI 16.0.1 및 생성된 SDK 7.2.5를 그대로 사용하여 실제 `.firebase/amcgi-bulletin/functions` 코드베이스의 CLI `Delegate.discoverBuild` 파일 기반 탐색을 로컬에서 실행했다. **1.872초**에 성공, `ssramcgibulletin` endpoint 1개, Gen2, 서울 리전, 메모리 2048MiB, 실행 제한 540초, 기존 Secret Manager 연결 2개 일치. 인증 키 없이 함수 정의만 검사했고 실제 Firebase 배포·운영 API 호출·메일 발송·데이터 쓰기 없음.
- `package.json`의 `deploy` 및 `deploy:all` 명령에 `cross-env FUNCTIONS_DISCOVERY_TIMEOUT=120 FIREBASE_FUNCTIONS_DISCOVERY_OUTPUT_PATH=true`를 추가하고 `README.md`에 `npm run deploy` 및 직접 CLI의 대응 명령을 기록했다. SDK·CLI·잠금 파일·런타임 설정 및 수료 기준을 변경하지 않았다. 사용자가 새 명령으로 Hosting 배포를 재시도하는 것이 남은 단계다.

---

## 2026-12-26 · 운영장애 자동 감시 및 과거 미종료 분석 검토 (로컬)

- 관리자 운영장애 관리 상단에 분석 대기열, 수행 결과 메일 처리, 메일 장애 점검, 비공개 분석 서버 연결 및 자동 정리 상태 5개를 추가했다. 최근 실행·성공·실패 시각, 정상·실패·지연·교육주기 중단·첫 실행 대기와 대기/지연/확인 대상 집계를 표시한다. 1분 자동 갱신은 `?healthOnly=1`로 감시 문서와 교육주기 상태만 읽고 장애 목록 전체는 수동 조회한다. 관리자 인증은 기존 정책을 따른다.
- 기존 인증된 2분 EMT Scheduler와 매시 자동 정리 Scheduler에서 구조화된 비식별 Cloud Logging과 `admin_jobs/operations_health/components` 상태를 기록한다. 기존 분석·메일·정리 업무의 반환 상태와 시도 한도는 유지한다. 메일 점검은 발송 원장 읽기 전용으로 15분 지난 미종료 발송 및 결과 메일 확인 대상을 집계한다. 비공개 분석 서버의 기존 OIDC `/health`를 15분당 한 번만 호출하며 분석·업로드를 하지 않는다. 감시 저장 오류는 원래 업무 성공을 변경하지 않는다.
- `과거 미종료 분석` 탭에서 현행 큐와 분리해 오래된 pending/processing 기록을 표시하고 체크박스로 개별·전체 검토 완료를 기록한다. 관리자와 주기·원본 상태 지문을 재검증하여 `admin_jobs/operations_legacy_analysis/reviews`에 별도 검토 이력을 저장한다. 원본 분석 상태·기록·수료 로그·평가 기준을 변경하거나 재분석하지 않는다. 운영에서 읽기 전용으로 확인한 11건은 이전 형식의 미종료 자료이며 이번 로컬 작업에서는 실제 자료를 변경하지 않았다.
- `scripts/setup-operations-monitoring.mjs`에서 Cloud Logging 카운터 9개 및 Cloud Monitoring 정책 9개를 정의했다. 5개 신호 결측(12분·12분·12분·45분·150분), 실행 오류, 분석 지연, 메일 확인, Scheduler 직접 반복 오류를 감지한다. 기본 dry-run은 인증·외부 접근·설정 변경이 없다. 배포 후 승인된 별도 `--apply`로 메트릭·경보 정책을 중복 없이 등록하며 기존 확인된 `--channel`을 명시한 경우에만 알림 채널을 연결한다. 이번 작업에서는 actual apply, 운영 설정 변경, 실제 메일 발송, 배포를 하지 않았다. 절차는 [운영 감시 안내](docs/OPERATIONS_MONITORING.md)에 기록했다.
- 변경 파일: `lib/operations-health.ts`, `lib/operations-mail-health.ts`, `lib/operations-incidents.ts`, `lib/emt-job-worker.ts`, `lib/emt-analysis.ts`, `lib/simulator-result-mail.ts`, `lib/simulator-result-delivery.ts`, `lib/automatic-education-delivery.ts`, `app/api/internal/emt-worker/route.ts`, `app/api/cleanup-emt-visualization/route.ts`, `app/api/admin/operations-incidents/route.ts`, `components/admin/OperationsIncidentsPanel.tsx`, `scripts/setup-operations-monitoring.mjs`, 관련 회귀 테스트 및 문서. 평가식, 수료 기준, 운영 Firestore·Storage 기록과 권한 및 예약 실행 설정 유지.
- 로컬 검증: 전체 자동 테스트 **437/437**, TypeScript·ESLint 통과, Next.js 15.5.29 운영 빌드 정적 페이지 **86/86** 통과(빌드 ID `u5jcSrofUrow5kgTXGOP0`). 실제 로컬 빌드 `/admin` 200, 감시·장애 조회/조치 미인증 401, 내부 EMT 작업 미인증 403 및 정리 작업 미인증 401 확인. 합성 Chrome에서 5개 감시 카드, 1분 감시 전용 갱신, 개별·전체 선택, 취소 시 POST 없음, 과거 미종료 합성 11건 검토 완료 및 원본 불변, 기존 메일 재시도 확인을 검증했다. 최종 빌드 CSS로 브라우저 재시험도 통과했다. 오프라인 Cloud Monitoring plan 9/9 및 연결 채널 0, 합성 API 등록·재실행 중복 0 및 명시 채널 변경만 허용을 검증했다. 운영 연결·정책 활성화·실제 11건의 검토는 배포 후 별도 검증 대상이다.

---

## 2026-12-26 · 운영장애 관리 배포 후 잔여 위험 재평가 (의견·읽기 전용)

- 운영 `emt-job-reconcile`(2분) 및 `cleanup-emt-visualization`(매시) Scheduler는 ENABLED, EMT Cloud Tasks는 RUNNING(동시 dispatch 2, Cloud Tasks retry 12)으로 확인했다. Monitoring AlertPolicy 조회 결과 **0개**다. 관리자 운영장애 화면은 현재 주기의 작업·메일 원장만 조회하므로 예약 실행 자체가 멈췄을 때의 독립 경보와 마지막 성공 시각·대기열 건수 확인이 다음 개선 대상이다. [Cloud Monitoring 경보 안내](https://docs.cloud.google.com/monitoring/alerts)
- Firestore 읽기 전용 집계에서 `emtJobs`의 미종료 레코드 11건(pending 6, processing 5), queueVersion 없는 기존 형식 11건, 최종 활동 범위 2025-11-29~2026-01-17, 현행 cloud queue 0건 확인. 운영장애 화면의 0건과 모순되지 않는다. 기존 레코드는 보존하고 관리자에게 과거 미종료 기록으로 표시·검토하는 방안을 우선한다. 재분석·수료 로그 생성·삭제 없이 관리한다.
- 운영 SSR `ssramcgibulletin-00177-vuv`와 Python `emt-video-analysis-00021-trf`가 같은 Compute 기본 서비스 계정을 사용하며 프로젝트 `roles/editor`가 확인됐다. 필요한 Firestore·Storage·Auth·Cloud Tasks·Cloud Run 호출·Secret 접근을 기능별로 분리한 전용 서비스 계정과 최소권한으로 단계 전환할 것을 제안한다. 기존 계정 권한 즉시 회수는 하지 않는다. [IAM 최소 권한](https://docs.cloud.google.com/iam/docs/using-iam-securely)
- 전체 npm 감사 16건(보통 15·낮음 1), 운영 전용 13건(보통 12·낮음 1), 양쪽 모두 높음·치명 0. Firestore 복합 인덱스 3개 READY. Python 운영 이미지의 `gcr.io` 경로와 Artifact Registry `gcr.io` 저장소 존재를 확인했으며 명시적 서울 리전 저장소 경로 전환은 다음 분석 서버 배포에 검증한다. [Artifact Registry gcr.io 호환](https://docs.cloud.google.com/artifact-registry/docs/transition/gcr-repositories)
- 사용자 표 미러링으로 대체된 기존 `/api/admin/auth-deletion`·`auth-restore` 관리자 API는 앱 UI에 호출 경로가 없으나 서버에 남아 있다. 삭제 후 RTDB 복구 기록 저장 실패도 성공 응답할 수 있으므로 기존 호환 호출 확인 후 비사용 변경 API를 정리하고 기존 이력 보존을 권장한다. RTDB 운영 규칙의 실제 상태는 이번 읽기 전용 조회에서 확인하지 못했다.
- CPX는 계정별 제한·비용 원장 및 실제 마이크 일부 검증을 마쳤다. 기본 계정별 월 60 USD 제한과 별개로 전체 서비스 비용 추이·합산 예산 정책, 배포 후 실제 발화에서 재생까지의 지연·인식 결과를 확인할 것을 권장한다. 입력·피드백·수료 기준은 유지한다.
- 후속 기능 검증은 일반 사용자 정상 합격 및 MT/SHT/LHT 결과 메일과 EGD 월별·시청 수료 집계 및 리포트 소요 시간, 다음 교육주기 전 격리 복원 훈련을 대상으로 한다. 교육 과정 통합 페이지는 5,841줄로 기능별 점진 분리를 중기 유지보수 과제로 둔다.
- 이번 작업의 우선 권장안은 운영장애 관리에 Scheduler 성공/실패·대기열·장애 수 및 과거 미종료 내역을 보강하고 Cloud Monitoring 경보 조건을 시험하는 것이다. 이후 서비스 계정 최소권한 전환 및 미사용 Auth API 정리를 단계적으로 검증한다. 소스, 잠금 파일, 운영 데이터, 권한, 배포 및 실제 메일 발송은 변경하지 않았다. 변경 파일은 이 상태 문서뿐이다.

---

## 2026-12-26 · 관리자 운영장애 관리 (로컬)

- 관리자 메뉴에 `운영장애 관리`를 추가했다. 현재 교육주기의 분석 지연 및 분석 실패, EMT·EMT-L·MT·SHT·LHT 수행 결과 메일, 교육관리 메일의 발송 실패와 접수 불확실 건을 분리하여 표시하고, 처리 가능한 항목을 개별 또는 전체 선택할 수 있다. 확인창에서 처리 근거를 입력하고 최근 조치와 현재 상태를 조회한다.
- 분석은 5분 이상 갱신되지 않은 작업을 표시한다. 실행 lease, 기존 45분 제한 및 3회 분석 시도 한도를 지킨다. 관리자 재처리 요청은 최대 3회의 별도 Cloud Tasks dispatch revision을 만들며, 기존 작업과 평가 결과를 재사용한다. 종료된 분석을 재실행하지 않고 재제출 안내 완료를 기록한다.
- 수행 결과 메일은 수신자별 실패/접수 불확실 상태와 식별번호를 표시한다. 미수신 확인 후 재시도, 수신 확인, 발송 제외를 기록하며, 재시도는 기존 Scheduler에서 수신 권한을 다시 검증한다. 이미 접수된 다른 수신자 및 새 수신자에게 재발송하지 않는다. 관리자 시험 결과 본인 전송 기준을 유지한다.
- 교육관리 메일은 SMTP의 명확한 실패와 접수 불확실을 구분하고 발송 단위 식별번호·수신자·제목을 원장에 저장한다. 15분 이상 지속된 발송 중 claim을 확인 대상으로 표시한다. 재시도는 해당 원장의 키 전부를 `retry_ready`로 변경하여 최신 미리보기와 별도 관리자 발송 승인을 거친다. 이전 승인 digest 및 처리 전 버전은 재사용할 수 없다. 수신자 정보가 없는 기존 원장은 재발송 근거를 확인할 수 없어 발송 제외만 가능하다.
- 변경 파일: `app/(admin)/admin/page.tsx`, `components/admin/OperationsIncidentsPanel.tsx`, `app/api/admin/operations-incidents/route.ts`, `app/api/admin/simulator-result-mail/route.ts`, `lib/operations-incidents.ts`, `lib/emt-cloud-tasks.ts`, `lib/emt-job-worker.ts`, `lib/simulator-result-mail.ts`, `lib/automatic-education-delivery.ts`, `lib/automatic-education.ts`, 관련 회귀 테스트 4개. 조치 요청은 관리자 인증, 해당 주기와 정확한 상태 지문을 Firestore 트랜잭션에서 검증하고 교육주기 초기화와 충돌하지 않도록 cycle write lease를 사용한다. 실제 메일 발송 및 배포, 운영 기록·수료 기준 변경 없음.
- 검증: 전체 자동 테스트 **429/429**, TypeScript·ESLint 통과, Next.js 15.5.29 빌드 **86/86** 및 API 라우트 생성 성공(빌드 ID `0ph6gqGv8rBfAXf22m4Fm`). 운영 빌드를 로컬 실행하여 `/admin` HTTP 200, 비인증 장애 API GET 및 POST HTTP 401 확인. 격리 Chrome과 합성 데이터로 메뉴 표시, 실행 중 분석 선택 제한, 개별·전체 선택, 취소 시 처리 요청 0건, 분석 재처리 요청 1건, 기존 원장의 재시도 제한 및 교육관리 재승인 안내를 확인했다. 실제 Firebase·SMTP·Scheduler는 호출하지 않았다.
- 운영 검증 (2026-12-26, 사용자 배포 후): 관리자 로그인 상태에서 배포된 운영장애 관리 화면과 로컬 빌드의 관리자 페이지 청크 (`page-6d273dc20c0678a6.js`) 일치 확인. 분석 장애·수행 결과 메일·교육관리 메일 모두 0건으로 조회됐으며 탭 전환, 새로고침, 전체 선택 비활성화 및 최근 처리 이력 펼치기 정상. 기존 장애가 없어 실제 운영 데이터 선택·재처리 확인창 시험은 불가했고, 동일 소스의 격리 Chrome 합성 데이터로 개별/전체 선택, 재처리 확인·취소(취소 시 POST 0건), 교육관리 재승인 및 기존 원장 재시도 제한을 재시험해 통과했다. 실제 메일 발송, 운영 장애 조치 POST, 운영 데이터 변경 없음.
- 남은 검증: 운영 장애가 발생했을 때 실제 대상의 선택·확인·취소 및 관리자 승인 후 Scheduler 재처리 연결을 별도 승인 범위에서 확인한다.

---

## 2026-12-26 · CPX 토혈·연하곤란 실제 마이크·OpenAI 비용 검증 및 응답 지연 개선 (로컬)

- 사용자가 로컬 시험 창에서 실제 물리 마이크(디지털 마이크 배열)로 토혈 3문항·연하곤란 3문항을 직접 읽었다. 한국어 GPT-Transcribe, GPT-6.2 Sol 및 Realtime mini 실 API 호출·검증 음성 재생 성공 6/6. 숫자/기간 `사흘`, `3개월`, 의학용어 `헬리코박터 제균 치료`, `흑변`, `아스피린`, `고형식`, 발언의 부정 표현이 의미상 모두 정확했다(`사래`→`사레`, 한글 숫자→아라비아 숫자는 의미 동일). 응답도 실제 증례의 사실에 맞았다. 스피커 합성음의 물리 마이크 경유 시험은 일부 공문자·오인식이 있어 실제 사람 발화 결과와 구분했다.

| 사용자 직접 발화 | STT 평균 | 환자 답변 생성 평균 | 음성 API 평균 | 발화 종료→음성 시작 평균·범위 |
| --- | ---: | ---: | ---: | ---: |
| 토혈 3문항 | 0.99초 | 4.02초 | 5.07초 | 11.71초 (10.51–13.55) |
| 연하곤란 3문항 | 1.12초 | 4.14초 | 3.19초 | 9.90초 (7.65–11.87) |

- 실제 공급자 사용량의 GPT-Transcribe 초, Sol 입력·캐시 쓰기·캐시 읽기·출력 토큰, Realtime 음성·텍스트 토큰을 공식 요율로 독립 계산하여 실제 Firestore 에뮬레이터 원장과 일치 확인했다. 사용자 직접 문진 24 AI 호출 시도(전사·답변·준비·음성 각 6), HTTP 요청 26(반복 음성 2 포함), 비용 **0.029795 USD**. 토혈·연하곤란의 검증된 음성 각각 재요청 시 캐시 hit(167ms, 149ms), 추가 API 호출 0, 추가 비용 0. 수정 후 답변·음성 재시험의 12건 호출과 0.008710 USD도 독립 합계와 일치. 본 시험의 공급자 비용 추정: 초기 합성음 진단 0.018791 + 실제 직접 문진 0.029795 + 수정 후 비교 0.008710 = 0.057296 USD. 만료 키 401 두 건은 성공 공급자 사용량 없음, 로컬 원장에 보수적 예약만 보존됨.
- 최초 시험 서버가 Windows에 남은 만료된 환경변수 키를 사용해 401을 받았다. 프로젝트가 실제 Next.js 실행 때 사용하는 `.env`의 유효한 키를 BOM 지원 Next 환경 로더로 확인하여 세 모델 접속 성공. 프로젝트 키·Windows 환경변수는 수정하지 않았다.
- 실제 사용 중 동일 계정의 Chat·음성 사전 연결, TTS 준비 lease 해제·비용 예약이 같은 Firestore 문서에서 경쟁하여 응답 지연을 유발했다. `lib/cpx-usage.ts`에 계정별 프로세스 내부 트랜잭션 큐를 추가했다. AI 호출 자체는 병렬로 진행하며 Firestore 원자적 거래·사용자 한도는 유지한다. `tests/cpx-usage.test.mjs`에 같은 계정 로컬 거래 직렬화와 다른 계정 병렬 회귀 테스트 추가.

| 같은 사람이 인식된 문장·동일 문진 기록으로 답변+음성 API 재검증 | 이전 | 수정 후 |
| --- | ---: | ---: |
| 토혈 흑변 | 8.248초 | 3.104초 |
| 토혈 아스피린 | 10.894초 | 2.213초 |
| 연하곤란 3개월 | 5.083초 | 2.926초 |
| 연하곤란 사레 | 9.526초 | 2.446초 |
| 4개 평균 | 8.438초 | 2.672초(약 68% 단축) |

- 수정 후 비교는 실제 사람이 말해 이미 인식된 문장과 동일 문진 이력을 API에 다시 보낸 시험이며, 물리 마이크부터의 전체 지연은 다시 측정하지 않았다. 응답 및 음성 HTTP 200 4/4. Cloud Run 실제 배포 지연은 별도 확인 대상이다.
- 공식 임시 Java 25 및 Firestore 에뮬레이터 1.23.0으로 demo 격리 프로젝트 실행, 서로 독립된 Node 프로세스 두 개에서 동일 이메일 동시 Chat 차단·다른 종류 Voice 동시 허용·공통 비용 초과 차단·실사용 정산 220µUSD/2건 및 lease 0 확인. 비인증 사용량 원장 REST 403 확인. 최종 자동 테스트 **424/424**, ESLint·Next.js 15.5.29 빌드 정적 페이지 **85/85**, 빌드 ID `gt7-zXaoRUhIQ8eqQH7pO`. 기존 CPX 증례·수료 기준·운영 Firebase 데이터 변경 없음, 배포 없음. 사용자 음성은 시험 브라우저의 메모리에서만 이용했고 음성 파일을 보관하지 않았다.

---

## 2026-12-26 · CPX 사용자별 API 사용량·동시 요청·비용 제한 (로컬)

- `app/api/cpx/chat`, `transcribe`, `tts`의 모든 AI 호출 경로에 등록된 사용자 이메일 기반 서버 제한을 적용한다. `lib/cpx-usage.ts`가 정규화된 이메일의 SHA-256 문서 `_cpx_api_usage`를 Firestore 트랜잭션으로 관리한다. UID 미러링 갱신, 브라우저 재접속, SSR 인스턴스 변경에도 같은 제한을 적용한다. Server-only 기본 거부 규칙으로 클라이언트가 원장을 읽거나 수정할 수 없다. 원장은 요청·호출 수와 비용, 기간, 임시 lease만 저장한다. 면담 원문·음성·API 키·이메일 평문 없음.
- 기본값: 분당 HTTP 요청 60건, 분당 AI 호출 시도 45건, 일일 HTTP 요청 1,200건, 일일 AI 호출 시도 800건, 월간 AI 호출 시도 8,000건, 계정별 추정 AI 비용 일 10 USD·월 60 USD. 한국시간 자정·월 초 초기화. `.env.example`의 `CPX_USER_*` 서버 설정으로 변경 가능. Chat(피드백 포함)·STT·TTS·음성 준비 각 동시 1개(전체 최대 4개), 일반 lease 120초, 준비 lease 20초와 실제 연결 보관 12초. 준비와 환자 답변 계산의 병렬 진행 유지. 실패·취소·응답 종료 시 lease 정리, 비정상 종료는 만료 후 회복.
- `lib/cpx-provider-cost.ts`에서 실제 모델에 맞는 표준 요율로 외부 호출 직전 최댓값을 USD의 100만분의 1 단위로 예약한다. 반환한 사용량으로 정산하며 불명확한 실패·취소는 예약액을 유지한다. Chat 재시도와 음성 검증 재시도를 각각 제한하고, 생성하지 않는 기존 검증 음성 캐시 및 규칙 기반 답변의 AI 비용은 0. 준비 연결도 호출량에는 포함한다. 비용은 OpenAI API 사용량의 보수적 추정이며 실제 청구액·전체 서비스 비용과 구분한다. GPT-6.2 Sol, 구형 GPT-6 Luna, GPT-Transcribe, 기존 Realtime mini 및 STT 설정 유지. TTS 최대 출력 4096토큰, 요청 타임아웃 chat/STT 25초, 음성 30초.
- `lib/cpx-audio.ts`와 CPX 페이지: 기존 MediaRecorder 녹음 WebM/MP4 등은 유지하고 브라우저 내에서 mono 16-bit PCM WAV로 변환한다(지원 환경 24kHz). 한 차례 90초 자동 중지, 서버에서 실제 PCM 바이트·샘플레이트·헤더를 독립 검증하여 최대 92초(녹음종료 여유)만 전달한다. 임의 길이 메타데이터, 잘못된 형식, 초과 녹음은 AI로 전송하지 않는다. 구버전 페이지의 압축 파일 요청은 새로고침 메시지를 반환한다. Chrome/Edge 합성 MediaRecorder의 WebM·MP4 4개 경로 성공, 약 0.54–1.14초 샘플 변환 77–217ms. 실제 마이크·외부 OpenAI 요청은 사용하지 않았다.
- UI는 한도·429 및 원장 장애 503에 한국어 이유를 표시한다. 구형 대화도 실패 후 질문을 되돌려 다시 시도할 수 있고 증례 변경의 취소를 처리한다. 기존 DOCX, 체크리스트, 면담 종료·피드백 내용, CPX 시작 수료 로그 및 리포트·교육주기 초기화 기록은 수정하지 않았다. 한도는 수료 판정에 관여하지 않는다.
- `tests/cpx-usage.test.mjs`, `tests/cpx-chat-route.test.mjs`, `tests/cpx-interview.test.mjs`: 같은 계정 동시 요청, 다른 계정 분리, 실패 복원, 일·월·분 초기화, 비용 선예약·정산·재시도·캐시, 원장 장애 fail-closed, 오디오 위변조 및 한도 거부 시 외부 호출 0건을 합성 트랜잭션으로 확인한다. 최종 전체 자동 테스트 **423/423** 통과, CPX 전용 검사 및 기존 10개 증례 회귀 검사 통과, TypeScript·ESLint 통과. Next.js 15.5.29 프로덕션 빌드 정적 페이지 **85/85**, 빌드 ID `HbeH5V4PMUfqkWwD43jTy`. 실제 로컬 `/cpx` HTTP 200, 미인증 `/api/cpx/chat`, `/api/cpx/transcribe`, `/api/cpx/tts` 각 401. Firestore 트랜잭션은 합성 저장소에서 검증했으며 운영 Firestore 원장 쓰기·실제 AI 비용 발생·Firebase 배포 없음.

---

## 2026-12-26 · 개발 도구 포함 높은 등급 보안 경고 해소 (2차, 로컬)

- 전체 `npm audit` 기준 경고 61→16건, 높음 26→0, 치명 0→0, 보통 34→15, 낮음 1→1. 정본 운영 전용 `npm audit --omit=dev`는 14→13건(높음·치명 0, 보통 12, 낮음 1). 기존 직접 운영 의존성 버전과 Next.js 15.5.29, Firebase Auth/Firestore SDK, 수료 판단 및 원본 교육 기록 유지. 공유 전이 의존성 yaml은 2.8.1→2.9.1 보안 수정판으로 갱신했다.
- `package.json`·`package-lock.json`: Firebase CLI 15.1.0→16.0.1 고정, TypeScript ESLint parser/plugin 8.77.0, esbuild 0.28.2 개발 의존성, minimatch 3.1.4/5.1.8, brace-expansion 1.1.21/2.1.7/5.1.6, fast-uri 3.1.9, flatted 3.6.1, form-data 4.0.7 및 tmp 0.2.7을 적용했다. Firebase CLI의 최신 보안 릴리스가 MCP·Hono·tar·프록시·zod 등의 취약 경로 대부분을 갱신하거나 제거했다.
- Windows에서 glob 10에 minimatch 11만 강제했을 때 빈 파일 검색 결과가 발생하여 폐기했다. archiver-utils와 exegesis의 glob을 CLI 자체와 동일한 14.0.9로 고정하고 새 `tests/dependency-dev-tools-compat.test.mjs`에서 폴더 내 한글 파일 검색, 패턴 제외, ZIP 저장·내용 일치를 확인했다.
- 격리 설치 검증: `npm ls --all` 성공, 전체 412/412(새 ZIP 검사 별도 통과), 타입 검사·ESLint 통과. demo Hosting 에뮬레이터에서 `/admin/` 정규식 Cache-Control, 공통 헤더 및 rewrite HTTP 200을 확인했다. 기존 AIO-GI 빌드를 새 CLI Next.js 어댑터로 읽어 로컬 Hosting 정적 파일과 SSR `.next/server/app`, 번들된 `next.config.js`를 생성했다. 250mb 업로드 설정, 기존 redirect 및 ws 외부화 정상. esbuild 호환성 경고(^0.19.2 기대)는 있으나 실제 0.28.2 변환 결과 검증 완료. Node 22.17.1에서는 선택 RE2 최신판의 엔진 조건이 충족되지 않아 Superstatic 내장 JS 정규식 구현을 사용하며 기존 단순 헤더 패턴은 확인했다.
- 정본 교체 후 전체 자동 테스트 **413/413** 및 ESLint·타입 검사·`npm ls --all` 통과, Firebase CLI 16.0.1 실행 확인, PC 백업 도우미 프로토콜 3·busy=false 재연결 확인. Next.js 15.5.29 프로덕션 빌드 정적 페이지 **85/85**, 빌드 ID `sMULl9sZKoaLG9dVDzPC7`, 로컬 로그인·관리자 페이지 HTTP 200. 최종 정본 빌드에서 CLI 16.0.1의 Hosting 정적·SSR 자료 생성과 esbuild 설정 변환까지 재검증했다. 외부 메일 발송, 운영 배포, 초기화 및 Firebase 데이터 쓰기 없음. 남은 보통·낮은 등급만 추가 검토한다.

---

## 2026-12-26 · 운영 라이브러리 높은 등급 보안 경고 해소 및 교육주기 연월 표시 (로컬)

- `npm audit --omit=dev` 기준 전체 경고 35→14건, 높음 19→0, 치명 0→0, 보통 15→13, 낮음 1→1. 정본 잠금 파일로 재감사했다. Next.js 15.5.29, Firebase 12.6.0, Firebase Admin 13.6.0, Firebase Functions 7.2.5, Firebase CLI 15.1.0 유지.
- `package.json`·`package-lock.json`에 취약한 직접 및 전이 의존성 수정판을 반영했다. SheetJS 0.20.3 공식 배포본, Nodemailer 10.1.4 및 호환 타입, Mammoth 1.12.3, xmldom 0.8.15, ws 8.23.4, PostCSS 8.5.23, gRPC 1.13.6/1.14.5. 사용하지 않던 OpenAI SDK를 제거했다. CPX 모델·음성 호출 코드는 변경하지 않았다. 기존 AWS XML 테스트 의존성 3.930.0을 개발 의존성으로 명시했다.
- `components/admin/TrainingCyclePanel.tsx`에 종료 기간 기본값을 `2026.3 - 2027.2` 방식으로 표시하고 동일한 경고창 문구에 사용했다. 진행 중인 초기화의 저장된 라벨과 사용자 입력은 유지한다. 서버 삭제·재개·백업·수료 판단 로직 변경 없음.
- 별도 임시 경로에 잠금 파일로 설치하고 필수 설치 후처리 및 기존과 동일 버전·무결성의 선택 RE2 네이티브 모듈을 검증한 뒤 정본 설치와 교체했다. `npm ls --all` 성공, Firebase CLI 실행 15.1.0, 타입 검사·ESLint 통과, 정본 자동 테스트 **412/412** 통과. 새 `tests/dependency-smtp-compat.test.mjs`는 루프백 SMTP로 한글 메일 수락·거부·1회 전송을 확인했다. `tests/training-cycle-reset.test.mjs`에서 2026 교육연도의 연월 표시를 고정 검사한다. 유휴 PC 백업 도우미 재시작 후 프로토콜 3, busy=false 확인.
- Next.js 15.5.29 프로덕션 빌드 성공(정적 페이지 85/85), 빌드 ID `EQf3Irva4qTJxa8nIy-Q3`. 로컬 빌드 실행 후 `/login`, `/admin` HTTP 200을 확인했다. 개발 의존성까지 포함한 별도 `npm audit`는 치명 0, 높음 26, 보통 34, 낮음 1(전체 61)이다. 남은 운영 중간·낮은 등급과 개발 도구 경고는 별도 호환성 검토 대상이다. 운영 배포·실제 메일 발송·초기화·기록 삭제는 수행하지 않았다.

---

## 2026-12-26 · 교육주기 초기화 운영 연결·경고창·중단 재개 코드 검증 완료 (읽기 전용)

- 사용자 수동 Firebase Hosting `ff7159885e464fa7`(15:41:55 KST) 및 Cloud Run SSR `ssramcgibulletin-00175-gun` 트래픽 100%를 확인했다. 프로그램 코드 수정이나 추가 배포는 하지 않았다.
- 실제 등록 관리자 로그인으로 운영 교육주기 초기화 화면을 열었다. 상태 `학습 중`, `백업 도우미: 연결됨`, 지정 백업 폴더 존재, 로컬 도우미 프로토콜 3 및 busy=false를 확인했다. 초기화 버튼은 확인 문구가 비어 있거나 틀리면 비활성화되고 정확한 문구에서 활성화된다. 2026–2027 교육주기의 실제 최종 경고창에서 백업·검증 후 기록 삭제 및 미백업 영상 복구 불가 안내를 확인하고 **취소**했다. 확인 문구는 지워지고 버튼은 다시 비활성화되었으며 상태는 학습 중을 유지했다. 실제 초기화/재개 승인 요청 전송 없음.
- 운영 상태는 active이며 중단된 교육주기가 없으므로 서버 상태를 조작하거나 실제 운영 재개를 실행하지 않았다. Hosting 관리자 페이지의 공개 JS와 사용자 로컬 빌드 SHA256이 정확히 일치하고 `중단된 초기화 재개`, 최초 검증 백업 및 확인창 안내 문구가 포함됨을 확인했다. 같은 코드의 격리 재개·동시 실행 제한·원본 변경 차단·완료 상태 갱신 실패·확인창 검사 11/11 통과. Cloud Run 요청 로그에서 교육주기 API GET 200 32건, 변경 요청 0건을 확인했다.
- 운영 검증 전후 Storage `log/` 1,073개, `log_EGD_Lesion_Dx/` 1,670개, 이전 로그 백업 1개, MT/SHT/LHT/EMT 결과·시각화 폴더 18개 개체 및 Firestore 시청 5,936건, 분석 354건, 명단 55건·legacy 명단 14건, 업로드 원장 11건, 결과 메일 원장 3건의 개수 및 원본 세대/문서 수정 시점 지문 모두 일치했다. 교육주기 상태 지문 일치, 삭제 시작 false 및 작업 임대 없음. 교육주기 초기화·운영 기록 변경·삭제·메일 발송 없음.
- 검증 증적 `.local/training-cycle-resilience-20261226/live-verification/`에 보존했다. 다음 운영 초기화는 실제 종료 시 관리자 확인 후 수행한다. 실제 초기화 및 중단 상태의 운영 재개 실행은 시험 범위에서 제외했으며, 로컬 격리 복원·리포트 비교와 재개 검증은 위 기록 및 이전 로컬 검증 결과를 따른다.

---

## 2026-12-26 · 교육주기 초기화 PC 도우미·중단 재개·백업 복원 검증 (로컬 완료, Hosting 미배포)

- 실제 PC 예약 작업이 중단되고 구형 도우미 Node 프로세스가 3192 포트를 점유하고 있던 문제를 해결했다. 도우미의 브라우저 Origin과 서버 직접 API Origin을 분리하고, PowerShell 7·Node 실행 경로를 정상 설치 경로에 고정했다. 기존 유휴 도우미만 확인해 종료하고 Windows 로그인 시작·5분 재확인 트리거·실패 재시도를 등록했다. 로컬 health는 프로토콜 3, Hosting `https://amcgi-bulletin.web.app`, 직접 SSR `https://ssramcgibulletin-zgt3jh5alq-du.a.run.app`, busy=false를 확인했다. 시험으로 유휴 Node PID 28272를 15:23:18 KST에 종료한 뒤 예약 작업이 15:23:45에 자동 실행되어 PID 14248의 정상 대기를 15:24:21에 확인했다(63초 이내, 수동 재시작 없음). 실제 Windows 재부팅/로그인 시험은 하지 않았다. 도우미의 시작 및 자동 재시작은 백업·초기화를 실행하지 않는다.
- 최초 삭제 전 검증한 백업 경로·sha256·resetId을 고정한다. 중단 후 새 관리자 확인을 받아 동일 초기화의 현재 남은 기록이 최초 manifest의 정확한 세대·수정 시각을 가진 부분집합인지 확인하고 남은 기록만 삭제한다. 새로 생기거나 수정된 기록은 차단한다. 삭제 전 중단은 전체 백업을 다시 만들며 이전 백업과 부분 사본을 보존한다. 두 도우미의 동시 실행은 갱신 가능한 2분 작업 임대로 제한하며 임대가 만료된 이전 실행은 삭제 상태를 바꿀 수 없다. 완료 증명 기록 후 상태 갱신이 실패한 경우 같은 완료 증명을 다시 검증해 마무리한다. 기존 관리자 확인·삭제 중 취소 제한·새 기수 시작·영상 무백업 정책을 유지한다.
- 전체 리포트 생성 시 당시의 강의 목록·일반 영상 목록·사용자 식별자료(비밀번호 제외)·UID 대응·템플릿·기준 시각을 같이 저장한다. 새 백업은 원본을 격리 메모리로 읽어 파일 hash·메타데이터·Firestore 자료형을 확인하고 기존 리포트 코드로 재계산한 표와 강조 셀을 비교한 뒤에만 삭제를 시작한다. CSV·Excel·JSON 셀 일치도 검사한다. 복구 도구 `scripts/restore-training-cycle-backup.mjs`는 이미 검증된 백업을 새 로컬 폴더에 복원하고 JSON 원본·Storage 바이트·복원 Excel 및 검증 증명을 남긴다. 이전 형식의 백업은 원본 기록·저장된 리포트 복원이 가능하며 새 복구 입력이 없다면 독립 재계산 결과로 표시하지 않는다. 운영 Firebase에 쓰는 복원 명령은 제공하지 않는다.
- 격리 회귀 검증: 최초 기록 6건(완료 로그, EGD 월별 완료, 평가서, 시청 기록, EMT·EMT-L 분석 결과)과 영상 1건을 백업 및 삭제 대상 검증했다. 복원된 EMT-L 단독 합격은 EMT yes, Basic orientation 80% yes, MT yes, EGD 월별 숫자가 기존 실제 리포트 알고리즘의 원본 표와 일치했다. Timestamp·GeoPoint·bytes·64비트 정수 및 원본 Storage 시각도 복원했다. 두 건 삭제 후 중단·재실행, 신규/변경 기록 차단, 동시 작업/만료 임대 차단, 완료 증명 이후 상태 Commit 실패, 도우미 재시작 및 복원 결과 불일치·구형 API 시 삭제 차단을 합성 자료로 검증했다. 영상 부분 삭제 재개 시 이미 없던 영상과 이번에 직접 삭제한 영상을 구분했다. **411/411 회귀 검사, TypeScript 및 ESLint 통과, Next.js 15.5.29 로컬 production 빌드 85/85 통과**(최종 도우미 전용 영상 삭제 증명 보완 전 빌드, 보완 후 전체 검사 실행). PowerShell 구문 검사 통과. 실제 로컬 빌드의 로그인 페이지 200, 비인증 초기화 API 401.
- 변경 파일: `lib/training-cycle.ts`, `lib/training-cycle-backup.ts`, `lib/training-cycle-helper.ts`, `lib/training-cycle-config.ts`, `app/api/admin/training-cycle/route.ts`, `app/api/instructor/generate-report/route.ts`, `components/admin/TrainingCyclePanel.tsx`, `scripts/Install-TrainingCycleHelper.ps1`, `scripts/Start-TrainingCycleHelper.ps1`, `scripts/training-cycle-helper.mjs`, 신규 `scripts/restore-training-cycle-backup.mjs`, 회귀 검사 `tests/training-cycle-reset.test.mjs`·`tests/report-record-read-failure.test.mjs` 및 관련 문서. 변경 전 파일 및 검사 기록은 `.local/training-cycle-resilience-20261226/`에 보존했다. 기존 수료 기준과 교육주기, 운영 자료의 기록·삭제·복원·메일 발송·Firebase 배포는 시행하지 않았다. 다음 단계는 사용자가 Hosting을 배포한 뒤 인증된 관리자 상태 조회 및 도우미 프로토콜 3 연결을 검증하는 것이며 실제 운영 초기화는 정해진 교육주기 종료 시에만 한다. 현재 배포된 구형 API로의 신규 초기화는 PC 도우미가 정지 요청 전에 차단한다.

---

## 2026-12-26 · 보안 개선 후 잔여 위험 재평가 (의견 및 읽기 전용 점검)

- 현행 소스·운영 검증 기록, npm 감사, Cloud Run 분석 서버/서울 Scheduler의 읽기 전용 정보를 대조했다. Firestore/Storage 직접 접근 차단, 평가서 권한, 등록 사용자 확인, 수료 무결성, Python OIDC, Cloud Tasks, 5일 영상 자동 정리, 관리자 본인 전용 자동 결과 메일은 기존 개선 및 검증 범위대로 유지한다. 운영 `emt-job-reconcile`/`cleanup-emt-visualization`은 ENABLED이며 마지막 예약 실행 상태 오류 표시 없음.
- 우선순위 1 제안: 교육주기 초기화 PC 백업 도우미의 실제 실행 및 직통 API 연결, 백업·복구 검증. Windows 예약 작업은 Ready이며 127.0.0.1:3192/health 응답 확인 실패. 설치/시작 스크립트에는 API origin 전달 인자가 없고 프로젝트 .env/.env.local/.env.production에도 해당 설정이 없다. 서버 우회 코드 자체는 있으나 자동 시작 경로에 연결되지 않았으며, 격리 백업으로 복원·리포트 비교 및 중단 복구를 확인할 필요가 있다. 운영 초기화·삭제를 시행하지 않는다.
- 우선순위 2 제안: 2026-12-26 `npm audit --omit=dev --json` 결과 35건(높음 19·중간 15·낮음 1·치명 0). 실제 사용 중인 xmldom, mammoth, ws, nodemailer, xlsx 등이 포함된다. 안전한 호환 패치를 먼저 검증하고 XLSX 교체 또는 지원 수정판, 주요 버전 변경이 필요한 라이브러리를 분리한다. Next.js 15.5.29 유지. 감사 결과만으로 실제 공격 가능성을 확정하지 않는다.
- 우선순위 3 제안: CPX 인증 및 요청별 제한에 사용자별 요청/동시 처리량·비용 제한을 추가 검토. 구형 scenario 입력 경로, TTS 임의 텍스트, 오디오 분석 반복 호출, 원문 오류 로그를 점검하고 10개 증례의 세션·문답·음성·수료 기준을 유지한다. 현재 CPX 요청에 사용자별 호출량 제한을 확인하지 못했다.
- 후속 운영 안정성: 실제 관리자 분석 오류 메일은 검증 완료. 일반 사용자 정상 합격·MT/SHT/LHT 결과 메일은 합성 검증과 실제 운영 검증 범위를 구분한다. 관리자 상태 화면에서 확인 필요/실패 건의 안전한 조치, 지연 작업 및 오래된 고아 작업 11건은 기록 보존, 예약 작업 오류/지연 감시를 개선한다. 5,841줄 교육 과정 화면도 기능별로 단계 분리한다. RTDB 규칙 실제 적용 및 새 Artifact Registry 이미지 경로의 배포 검증은 후속 확인 범위로 둔다. 현행 운영 분석 이미지는 gcr.io 참조, 비공개 리비전 emt-video-analysis-00021-trf.
- 소스나 잠금 파일 변경 없음. 이번 작업은 의견·읽기 전용 점검이며 구현, 실제 초기화, 재배포, 메일 발송, 운영 자료 변경 없음. 변경 파일은 이 상태 문서뿐이다. 위 제안은 사용자 선택 후 개별 구현·검증한다.

---

## 2026-12-26 · EMT/EMT-L 관리자 결과 이메일 운영 검증 완료

- 사용자가 수동 배포한 Firebase Hosting `42460c1690723db1` (14:46:07 KST), SSR `ssramcgibulletin-00173-xeh`를 확인했다. 기존 서울 리전 `emt-job-reconcile` Scheduler는 2분마다 실행한다. 이번 확인에서 소스 수정·재배포·권한 변경을 하지 않았다.
- 관리자 본인 계정으로 기존 교육 과정의 실제 업로드 화면에서 합성 MP4 8초(EMT)와 9초(EMT-L)를 각 한 번 제출하고 접수 후 해당 교육 과정 탭을 닫았다. 기존 수료 기록 보호를 위해 영상 시간 기준 미달의 분석 오류 결과로 시험했다. EMT 14:56:25, EMT-L 14:58:24 KST에 탭을 닫았다. 두 건 모두 Cloud Tasks에서 정상적으로 시간 기준 오류를 처리했으며 합격 로그나 평가서는 생성되지 않았다.
- 실제 Gmail 받은편지함에 EMT 14:58:03, EMT-L 15:00:03 KST에 도착했다. 두 건 모두 닫은 후 각각 약 98초, 99초 경과했다. 서버 영속 발송 원장 `complete`, 본인 전용 수신자 1명, SMTP 전송 시도 각 1회이며 Gmail에도 관리자 본인 주소만 수신자로 표시됐다(CC/BCC 없음). 다음 Scheduler 15:02:03 KST 실행 이후 원장과 결정적 Message-ID별 실제 수신 메일을 재조회하여 각 1통으로 유지됨을 확인했다.
- 기존 Storage 학습 로그 1,073개 및 EGD Lesion Dx 로그 1,670개, 이전 로그 백업 1개, 평가서 포함 결과 폴더 비동영상 보호 파일 15개, Firestore 시청 기록 5,935건·분석 이력 354건·기존 임시 업로드 원장 10건의 지문 변경 또는 누락 0건. 교육주기는 active이다. 시험 영상은 서버가 정리했고 실패 시험 분석 이력 및 임시 업로드 원장 두 건만 정확히 회수했다. 실제 받은 메일 2통과 중복 방지를 위한 완료 발송 원장 2건은 보존했다.
- 변경 파일은 `PROJECT_STATUS.md`, `DECISIONS.md`, `README.md` 및 로컬 검증 증적 `.local/simulator-result-mail-20261226/live-verification/summary.json`이다. 분석 기준과 운영 수료 기록을 그대로 유지했다. 이번 실제 메일의 검증 범위는 관리자 EMT/EMT-L 분석 오류이다. 정상 합격 메일, MT/SHT/LHT 및 일반 피교육자 수신 정책은 앞선 로컬 회귀 검증 범위이다. 다음 작업은 실제 운영 발송 상태의 확인 필요 및 실패 건 모니터링이다.

---

## 2026-12-26 · 수행 결과 이메일 서버 발송·중복 방지 개선 (로컬 검증 기록)

- `lib/simulator-result-mail.ts`와 `lib/simulator-result-delivery.ts`에서 서버 전용 Firestore `admin_jobs/simulator_result_mail/outbox`에 제출별 결정적 ID, 검증된 발신자·결과·과정 정보, 교육주기/실행 환경, 수신자별 상태와 발송 임대를 저장한다. EMT/EMT-L의 기존 Cloud Tasks 워커가 평가서와 합격 로그 생성 후 최종 상태와 발송 원장을 같은 트랜잭션에 기록한다. 일반 피교육자 EMT/EMT-L 합격만 이전과 같이 교육자에게 전달하고 관리자의 접수·분석 결과는 합격·불합격 및 분석 오류 모두 본인에게만 전달한다. 기존 완료한 역사 작업에는 발송 원장을 소급 생성하지 않는다.
- `lib/private-upload.ts`, `lib/simulator-submission.ts`, `lib/simulator-upload-handler.ts`는 MT/SHT/LHT의 검증된 업로드를 claim하는 시점에 처리 정보를 영속 저장한다. 원래의 수료 로그를 성공적으로 기록한 뒤 업로드 완료와 메일 원장을 원자적으로 저장한다. 응답 전 브라우저 종료 또는 일시 기록 저장 실패 시 기존 워커 Scheduler가 미완료 claim을 재시도한다. 서버 접수 후 기록 지연은 HTTP 202·pending으로 표시하고 완료 로그를 저장하기 전에는 수료 처리하지 않는다. 삭제/교체가 확인된 영상은 합격 로그 없이 실패로 처리한다. 실패 복구에는 지연 재시도를 적용해 다른 정상 제출을 막지 않는다. 원래 MT/SHT/LHT의 업로드 수료 및 EMT/EMT-L 합격 기준, 첫 수료 로그 보존, 이미지·동영상 검증과 기존 평가서 형식은 유지한다.
- 제출 시 서버 관리자 원장을 엄격히 확인해 관리자 여부를 저장하고 실제 발송 시 현재 관리자 권한·소속 기관의 지정 수신자를 다시 확인한다. 관리자 시험의 본인 전용 제한은 관리자 해촉 이후에도 유지한다. 메일 내용은 검증된 제출/분석 정보 및 인증형 평가서·제출 영상 링크로 서버에서 구성하며 클라이언트 본문·제목·수신자 목록은 활용하지 않는다. 이전 `*-send-email` API 4곳은 본인 소유 발송 상태 조회 전용으로 바꾸어 구형 브라우저·반복 요청에도 실제 SMTP 발송이나 새로운 기록이 발생하지 않도록 했다.
- 기존 2분 `emt-job-reconcile` Scheduler가 OIDC 인증 내부 워커에서 메일과 제출 복구를 병렬로 호출한다. 별도 Cloud Tasks·Scheduler·Firestore 복합 인덱스·Storage 권한 변경은 없다. 수신자마다 결정적 Message-ID와 트랜잭션 발송 권한을 사용하고 SMTP 풀의 내부 자동 재전송을 사용하지 않는다. 서버에서 명백히 전송되지 않은 연결/SMTP 임시 오류는 최대 8번까지 지연 재시도한다. SMTP 수락 여부가 불명확하거나 수락 후 상태 저장이 실패한 경우에는 발송 임대 만료 후 확인 필요로 남겨 중복 자동 발송하지 않는다. 교육주기 정지/백업 중에는 새 처리/발송 임대를 시작하지 않고 이전 주기 발송을 새 주기로 가져오지 않는다. 로컬 모드 발송 원장은 실제 Gmail 발송 작업과 분리한다.
- 교육과정 페이지에서 EMT/EMT-L 결과 이메일을 서버 자동 처리로 표시하고 MT·SHT·LHT의 개별 이메일 확인창 및 임의 전송 호출을 제거했다. 최근 EMT 분석 상태에서 본인 발송 상태 조회 가능. 관리자 자동 관리 메뉴의 `수행 결과 메일 발송 상태`는 제출 처리 대기/발송 대기/완료/확인 필요와 미완료 수신자 상태를 읽기 전용으로 보여준다. 연간 일정에 연동된 기존 교육관리 예약 메일의 승인·제외 방식은 유지한다.
- 모의 SMTP 및 합성 Firestore로 동시 발송 중복 방지, 서로 다른 실제 제출 ID 구분, 브라우저 없이 MT/SHT/LHT claim 및 EMT 완료 복구, 관리자 2인·해촉 후 본인 한정·관리자 불합격·일반 미합격, 타인 제출 ID·조작된 클라이언트 메시지 차단, 연결 실패 재시도·부분 전달·SMTP 불명확·저장 실패·교육주기 정지·로컬 방어를 검증했다. 전체 **400/400** 통과, TypeScript·ESLint 통과, Next.js 15.5.29 로컬 프로덕션 빌드 성공, 로컬 미인증 결과 메일/관리자/업로드/상태 API 401 및 내부 워커 403 (8/8) 확인. 실제 Gmail 발송, 운영 Firebase 쓰기, 운영 설정 변경 및 배포 0건. 기존 운영 호스팅은 직전 버전을 사용 중이며 사용자 수동 Hosting 배포 후 기존 2분 Scheduler가 신규 결과의 발송 목록을 처리한다.
- 변경 전 사본 및 해시 `.local/simulator-result-mail-20261226/{before,baseline.json}`에 보존했다. 변경 소스는 `lib/emt-job-worker.ts`, `lib/emt-processor.ts`, `lib/private-upload.ts`, `lib/instructor-utils.ts`, `lib/simulator-*`, `lib/learning-session.ts`, `lib/hooks/useVideoUpload.ts`, 내부 워커/EMT 업로드·상태/기존 메일 API·관리자 조회 API, 교육과정·관리자 화면 및 `components/admin/SimulatorResultMailPanel.tsx`와 관련 회귀 검사다. 후속 운영 발송 검증은 위 최신 기록을 참조한다.

---

## 2026-12-26 · 자동 정리 Scheduler 운영 활성화 및 기존 기록 보존 검증 완료

- 사용자가 수동 배포한 Hosting 버전 `9913e3bfc06a7a80` (14:10:10 KST), SSR `ssramcgibulletin-00171-xij` 운영 트래픽 100% 및 새 정리 API 버전 2를 확인했다. 미인증 호출 401, 기존 EMT 이미지 검사·EGD 금고 관리형 비밀 바인딩 유지. 재빌드·재배포 없이 `scripts/setup-cloud-scheduler.ps1 -Apply`와 `-Apply -Activate`로 서울 리전 기존 `cleanup-emt-visualization` 작업을 시간당 한 번 실행하는 `prune` 모드로 전환했다. 전용 `education-cleanup-scheduler` OIDC 서비스 계정과 SSR 호출 권한을 구성하고 Storage 데이터 접근 권한을 확대하지 않았다.
- 운영 인증 미리보기 14:13:29 KST HTTP 200, 실패 0건. 실 정리 14:14:08 KST HTTP 200으로 5일 경과 EMT 영상 1개 및 LHT 영상 6개, 만료 시험용 임시 업로드 원장 1개를 정리했다. 남은 제출 영상 2개와 결과 폴더 보호 파일 15개는 그대로 보존했다. 3시간 경과 생성 프레임은 운영에 없었고 최근 생성 시험 프레임과 미만료 시험 원장 1개 보호를 실제 확인했다. 이전 3시간 프레임 삭제는 합성 회귀 검증으로 확인했다.
- Storage `log/` 1,073개, `log_EGD_Lesion_Dx/` 1,670개, `이전_log/` 백업 1개, 평가서 11개, 기타 보호 대상 모두 기존 generation·MD5/CRC32C·크기 지문 일치. Firestore 시청 기록 5,935건, 분석 작업 354건 및 보호 업로드 원장 11건(시험용 미만료 원장 포함)의 문서별 변경 시점 지문 일치. 교육주기 상태 active 및 상태 지문 동일, 남은 활성 임대 0건. 기존 수료 기준, 운영 기록, 평가서 보존 확인.
- 시험 레코드와 새 프레임을 정확히 회수하고 두 번째 실 정리 호출 14:15:13 KST HTTP 200, 대상 0·실패 0건 확인. Scheduler ENABLED, `0 * * * *` Asia/Seoul, 인증 OIDC, 최종 실 실행 결과 정상. 시험 자료 잔여 0건. 정기 실행은 매시간 정각에 예정되며 이번 검증은 운영 Scheduler 수동 즉시 실행 3회(plan 및 prune 2회)로 진행했다. 기존 수료 기준이나 운영자의 다른 기록 변경 및 메일 발송 없음.
- 증적 `.local/automatic-cleanup-20261226/live-activation/{before-summary.json,after-summary.json,comparison.json,scheduler-verification.json,fixture-cleanup.json}`에 집계·비식별 지문과 작업 결과 보관. 관련 문서 3개 갱신. 실제 정리 활성화 완료 및 코드 전체 로컬 394/394 검증 이력. 다음 작업은 수행 결과 이메일 누락·중복 발송 개선이다.

---

## 2026-12-26 · 제출 영상·시각화·임시 업로드 정리 1단계 개선 (운영 활성화 전 로컬 검증 기록)

- 운영 점검에서 버킷 수명주기 미적용, `upload_intents` TTL 미적용, 기존 `cleanup-emt-visualization` Scheduler의 최근 연속 401 오류를 확인했다. 새 `lib/automatic-cleanup.ts`는 MT·SHT·LHT·EMT/EMT-L 결과 폴더의 5일 이상 경과 MP4/AVI, 3시간 경과 자동 생성 `frame_숫자.jpg/png`, 7일 만료된 발급·취소·실패 업로드 원장만 정리한다. 강의·시범·전문가 예시 영상, 평가서 및 일반 첨부 그림, 학습 로그·시청기록·분석 이력, 진행 중/완료 제출 원장은 유지한다. 파일 생성일 검증 및 generation 조건 삭제로 누락·교체·동시 삭제를 안전하게 처리하고, Firestore 문서의 상태·만료 시각을 삭제 트랜잭션에서 재확인한다.
- `app/api/cleanup-emt-visualization/route.ts`, `lib/cleanup-scheduler-auth.ts`에서 전용 `education-cleanup-scheduler`의 Google 서명 OIDC·대상·계정 검증을 통해 `plan`과 `prune` POST를 구분한다. 기존 공유 토큰 호환은 생성 프레임 정리 전용이다. 정리 전체가 기존 `withTrainingCycleWrite`의 쓰기 임대를 사용한다. 초기화/백업/삭제/명단 교체 동안 정지(503)하고 먼저 시작한 정리가 끝날 때까지 초기화가 대기한다.
- `lib/private-upload.ts`에서 처리 중과 완료된 업로드의 만료값을 null로 보존하고 실패·취소한 발급 기록의 만료일을 7일로 설정한다. 독립적인 Storage 수명주기 대신 Scheduler를 선택했다. 종전 `scripts/submitted-video-lifecycle.json`은 결과 폴더에 들어간 강의/시범 영상까지 지울 수 있어 원본 사본·SHA를 남긴 뒤 제거했다. `firestore.indexes.json`의 `upload_intents` 독립 TTL은 false로 정리하고 `pbl_step_attempts` 기존 TTL 및 복합 인덱스는 유지한다.
- `scripts/setup-cloud-scheduler.ps1` 및 `.sh`는 기존 작업을 유지하면서 운영 SSR 직접 URL과 OIDC 인증으로 갱신한다. 기본 계획 출력, 배포 후 `-Apply` 삭제 없는 운영 미리보기와 성공 확인, `-Apply -Activate` 정리 실행 활성화의 순서다. 새 엔드포인트가 배포되기 전에는 설정을 변경할 수 없다. 부가 Storage 권한 확대나 IAM 변경은 하지 않았다.
- 로컬 새 실제 코드 미리보기를 운영 버킷과 Firestore에 읽기 전용 실행했다. 결과 폴더의 파일 24개 중 만료 제출 영상 7개, 미만료 제출 영상 2개, 보호 기타 파일 15개. 시각화 0개, 임시 상태 문서 8개 중 만료 0개. 삭제·기타 운영 쓰기 0건. 증적 `.local/automatic-cleanup-20261226/operational-plan.json`.
- 기존 테스트를 실제 새 정리 코드에 연결하고 복구 임대·만료 경계·보고서 위장 MIME/강의/시범 자료·동시 generation 변경·상태 전환 및 실제 초기화/백업 검증을 포함한 신규 검사 6개를 추가했다. 전체 **394/394** 통과, TypeScript·ESLint, PowerShell 및 Git Bash 구문·계획 모드 모두 통과. 교육주기 초기화 도중 기존 정리 작업의 임대가 완료될 때까지 대기한 후 검증 백업이 평가서·학습기록·첨부 그림을 포함하며 정상적으로 완료됨을 합성 자료로 확인했다. 수료 기준 및 기존 운영 기록과 평가서는 그대로다.
- 변경 파일은 위의 소스, Scheduler 두 스크립트, `.gitignore`, `tests/automatic-cleanup.test.mjs`, `tests/private-upload.test.mjs`, `tests/training-cycle-reset.test.mjs`, `tests/audit-phase1-safety.test.mjs`, `tests/audit-phase3b-timeout-lock.test.mjs`, `tests/admin-api-access.test.mjs`, 기록 문서 3개다. 변경 전 사본·해시 `.local/automatic-cleanup-20261226/before`, `baseline.json`. 사용자 수동 Hosting 빌드·배포 완료 후 운영 인증된 plan 확인 및 Scheduler 활성화와 실제 첫 정리 검증이 다음 단계다. 이번에는 운영 배포·Scheduler 업데이트·실제 영상/기록 삭제를 하지 않았다.

---

## 2026-12-26 · EMT/EMT-L Cloud Tasks 운영 활성화 및 실제 분석 검증 완료

- 사용자가 수동으로 빌드·배포한 Hosting 릴리스 `a984fdbd00e8e094` (13:39:34 KST)와 SSR `ssramcgibulletin-00169-nug`의 100% 운영 전환을 확인했다. 기존 소스를 다시 빌드·배포하지 않고 `scripts/setup-emt-task-queue.ps1 -Apply -ActivateReconciler`로 Cloud Tasks API, 서울 리전 `emt-analysis` 대기열, 전용 OIDC 서비스 계정, 큐 등록 및 워커 호출에 필요한 권한을 설정했다.
- 큐 RUNNING, 동시 분석 2개, 초당 발송 1개, 최대 발송 재시도 12회·45분, 실제 Python 분석 최대 3회. `emt-job-reconcile` Scheduler ENABLED, 한국 시간 기준 2분마다 서명된 직접 Cloud Run 워커를 호출한다. 수동 첫 호출과 실제 정기 호출 HTTP 200, 미인증 워커 호출 403을 확인했다.
- 운영 시험 전용 두 계정으로 실제 내시경 MP4와 합성 검증 이미지를 등록하여 서버 발급 비공개 업로드, 본인 소유권, 동일 요청의 작업 ID 재사용, Cloud Tasks 영속 등록·실제 분석·상태 조회, 평가서 및 수료 로그 생성을 검증했다. EMT 321.6초 영상은 `emt-roll-p95-60hz-v1`에서 점수 2.4302343597, PASS, 워커 HTTP 처리 85.77초. EMT-L 206.85초 영상은 `emtl-turn50-60hz-v1`에서 점수 1.4946919431, PASS, 워커 HTTP 처리 38.08초. 두 분석 모두 1차 실행 성공, 타 계정 작업 조회 403, 최근 작업 조회 정상. 기존 자료 및 합격 기준 변경 없음.
- 시험 계정/명단, 업로드 원장/영상, 시험 작업/평가서/로그 잔여 각각 0개. 기존 고아 pending/processing 11개 보존, 신규 pending/processing 0개, 큐 잔여 작업 0개. 실제 메일 발송 없음. 이전 로컬 전체 테스트 388/388 및 운영 실증 성공. 현재 새 EMT·EMT-L 제출은 자동으로 Cloud Tasks를 거치며 추가 배포는 필요하지 않다. 후속 작업은 운영 오류율/지연 모니터링이다.
- 증적: `.local/emt-cloud-tasks-activation-20261226/{activation.log,operational-test.json,queue-verification.json}`. 변경 파일: `PROJECT_STATUS.md`, `DECISIONS.md`, `README.md` (운영 기록 반영).

---

## 2026-12-26 · EMT/EMT-L 지속형 Cloud Tasks 비동기 처리 (운영 활성화 전 로컬 구현·검증 기록)

- 기존 `/api/emt-upload`가 HTTP 응답 이후 `processEmtJob().then()`을 실행하던 구조를 Firestore 영속 작업 등록, 결정적 Cloud Tasks 작업 이름, 서명된 전용 OIDC 인증 워커(`/api/internal/emt-worker`)로 전환했다. 운영에서 기존 고아 pending/processing 11개를 읽기 전용으로 확인했으나 소급 재실행·삭제·기록 변경을 하지 않았다. 신규 작업만 `queueVersion=1`로 구분된다. 기존 사유로 실패한 평가와 합격 기준 및 이전 EMT/EMT-L 기록은 그대로 유지한다.
- `lib/emt-queue-policy.ts`, `lib/emt-cloud-tasks.ts`, `lib/emt-job-worker.ts`에서 영속적인 대기·처리·결과 중간 저장, 중복 전달을 방지하는 Firestore 실행 임대, 임시 408/429/5xx 및 네트워크 오류 최대 3번 실제 분석 실행, 45분 대기/재시도 제한, 480초 직접 Cloud Run 요청, 입력 generation 확인과 결과 중간 저장 후 파일 정리를 적용했다. 작업 발송 실패 시 15초 재발송 간격 및 2분 Scheduler 보정으로 지속 가능한 작업을 회수할 수 있다. 이전 작업은 보정 대상에서 제외한다. 교육주기 초기화는 현재 실행 중인 임대만 기다리고 정지된 주기에서는 신규 작업을 시작하지 않는다. 이전 주기의 작업을 새 주기로 처리하지 않는다.
- `lib/emt-processor.ts`의 기존 Python 분석 프로필/기준, 이미지 검증, 서버 작성 평가서와 첫 수료 로그를 재사용한다. 분석 값·최종 결과 중간 저장으로 재실행 중 영상이 삭제되더라도 같은 결과로 마무리할 수 있으며 같은 작업의 평가서 재작성 및 더 최근 평가서 덮어쓰기를 방지한다. 기존 메일 수신자 결정·결과 창 발송 동작을 보존하고 워커에서 실제 이메일을 새로 보내지 않는다. `app/(public)/courses/[category]/page.tsx`는 3초 간격 상태 재확인 및 일시 연결 오류 재시도, 현재 계정의 최근 분석 상태 버튼을 추가했다. 브라우저가 닫혀도 서버 분석·평가서·수료 기록을 저장할 수 있으며 결과 화면을 닫은 경우 기존 화면 기반 이메일 전송은 자동 실행되지 않는다.
- `scripts/setup-emt-task-queue.ps1`은 현재 Cloud Run 직접 URL과 프로젝트를 확인한 후 전용 Cloud Tasks 큐와 호출 서비스 계정을 준비한다. 기본 모드는 계획 표시만 하며 적용 시 전용 큐 enqueuer/전용 서비스 계정 actAs/SSR invoker만 지정한다. 사용자가 Hosting을 수동 배포한 후 `-Apply -ActivateReconciler`로 2분 보정 Scheduler를 설정한다. `google-auth-library`는 이미 설치된 잠금 버전 9.15.1을 직접 의존성으로 명시했다. Next.js 15.5.29와 모든 기존 수료 및 영상 보안 정책은 유지한다.
- 신규 테스트 `tests/emt-queue.test.mjs` 13/13에 Cloud Tasks OIDC/재시도 대상 분류, 실제 처리 코드의 중간 결과·평가서/로그 재시도, 요청 중단 복구, 중복 전달 방지, 필터된 최신 작업 조회, 교육주기 전환, 로컬 직접 실행 등을 검증했다. 기존 테스트의 실행 지점을 새 워커로 갱신. 전체 **388/388**, TypeScript·ESLint, PowerShell 구문 및 계획 모드 통과. 이번에는 실제 Cloud Tasks/Cloud Scheduler API를 활성화하거나 운영 Firebase 데이터를 변경하지 않았고, 빌드/배포도 하지 않았다. 다음 단계는 사용자가 수동 설정과 Hosting 배포 후 운영 실제 분석을 검증하는 것이다.

---

## 2026-12-26 · 리포트 기관별 조회 권한 확인 및 관리자 화면 접근 개선 (로컬 검증, 미배포)

- 현재 `requireInstructor`가 Firebase Auth 확인 후 서버 관리자 원장과 활성 명단의 교육자·병원 정보를 사용함을 확인했다. `/api/instructor/filter-options`는 일반 교육자에게 소속 기관만 반환하고 `/api/instructor/generate-report`는 다른 기관 혼합/단독 요청을 403으로 차단하며 기관 미지정·빈 목록·잘못된 형식이어도 소속 기관을 서버에서 지정한다. 기존 `build-table` 경로도 같은 generate-report API를 사용한다. 관리자만 전체 기관 요청 및 자동 관리용 이메일 대응 정보 반환 허용. 수료 자료·집계 공식·기간 기준은 수정하지 않았다.
- 실제 Firebase 명단을 읽기 전용으로 대조했다. 관리자 1명은 AMC·계명대·신촌세브란스·한림대평촌성심 네 기관 전부 선택 가능, 일반 교육자 9명은 AMC 6명, 나머지 각 1명으로 각자 소속 기관 한 곳만 서버 선택지로 반환됨을 확인했다. 실제 운영 기록과 명단 변경 없음. 운영 브라우저 로그인 대신 실제 명단과 로컬 API 코드의 조회 권한을 검증했다.
- `app/(public)/instructor/page.tsx`는 관리자 권한이 교육자 표시보다 우선하도록 개선했다. 일반 교육자에게 `all` 선택을 표시하지 않고 현재 소속 기관만 렌더링하며 다른 계정의 늦은 프로필/기관 조회 응답을 폐기한다. 공개 및 관리자 레이아웃의 리포트 메뉴는 관리자에게 직위/교육자 여부와 무관하게 제공한다. `app/api/user/instructor-status/route.ts`는 `requireUser`에서 검증한 동일 활성 명단 프로필을 이용한다. 일반 교육자의 기존 리포트 API 권한은 변경하지 않았다.
- 기관 두 곳의 합성 요청으로 관리자 전체 조회, 교육자 자기 기관 한정, 타 기관·혼합 요청 거부 및 일반 피교육자/미인증 접근 차단 회귀 검사 3개 추가. 집중 28/28, 전체 376/376, TypeScript 및 ESLint 통과. 사용자 요청에 따라 빌드 및 Firebase 배포를 하지 않았다. 다음 수동 Hosting 배포 시 로컬 개선 사항이 반영된다.

---

## 2026-12-26 · 관리자 시험 제출 결과의 본인 전용 이메일 발송 (운영 배포 완료)

- EMT에는 기존 특정 이메일 예외가 있었지만 MT/SHT/LHT와 두 번째 관리자는 병원 교육자 수신 목록을 사용하던 문제를 수정했다. `lib/instructor-utils.ts`의 공통 수신 정책은 Firestore 관리자 원장을 다시 확인하고 현재 관리자는 인증된 본인 주소 한 개만 반환한다. 관리자 권한을 확인하지 못하면 교육자 쪽으로 대체 발송하지 않는다. 일반 피교육자 제출은 같은 기관의 메일수신 지정 교육자를 유지한다. 실제 명단에 저장된 `메일수신여부` 우선, 기존 별칭·`메일수신` 호환도 반영했다. 실제 등록 관리자 1명 본인 전용 및 일반 피교육자 표본의 기관 수신자 3명 결정 확인(명단 읽기 전용).
- `lib/emt-processor.ts`, `app/api/emt-job-status/route.ts`, `lib/simulator-upload-handler.ts` 및 네 `*-send-email` API 모두 공통 정책을 적용한다. EMT/EMT-L 완료 작업의 서버 저장 관리자 여부와 MT/SHT/LHT 제출 업로드 원장의 본인 전용 수신 제한을 확인해 제출 이후 권한이 바뀌어도 해당 결과는 본인에게만 전달한다. 클라이언트가 보내는 수신자 목록은 실제 수신 권한의 근거가 아니다. 신규 제출 ID가 전달되면 본인 소유 완료 기록인지 먼저 검증하고 기존 완료 로그 검사·전송 제한을 모든 발송에 유지한다. 이전 클라이언트(제출 ID 없음)는 서버의 현재 관리자 권한으로 결정한다. 미리보기와 실제 발송 응답에는 실제 수신자 표시를 적용했다. 기존 특정 계정의 EMT 영상 삭제 정책과 EMT/EMT-L 판정 및 수료 기준, 일반 교육기관 리포트 집계 방식은 변경하지 않았다.
- 기존 테스트를 새 공통 정책에 맞추고 실제 SMTP 대신 호출 인자 캡처로 관리자 두 명 가상 사례·일반 피교육자·권한 해제 후 본인 전용·타인 제출 ID·관리자 원장 오류를 검증했다. 최종 전체 **373/373**, 회귀 집중 26/26(수신 필드 보완 후 해당 테스트 13/13), TypeScript, ESLint 통과. 실제 명단 쓰기 및 이메일 발송 0건.
- 잠금 Next.js 15.5.29 빌드 및 Firebase Hosting/SSR 배포 완료. Cloud Build `a5b6eb38-35f3-49ba-a9ca-f4dffb2e674f` SUCCESS, Hosting `405419fd8e7050db` (03:51:06 UTC), SSR `ssramcgibulletin-00167-rax` 100%. 기존 12개 환경/시크릿 바인딩 지문, 서비스 계정, 시간 제한 동일. 네 운영 메일 API 미인증 POST 모두 HTTP 401. 운영 실제 SMTP 전송은 시험하지 않았다. 앞서 로컬 검증된 공통 private upload 서버 읽기 ACL 재발 방지 코드도 이번 Hosting 배포에 반영됐다. Storage 규칙·기존 영상·토큰·운영 교육/수료 기록은 변경하지 않았다.
- 검증 증적 및 배포 로그는 `.local/admin-result-mail-20261226/`에 보관했다.

---

## 2026-12-26 · 2단계 운영 영상 검증·Storage 보안 규칙 및 기존 토큰 회수 완료

- 기존 수동 Hosting 릴리스 `6717fda94154e472`, SSR `ssramcgibulletin-00165-huk`에서 실제 Firebase Auth의 격리 시험 피교육자·교육자 계정으로 서버 발급 재개 가능 업로드, MT/SHT/LHT 본래 제출 완료 로그, 본인 및 같은 기관 교육자 영상 범위 읽기, 타 피교육자·타 기관 교육자 및 미인증 열람 차단, 타인 업로드 취소·관리자 삭제 API 차단을 검증했다. 실제 EMT 321.6초/62장과 EMT-L 206.85초/42장의 이미지 검사·영상 분석·평가서·진행 상태 조회가 각각 현행 `emt-roll-p95-60hz-v1` 및 `emtl-turn50-60hz-v1`로 완료됐다. 두 시험은 현행 판정상 Pass이며 EMT 시험 원본의 과거 파일명에는 fail이 포함되어 있으나 이번 작업에서 과거 분류나 수치·수료 기준을 조정하지 않았다. 실제 원본 동영상은 읽기만 했다. 메일은 발송하지 않았다.
- 사용자 승인에 따라 `firebase deploy --only storage --project amcgi-bulletin --non-interactive` 실행·컴파일·배포 완료. 새 Storage 규칙 `74c7674f-d66e-4703-bafa-1d5ae7cc920b` (03:22:19 UTC)이 로컬 규칙과 일치한다. 이전 규칙 `7263bf91-0fbc-408b-95e0-a71942d016e7`과 규칙 소스를 백업했다. 새 업로드와 본인/교육자 재생, Firebase Client SDK의 무단 메타데이터·다운로드 URL·삭제·업로드 모두 차단을 운영에서 재검증했다.
- 배포 후 최초 재검증에서 로컬 Firebase Admin이 이전에 제출했던 MT·SHT 영상 2개의 기존 SSR 인증 열람이 503으로 나타났다. 두 레코드와 객체 UID/이메일·크기·형식·경로·generation 일치를 증명하고 기존 7개 역사 영상도 범위를 확인하여 각 객체에 운영 SSR/분석 서비스 계정만 READER로 추가했다. 공개 권한·프로젝트 IAM을 확대하지 않았고 각 영상 generation/MD5가 동일하다. 재검증에서 기존 2개 같은 기관 교육자 재생의 실제 응답 바이트가 원본과 일치하고 타 기관 교육자는 차단됐다.
- 소유 기록과 직접 연결되지 않는 617~619일 경과 LHT 영상 6개, 190일 경과 EMT 영상 1개는 추정으로 피교육자나 교육자에게 재배정하지 않았다. 동일한 관리자 열람 로직을 실제 버킷 자료에 실행하여 7개 모두 관리자 목록과 서명된 영상 범위 읽기(바이트 비교)가 가능하고 운영 무관 교육자 접근 404를 확인했다. 해당 검증은 관리자 역할 로직 검증이며 실제 관리자 브라우저 로그인 검증은 별도로 시행하지 않았다. generation·metageneration 조건으로 기존 다운로드 토큰 7개만 제거하고 기존 URL 모두 403, 관리자 열람 로직 재검증, 영상 generation/MD5 동일 확인. 최종 제출 영상 9개, 공개 ACL 0개, 다운로드 토큰 0개. 실제 운영 Auth/명단/로그/평가판정 자료에는 시험 계정·시험 파일만 생성했다 정확히 회수했으며 최종 잔여 시험 Auth/명단/영상/로그/평가서/EMT 작업/업로드 원장 0건이다.
- 운영에서 발견된 로컬→서버 ACL 누락 재발 방지로 `lib/private-upload.ts` 공통 `claimPrivateUpload`가 모든 업로드 범위에서 검증된 세대의 SSR 읽기 권한을 확인하도록 보완했다. 기존 EMT 전용 검증과 합격 기준을 유지한다. `tests/private-upload.test.mjs`에 MT/SHT/LHT/콘텐츠 읽기 권한 회귀 검사 1개 추가. 집중 9/9, 전체 361/361, TypeScript·ESLint 통과. 실제 로컬 서비스 계정의 합성 MT 업로드/claim도 READER 부여와 generation/MD5 보존을 확인 후 시험 객체와 원장을 제거했다. 이 소스 보완은 로컬 검증 완료 상태이며 이번에는 Hosting 재배포를 수행하지 않았다. 이미 운영 SSR이 발급한 새 영상은 SSR 소유라 실제 운영 흐름은 검증됐다. `upload_intents.expiresAt` TTL 적용은 이번 Storage·토큰 작업에서 제외됐다.
- 검증 증적·이전 Storage 규칙은 `.local/stage2-security-release-20261226/`에 보관했다.

---

## 2026-12-26 · 2단계 수동 Hosting 배포 확인 (Storage 규칙 및 운영 기능 검증 대기)

- 사용자 수동 빌드/Hosting 배포 완료를 확인했다. Cloud Build `ef324f27-7592-4113-ab30-797a9cc55abc` SUCCESS, Hosting `6717fda94154e472` (03:06:17 UTC), SSR `ssramcgibulletin-00165-huk` 운영 트래픽 100%.
- 운영 HTTPS 읽기 전용 확인 결과 `/submitted-video` 200, 미인증 `/api/submitted-video`, `/api/private-upload`, `/api/contents` 각각 401. 새 경로 배포와 API 인증 차단을 확인했다. 실제 로그인 사용자 업로드·분석·열람/삭제까지의 운영 통합시험은 아직 수행하지 않았다.
- 후속 작업: 실제 피교육자 및 교육자 권한으로 서버 발급 영상 업로드/분석·열람 및 타 사용자의 무단 접근을 검증하고, `upload_intents.expiresAt` TTL과 Storage 직접 접근 차단 규칙을 적용한 뒤 재확인한다. 종전 영상 공개 ACL은 0건, Firebase 다운로드 토큰이 있는 제출 영상은 7개(점검 당시 제출 영상 9개). 토큰 회수는 인증된 열람 검증 후 실시한다. 이번 확인 중 운영 영상, 로그, Auth, 규칙, 수료 기준은 변경하지 않았다.

---

## 2026-12-26 · EMT/EMT-L 비공개 제출 영상 읽기 권한 누락 수정 (코드 로컬, 미배포)

- 02:43 UTC 실제 EMT-L 오류에서 로컬 OIDC 인증과 서버 발급 업로드/분석 작업 생성 이후 Python 분석 서비스가 Storage의 해당 객체를 읽으려다가 `storage.objects.get` HTTP 403으로 실패한 사실을 확인했다. 기존 2단계 explicit private ACL에서 로컬 Firebase Admin 업로드 객체의 분석 서비스 재접근 권한이 누락되었다. 실제 Cloud Run Python 서비스 계정과 bucket의 객체 ACL 지원 상태를 읽기 전용으로 확인했다.
- `ensureEmtAnalysisRead`를 `lib/private-upload.ts` 및 `app/api/emt-upload/route.ts`에 연결했다. 인증된 사용자에게 발급된 EMT 객체의 경로·업로드 ID·UID/이메일·파일 크기/형식·generation 일치 여부를 확인한 뒤 지정된 Python 분석 서비스 계정에 해당 객체 세대의 READER ACL만 부여한다. 동일 계정이 이미 OWNER/READER이면 재부여하지 않는다. 공개 ACL 또는 다른 모듈/소유자/객체 세대는 거부한다. 공개 ACL이나 bucket/프로젝트 IAM 권한을 확대하지 않았다. 영상 요청이 기록되기 전 읽기 권한을 부여하고 기존 claim에서 동일한 generation을 다시 확인한다.
- **실제 통합 검증:** 무작위 이름의 200초 합성 MP4(2,786,082 bytes) 한 개를 기존 EMT_result 폴더에 서버 발급 private 재개 가능 URL로 임시 업로드했다. 실제 Python EMT-L 분석 요청은 수정 전 Storage 읽기 403을 재현했다. 수정된 함수로 지정 서비스 계정에게만 READER를 추가 후 공개 ACL 0, 로그인 없는 직접 읽기 403 확인. 동일 파일의 정상 EMT-L 요청은 HTTP 200, 현 EMT-L 프로필 emtl-turn50-60hz-v1, 실제 영상 길이 200초 및 판정 결과 반환 확인. EMT 일반 분석 요청도 영상 다운로드를 통과하고 기존 300–330초 기준에 맞게 200초 영상의 시간 검증을 HTTP 400으로 반환했다. 합성 영상은 generation 조건으로 삭제되었음을 확인했다. 시험용 영상 외 기존 Storage 자료·명단·학습/수료 로그·메일 변경 없음.
- **검증:** TypeScript 및 ESLint 통과, 집중 검사 31/31 및 전체 360/360 통과. 실제 사용자의 이전 실패 제출은 기존 오류 정리 절차에 따라 실패 처리되므로 원본 영상과 이미지로 다시 제출할 수 있다. Firebase Hosting/Rules 및 Python Cloud Run 배포 없음. 기존 EMT/EMT-L 합격 기준 및 로그인 권한 검사 유지.

---

## 2026-12-26 · 로컬 Google Cloud SDK 경로 복구 (미배포)

- 후속 로컬 EMT-L 분석 두 작업에서 인증 명령이 약 0.8초 만에 실패하여 `gcloud auth login` 안내가 표시되었다. 현재 PC의 기존 CLI 인증은 /health HTTP 200으로 정상이며 사용자 저장 PATH와 SDK 표준 설치 경로가 존재했다. 오래된 프로세스 PATH에서 SDK 경로를 제거한 합성 환경에서 동일한 오류를 재현했다.
- `lib/emt-local-auth.ts`가 Windows의 per-user 및 시스템 SDK 설치 경로와 선택적 `EMT_GCLOUD_BIN_DIR`을 탐색하여 자식 CLI 프로세스에만 PATH를 보완한다. Windows PATH 대소문자 충돌을 제거하고 CLI 미발견·로그인 만료·타임아웃 등 오류 안내를 구분한다. 시스템 PATH·계정·Cloud Run IAM 설정은 변경하지 않았다.
- SDK 경로가 제거된 실제 로컬 Node 환경으로 수정 코드가 ID 토큰을 발급하여 비공개 분석 서버 /health HTTP 200 및 healthy를 확인했다. 등록된 자격 증명으로 추가 로그인 없이 인증 가능하다. TypeScript·ESLint 통과, 관련 집중 검사 10/10 및 전체 회귀 검사 359/359 통과(일시적 로컬 Express 네트워크 실패는 단독/전체 재시험 통과). 실제 사용자의 VS Code 프로세스 내부 동작은 재제출로 확인해야 하며, 운영 Firebase 배포 및 학습 기록 변경 없음.

---

## 2026-12-26 · 로컬 EMT/EMT-L 분석 Cloud Run 인증 오류 수정 (미배포)

- 최근 로컬 EMT-L 제출 작업은 새 서버 발급 업로드 및 분석 작업 등록에 성공했으나 Python 분석 호출이 `HTTP 403: Forbidden`으로 실패했다. 권한 없는 Firebase Admin 서비스 계정 및 토큰 없는 호출의 /health가 HTTP 403, 기존 로컬 gcloud 로그인에서 발급한 ID 토큰은 HTTP 200이었다. 이전 로컬 회귀 검증은 비공개 분석 서버의 실제 인증 호출을 포함하지 않았다.
- `lib/emt-local-auth.ts`와 `lib/emt-analysis.ts`에서 npm run dev에 한해 공식 AIO-GI 비공개 분석 서버 주소로 기존 Google Cloud CLI ID 토큰을 자동 발급·전송한다. 만료 전 캐시 및 동시 발급 통합을 적용하고 토큰을 출력/저장하지 않는다. 운영 SSR의 GCE 메타데이터 OIDC 인증 방식은 유지하며 토큰 발급 실패 시 명확한 오류로 처리한다. 로컬 npm start는 `EMT_ANALYSIS_LOCAL_GCLOUD=1`로 같은 인증 경로를 사용할 수 있다. 다른 분석 주소에는 로컬 사용자 토큰을 전송하지 않는다. 사용자 IAM·Cloud Run 공개 권한 변경 없이 해결했다.
- `app/(public)/courses/[category]/page.tsx`에서 정상적으로 전달된 분석 실패 응답은 분석 오류 안내창으로 표시하고 개발 콘솔의 예상 오류 오버레이를 방지한다. EMT와 EMT-L의 실제 평가 기준 및 기존 기록은 유지했다.
- 수정된 로컬 인증 모듈로 실제 Cloud Run /health HTTP 200, 정상 상태 확인. EMT /analyze 및 EMT-L /analyze-emtl에는 영상 없이 빈 요청을 전달하여 각각 HTTP 400(정상 입력 검증 응답)을 확인했다. 이전 실패 작업 상태는 failed 및 업로드 상태 failed이고 기존 오류 정리 작업에 의해 해당 제출 영상이 없는 것으로 확인했다. 원본 영상으로 새로 시행해야 한다. 운영 분석 작업을 다시 생성하거나 파일을 복원/삭제하지 않고 읽기 전용 확인만 수행했다. Firebase 배포 없음.
- 최종 검증: 전체 회귀 테스트 358/358 통과, TypeScript·ESLint 통과, Next.js 15.5.29 로컬 프로덕션 빌드 83/83 통과. 기존 2단계 소유권·업로드 테스트 포함.

---

## 2026-12-26 · 2단계 제출 영상 서버 발급 업로드·소유권 검사 (로컬 구현, 미배포)

- **대용량 업로드:** `lib/private-upload-policy.ts`, `lib/private-upload.ts`, `app/api/private-upload/route.ts`, `lib/client-private-upload.ts`에서 인증한 활성 사용자의 서버 발급 Cloud Storage 재개 가능 세션 URL을 사용한다. 서버가 무작위 ID·소유 UID/이메일·교육주기·모듈·경로·크기·MIME을 서버 전용 Firestore 발급 기록과 Storage 메타데이터에 저장한다. 생성 전제조건 0 및 private ACL, 실제 객체 크기·세대·발급 기록을 검사한다. 클라이언트 긴 업로드는 Hosting 프록시를 경유하지 않으며 8 MiB 단위 전송·재개·진행률 및 사용자별 취소를 지원한다.
- **정상 기능:** 기존 EMT/EMT-L 영상 60 MB, MT·SHT 200 MB, LHT 100 MB 및 영상/이미지 형식 제한을 유지했다. EMT 이미지 검증이 서버가 발급한 정확한 영상 경로를 서명하고 분석 작업에 바인딩한다. EMT/EMT-L 합격 기준, MT/SHT/LHT 업로드 완료 기준, 기존 기타 영상 수료 기준은 변경하지 않았다. 기존 로그 임의 덮어쓰기 방지, 동명이인의 신규 파일 구분, 선택된 계정 이메일 검증을 적용했다. 실패하거나 취소된 새 영상은 소유자·세대 확인 후 정리하고 분석 중/완료된 제출 영상은 사용자 취소로 삭제할 수 없다. 새 합격 이후 동일 UID·이메일의 이전 검증된 EMT 합격 영상만 정리한다. 소유가 불확실한 이전 영상은 이름만으로 자동 삭제하지 않는다.
- **열람:** `/submitted-video` 및 `/api/submitted-video`의 인증형 링크를 이메일과 새 EMT 평가서에 연결했다. 본인, 동일 교육기관 교육자, 관리자 권한만 검사하고 단기 V4 읽기 URL을 발급한다. 다른 학습자·타기관 교육자는 404 처리한다. 과거 제출 파일은 기존 서버 작성 MT/SHT/LHT 로그 또는 합격 EMT 작업의 파일 경로·이메일·병원에서 확인한 자료만 해당 사용자에게 표시하고 소유자가 불명확하거나 충돌하는 경우 관리자에게만 표시한다. 본인·학교 간 역할 검사, 동명이인, 다른 파일 세대와 모듈, 같은 교육주기, 이미 처리 중/제출된 영상 삭제 차단을 테스트했다.
- **관리자 콘텐츠:** 기존 이미지·동영상·문서 등록 및 일반 콘텐츠 목록/상세도 서버 경유로 이관했다. 관리자만 업로드·등록 및 삭제할 수 있고, 등록 사용자가 인증 후 콘텐츠를 열람한다. 브라우저 Firebase Storage 및 Firestore 직접 SDK 초기화와 사용을 제거했다.
- **규칙 및 데이터:** `storage.rules`는 모든 직접 브라우저 Storage 접근을 거부한다. 파일은 기존 Simulator_training/result 경로에 유지하고 `upload_intents` 임시 발급 문서 TTL 7일을 준비하되 정상 제출의 소유권 문서는 파일이 남아 있는 동안 유지한다. 기존 5일 영상 수명주기 준비 JSON은 변경하지 않았다. 실제 동영상 수명주기 설정은 이번 로컬 작업에서 확인하거나 적용하지 않았다.
- **배포 순서:** Hosting/SSR 및 Firestore 인덱스 배포 → 실제 등록 계정의 각 업로드·완료, EMT 분석 및 교육자/소유자 영상 열람 확인 → Storage rules 배포 → 직접 SDK 차단 및 서버 발급 재업로드 확인 → `scripts/prepare-stage2-video-security.ps1` 읽기 전용 점검, 승인 및 검증 후 `-Apply -VerifiedUploadAndDownload`로 기존 제출 영상의 공개 ACL/다운로드 토큰만 제거한다. 기존 발급 서명 링크가 남아 있다면 실제 만료 및 접근 상태를 확인하며 기존의 정식 평가서 및 학습 로그/동영상 파일 본문은 삭제하거나 변경하지 않는다. 사용자 영상의 기존 직접 링크는 권한 정리 이후 인증된 제출 영상 목록을 이용한다.
- **검증 결과:** 전체 합성 및 회귀 테스트 **355/355 통과**(신규 private-upload 7건 포함), TypeScript·ESLint 오류 0건, PowerShell 구문 오류 0건. Next.js 15.5.29 로컬 프로덕션 빌드 83/83 페이지 통과. 로컬 HTTP 확인 10/10: 제출 영상 페이지 200과 업로드/취소/조회/콘텐츠/EMT/MT/SHT/LHT API 미인증 응답 401. 계정/영상 변경 시 UI 상태의 이전 서명 URL을 버리도록 보완했다. 실제 Google Cloud Storage Node SDK를 고립된 로컬 HTTP 서버에 연결하여 재개 가능 세션 발급 헤더·private ACL·생성 전제조건을 검증했다. 합성 데이터로 소유권 및 취소, 기관별/기존 영상 접근, 업로드 재개 및 MT/SHT/LHT 완료 API를 검증했다. 실제 Firebase Storage 및 운영 사용자 인증에 접속하지 않았고 배포·운영 규칙·계정·로그·메일·파일 변경 없음. Firebase Storage Emulator는 로컬 Java 11 환경에서 Firebase CLI 15의 Java 21 요건이 충족되지 않아 사용하지 않았다.

---

## 2026-12-26 · 1단계 평가서·가입·수료 기록 보안 운영 반영 완료

- **운영 릴리스:** Firebase Hosting `cb979ba835384a9d` (2026-12-26 11:00:12 KST), Cloud Run SSR `ssramcgibulletin-00163-dij` ACTIVE 100%, Cloud Build `3fecfc8b-bd78-4e5b-844c-c567e5438c15` SUCCESS. `firebase deploy --only hosting,firestore:indexes --project amcgi-bulletin --non-interactive` 종료 0. Next.js 15.5.29 잠금 파일 SHA256 및 SSR 기존 12개 환경 변수/비밀 연결, 서비스 계정, 메모리, CPU, 540초 시간 제한 일치. Storage 직접 업로드 규칙 및 Python 분석 서버는 변경하지 않았다. Firestore 복합 인덱스 3개 모두 READY, PBL 임시 기록 TTL ACTIVE.
- **평가서 권한:** 새 인증형 목록(/emt-report) 및 다운로드 정상 배포 후 이전 공개 ACL 6건과 1개 평가서의 다운로드 토큰 2개를 제거했다. 이전 공개 URL 6개와 토큰 URL 2개는 모두 200 → 403. 과거 로그의 다른 서명 평가서 링크 4개도 운영 조회 시 403이었다. 평가서 11개 모두 데이터 generation 및 MD5/SHA-256 지문 보존. 미등록 사용자/타 학습자/타기관 교육자 접근 차단, 같은 기관 교육자의 실제 평가서 다운로드는 권한 정리 전후 HTTP 200 및 원본 SHA-256 일치.
- **Auth 및 업로드:** Identity Platform `client.permissions.disabledUserSignup=true`를 적용했다. 직접 가입 시 `ADMIN_ONLY_OPERATION` 거절, 관리자의 신규 등록·기존 등록 계정 비밀번호 로그인은 정상. 기존 Auth 55개 모두 활성 등록 사용자/관리자, 미등록·비활성 활성 Auth 계정 0개. 사용자 명단에서 삭제된 시험 계정은 유효한 ID 토큰 보유 상태에서도 API 403. 등록 시험 계정의 Firebase Client SDK 실제 MP4 업로드·다운로드 바이트 일치·삭제를 가입 차단 전후 각각 확인했다. 실제 운영 사용자 계정의 비밀번호 로그인은 직접 수행하지 않았고 임시 시험 계정으로 동일한 비밀번호 로그인 및 권한 검증을 수행했다. 임시 명단 행, Auth 계정, 영상은 전부 삭제 확인, 메일 발송 없음.
- **기록 보존:** 배포 전후 등록 사용자 55명(legacy patients 14건 별도), Auth UID·이메일·활성 상태 지문 일치. Storage `log/` 1,071개, `log_EGD_Lesion_Dx/` 1,670개 및 평가서 11개 데이터 지문 완전 일치. Firestore `video_watch_times` 5,933건, `emtJobs` 346건 건수 유지. 기존 수료 조건과 평가 기준 유지. 미인증 보호 API 4건 HTTP 401, 인증되었으나 미등록된 계정 보호 API 4건 HTTP 403.
- **후속 범위:** 기존 브라우저 Client SDK 영상 업로드 기능에 필요한 Auth-only Storage 직접 규칙을 유지했다. 현재 운영 Auth 계정은 모두 명단에 등록되어 있고 직접 가입은 차단되었으나 관리자가 표 외 Auth 계정을 별도 생성할 경우 직접 Storage SDK 권한을 별도로 제한하는 작업은 다음 단계(서버 발급 업로드 URL/소유권 규칙)에서 수행한다.
- 배포 증적(비밀 값/의료 평가서 본문 없음): `.local/stage1-security-release-20261226/{deploy.log,before-fingerprints.json,after-fingerprints.json,census-before.json,census-after.json,operational-verification.json}`.

---

## 2026-12-26 · 1단계 추가 보안 감사 대응 (로컬 구현·검증, 미배포)

- 평가서: `lib/emt-report-access.ts`, `app/api/emt-report/route.ts`, `app/(public)/emt-report/page.tsx`에서 로그인한 본인, 소속 교육자, 관리자만 기존 EMT/EMT-L 평가서를 조회한다. EMT 수행 화면에 평가서 조회 버튼을 추가했다. 평가서 본문은 256 KiB 이하 세대 고정 객체만 다운로드하고 공개 URL이나 서명 URL 대신 인증된 다운로드 페이지 주소를 제공한다. `emt-processor`의 새 보고서 링크와 이전 작업 조회의 링크를 전환하며, 이미 보관된 평가서, 작업 및 로그의 내용은 수정하지 않았다.
- 등록 사용자: `api-auth`가 권한 취소를 확인한 Firebase 토큰과 현재 사용자 명단의 활성 상태를 검증한다. 명단의 과거 혼합 대소문자 및 필드 변형과 지정 관리자 예외를 유지한다. 로그인, 사용자 조회, 로그아웃 기록 조회에 공통 권한 검사 적용. 기존 비밀번호 및 주기적 재설정 정책은 변경하지 않았다.
- 수료 무결성: 일반 로그 API는 허용된 CPX 시작, PBL 완료, EGD variation 재생만 서버 생성 형식으로 저장하고 기존 로그를 덮어쓰지 않는다. 동명이인은 이메일 기반 별도 경로로 기록하고 리포트 및 종료 확인에서 동일하게 인식한다. PBL은 공개된 증례의 순차 진행과 교육주기·사용자·개정 버전을 확인하며 7일짜리 임시 진행 근거를 사용한다. 리포트는 다른 모듈의 본문 필드로 EMT/MT/SHT/LHT 등이 잘못 수료되지 않게 실제 로그 파일 구분을 우선한다. 시청 기록은 실제 Storage 영상 및 제목/분류, MP4 헤더의 시작 재생 길이, 서버 경과 시간, 시도별 결정적 문서 ID를 확인한다. 80%, CPX 시작, EGD variation 재생, PBL 최종 단계, EMT/EMT-L 합격, MT/SHT/LHT 업로드라는 기존 조건 및 이전 로그/시청기록의 조회는 유지한다.
- 로컬 검증: `npm test` **348/348 통과**. 신규 평가서 권한, PBL 순차 진행/교육주기/소유자, 타 모듈 수료 위조, 동영상 80% 및 실제 영상 길이 검증을 합성 자료로 확인. `npm run typecheck` 통과, ESLint 및 PowerShell 구문 오류 0건. 최종 Next.js 15.5.29 프로덕션 빌드 통과. 로컬 빌드 실행에서 평가서 페이지 200 및 6개 인증 필수 API의 비로그인 요청 401 확인(7/7).
- 배포 전후 순서: 이 변경을 Hosting 및 Firestore 인덱스(임시 PBL 문서 TTL)와 함께 배포한 후 본인·교육자·관리자 다운로드와 정상 시청/증례 완료를 실제 사이트에서 확인한다. `scripts/prepare-stage1-cloud-security.ps1`은 기본 읽기 전용으로 평가서 공개 ACL·다운로드 토큰·Firebase 직접 가입 설정을 점검하며, 검증 후 별도 승인 시에만 `-Apply -VerifiedReportDownload`로 권한과 가입 설정을 변경한다. 이전 감사에서 발견한 공개 평가서 6건의 실제 ACL은 이번에 변경하지 않았다. 이전 메일의 공개 URL 대신 인증된 평가서 목록(/emt-report)을 통해 확인할 수 있다.
- 남은 범위: 직접 Storage SDK 동영상 업로드/삭제 경로의 기존 Auth-only 규칙은 기존 기능을 보호하기 위해 유지했다. 운영 적용 시 현재 명단과 Auth 간 불일치 계정을 확인하고 필요 시 기존 명단 미러링의 비활성화 방식으로 정리하며, 다음 단계의 서버 위임 업로드 및 소유권 규칙 이관과 함께 직접 접근 제한을 완료한다. 시청 증거는 브라우저의 실제 보고 재생 시간과 서버 시계의 상한을 결합한 방어이며, 직접 확인 없이 사람의 시청 여부 자체까지 판별하는 기능은 아니다. MP4/MOV 헤더가 없는 기타 영상 형식은 별도 서버 길이 판독기 도입 필요. 운영 배포·Auth 설정·ACL·기록 변경·메일 발송 없음.

---

## 2026-12-26 · 3-B단계 Hosting 60초 우회 및 시각화 정리 교육주기 잠금 완료 (로컬 검증 완료·미배포)

- 3-B 변경 전 6개 원본 사본·SHA-256·`ROLLBACK.ps1`을 `.local/audit-phase3b-20261226/`에 보존하고 연말 교육주기 초기화·스케줄러 안정성 보완을 적용했다.
  - **시각화 정리 교육주기 잠금:** `app/api/cleanup-emt-visualization/route.ts`가 토큰 검증 통과 후 `withTrainingCycleWrite` 내부에서 Storage 정리를 수행하도록 변경해, 교육주기 초기화 백업·검증 도중 스케줄러 실행으로 인한 `inventorySha256` 경합을 차단했다.
  - **PC 도우미 60초 프록시 우회:** `lib/training-cycle-helper.ts`와 `scripts/training-cycle-helper.mjs`에 `--api-origin` / `TRAINING_CYCLE_API_ORIGIN` 옵션을 추가해 브라우저 CORS 출처(`appOrigin`)는 기존 Hosting 도메인으로 유지하면서 백엔드 API 호출만 승인된 Cloud Run SSR 직접 URL(`ssramcgibulletin-...run.app`)로 우회할 수 있게 했다. 프록시 HTML 504 오류 응답도 안내 메시지로 안전하게 해석한다.
  - **Cloud Scheduler 60초 우회:** `scripts/setup-cloud-scheduler.ps1`·`setup-cloud-scheduler.sh`가 `CLEANUP_API_URL` 미지정 시 `ssramcgibulletin` Cloud Run 직접 URL을 우선 조회해 `--attempt-deadline=300s`가 Hosting 60초 한도에 절단되지 않게 했다.
- **검증 결과:** `npm run typecheck` 통과, `npm run lint` 통과, `npm test` **343/343 통과**(신규 `tests/audit-phase3b-timeout-lock.test.mjs` 3개 포함), `ROLLBACK.ps1`·`setup-cloud-scheduler.ps1` 구문 오류 0건.
- **미배포/후속 범위:** 3-A·3-B·3-C 변경분은 모두 로컬 검증 완료 상태이며 운영 배포(`firebase deploy --only hosting,firestore:indexes,database`) 및 Git 커밋 전이다. 남은 중기 리팩토링은 EMT Cloud Tasks 이관 및 `courses/[category]/page.tsx`(6,195줄) 모듈 분리다.

---

## 2026-12-26 · 3-C단계 규칙·인덱스·보안 헤더·Artifact Registry 전환 준비 완료 (로컬 검증 완료·미배포)

- 기준 커밋 `91c6a0f85e0e2bfc1e2e7c168b0c909690c9b133` 대비 3-C 변경 전 4개 원본 사본·SHA-256·`ROLLBACK.ps1`을 `.local/audit-phase3c-20261226/`에 보존하고 설정·스크립트를 정비했다.
  - **Firestore 복합 인덱스·RTDB 규칙 편입:** 운영 Firestore 복합 인덱스 현황(`[]`) 확인 후 `emtJobs`(2종) 및 `video_watch_times`(1종) 복합 인덱스를 정의한 `firestore.indexes.json`과 클라이언트 전면 거부 `database.rules.json`을 추가하고 `firebase.json`에 연결했다.
  - **기본 보안 헤더 추가:** `firebase.json` Hosting 전역(`**`)에 `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), geolocation=()`(CPX 음성 마이크 권한 보존)를 추가하고 기존 `/admin` `Cache-Control: no-store, max-age=0`을 유지했다.
  - **`gcr.io` → Artifact Registry 전환 준비:** `python-server/cloudbuild.yaml`, `deploy.ps1`, `deploy.sh`를 `asia-northeast3-docker.pkg.dev/amcgi-bulletin/emt-video-analysis/emt-video-analysis` 대상으로 전환하고 저장소 자동 확인/생성 단계, 컨테이너 Python `unittest` 게이트, `--no-allow-unauthenticated`를 유지했다.
- **검증 결과:** `npm run typecheck` 통과, `npm run lint` 통과, `npm test` **340/340 통과**(신규 `tests/audit-phase3c-infra.test.mjs` 3개 포함), `ROLLBACK.ps1`·`python-server/deploy.ps1` 구문 오류 0건.
- **미배포/후속 범위:** 3-A 및 3-C 변경분은 아직 운영 배포(`firebase deploy --only hosting,firestore:indexes,database`) 및 Git 커밋 전 상태다. 남은 중기 항목은 3-B(Hosting 60초 한도 우회·`cleanup-emt-visualization` 교육주기 잠금), EMT Cloud Tasks 이관, 초대형 페이지 모듈 분리다.

---

## 2026-12-26 · 3-A단계 인증·업로드·메일·시청기록 보안 보완 완료 (로컬 검증 완료·미배포)

- 기준 커밋 `91c6a0f85e0e2bfc1e2e7c168b0c909690c9b133`의 복구 체크포인트(`.local/audit-phase3a-20261226/`, 10개 원본 사본·`baseline.json`·`ROLLBACK.ps1`)를 보존한 뒤 3-A 보안·데이터 무결성 보완을 적용했다.
  - **로그인·평문 비밀번호 검증 제거:** `app/login/page.tsx`가 Firebase Auth(`signInWithEmailAndPassword`)로 먼저 인증한 뒤 비밀번호 없이 ID 토큰으로 `/api/user/verify`를 호출하고, 실패 시 즉시 `signOut`하도록 전환했다. `app/api/user/verify/route.ts`는 `requireUser` 인증을 필수화하고 평문 `비밀번호` 조회·비교를 제거했으며, `users`/`patients` 명단의 활성 상태(`isRosterInactive`) 및 활성 관리자(`isAdminEmail`)만 통과시킨다.
  - **시뮬레이터 완료 로그 무결성:** `app/api/mt-video-upload/route.ts`, `app/api/lht-video-upload/route.ts`, `app/api/sht-video-upload/route.ts`에서 완료 로그 저장 실패 시 200 성공으로 묵살하지 않고 HTTP 500을 반환하도록 수정했다.
  - **교육자 메일 릴레이 차단:** 신규 `lib/simulator-email-guard.ts`를 도입해 `app/api/{emt,mt,lht,sht}-send-email/route.ts` 4곳 모두 제목 CRLF 헤더 인젝션 차단(400), Storage 완료 로그(`log/{직위}-{이름}-{모듈}`) 실존 검증(403, `emt-send-email`의 기존 `jhlee409@gmail.com` 본인 수신 특수 경로 유지), 사용자·모듈별 10분 5회 발송 제한(429)을 적용했다.
  - **시청기록 중복 저장·배치 한도 방어:** `app/api/video/watch-time/save-on-logout/route.ts`가 대소문자 변형 조회를 통합하고 결정적 문서 ID(`final_${doc.id}`)와 200건(400쓰기) 단위 청킹 배치로 동시 이벤트 중복 생성과 Firestore 500쓰기 한도 초과를 차단했다.
- **검증 결과:** `npm run typecheck` 통과, `npm run lint` 통과, `npm test` **337/337 통과**(신규 `tests/audit-phase3a-hardening.test.mjs` 4개 포함), `ROLLBACK.ps1` 구문 오류 0건.
- **미배포/후속 범위:** 3-A 변경분은 아직 운영 Hosting SSR 배포 및 Git 커밋 전 상태다. 남은 중기 항목은 3-B(Hosting 60초 한도 우회·`cleanup-emt-visualization` 교육주기 잠금), 3-C(규칙/인덱스·보안 헤더·Artifact Registry), EMT Cloud Tasks 이관 및 초대형 페이지 모듈 분리다.

---

## 2026-12-26 · 2차 운영 배포 완료 (`emt-video-analysis` Cloud Run 보안 강화 및 비공개 OIDC 전환)

- Cloud Run `emt-video-analysis`에 SSR 런타임 서비스 계정(`481900880726-compute@developer.gserviceaccount.com`)의 `roles/run.invoker`를 선부여한 뒤 Cloud Build로 컨테이너 빌드·내장 Python 단위 테스트(`test_emt_roll_route.py`·`test_emtl_turn_route.py` **16/16 통과**)·배포·트래픽 100% 전환·`allUsers` 공개 접근 제거를 완료했다.
- **운영 배포 식별자 (2026-12-26 09:38~09:47 KST):**
  - Cloud Build: **`73b80197-2914-4f50-8e6e-6cc9b80a9699`** (이미지 다이제스트 `gcr.io/amcgi-bulletin/emt-video-analysis@sha256:9cf21294a67b011c5cc0ec2c29b27603c0021392c84b9e1acf36722843c0925e`)
  - Cloud Run 리비전: 이전 `emt-video-analysis-emt-roll-p95-v1-1210` → 신규 **`emt-video-analysis-00021-trf`** (generation 28, 트래픽 100%, CPU `4`·메모리 `2Gi`·동시성 `1`·최대 인스턴스 `10`·타임아웃 `300s`·Gunicorn `--workers 1`)
  - 환경변수: `EMTL_TRACKING_WORKERS=4`, `ALLOWED_STORAGE_BUCKET=amcgi-bulletin.appspot.com`, `ALLOWED_VIDEO_PREFIX=Simulator_training/EMT/EMT_result/`
  - IAM (`etag: BwZjfrxW-TE=`): `allUsers` 제거 완료, `roles/run.invoker`는 `serviceAccount:481900880726-compute@developer.gserviceaccount.com`만 유지.
- **운영 검증 결과:**
  - 두 Cloud Run URL(`emt-video-analysis-481900880726.asia-northeast3.run.app`, `emt-video-analysis-zgt3jh5alq-du.a.run.app`) 모두 미인증 `GET /health`·`POST /analyze` **HTTP 403** 차단.
  - OIDC ID 토큰 인증 `GET /health` **HTTP 200**, 와일드카드 `Access-Control-Allow-Origin` 헤더 없음, 현행 판정 프로필(`emt-roll-p95-60hz-v1` P95≥18.410575358114013°/초, `emtl-turn50-60hz-v1` ≤3.58) 일치 확인.
  - 인증된 `POST /analyze` 비허용 버킷·`secret/` 접두사 및 `POST /analyze-emtl` `secret/` 접두사 요청 모두 **HTTP 403** 차단 확인.
  - 증적 및 롤백 스냅샷: `.local/cloudrun-release-20261226-emt/`(`before-service.json`, `before-iam.json`, `after-service.json`, `after-iam.json`, `post-deploy-verification.json`).
- **남은 확인 항목:** 실제 로그인 세션(`https://amcgi-bulletin.web.app`)에서의 브라우저 화면 및 EMT/EMT-L 실제 영상 제출·분석 종단 확인은 운영 실사용 점검으로 남아 있다.

---

## 2026-12-26 · 1·2단계 보안·규칙·연계 보완 1차 운영 배포 완료 (Hosting SSR + Firestore/Storage 규칙)

- `firestore.rules`를 현행 운영과 동일한 전면 차단(안 A, 컴파일 오류 0·경고 0)으로 확정하고, `storage.rules`의 비ASCII 한글 경로 구문(`match /이전_log/...`) 제거 후 dry-run 컴파일 통과 및 전체 검사(`npm run typecheck`, `npm run lint`, `npm test` **333/333**) 통과를 확인한 뒤 1차 운영 배포를 완료했다.
- **운영 배포 식별자 (2026-12-26 09:21~09:30 KST):**
  - Firestore 규칙: `98010663-e8d3-4ff9-a99c-3685bdef427e` → **`3f1f0a80-a190-414e-a5e1-b5055432fb4b`** (전면 차단 안 A)
  - Storage 규칙: `f954cddf-61ac-4670-a74d-52cfd3742059` → **`7263bf91-0fbc-408b-95e0-a71942d016e7`** (기본 거부 + 시뮬레이터 제출 영상·`contents/` 허용)
  - Hosting / SSR: 이전 `ssramcgibulletin-00159-boz`(`fh-e78fa91df8913767`) → 신규 **`ssramcgibulletin-00161-nan`**(`fh-a2459d9cb1b3fc82`, 100% 트래픽, Next.js 15.5.29 정적 페이지 76/76)
- **배포 전후 무결성 대조:** `ssramcgibulletin`의 환경변수·시크릿 **12/12 전체 해시·바인딩 일치(`envDiff: []`)**, `__FIREBASE_DEFAULTS__`·`EMT_IMAGE_VALIDATION_SECRET`·`EGD_PATIENT_VAULT_MASTER_KEY` 보존, 서비스 계정(`481900880726-compute@developer.gserviceaccount.com`)·메모리 `2Gi`·타임아웃 `540s`·동시성 `80`·`package-lock.json` SHA-256 일치.
- **운영 HTTP·보안 검증 (9/9):** `/login` HTTP 200, `/admin` HTTP 200(`no-store, max-age=0`), 미인증 보호 API 5종(`/api/admin/automatic-education`, `/api/admin/egd-patient-vault-key`, `/api/egd-dx-images`, `/api/log/create`, `/api/emt-upload`) 모두 HTTP 401, 미인증 Firebase Storage REST `/log/` 목록·읽기 모두 **HTTP 403** 차단 확인. 운영 `training_cycle`(`active`/`initial`/`2026`) 및 `administrator_roles` 불변. 증적: `.local/hosting-release-20261226-audit-phase1-2/post-deploy-verification.json`.
- **미배포/후속 범위:** `python-server`(`emt-video-analysis`) Cloud Run 배포 및 `--no-allow-unauthenticated` 전환은 2차 작업으로 남아 있다(`481900880726-compute@developer.gserviceaccount.com`에 명시적 `roles/run.invoker` 부여 후 배포·전환). 실제 로그인 세션에서의 브라우저 화면·EMT 제출 확인은 별도 점검 대상이다.

---

## 2026-12-26 · 2단계(2-A/2-B/2-C) 보안·규칙·Cloud Run 연계 단계적 보완 완료 (로컬 검증 완료·미배포)

- 기존 클라이언트 화면과 API 계약을 보존하면서 2단계 보안·규칙·Cloud Run 연계 보완을 3개 하위 단계로 분리 적용하고 단계별 복구 체크포인트와 회귀 테스트 16개를 추가했다.
  - **2-A (API 권한·수료 위조 차단, 복구 `.local/audit-phase2a-20261226/`):**
    - `lib/verified-user-profile.ts`(대소문자·이메일 4필드 조회 및 비활성 계정 차단), `lib/api-auth.ts`(`requireInstructor` 비활성 교육자 차단).
    - `app/api/log/create/route.ts`(CPX·F2 PBL·EGD variation 3종 화이트리스트 + 본인 프로필 접두사 강제로 EMT/MT/SHT/LHT 수료 위조 및 타인 덮어쓰기 차단), `app/api/video/watch-time/route.ts`(서버 프로필 강제 + 미등록 관리자 폴백).
    - `app/api/learning/logout-status/route.ts`(`checkRevoked: true`, 잘못된 토큰 401, 타인 로그 존재 오라클 제거), `app/api/admin/delete-content/route.ts`(Firestore `contents/{id}`의 정본 `contents/` 경로만 삭제), `app/api/admin/auth-restore/route.ts`(`recordKey` 경로 검증·`crypto.randomBytes`), `app/api/admin/patients/route.ts`·`batch-delete/route.ts`(트랜잭션 500쓰기 한도 이하로 상한 조정: 450/200).
    - 신규 테스트: `tests/audit-phase2a-auth.test.mjs`.
  - **2-B (Firebase 규칙 및 패키징 정비, 복구 `.local/audit-phase2b-20261226/`):**
    - `storage.rules`: 기본 거부(`allow read, write: if false`)로 전환하고 `log/**`, `secret/**`, `이전_log/**`, `EGD_Dx_training/**`, `log_EGD_Lesion_Dx/**` 및 모든 비허용 경로 차단. 현행 클라이언트 업로드 2경로(`Simulator_training/{MT|SHT|LHT|EMT}/{module}_result/` 영상 확장자·350MB 상한, `contents/{image|video|document}/` 500MB 상한·삭제 차단)만 유지.
    - `firestore.rules` 신규 작성 및 `firebase.json` 연결: `users`/`patients`/`admin_jobs/**`/`emtJobs`/`video_watch_times` 등 모든 서버 전용 컬렉션 전면 차단, 클라이언트 SDK 사용처인 `contents/{contentId}`만 인증 읽기 + `admin_jobs/administrator_roles` 기반 관리자 엄격 스키마 생성 허용(수정·삭제 차단).
    - `.firebaseignore` 및 `firebase.json`에 `secret/**`, `expert_videos/**`, `.local/**` 제외 추가.
    - 신규 테스트: `tests/audit-phase2b-rules.test.mjs`, `tests/egd-review.test.mjs` 규칙 검증 갱신.
  - **2-C (Cloud Run OIDC·`emtJobs` 고착 복구·`makePublic()` 제거, 복구 `.local/audit-phase2c-20261226/`):**
    - `lib/training-cycle.ts`·`lib/training-cycle-backup.ts`·`app/api/admin/training-cycle/route.ts`: 20분 초과 고아 `pending`/`processing` `emtJobs`가 교육주기 초기화를 영구 차단하지 않도록 `isActiveEmtJob` 도입.
    - `app/api/emt-job-status/route.ts`: 10분 초과 무응답 작업 자동 `failed` 전환 및 안내 반환.
    - `app/api/admin/delete-submitted-videos/route.ts`: `withTrainingCycleWrite` 잠금, 강의/시범(`demo`/`lecture`/강의/시범/모범) 파일 보호, `ifGenerationMatch` 조건부 삭제.
    - `lib/emt-processor.ts`: 평가서 Signed URL 7일(V4 한도) 전환 및 `makePublic()` 폴백 제거, 합격 완료 로그 저장 실패 시 예외 전파.
    - `lib/emt-analysis.ts`: Cloud Run 실행 시 GCE 메타데이터 서버에서 OIDC ID 토큰 자동 발급·`Authorization: Bearer` 첨부(로컬/목 테스트 호환).
    - `python-server/app.py`·`cloudbuild.yaml`·`deploy.ps1`·`deploy.sh`: 기본 와일드카드 `CORS(app)` 제거, `ALLOWED_STORAGE_BUCKET`·`ALLOWED_VIDEO_PREFIX`·`MAX_VIDEO_DOWNLOAD_BYTES`(500MB) 적용, `blob.make_public()` 제거.
    - 신규 테스트: `tests/audit-phase2c-cloudrun.test.mjs`.
- 검증 결과: `npm run typecheck` 통과, `npm run lint` 통과, `npm test` **333/333 통과**, `npm run build` 정적 페이지 **76/76** 통과. 각 단계별 `ROLLBACK.ps1` 구문 오류 0건. 운영 Firebase Hosting·Rules·Cloud Run 배포는 수행하지 않았으며, 규칙 배포 전 `firebase deploy --only firestore:rules,storage --dry-run` 및 Cloud Run OIDC 전환 순서(SSR 배포 → `roles/run.invoker` 부여 → Python `--no-allow-unauthenticated` 전환) 확인이 필요하다.

---

## 2026-12-26 · 1단계 저위험 안전 보완 및 회귀 테스트 반영 (로컬 검증 완료·미배포)

- Firebase·Cloud Run 연계 및 보안 점검에서 식별한 기능 영향이 가장 낮은 1단계 보완 항목 14개 파일을 수정하고 신규 회귀 테스트(`tests/audit-phase1-safety.test.mjs`)를 추가했다.
  - 클라이언트 안정성·XSS 방어: `app/(public)/courses/[category]/page.tsx`(EMT 폴링 루프 `setTimeout` Promise 체이닝 보정), `app/(public)/instructor/page.tsx`(레포트 팝업 `document.write` 셀·시각 HTML 이스케이프), `components/AuthProvider.tsx`(관리자 권한 폴링 시 단발 5xx/네트워크 오류 즉시 퇴출 완화·401/403 및 초기 검증 fail-closed 유지).
  - Firebase Admin·Storage·자동교육 안정화: `lib/firebase-admin.ts`(Cloud Run 분기 `databaseURL` 전달·`FIREBASE_STORAGE_BUCKET` 우선순위 통일·`initializationError` 영구 캐시 제거), `app/api/egd-dx-docx-content/route.ts`·`app/api/nvugib-case/route.ts`(`file.getMetadata()` 기반 다운로드 전 용량·세대 검사), `app/api/cleanup-emt-visualization/route.ts`(인증 선검사·`timingSafeEqual`·목록 `timeCreated` 재사용), `lib/automatic-education-delivery.ts`(시스템적 SMTP 인증/연결 오류 시 남은 미청구 메일 `uncertain` 오염 차단).
  - EMT/EMT-L 및 Python Cloud Run 정합화: `lib/emt-analysis.ts`(Cloud Run URL 끝 슬래시 제거·EMT-L 프로필/임계값 엄격 검증 및 추적 필드 유지), `lib/emt-processor.ts`(EMT-L 합격 로그 `turn50` 지표 기록), `app/api/emt-upload/route.ts`(500 응답 스택트레이스 제거·멱등성 이메일 대소문자 무시), `python-server/Dockerfile`(`--workers 1`), `python-server/deploy.sh`(`set -euo pipefail`), `python-server/app.py`(고정 안전 임시 파일명·`isAdmin is True` 엄격 검사·`EMTL_TRACKING_WORKERS` 서버 오류 분리).
- 검증 결과: `npm run typecheck` 통과, `npm run lint` 통과, `npm test` **317/317 통과**, `npm run build` 정적 페이지 **76/76** 통과. 로컬 Python 런타임 부재로 `python-server` 단위 테스트는 정적 검증에 한정했으며 운영 Firebase Hosting/Cloud Run 배포 및 운영 데이터 변경은 수행하지 않았다.
- 복구 조치: 기준 커밋 `847a4c968225c4ff29c513b45284f3936db07a4a`의 변경 전 16개 원본 사본·SHA-256 매니페스트·원클릭 복구 스크립트를 `.local/audit-phase1-20261226/`(`baseline.json`, `before/`, `ROLLBACK.ps1`)에 보존했다.
- 다음 단계: 2단계 보안/인프라 경계 보완(`storage.rules` 비클라이언트 경로 차단 및 `firestore.rules` 저장소 편입, `/api/log/create` 화이트리스트 제한, Python Cloud Run OIDC 인증, EMT 비동기 구조 및 Hosting 60초 한도 해소)을 항목별 격리 검증 후 순차 적용 예정.

---

## 2026-12-25 · 두 자리 월 표시 및 환자 ID 연동 최종 운영 점검

- 월 선택 및 학습 증례 코드 표시, 월별 리포트 제목을 두 자리로 통일했다. 이전 월명으로 요청해도 최신 실제 저장 파일명으로 해석하도록 보완하고, 교육 이수 키·사진 해시·교육 목표 집계의 이전 값은 호환했다. 자동교육 리포트는 한 자리·두 자리 월 제목을 모두 인식한다.
- Firebase 04~09월 코드 387개가 기존 내용·교육 연도 및 정식명 메타데이터 그대로 새 이름으로 이전됐다. 10~14월 및 폴더 표식·학습 로그는 유지했다. 환자 관리자 인증 키 API와 전용 Secret Manager 바인딩을 보존하고 미인증 요청 HTTP 401, 로그인 HTTP 200을 확인했다.
- 전체 웹 테스트 309/309, 타입 검사·린트 통과, 운영 SSR `ssramcgibulletin-00157-woy` 배포. 교육 기록 Firestore와 비대상 Storage 지문 불변. [운영 검증](docs/EGD_MONTH_PATIENT_FINAL_20261225.json)

---

## 2026-12-25 · 동기화 사본의 새 PC 관리자 인증 조회 검증

빈 Windows 프로필을 모사하고 동기화된 합성 환자 금고 사본을 사용했다. 새 PC용 비밀번호 설정 없이 신규 환자 정보를 등록하고 이전 증례와 신규 증례를 각각 실제 AIO-GI 관리자 로그인 후 정상 조회했다. 검사일·ID 일치 및 자동 일련번호 _01에서 _02로의 연결을 확인했다. 교육 Storage와 조회 범위 Firestore 지문 동일. 물리 PC·OneDrive 다운로드 자체는 검증하지 않았다. 운영 코드나 배포 변경 없음.

---

## 2026-12-25 · EGD 환자 정보 실제 관리자 인증 종단 검증

내시경이미지관리 정본을 합성 시험 저장소에서 실행하여 실제 AIO-GI 관리자 인증으로 최초 금고를 만들고 이후 환자 ID를 비밀번호 없이 등록했다. ID 찾기에서 다시 실제 관리자 인증 후 합성 ID·검사 날짜·일련번호가 일치함을 확인했다. 교육 Storage 및 검증 범위 Firestore의 이전 지문이 동일하며 앱·서버 소스 및 배포는 변경하지 않았다.

---

## 2026-12-25 · EGD 환자 정보 관리자 인증 연동 운영 배포

- `app/api/admin/egd-patient-vault-key/route.ts`, `lib/egd-patient-vault-key.ts`, 해당 회귀검사 및 전용 Secret Manager 키 서비스 연결을 추가했다. 관리자 확인에 기존 Firebase Auth와 관리자 명단을 사용한다. 키 발급은 유효한 최근 비밀번호 로그인과 현재 관리자에 한정되며 로그·학습 성적·증례 파일에는 쓰지 않는다.
- 전체 웹 테스트 307/307, 타입·린트 통과, 정적 빌드 76/76. 운영 SSR `ssramcgibulletin-00155-geg` 배포 완료. 이전 `ssramcgibulletin-00153-sis`의 기존 환경 11개 및 서비스 설정 보존, 독립 환자 금고 키 연결 추가. 로그인 HTTP 200, 미인증 환자 금고 키 API HTTP 401, Storage와 검증 범위 Firestore 지문 동일.
- 환자 ID·검사일·암호문은 내시경이미지관리의 로컬 암호화 자료로 보관한다. 이전 암호화 자료는 데스크톱에서 사용자가 인증하고 이전한다. AIO-GI 교육주기 초기화 및 증례 Storage에는 영향이 없다.
- [운영 검증 보고서](docs/EGD_PATIENT_ADMIN_AUTH_20261225.json)

---

## 2026-12-25 · EGD 수정 답변 게시 및 최종 완결성 확인

- 내시경이미지관리에서 F2 9월 7번 증례의 최종 진단을 EGC-IIa로 수정했다. `9월_sto_05_2.docx` 로컬 코드와 Firebase `EGD_Dx_training/09월/F2/instructions/`의 답변 한 객체를 복구 백업 후 교체했다. 나머지 게시 객체의 지문은 동일하고 696개 교육 파일이 현재 로컬 코드와 일치한다. AIO-GI 코드와 교육주기·학습기록은 이 작업에서 수정하지 않았다.
- 정본 내시경이미지관리의 실제 운영 저장소 완결성 점검 결과 오류 0건, `1원본` 크롭 유사 후보 경고 3건이다. 232개 배정과 선택 PNG·질문·답변이 일치하고 파일명·level·분포통계는 정상이다. TIFF 축소 미리보기 12개 경고는 개선되었다. 남은 원본 후보 3쌍은 사용자 결정에 따라 보존한다.
- 이 기록은 EGD 교육 자료 게시 및 데스크톱 도구의 후속 검증 결과이다.

---

## 2026-12-25 · 네 경로 통합 점검 및 효율화

- 배정 232건(F1 128, F2 104), 활성 선택 PNG 232개 및 질문·답변 완결 232건, 22/22 월·연차의 네 폴더와 매칭표가 일치한다. 구조·파일명·통계·배정 오류 0건. 현재 폴더와 실행 경로 검사 통과, 활성 소스의 이전 경로 참조 0건. Firebase 증례 696개는 읽기 전용 전송 계획에서 모두 재사용으로 확인했다(추가·삭제 0).
- 동일 SHA-256 이미지 비교는 현재 원본 133개 중 중복 1쌍, 활성 선택 232개 중 0쌍이다. 앞선 같은 입력 자료의 전수 이미지 비교에서는 크롭 유사 후보 3쌍, 다중 프레임 12개가 있었다. 크롭 후보나 진단 내용의 EGC-IIa / 답변 EGC 0-IIa+c 차이는 확인 후 판단할 사항으로 보존했다.
- 웹의 F1/F2 복합 조회는 동일 Storage 루트 목록 읽기를 2회에서 1회로 줄였다. 실자료 읽기 전용 대조로 증례 232건, 이름·메타데이터 및 역할별 공개 범위가 동일함을 확인했다. 단일 측정은 1,305ms → 286ms였고 실행 환경에 따라 달라질 수 있다. 전체 웹 테스트 304/304와 타입·린트 및 빌드 76/76 통과. 내시경이미지관리 EXE와 소스는 기존 검증 정본 유지.
- 운영 웹 배포 상태: Hosting/SSR ssramcgibulletin-00151-qac (100% 전환), 로그인 HTTP 200, 미인증 조회 HTTP 401. 운영 증례·원장·학습기록 검증: 운영 로컬 원장·선택 파일·코드 및 원본 인벤토리, Firebase Storage 증례·로그와 Firestore 조회 대상 학습기록·월별 목표·교육주기 전후 지문 동일.
- 재생성 가능한 비활성 파일 정리: 31,758개 / 1,193,230,021바이트의 배포 임시본을 정리했다. 실제 교육 파일·복구 자료·실행 파일·이력 자료를 보존했다.
- 변경 파일은 AIO-GI의 `lib/egd-completion-storage.ts`, `lib/egd-review-server.ts`, `app/api/admin/automatic-education/route.ts` 및 관련 회귀검사 3개, 양측 운영 지침과 기록 문서, 두 자료 폴더의 README이다.
- 남은 사항은 원본의 중복 1쌍과 기존 크롭 후보·다중 프레임 자료의 수동 확인, 진단 표현의 검토이다. 이번 점검에서는 운영 사진·DOCX·배정을 변경하지 않았다.

[통합 검증 보고서](docs/FOUR_ROOT_AUDIT_20261225.json)

---

## 2026-12-25 · 두 프로젝트 최종 교차 점검

- 내시경이미지관리 개발 소스 및 정식 설치 EXE 각각 1595/1595, AIO-GI 304/304 및 TypeScript·린트 검사 통과. AIO-GI 운영 서버는 ssramcgibulletin-00147-waj 그대로이며 이번 정비 중 다시 배포하지 않았다. 별도 Python 시뮬레이터 서비스는 이번 EGD 연계 정비의 회귀검사 범위에 포함하지 않았다.
- 실제 월별 배정 F1 128건·F2 104건·총 232건, 22/22 월·연차의 네 출력 폴더와 매칭표 확인. 실제 Firebase 읽기 전용 비교에서 증례 객체 696개 재사용, 신규 전송 0, 삭제 0. 정식 파일명·역할별 복습 공개 정책도 운영 목록에 적용하여 대조했다.
- 완결성 전수 확인 결과는 경고 15건, 오류 1건이다. 세부 분류는 crop_candidate 3건, multi_frame_image 12건, duplicate_photo 1건이다. 동일 이미지 오류 1쌍은 원본 폴더의 SHA-256 완전 일치이며 활성 선택 폴더·월별 배정에서 확정 중복은 없었다. 크롭 유사 후보 3쌍은 확정 중복이 아니며 다중 프레임 이미지 12개는 등록에 쓰는 첫 프레임만 비교했다. 사진 유사 후보 및 다른 검사 경고는 운영 자료에서 수동 검토할 대상으로 남기고 자동 변경하지 않았다.
- 운영 관리표, 선택 자료 771개와 코드/보관 트리 2710개는 SHA-256, 원본 목록 133개는 경로·크기·수정시각으로 전후 동일함을 확인했다. Firebase 증례·Storage 학습 로그, Firestore 조회 대상 기록·월별 목표 및 교육주기의 전후 내용 지문, 서버 설정도 동일했다. 실제 전송·전체증례삭제·교육주기 초기화는 실행하지 않았다.
- 재생성 가능한 비활성 Firebase 배포 임시본, Next 개발 빌드 및 관리자 Python 바이트코드 캐시만 31,947개 / 1,383,802,903바이트 정리했다. 실제 배포에 사용 중인 빌드와 실행 파일, 소스, 설정, 회귀검사·복구 자료는 보존했다.
- 향후 개발은 위 통합 운영 원칙과 최신 결정 사항을 기준으로 한다. 운영 자료 수정은 별도 의사 결정이 필요하다. 검증 보고서는 아래 링크에 보존한다.

[검증 보고서](docs/FINAL_CROSS_PROJECT_AUDIT_20261225.json)

---

## 2026-12-25 · 과정 범위 운영 로그인 후 확인 완료

- 실제 관리자 로그인으로 F1 과정 현재 12월 12개 증례, 이전 월 복습 04~11월만 표시됨을 확인했다. 별도 F1 복습 그룹 없음.
- F2 과정 현재 12월 8개 증례 및 별도 F1 복습 04~14월 11개월 전체 확인. F1 14월(02월) 복습 증례 11개 썸네일 모두 실제 로딩 및 수료 실적 제외 안내 확인.
- 화면 확인 후 Storage 증례·로그와 Firestore 학습기록·월별 목표·교육주기의 지문이 배포 직후와 일치했다. 실제 초기화 또는 수료 요청 없음.
- 이전 배포 기록에서 남아 있던 운영 인증 화면 후속 확인을 완료했다. 코드 변경 없음.

---

## 2026-12-25 · F1 과정 범위 및 F2 F1 연중 복습 운영 수정

- 운영 관리자 계정으로 F1 과정을 열었을 때 계정 직위 기본값으로 F2 목록과 F1 참고 그룹이 표시되는 현상을 재현했다. CoursePage가 요청 연차를 전송하고 API가 인증된 직위와 함께 과정 범위를 판정하도록 수정했다. F1 과정은 관리자·교육자·F2가 열어도 현재 교육주기의 F1 목록만 표시하며 상위 직위의 F1 열람은 수료 대상에서 제외한다. F1 학습자가 F2 목록을 요청하면 403으로 거부한다.
- 사용자의 추가 요구에 따라 F2 과정의 F1 복습을 04~14월 11개월 오름차순으로 제공한다. 최신 F1 게시분을 정식명과 썸네일로 제공하고, F1 참고 자료의 연중 열람은 수료 실적에서 제외한다. 미게시 월은 빈 목록이며, F2 본인 및 F1 학습자의 미래 학습 월 제한과 새 교육주기 공개 경계를 유지한다.
- 합성 Chrome에서 네 직위의 F1 과정 및 세 직위의 F2 과정, 14월 F1 답변 3건, F1의 F2 접근 거부를 검증했다. 수료 POST 0건. 전체 304/304, 정본 집중 12/12, 타입·린트 통과, Hosting 빌드 76/76.
- 실제 게시 목록을 읽기 전용으로 대조한 결과 F1 128건(04~14월 전체), F2 104건. F1 별도 참조 0건, F2·관리자·교육자는 F1 128건 복습 가능. 운영 Hosting 및 SSR ssramcgibulletin-00147-waj 배포 완료, 100% 트래픽 전환과 환경·설정 및 비밀 연결 보존. 운영 로그인 화면 200 및 미인증 API 401 확인. 배포 직후 계정이 로그아웃 상태여서 실제 재로그인 후 목록 화면은 확인하지 못했다.
- 운영 Storage 증례 232건 696파일·일반 로그 1070개·EGD 로그 1670개 등, Firestore 시청기록 5930개·목표 18개 및 교육주기 문서의 배포 전후 지문 동일. 실제 초기화·수료·증례 수정 없음. 근거: egd-course-scope-20261225/verification-summary.json.

---

## 2026-12-25 · 새 교육주기 4월 공개·수료 경계 운영 배포

- 검증된 후보의 8개 소스·검사 파일 및 관련 지침·README·초기화 문서 3개를 정본에 반영했다. 다른 app/components/lib/types/tests/scripts 소스 지문 차이 0. 정본 전체 302/302, 타입·린트 검사 통과, Hosting 웹 빌드 76/76.
- 한국 시간 3월 30일까지 새 본인 과정 숨김, 3월 31일 수동 게시된 4월 증례 미리보기, 4월 1일 활성 교육주기의 일반 F1·F2 수료 시작. F2·관리자·교육자는 이전 F1 월별 복습을 유지한다. 미게시 증례는 빈 목록을 표시한다. 자동 업로드 없음.
- 실제 Firebase Hosting 및 SSR ssramcgibulletin-00145-yan 배포 완료. 이전 00143-qus에서 100% 트래픽 전환, 11개 환경 연결 및 서비스 설정·관리 비밀 연결 보존 확인. Storage 규칙 변경 없음.
- 운영 관리자 로그인 화면에서 새 월 선택 안내, 현재 12월 F2 코드 버튼 8개, 기존 11월 썸네일 11개 및 F1 복습 옵션 확인. 운영 실제 로그인 응답 200, 미인증 증례 및 초기화 상태 API 401.
- 기존 232증례 696파일·폴더 표시 78개, EGD 수료로그 1670개, 일반로그 1070개, 시뮬레이터 결과 파일의 내용·세대·메타데이터 지문 모두 배포 전후 동일하다. 정식명 연결 232개 모두 유지. Firestore 기존 시청기록 5930개·분석 342개·사용자 55개·환자 14개 및 월별 목표 18개 문서와 교육주기 문서의 내용·갱신시각 지문 역시 동일하다.
- 실제 교육주기 초기화 및 수료 요청을 실행하지 않았다. 기존 교육주기 2026, active, initial 유지. 3월/4월의 날짜 전환은 앞선 시험 환경에서 검증한 동작이며 운영 시간을 변경하지 않았다. 배포 증거는 egd-cycle-april-live-20261225/verification-summary.json에 보존했다.

---

## 2026-12-25 · 4월 교육 시작 정책 시험 후보 검증

- 실제 운영 정본을 복제한 격리 후보에서 3월 30일까지 본인 과정 숨김, 3월 31일 새 교육연도의 수동 게시 4월 증례 미리보기, 4월 1일부터 일반 F1·F2 수료 기록을 구현했다. F2·관리자·교육자의 이전 F1 복습 유지.
- 전체 302/302, 타입·린트 통과, 빌드 76/76. 모의 교육주기 초기화 후 교육 증례 파일 66개 지문 동일. Chrome 날짜 3개 × 직위 4종 및 추가 10개, 직접 접근·수료 거부 검증 완료. 운영 데이터, 코드 및 배포는 이번 시험에서 변경하지 않았다. 사용자 승인 후 정본 적용 예정.
- 시험 후보 및 근거는 egd-cycle-april-20261225/web/PROJECT_STATUS.md 및 qa-cycle-fixture/result.json에 보존했다.

---

## 2026-12-25 · 마감월 복습 질문·답변 및 성적 불변 시험

- 현재 운영과 동일한 CoursePage 소스의 SHA-256을 대조하고 합성 계정·Storage·Firestore를 사용하는 로컬 시험 브라우저를 구성했다. 실제 질문·답변 렌더링과 수료 정책, 리포트·월별 목표·자동교육 판정 코드를 사용했다.
- F2 11월의 미수료 증례와 이미 수료한 증례, F1 11월 복습 증례 총 3건을 썸네일 클릭으로 열고 질문과 '답변 보기 (실적 제외)'로 답변을 확인한 뒤 목록으로 돌아왔다.
- 복습 과정의 수료 POST 0건, 저장 0건. 기존 로그 2개 전부 원문·타임스탬프 일치, 리포트와 마감 목표 동일. F2 11월 성적 1/2건·미수료 유지.
- 지난달 증례 3개에 직접 수료 요청을 보내도 모든 요청 HTTP 403, 저장 0건, 동일 성적이다. 양성 대조로 시험 계정 현재 12월의 수료 요청은 0→1건 정상 기록, 11월은 1/2건 그대로 유지되었다.
- 운영 Firebase와 운영 계정은 사용하지 않았고 소스 및 배포 변경 없음. 시험 서버 종료. 상세 결과는 격리 시험판 qa-review-fixture/result.json에 기록했다.

---

## 2026-12-25 · 실제 관리자 계정 브라우저 검증

- F2 디폴트 현재 12월 코드 버튼 8개, 이전 04~11월, F1 복습 04~12월 확인. 미래 13·14월 미표시. 현재 월 복귀 시 코드 버튼 8개 재표시.
- F2 11월 정식명 썸네일 11개 이미지 로딩 확인. 우클릭 확대의 이미지 영역 가로 폭은 447.671875px에서 1343.015625px(3배)이며 세로는 화면 높이 제한에 따른다. 원본 사진 로딩 및 닫기 확인.
- 정식명 부분검색: STO malignancy 2/11, adenoca 2/11, 존재하지 않는 검색어 0/11 및 빈 목록 안내. F1 04월 복습 13개 목록과 실제 썸네일 로딩 확인.
- Storage 및 Firestore의 최종 배포 지문과 후속 브라우저 검증 직후 지문이 완전히 일치했다. 기존 232증례 696개 파일, EGD 수료 로그 1670개, 일반 로그 1070개, 시청 기록 5930개 및 기존 조회 범위의 다른 기록·교육주기 상태를 유지했다. 진행/수료/초기화 버튼 사용 없음.
- 운영 코드 변경 없음. 위 항목의 실제 관리자 UI 검증 완료.

---

## 2026-12-25 · EGD 월별 복습 운영 배포 완료

- 월 선택, 현재 월 코드 버튼, 지난 월 정식명 대형 썸네일·우클릭 3배, 부분검색, 직위별 F1 복습 권한 및 미래 월 제한을 정본에 적용했다.
- 웹 300/300, 타입·린트 통과, 빌드 76/76. Firebase Hosting 및 SSR ssramcgibulletin-00143-qus에 100% 트래픽을 배포했고 11개 환경 연결·설정과 실제 appspot Storage 규칙을 검증했다. 운영 로그인 화면 HTTP 200과 미인증 보호 API 401 확인. 후속 실제 관리자 로그인 화면에서 EGD 월 선택, 썸네일, 확대, 정식명 검색을 확인했다.
- 실제 232증례에 정식명 매칭 메타데이터를 보완하고 기존 696개 파일의 내용·generation과 폴더 표시 78개의 존재를 유지했다. 최종 Storage 지문은 메타데이터 갱신 직후와 일치한다. 기존 EGD 수료 로그 1670개, 일반 로그 1070개, 시뮬레이터 결과도 배포 전후 일치한다.
- Firestore 기존 5930개 시청기록·342개 분석 작업·55개 사용자·14개 환자 문서와 교육주기 문서의 지문을 전후 대조하여 변경이 없음을 확인했다. 마감 분모 보존용 신규 월별 목표 18개(마감 16, 현재 2)를 추가했다. 이미 기록된 학습 실적과 교육주기 상태는 그대로다.
- PC 학습성과 백업 도우미 버전 2와 지정 경로 상태 정상. 교육주기 초기화 실행 없음. 운영 증례의 전체 삭제 없음. 실제 로그인 계정의 월 선택 화면 후속 확인을 완료했다.
- 최종 집계 근거: 내시경이미지관리 개발자용자료/reports/egd-review-live-20261225/verification-summary.json.

---

## 시험 후보 · 월 선택과 정식명 부분검색 재확인

- 자기 교육주기의 04월부터 현재 월까지 선택할 수 있고 미게시 이전 월은 빈 목록으로 표시한다. 교육주기 초기화 직후에는 이전 자기 과정 목록을 비운다. 현재 교육주기의 미래 월은 서버 권한 및 목록 생성에서 제외하며 F2·관리자·교육자의 F1 참고 자료에도 같은 제한을 적용한다. 직전 교육주기의 F1 월별 최신 게시 자료는 복습으로 계속 열람할 수 있다.
- 현재 월은 코드 버튼, 이전 월은 정식명 대형 카드로 표시한다. 정식 파일명에 대한 공백 구분·대소문자 무관 부분 일치 검색을 목록·이동에 동일하게 적용한다. Chrome 실측 336.97px→1010.91px(3배), 검색 및 미래 월 제외 포함 10/10 통과. 웹 정책 집중 8/8, 전체 웹 300/300 및 최종 빌드 76/76 통과.
- 운영 사이트와 Firebase는 이 확인 작업에서 변경하지 않았다.

---

## EGD 월별 학습·누적 복습 — 격리 시험 후보

- 현재 월은 코드명 버튼, 이전 월은 정식 파일명 대형 썸네일과 우클릭 3배 확대, 클릭 증례 진입을 제공한다. F2·관리자·교육자는 최신 F1 월별 복습 그룹도 이용한다.
- 교육주기 초기화 후 14월(02월) 코드 버튼만 기본으로 제공하고 이전 자기 과정 목록을 초기화한다. Firebase 증례의 물리적 삭제는 수행하지 않는다. F1 복습 범위를 보존한다. 한국 시간 월마감 후 수료 쓰기를 서버에서 거부하고 복습 요청은 신규 수료 로그를 생성하지 않는다. 자동교육 월별 목표 수는 교육주기별 마감 값으로 보존하고 근거가 없으면 확인 필요로 표시한다.
- AIO-GI 도우미 백업 경로는 지정 EGD_Lesions_Dx_용_파일/년도별학습성과백업으로 갱신했다. 직접 EGD Storage 및 수료 로그 읽기·쓰기를 차단하는 규칙 후보를 포함한다.
- 합성 운영주기·직위·전송 데이터 검사 포함 299/299, 타입·린트·최종 빌드 76/76, Chrome UI 8/8(썸네일 336.97px, 확대 1010.91px). 실제 로그인·Firebase Storage 규칙 배포 및 운영 자료는 시험하지 않았다.
- 다음 작업: 사용자 승인 후 현행 정본 소스와 재대조, 기존 게시 증례에 매칭정보를 점검·보완, Storage 규칙과 Hosting을 함께 배포, PC 백업 도우미를 새 위치로 갱신. 이번 작업은 격리 후보에 한정한다.

---

## 2026-12-25 — EGD 월별 누적 Storage

- EGD_Dx_training/04월~14월/F1·F2/images·instructions에 맞춰 증례 목록, 이미지 URL, DOCX, 마커 검증 및 완료 사진 해시 조회를 연결했다. 코드 파일명과 배정 월 학습 ID는 유지한다.
- 기존 12월 F1 11/F2 8 증례의 PNG 및 DOCX 57개를 내용·메타데이터 확인 후 이동했다. 새 월 폴더 표시 77개 생성. 실제 읽기 PNG 19개, DOCX 38개 확인. 이전 경로는 배포 후 제거했다.
- 전체 테스트 292/292, TypeScript, ESLint, Next production build 76/76 통과. Hosting SSR ssramcgibulletin-00141-pux 배포 및 서비스 환경 확인. 학습 로그·Firestore 쓰기 및 연도 초기화 없음. 관리자의 별도 전체증례삭제를 통해 연도말 교육 자료만 초기화한다.

---

## 2026-12-22 — EGD 마커 색상

- 편집기 1.0.30의 기본 및 문장별 답변 마커 색상을 F1/F2 공통 판독·렌더러에 연결했다. 신규 DOCX 왕복, 색상 형식 검증, 실제 SVG 및 F1/F2 문장별 색상 응답 검사를 추가했다. 전체 자동 테스트 291/291 및 TypeScript 통과.
- 변경: lib/egd-f1-pilot.ts, app/(public)/courses/[category]/components/EgdF1PilotDrawing.tsx, tests/egd-rich-selected.test.mjs, 관련 문서. Hosting 배포 완료 `d7c91dff3cd3ceb3`, SSR `ssramcgibulletin-00140-vof` ACTIVE 100%. 76/76 페이지 빌드, F1/F2 격리 Chrome 기본·문장별·돋보기 색상과 토글 통과. 실제 두 과정 및 로그인 HTTP 200, 보호 API 401, 로컬·운영 웹 번들 SHA-256 동일, 기존 SSR 환경 10개 해시·비밀 연결·서비스 설정 일치. 교육 자료 전송 및 학습기록 변경 작업은 실행하지 않았다. 실제 학습자 로그인에서 새로 색상을 지정한 증례의 사용 확인은 남아 있다. 검사 증적은 `.local/egd-marker-color-20261222/`.

## 2026-12-21 — 공용 감시기 수정 후 AIO-GI 연계 점검

- 완료: 공유 경로 도구의 8개 논리 위치, 설정·실행 소스·바로가기 문제 0건. 연계 6개 EXE의 부트스트랩 및 격리 새 PC 자동 설치·중복 방지 6/6.
- 검사: TypeScript 통과, 전체 자동 테스트 290/290. 정리 전후 실제 F1/F2 교육 페이지와 로그인 HTTP 200, 보호된 F1/F2 API HTTP 401, 운영 웹 번들이 현재 .next 산출물 SHA-256과 일치했다.
- Firebase 읽기 전용 확인: 12월 F1 11, F2 8 증례(PNG/Q/A 57개, 폴더 표시 4개). 로컬 관리자 검사 시점 등록·배정·자료 227건 연결 정상. 운영 자료 전송 및 학습기록에 쓰지 않았다.
- 정리: 완료된 .firebase 배포 스테이징 31,679개 934,068,005바이트. .next·.next-dev·소스·설정·복구 입력 유지 및 정리 후 웹 응답 재검증 완료. 중복 감시기 백업 3개 합계 25,279,783바이트도 정리했다.
- 기록: 비공개 .local/linked-path-audit-20261221/cleanup-plan.json 및 cleanup-result.json(파일별 SHA/보존 사본). [연계 검사 종합 기록](<C:/Users/admin/OneDrive - UOU/REA_products/AIO-GI관련/2_내시경이미지관리/개발자용자료/reports/linked-project-audit-20261221/summary.json>).
- 변경 파일: PROJECT_STATUS.md, DECISIONS.md, 연계 검사 증적. 남은 확인은 다른 실제 물리 PC의 동기화 후 첫 실행과 실제 로그인 세션에서의 전체 학습 흐름이다.

## 2026-12-21 — 12월 자료 운영 게시 전환

- 사용자 지정에 따라 Firebase EGD_Dx_training/F1 및 F2 images·instructions의 전체 월 게시 자료 675개를 지문 검증한 복구본에 보관하고 12월 PNG/Q/A 57개만 게시했다. 현재 F1 11개와 F2 8개, 총 19개 증례이며 다른 월 교육 파일은 0개다. 전환 전 12월 파일명·크기·MD5와 전환 후 동일, 전송용 SHA 확인, 폴더 표시 4개 보존, 복구본 675개 SHA 재검사 오류 0건.
- 뒤의 전체 월 게시 기록은 역사적 완료 기록이다. 현재 게시 범위는 12월이며 전체 배정, 선택 PNG/Q/A, PC의 코드화 저장 자료 및 기존 학습기록은 게시 자료 교체 범위와 독립적으로 유지된다. 월 전체 선택은 향후 전체 자료 전송에 사용한다.
- 기존 공식 Firebase 전송 함수의 사전 백업·조건부 삭제·실패 복원 및 최종 비교를 사용했다. 웹 및 관리자 실행 파일의 코드 변경이나 새 Hosting 배포는 필요하지 않았다. 상세 복구와 검증 증적은 AIO-GI 비공개 .local/egd-december-only-20261221/summary.json 및 backup-verification.json에 있다.

## 2026-12-21 — 내시경이미지관리 연계 전수 점검 및 F1·F2 최신 웹·자료 운영 게시

- 최신 분포표 225개 배정(F1 124개·F2 101개), 모든 22개 월/연차 구간의 PNG/Q/A를 코드화한 후보와 실제 운영 Storage 675개 객체를 이름·크기·MD5·SHA 비교했다. 1차 215개 증례 게시 후 작성이 완료된 F1 14월 10개 증례를 추가 게시했으며 앞서 게시한 645개 파일의 세대 및 내용 동일, 전체 폴더 표시 4개 보존. 데이터 게시 과정에는 현재 배정·선택 파일과 별개인 격리 코드화 후보를 사용하고 기존 학습기록 영역을 변경하지 않았다.
- F1/F2 새 증례 기본 마커 표시와 왼쪽 위 마커 감추기/보이기, 진행 후 기본 마커 해제, 구형 답변 마커의 왼쪽 사진 표시, 문장별 번호 선택/전환/해제, 2배 돋보기, 증례 전환을 공용 뷰어에서 확인했다. 사진 교체 후 원본 SHA가 일치하지 않는 편집기 생성 답변 미리보기는 제거하고 일반 그림과 텍스트를 유지한다. 기존 안전한 DOCX 서식 노드 모델을 유지한다.
- 실제 질문 225개 모두 아래쪽 sidebar 안내 일치, 질문 마커 F1 9개·F2 2개, 번호 답변 마커 F1 4개 증례/5개 버튼 및 F2 1개 증례/1개 버튼. 실제 450개 DOCX의 웹 변환 및 이미지 연결·마커 경고 0건. 이전 사진과 현재 사진의 학습 완료 키를 분리하는 기존 SHA 기반 코드 및 교육주기 기록은 유지했다.
- 웹 관련 17/17, 전체 290/290, TypeScript, 전체 ESLint 및 Next.js 빌드 76/76 통과. F1·F2 공용 컴포넌트의 격리 Chrome 합성 검증 통과. 운영 Hosting **22111f777086e0f2**, SSR **ssramcgibulletin-00139-fiy** ACTIVE, 최신 리비전 트래픽 100%. 배포 전후 환경 변수 10개 지문과 비밀 연결·버전, 서비스 계정·메모리·시간 제한 일치. 두 운영 과정 및 로그인 HTTP 200, 두 과정 이미지·문서 API 미인증 HTTP 401(총 HTTP 9/9), 운영 JS SHA와 로컬 빌드 동일.
- 변경 파일은 EgdSelectedImageViewer.tsx, 공용 과정 page.tsx, egd-dx-docx-content/route.ts, lib/egd-answer-marker-server.ts, tests/egd-rich-selected.test.mjs, README.md, docs/EGD_SELECTED_EDITOR_20261210.md, 상태·결정 기록이다. 상세 보관은 비공개 .local/egd-manager-parity-20261221/ 및 final-all-cases/의 게시·변환·브라우저·운영 검증 기록. 실제 피교육자 계정으로 학습 완료를 생성하는 시험은 하지 않았다.
- 연차 전체를 교체하는 기존 관리자의 월별 전송 정책은 사용자 선택이 필요하여 별도 확인 대상으로 기록했다. 현재 운영 게시 상태는 전체 225개다.

## 2026-12-21 — EGD Lesion Dx 기본 마커 표시 및 왼쪽 위 토글 운영 배포

- F1·F2 공통 이미지 뷰어에서 증례를 열면 검증된 기본 마커가 자동으로 표시된다. 이미지 왼쪽 위 버튼은 표시 중 ‘마커 감추기’, 숨김 상태 ‘마커 보이기’로 나타나며 새 증례에서 기본 표시 상태로 시작한다. 문장별 답변 마커와 돋보기의 표시 규칙을 유지했다.
- 변경 파일: `app/(public)/courses/[category]/components/EgdSelectedImageViewer.tsx`, `app/(public)/courses/[category]/components/EgdImageDisplayToggle.tsx`, `tests/egd-rich-selected.test.mjs`, DECISIONS.md, PROJECT_STATUS.md.
- 관련 회귀검사 15/15, 전체 자동검사 288/288, TypeScript, 변경 파일 ESLint, Next.js 운영 빌드 정적 페이지 76/76 통과. Firebase 함수 검색 첫 시도 시간 초과 후 FUNCTIONS_DISCOVERY_TIMEOUT=120으로 재시도하여 Hosting 배포 종료 0.
- 2026-12-21 09:00 KST 운영 Hosting 버전 `fbcdf809881172da`, SSR `ssramcgibulletin-00138-jep` ACTIVE, 최신 리비전 트래픽 100%. 배포 전후 환경 변수 10개 전체 해시, 비밀 연결·버전 상태, 서비스 계정·메모리·시간 제한 일치.
- 운영 F1·F2 페이지 및 로그인 HTTP 200, 미인증 이미지 API 두 과정 HTTP 401. 두 과정 HTML이 신규 `page-7dfece3f918b977b.js`를 참조하며 로컬과 운영 파일의 SHA-256이 일치한다. 실제 배포 코드에서 두 버튼 문구와 왼쪽 위 위치를 확인했다. 증적 `.local/hosting-release-20261221-egd-marker-default/`의 `http-final.json`, `metadata-comparison.json`, `deploy-retry.log`. 실제 로그인한 교육생 화면의 증례 클릭 검증은 이번 점검 범위에 포함되지 않았다.

## 2026-12-18 — 미발송 알림 일괄 제외 운영 배포 완료

## 2026-12-18 · 독립 프로그램 최초 실행 시 경로 감시기 설치

AIO-GI관련 여섯 독립 EXE의 정상 UI 시작에 공용 감시기의 최초 PC 자동 설치 연결을 반영했다. 공용 감시기는 Python 없는 합성 PC에서 독립 설치·중복 실행 방지 및 위치 변경 확인 검사를 통과했다. 이번 변경으로 웹 실행 소스나 운영 서비스 배포는 실행하지 않았다.

## 2026-12-18 · AIO 관련 직속 폴더 자동 경로 감시

OneDrive AIO-GI관련의 8개 직속 프로젝트·저장소·행정자료 폴더를 확인하는 Windows 상시 감시기를 현재 PC에 설치했다. 해당 직속 폴더 이름 변경에 따른 웹 실행 소스의 고정 참조는 현재 확인되지 않았다. 상위 AIO-GI관련 폴더 자체를 변경하는 경우 교육주기 백업의 기존 고정 목적지가 별도 웹 배포 검토 대상이며 공통 소스 감시가 해당 참조를 표시한다. 운영 웹 소스·Firebase·교육주기 초기화에는 변경을 가하지 않았다.

## 2026-12-18 · OneDrive AIO-GI 관련 폴더명 변경 영향 점검

번호가 붙은 저장소·독립 EXE 폴더 및 교차 참조를 확인했다. 웹의 실행 소스, 배포 스크립트, 교육주기 백업 경로 및 EMT/EMT-L 서버 로직에서 번호 변경 대상에 대한 경로 참조 오류를 발견하지 않았다. 교육주기 백업 폴더는 기존 이름 그대로 존재한다. 이 변경 범위에서 웹 실행 코드와 운영 배포본은 변경하지 않았고 독립 프로그램·PC 설정·연구 도구 및 공통 폴더 경로 점검 규칙을 갱신했다.

- 최신 소스 커밋 `f04f66e09fab8f6870686d5974b54a6e513226e8`을 Firebase Hosting `amcgi-bulletin`과 연결 SSR에 배포했다. 최종 라이브 Hosting **5be8bd662395083c**, SSR **ssramcgibulletin-00137-weh** ACTIVE, 운영 트래픽 100%, 2026-12-18 09:26:34 KST 릴리스 확인. 직전 정상 운영은 Hosting `49a8a0f77ede38a3`, SSR `ssramcgibulletin-00134-ras`였다.
- `firebase deploy --only hosting --project amcgi-bulletin --non-interactive` 종료 0. 전체 자동 테스트 288/288, 독립 TypeScript 및 ESLint 종료 0, Next.js 15.5.29 production build 정적 페이지 76/76 통과. `package-lock.json` SHA-256 동일. Firebase 프레임워크 미리보기 및 firebase-functions 버전 안내는 기존 배포 과정에서 확인되는 경고로 기록했다.
- 첫 배포(Hosting `74e08b2365bcefd2`, SSR `ssramcgibulletin-00136-hex`)의 운영 응답은 정상이나 자동 생성된 `__FIREBASE_DEFAULTS__`가 빠진 것을 배포 전후 비교에서 발견했다. Firebase CLI의 `@firebase/app` 탐지를 별도로 확인하고 동일 소스를 재배포했다. 최종 SSR 환경 변수 10개 전체 해시, `EMT_IMAGE_VALIDATION_SECRET` 버전 1 연결 및 ENABLED 상태, 서비스 계정, 메모리 2GiB, 시간 제한 540초가 최초 배포 전과 일치한다.
- 운영 `/login`·`/admin` HTTP 200, `/admin` `no-store, max-age=0`, 미인증 `/api/admin/automatic-education`·`/api/admin/education-schedule` HTTP 401 확인. 관리자 HTML이 일괄 제외 기능을 포함한 신규 `page-c5714d4e01a63ab8.js`를 참조하며 운영 파일과 로컬 빌드의 SHA-256이 일치한다. 증적 `.local/hosting-release-20261218-bulk-decline/`의 `deploy-retry.log`, `metadata-comparison-final.json`, `http-final.json`, 테스트 기록을 참고한다.
- 실제 운영 메일 발송·발송 제외, 명단·학습 기록 변경 요청은 실행하지 않았다. 실제 관리자 로그인 후 선택/확인창 취소는 이번 운영 검증 범위에 포함되지 않았으며, 합성 자료의 UI 및 회귀 검사는 아래 구현 기록에 있다. Python 분석 서비스 및 Storage 규칙의 배포는 변경 경로에 포함되지 않는다.

## 2026-12-18 — 미발송 알림창 일부·전체 체크박스 및 일괄 발송 제외

- 실제 운영 검증에서 나온 97개 그룹·878통의 미발송 메일을 간편하게 처리하기 위해 알림창 표의 그룹별 체크박스, 전체 선택/해제, 선택 그룹 및 통수 표시, 선택 메일 발송 제외 버튼을 추가했다. 한 번의 확인창 승인으로 선택한 모든 그룹만 제외한다. 취소/나중에 확인 시 기록을 쓰지 않으며 기존 개별 문안 검토·발송·제외 기능을 유지한다. 처리 결과와 남은 목록을 즉시 갱신한다.
- 서버 bulk-decline 요청은 선택된 정확한 수신자·모듈 발송 키, 일정·교육주기·설정 버전의 승인 해시를 단일 최신 리포트와 발송 기록으로 재검증한다. 키 집합 변경 시 전체 요청을 다시 확인하도록 중단한다. 최대 200개 키 단위 트랜잭션에서 권한·활성 상태·주기를 재검증하고 기존 발송·제외·불확실 기록을 덮어쓰지 않으며 중단 시 나머지 항목 재처리가 가능하다. SMTP를 생성하지 않는다.
- 격리 로컬 브라우저에서 97그룹·878통 합성 자료로 전체 선택 878통과 확인창 취소 요청 0회, 두 그룹 20통의 일괄 모의 제외, 새로고침 후 잔여 95그룹·858통만 표시, 나머지 전체 일괄 모의 제외 및 새로고침 후 알림 없음 확인. 실제 production CSS를 사용해 전체 선택 시 선택 통수·발송 제외 버튼이 스크롤 없이 보이는지도 확인했다. 모의 Firestore 878통·키 200개 이하 트랜잭션 분할, 기발송·불확실 상태 및 중복 키 보존, 중간 중단·재시도·승인 변경 검증 완료.
- 전체 테스트 **288/288**, ESLint 오류·경고 0/0, TypeScript 및 Next.js 15.5.29 최종 production build 종료 0. 기존 Browserslist 갱신 안내 유지. 증적 .local/automatic-bulk-decline-20261218/ (검증 JSON, 최종 CSS 적용 화면, 테스트·빌드 로그). 변경 파일 app/(admin)/admin/page.tsx, app/api/admin/automatic-education/route.ts, lib/automatic-education.ts, lib/automatic-education-delivery.ts, tests/automatic-education.test.mjs, tests/automatic-education-delivery.test.mjs, AGENTS.md, DECISIONS.md, README.md, PROJECT_STATUS.md.
- 구현 당시 Hosting 미배포 상태였으며 위의 최종 운영 배포 기록에서 후속 반영을 확인한다. 실제 메일 발송 및 Firebase 운영 쓰기 0건. 운영 미발송 메일은 그대로 남겨 두었고 기존 수료 기준·명단·학습 로그는 변경하지 않았다. 실제 일괄 제외는 관리자 선택과 확정 시에만 수행한다.

## 2026-12-18 — 경과 미발송 메일 Firebase 운영 배포·관리자 검증 완료

- Firebase CLI 15.11.0으로 `firebase deploy --only hosting --project amcgi-bulletin --non-interactive` 종료 코드 0. Next.js 15.5.29 빌드 및 Hosting **96bfb6b6f3f7e317 → 49a8a0f77ede38a3**, SSR **ssramcgibulletin-00132-jov → ssramcgibulletin-00134-ras** ACTIVE. 2026-12-18 07:06:16 KST 운영 릴리스 확인.
- 기존 EMT_IMAGE_VALIDATION_SECRET 버전 1, SSR 환경 변수·서비스 계정·타임아웃·메모리, package-lock SHA256 유지. 운영 /login 및 /admin HTTP 200, /admin no-store, 미인증 예정일 경과 미발송 API 및 일정 API 401 확인.
- 배포 전·직후 읽기 전용 스냅샷 13개 필드 동일. 활성화 네 범위 모두 비활성화, 발송 0건, 일반 로그 1069개, EGD 로그 1640개, 사용자·교육주기·관리자·일정 및 로그 해시 보존. 증적 `.local/hosting-release-20261218-overdue/`.
- 운영 관리자 실계정 검증 완료. 네 자동관리 범위를 임시 활성화했을 때 2026-02-15~12-16 예정일의 실제 미발송 메일 **878통·97개 그룹** 알림창 자동 표시. 나중에 확인 선택으로 종료하고 새로고침 후 동일한 97개 그룹 재표시 확인.
- 12/16 AMC·세브란스·한림대성심병원 중간 진도 개인 메일 각각 12·18·1통 및 12/15 전 센터 관리자 종합 1통의 미리보기와 발송 예정일·현재 발송일(12/18) 표시를 확인했다. 네 발송 확인창 및 AMC 발송 제외 확인창 총 5회 모두 취소했고, 미발송 878통이 유지됐다.
- 전체 비활성화 클릭 후 네 범위 모두 기존 비활성 상태, 미발송 알림/팝업 숨김, 새로고침 후 상태 유지 확인. 배포 전·직후·운영 UI 검증 후 읽기 전용 비교 13개 필드 모두 동일: 발송·제외 기록 0건, 명단·교육주기·관리자·일정 객체 4개·일반 로그 1069개·EGD 로그 1640개 및 해시 동일. 실제 발송 **0통**, 기존 수료 기준 유지. 다음 작업은 운영자가 자동관리를 사용할 때 필요한 범위 활성화 및 개별 승인 결정이다.

## 2026-12-18 — 경과한 예정일 미발송 메일 자동 알림 및 발송 제외

- 관리자 패널 접속 시 AMC·세브란스·한림대성심병원·전 센터 관리자 종합 중 활성 범위의 현재 교육연도 오늘 및 지난 예정일의 미발송 메일을 확인한다. 날짜·기관·반월·유형·실제 미발송 통수의 알림창을 자동 표시하고 선택한 그룹의 해당 자동 관리 화면을 연다. 발송 여부 검토 후 미리보기를 조회하며 확인창에서 발송, 발송하지 않음, 나중에 확인(보류)을 선택한다. 보류 항목은 이후 접속 시 다시 알리고, 비활성 범위는 알림 및 발송을 차단한다.
- 기존 리포트와 발송 기록 조회를 각각 한 번으로 통합했고 동일한 미리보기 생성 및 수료 판단을 재사용한다. 미래 날짜는 제외하고 현재 수료 기록으로 경과한 안내 문안을 작성한다. 실제 처리 단계에서 최신 일정·교육주기·권한·활성 상태·승인 해시를 다시 검사한다. 발송 제외도 기존 중복 방지 키의 declined 트랜잭션 기록으로 남겨 이미 발송된 건·확인 불가 건과 함께 이후 발송 및 알림에서 제외한다. SMTP 호출은 명시된 발송 결정만 사용한다.
- 로컬 실제 React 관리자 UI + 합성 데이터 HTTP 서버 검증 완료. 네 범위의 과거 일정 4개 그룹 자동 표시, 보류 후 재열기, 해당 기관·기간·유형 자동 선택, 발송 및 발송 제외 확인창 취소 시 요청 0회, 발송·제외 모의 승인 각 1회, 새로고침 후 남은 두 그룹만 표시, 전체 비활성화 후 알림 미표시 확인. 실제 메일 0통, 운영 Firebase 쓰기 0건. 모의 Firestore/API에서 두 날짜·범위 및 발송 상태, 미래 일정 제외, 재시도 중복 방지, 보고서 조회 실패 시 중단, 단일 리포트 조회 확인.
- 전체 웹 테스트 **285/285** 통과, ESLint 오류·경고 0/0, TypeScript 통과, Next.js 15.5.29 최종 production build 종료 코드 0. 이전 전체 검사에서 발견한 새 알림 버튼 도움말 누락을 수정하고 재검사 통과. Browserslist 데이터 갱신 안내는 기존과 동일. 로컬 증적 Git 제외 `.local/automatic-overdue-20261218/`에 저장. 소스 변경 파일은 `app/(admin)/admin/page.tsx`, `components/admin/AutomaticEducationPanel.tsx`, `app/api/admin/automatic-education/route.ts`, `lib/automatic-education.ts`, `lib/automatic-education-delivery.ts`, 관련 테스트 2개, AGENTS.md, DECISIONS.md, README.md, PROJECT_STATUS.md.
- **Hosting 미배포**, 기존 운영 명단·학습 로그·수료 기준과 현재 자동 관리 상태 유지. 다음 배포 요청 시 관리자 실제 운영 계정에서 알림·미리보기와 취소를 확인한다. 발송 제외 확정 및 실제 발송은 관리자가 필요 시 선택한다.

## 2026-12-18 — 운영 Hosting 배포·세 기관 자동관리 관리자 검증 완료

- 사용자 요청에 따라 현재 AIO-GI 전체 웹 코드를 Firebase CLI 15.11.0의 `firebase deploy --only hosting --project amcgi-bulletin --non-interactive`로 운영 배포했다. Next.js 15.5.29 빌드 및 Hosting/SSR 배포 종료 0. Hosting **0edaa2953ef25d4f→96bfb6b6f3f7e317**, SSR **ssramcgibulletin-00130-noc→ssramcgibulletin-00132-jov** ACTIVE, 2026-12-18 06:13:16 KST 릴리스 확인.
- 기존 EMT_IMAGE_VALIDATION_SECRET 관리형 버전 1 연결, SSR 환경 변수 변경 0, 서비스 계정·메모리 2GiB·540초 타임아웃 동일 확인. 잠금 파일 SHA256 동일. 운영 /login 및 /admin HTTP 200, /admin no-store, 미인증 자동관리·연간 일정 API 401 확인.
- 운영 관리자 실계정 UI 검증 완료(2026-12-18 06:34~06:35 KST). 세 기관 2026년 최신 일정 AMC v1.04, 세브란스 v1.02, 한림대성심병원 v1.04 연동 확인. 12/16 중간 진도 피교육자 메일 미리보기·발송 승인 대상 각각 12·18·1통, 12/31 교육자 마감 보고 미리보기 1·0·0통. 세브란스와 한림대성심병원 메일수신여부 yes인 활성 교육자가 없어 정상적으로 경고 표시. 모든 미리보기에서 공통 자동발송 안내 문구 확인(수신자 없는 경우 제외).
- 12/15 관리자 전 센터 종합 미리보기 1통, 세 기관 4개 모듈 행 확인. 세 기관 개인 메일과 관리자 종합 메일의 확인창 총 4회 표시 및 취소 완료. 범위별 활성화·비활성화와 전체 활성화·비활성화, 비활성화 상태에서 발송 차단, 새로고침 후 네 범위 비활성 상태 유지 확인. 실제 발송 0통.
- 운영 검증 전·후 읽기 전용 스냅샷 13개 필드 전부 동일: 자동관리 설정 네 범위 비활성화, 발송 기록 0건 및 해시, 명단·교육주기·관리자·일정 해시, 일정 객체 4개, 일반 로그 1069개, EGD 로그 1640개 및 각 목록 해시 일치. 기존 수료 기준 및 운영 기록 유지. `.local/hosting-release-20261218-automatic/{before-state,after-state}.json` 비교 확인.
- 남은 운영 설정: 세브란스·한림대성심병원 교육자 보고를 받으려면 해당 기관의 활성 교육자에 메일수신여부 yes를 지정한다. 자동관리는 현재 네 범위 모두 비활성 상태이며 실제 발송은 관리자가 활성화한 후 개별 확인 시 진행된다.
- 증적 `.local/hosting-release-20261218-automatic/`의 배포 로그, 이전/새 Hosting·SSR 식별자, HTTP 상태, 운영 읽기 전용 해시를 참조한다.

## 2026-12-18 후속 — AIO-GI 유지보수·자동관리 조회 최적화·의존성 복구

- 교육기관 연간 일정과 자동관리 API의 중복 Storage 목록 조회·파일 메타데이터 조회·XLSX 재다운로드를 줄였다. `lib/education-schedule-storage.ts`에서 최신 객체 목록을 매번 확인하고 동일 generation만 제한된 parsed cache로 재사용한다. 동일 파일명 generation 변경 시 재해석·발송 승인 무효화, 조회 전후 최신 일정 검증을 유지한다. 리포트 이메일/행 인덱싱 및 독립 EGD 목록·리포트/주기 조회 병렬화, 기존 수료식·승인 범위 유지.
- 실제 운영 기록 읽기 전용으로 같은 입력의 계획, 관리자 종합 수료 요약, 메일 문안 해시가 전후 동일함을 확인했다. 반복 2회 평균 세 기관 일정 조회 830.5→316ms(62% 감소), 전 센터 종합 미리보기 1728.5→1333.5ms(22.9% 감소). Storage 호출은 반복 세 기관 조회 9→3, 종합 10→2. 첫 실행의 네트워크/초기화 및 동시 작업 영향을 별도로 기록했다.
- npm 설치 버전 불일치 protobufjs, fast-xml-parser, websocket-driver 3종 및 불필요한 설치 항목을 발견했다. 활성 dev 서버 때문에 npm ci 모의 실행에서 SWC 파일 잠금이 발생해 임시 폴더에서 잠금 파일대로 설치·검사한 후 정확한 프로젝트 프로세스를 종료하고 node_modules를 교체했다. package-lock.json SHA256 유지, npm ls --all 통과. Sharp 이미지 처리 및 Firebase Admin 모듈 실행 정상. /login 200, 미인증 자동관리 API 401 확인 후 3000 개발 서버 정상 재기동.
- 오래된 .firebase 1,209,223,765바이트, .next-dev 250,630,002바이트, Python 바이트코드 232,371바이트, 복구 후 이전 부분 설치본 425,747,019바이트를 정리했다. 중간 임시 폴더도 삭제 완료. 주요 생성 디렉터리의 최종 논리적 크기가 2,811,101,457→1,464,160,517바이트로 1,346,940,940바이트 감소(47.9%). 새 .next-dev 및 유효한 production 빌드/캐시는 보존. 설정·원자료·빌드 식별자 등 27개 보호 파일 SHA/크기 그대로 확인.
- 전체 웹 테스트 **283/283**, Python API 계약 테스트 **16/16**, 전체 ESLint/TypeScript, Next.js 15.5.29 production build, 설치 트리 검증 통과. Python Flask/Flask-CORS 임시 환경에서만 설치 후 삭제했으며 서버 고정 의존성 변경 없음. npm audit 낮음1/중간36/높음38/치명0 경고는 남아 있다. Browserslist 데이터 갱신 안내도 남아 있다. 실제 발송/운영 기록 변경/배포 없음.
- 변경 파일: lib/education-schedule-storage.ts, lib/automatic-education.ts, app/api/admin/education-schedule/route.ts, app/api/admin/automatic-education/route.ts, tests/education-schedule.test.mjs, tests/automatic-education.test.mjs, AGENTS, README, DECISIONS, PROJECT_STATUS, docs/MAINTENANCE_20261218.md. 세부 측정·청소 메타데이터 목록 및 SHA·원본 보호 검증·빌드/실행 결과는 `.local/maintenance-20261218/`에 보관했다.

## 2026-12-18 후속 — 세브란스·한림대성심병원 자동관리 확대

- AMC 자동관리를 세브란스·한림대성심병원까지 확대했다. 기관 선택 및 개별 활성화/비활성화, 전체 활성화/비활성화, 관리자 전 센터 종합 범위를 추가했다. Firestore에 기관별 상태와 버전을 공유 저장하며 기존 AMC 설정·발송 기록을 승계한다. 신규 2기관 기본 비활성화, 해당 기관만 개인·교육자 메일 수신 범위로 제한, 전 센터 관리자 종합에는 기관별 모듈/직위 명시, 새 기관 발송 중복 기록 기관 및 교육자 수신 직위 단위 구분, 승인과 중단 절차 재사용.
- 실제 일정/리포트 읽기 전용 검증: AMC v1.04 15/23개 자동 연동, 47개 모듈·반월 확인; 세브란스 v1.02 9/12개, 59개 모듈·반월; 한림대성심병원 v1.04 18/19개, 45개 모듈·반월. 월별 EGD 외 자동 판정 항목의 확인 필요 0건, 전체 모듈·반월 독립 집계 일치. 세브란스 orientation·EMT는 Sim/EMT, F1 Hemoclip과 연속된 동일 배정의 Injection·EVL 대상은 F1 승계, 현장 교육은 확인 필요 표시. 한림대성심병원은 R3 4명/F1 2명의 직위별 일정을 반영했다. 기존 수료식 변경 없음.
- 실제 12월 EGD 현재 기록: AMC 대상 20명 이수 8/미이수 12/확인 필요 0, 세브란스 대상 20명 이수 0/미이수 18/확인 필요 2(게시 증례 수 또는 리포트 확인 필요), 한림대성심병원 F1 대상 2명 이수 1/미이수 1/확인 필요 0. 12/29 개인 안내 예정 12·18·1통, 12/31 관리자 전 센터 종합 1통(3기관 4개 모듈 행). 현재 메일수신여부 yes 활성 교육자는 AMC 1명, 세브란스·한림대성심병원 각 0명으로 두 기관의 교육자 발송 예정 0통 및 확인 경고가 정상 표시된다.
- 익명화된 실제 미리보기 자료와 모의 API로 Chrome에서 두 신규 기관 선택, 독립 활성화, 관리자 패널 예정 알림, 취소 시 요청 0, 승인 모의 요청, 비활성화 중 발송 차단, 교육자 미지정 경고, 종합 미리보기 및 전체 활성화/비활성화, 새로고침 상태 유지 확인. 모의 트랜잭션으로 기관별 발송 중단, 전 센터 중단, 한림대성심병원 동일 모듈 R3/F1 발송 중복 구분, 기관 간 승인 해시 및 수신자 범위 검증.
- 변경 파일: lib/automatic-education.ts, lib/automatic-education-delivery.ts, app/api/admin/automatic-education/route.ts, components/admin/AutomaticEducationPanel.tsx, app/(admin)/admin/page.tsx, tests/automatic-education.test.mjs, tests/automatic-education-delivery.test.mjs, AGENTS.md, README.md, DECISIONS.md, PROJECT_STATUS.md.
- 전체 테스트 **281/281**, TypeScript, 최종 ESLint 및 Next.js 15.5.29 production build 통과. Git 제외 `.local/automatic-three-centers-20261218/`에 익명화 집계·일정·UI 검증 화면 및 로그 보관. 실제 발송, 운영 상태/명단/일정/학습 기록 변경, Firebase 배포 없음. 남은 운영 설정: 세브란스와 한림대성심병원의 수신 교육자 지정은 관리자 사용자 표에서 확인한다.

## 2026-12-18 후속 — 자동관리 승인 발송 및 활성화·비활성화

- 관리자 자동 관리에 활성화·비활성화 버튼 및 현재 상태를 추가했다. 기본 비활성화이며 Firestore `admin_jobs/automatic_education`에 상태·변경 버전 저장, 관리자 간 상태 공유, 화면 포커스와 60초 조회 갱신을 구현했다. 활성화 상태일 때 관리자 패널에 오늘 발송 일정 알림을 표시하고 자동 관리로 진입할 수 있다.
- 기존 예정 메일 미리보기를 유지하며 예정일이 도래하고 발송 기록이 없는 문안에 실제 발송 버튼을 추가했다. 확인창의 수신 유형·통수·날짜 확인과 관리자 승인을 요구한다. 서버가 수신자·문안·일정·교육주기와 활성 상태를 재검증하고 승인 해시가 동일한 경우 기존 Gmail SMTP로 개별 발송하는 경로를 구현했다. 다음 메일 전에 설정, 권한, 교육주기와 중복 여부를 트랜잭션으로 확인해 비활성화 및 중복 발송을 차단한다. 발송 여부가 불확실한 항목은 기록을 유지한다. 향후 배경 예약 발송은 별도 구현한다.
- 로컬 Chrome 모의 API로 활성화/비활성화, 다른 관리자 메뉴의 오늘 일정 알림, 발송 확인창 취소(전송 요청 0), 승인(모의 요청 1회), 비활성화 상태 발송 버튼 차단 및 새로고침 후 상태 유지 확인. 모의 트랜잭션과 SMTP 함수로 미래 메일 제외·기발송 모듈 제외·문안 변경 시 재승인·발송 중 비활성화·교육주기 변경·관리자 권한 확인·불확실 전송 중복 차단을 검증했다.
- 실제 운영 자료를 읽기 전용으로 확인하여 자동관리 미설정 기본값 비활성화, 12/29 AMC EGD 개인 안내 예정 12통, 현재(12/18) 승인 대상 0통, 기존 SMTP 환경 설정 존재를 확인했다. 실제 메일 전송은 실행하지 않았고 운영 상태·명단·수료 기록은 변경하지 않았다.
- 변경 파일: `components/admin/AutomaticEducationPanel.tsx`, `app/(admin)/admin/page.tsx`, `app/api/admin/automatic-education/route.ts`, `lib/automatic-education.ts`, `lib/automatic-education-delivery.ts`, `tests/automatic-education.test.mjs`, `tests/automatic-education-delivery.test.mjs`, AGENTS, README, DECISIONS, PROJECT_STATUS.
- 전체 테스트 **278/278**, TypeScript, ESLint 및 Next.js 15.5.29 production build 통과. 로컬 증적과 익명화 화면은 `.local/automatic-approval-20261218/`에 보관했다. 기존 수료 기준 유지. 실제 발송·배포·Cloud Scheduler 변경 없음.

## 2026-12-18 후속 — AMC 발송 시점 세분화, 일정 자동 갱신 및 사용자 수정 복구

- `lib/automatic-education.ts`에서 반월 하나는 단기(시작일/D-1), 연속 두 반월 이상은 장기(시작일/중간/D-2), EGD는 월별 기간으로 계산한다. 피교육자 시작 메일은 전체 대상, 중간 및 마감 전은 확인된 미이수자, 교육자는 모듈 마감일 전체 결과, 관리자는 15일·말일 전 센터 단일 종합표를 받도록 미리보기를 세분화했다. 모든 메일에 자동 발송 및 교육기관의 일정 변경 가능성 안내를 넣었다.
- `components/admin/AutomaticEducationPanel.tsx`에서 날짜 4개와 단기/장기 구분, 발송 유형 및 수신자, 예정일을 표시한다. 진입/포커스 복귀/가시 상태 60초 간격으로 일정 버전을 확인하고 변경 시 모든 발송일을 다시 계산하며 이전 문안을 폐기한다. `app/api/admin/automatic-education/route.ts`는 조회 전후 최신 일정 확인 및 관리자 전체 센터 집계 기능을 추가했다. 현장 확인 항목은 확인 필요 표시, 수신 교육자는 소속 기관 활성/메일수신여부 yes로 제한한다.
- 실제 운영 자료를 읽기 전용으로 로컬 검증했다. AMC SHT 단기는 2/16 시작, 2/27 안내, 2/28 종료, 대상 20명/이수 9명/미이수 11명, 예정 메일 20·11·3통. 12월 EGD 장기는 12/1 시작, 12/16 중간, 12/29 안내, 12/31 종료, 대상 20명/이수 8명/미이수 12명, 예정 메일 20·12·12·3통. 관리자 12/31 메일은 AMC·세브란스·한림대성심병원 통합 1통. 실제 기관 별칭을 연결했으며 EGD 집계는 각각 8/20, 0/20(확인 필요 2), 1/2였다. 세브란스 지혈술 현장 시행 18명은 확인 필요로 표시했다.
- 실제 익명화 미리보기로 Chrome에서 8종 발송 문안, 공통 문구와 발송 날짜, 단기를 장기로 바꾼 시험 일정의 자동 갱신(2/27→3/13)을 확인했다. `components/admin/RosterEntryForm.tsx` 및 `app/(admin)/admin/users/page.tsx` 수정으로 80번째 행의 수정 버튼을 눌러 즉시 모달 표시, 원래 문서 ID 저장, 모의 저장 실패 표시 및 재시도 후 명단 갱신, 한 줄 추가 창 닫기를 실제 Chrome에서 검증했다.
- 변경 파일: lib/automatic-education.ts, app/api/admin/automatic-education/route.ts, components/admin/AutomaticEducationPanel.tsx, components/admin/RosterEntryForm.tsx, app/(admin)/admin/users/page.tsx, tests/automatic-education.test.mjs, AGENTS.md, README.md, DECISIONS.md, PROJECT_STATUS.md.
- 로컬 검증 전체 테스트 **276/276**, TypeScript 및 ESLint, Next.js 15.5.29 production build 통과. 증적은 Git 제외 `.local/automatic-cadence-20261218/`에 날짜별 익명화 메일과 UI 화면, 테스트 로그를 보관했다. 기존 수료식, 운영 명단, 기존 기록, 일정 원본 그대로 유지했다. 실제 메일 발송·예약 작업·운영 배포는 하지 않았다. 향후 실제 예약 실행 및 발송은 별도 승인 후 구현한다.

## 2026-12-18 후속 — AMC 자동 교육관리 시험용 메일 미리보기

- 관리자 왼쪽 사이드바에 **자동 관리**를 추가했다. AMC 현재 교육연도의 최신 일정표를 조회하고 반월 교육기간, 마감 7일 전 안내/모듈 종료 결과, 모듈 및 피교육자·교육자·관리자 수신 유형을 선택해 기존 리포트를 읽고 예정 발송 문안을 미리 본다. 일정표 버전·교육연도 일치 및 교육주기 활성 상태를 검사하고, 바뀌면 판정을 중단한다. 실제 발송, 예약 실행, 발송 설정 저장 기능 및 운영 배포는 수행하지 않았다.
- 실제 AMC 2026년 v1.04 연간 일정표의 23개 모듈 중 15개를 기존 리포트와 연결했고 OT, Sim Class 등록, EMT 시험, 대장내시경 시뮬레이터 교육, 외부출신/non-proper 전임의 재교육, 쪽지 시험, 땡시험, GI training programs ID/PW 등록은 별도 이수 확인 필요로 표시한다. 지혈술/PEG는 온라인 강의 판정 범위를 표시하고 실습 완료는 교육자 확인 대상으로 둔다. 현재 게시 증례 수를 확인할 수 없는 과거 EGD 월은 판정 보류하고 확인 필요 상태는 개인 미이수자 메일로 만들지 않는다. 13·14월의 실제 다음 해 날짜, 연속 기간 종료 및 EGD 월별 종료를 구분한다. 과거 반월 선택도 현재 기록 기준의 시뮬레이션이다.
- 기존 리포트의 `yes`, 동영상 80%, EMT/EMT-L, CPX 증례 및 월별 EGD 고유 증례 수 판정을 그대로 재사용한다. 관리자 명시 요청에만 이메일 열 순서를 추가 반환해 동명이인 및 타 기관 자료 혼입을 예방한다. AMC 활성 피교육자 직위별 일정, 활성 교육자이며 메일수신여부 yes인 같은 기관 수신자, Firestore 현재 관리자 목록을 사용한다. 개인에게는 본인의 확인된 미이수만 표시하고 교육자와 관리자는 해당 범위의 요약을 확인한다. 주소/이름 누락과 리포트 실패는 판정을 보류한다. AMC의 현재 F1만 있는 명단에서 불필요한 F2 EGD 리포트 읽기를 제거했다.
- 운영 자료를 읽기 전용으로 조회한 로컬 검증: AMC 활성 F1 20명, 메일 수신 교육자 3명, 관리자 1명. 현재 12월 F1 EGD 게시 증례 10개와 실제 리포트를 독립 대조한 결과 이수 8명, 미이수 12명, 확인 필요 0명으로 정확히 일치했다. 12월 후반 안내 예정일 12월 24일에 개인 12통/교육자 3통/관리자 1통, 종료 예정 보고에 교육자 3통/관리자 1통을 미리보기로 생성했다. EMT는 9/20 이수, 실전 EGD 강의 18/20 이수로 확인했다. 실제 기존 리포트 한 번으로 15개 자동 연동 모듈 및 47개 모듈·반월 조합을 대조해 EGD의 현재 미게시 월 외 모든 연동 판정에서 확인 필요 누락 0건을 확인했다. CPX는 4/20 완수, 나머지 16명 미이수로 확인했다. 강의 이름 및 수료 기준 불일치 없음.
- Chrome에서 실제 읽기 결과의 개인정보를 익명화한 자료로 관리자 메뉴 진입, 기간·종료/안내·모듈 선택, 현장 확인 항목 비활성, 세 수신 유형 메일과 종료 전체 명단을 확인했다. 운영 계정 주소/이름을 로컬 증적에 보관하지 않는다. 검증 JSON과 세 유형/종료 미리보기 화면은 Git 제외 `.local/automatic-amc-20261218/`에 보관했다. 인증된 운영 전송 또는 운영 화면은 실행하지 않았다.
- 변경 파일: `app/(admin)/admin/page.tsx`, `components/admin/AutomaticEducationPanel.tsx`, `lib/automatic-education.ts`, `app/api/admin/automatic-education/route.ts`, `app/api/instructor/generate-report/route.ts`, `tests/automatic-education.test.mjs`, `tests/report-record-read-failure.test.mjs`, AGENTS, README, DECISIONS, PROJECT_STATUS.
- 전체 테스트 **275/275**, TypeScript, 전체 ESLint 오류·경고 0/0, 최종 교육연도/버전 확인 추가 후에도 Next.js 15.5.29 production build 통과. 운영 Firebase 기록·수료 기준·예약 작업의 변경은 수행하지 않았다. **메일 미발송, Hosting 미배포**. 다음 단계는 실제 메일 양식/대상 및 현장 일정 처리에 대한 사용자의 확인 후 자동 저장·예약 발송을 별도로 진행한다.

## 2026-12-18 후속 — 사용자 관리 교육연도 상단 우측 이동 및 자동 교육관리 의견 검토

- `app/(admin)/admin/users/page.tsx`에서 교육연도 선택을 등록·관리 버튼 행 오른쪽 끝으로 이동했다. 등록 인원과 검색은 아래 동일 행으로 배치했다. 제목 18px 및 기존 연도별 이력·관리자 권한은 유지한다. Chrome 1366px 및 사이드바 옆 1110px 가용 폭에서 등록 버튼과 교육연도 선택의 세로 중심이 같은 행이고 선택 상자의 오른쪽 끝이 화면 끝에 위치함을 확인했다. 현재·진행 중 이력 전환, 기존 관리자 관리 동작도 확인했다. 화면은 Git 제외 `.local/roster-year-right-20261218/ui/`에 보관했다.
- 자동 교육관리 기능에 대한 의견만 검토했다. 기존 2026년 AMC·세브란스·한림대성심병원 일정표에는 대상, 모듈, 반월별 배정이 있으며 동일 모듈의 기간이 기관마다 다르다. 연간 일정의 모듈·대상과 `lecture_list` 및 기존 리포트 판정의 대응 관계를 명확히 하고, 온라인 완료 기록에 대응하지 않는 현장 실습·시험은 교육자 확인 또는 제외 여부를 지정할 필요가 있다. 교육주기 13월·14월, 한 모듈의 연속 교육기간, 매월 반복되는 EGD 증례의 월별 집계, 대상자의 활성상태 및 기관별 메일수신여부를 구분해야 한다.
- 기존 리포트 API는 기관·직위 필터와 `yes/no`, 동영상 80% 기준, CPX 증례 및 EGD 월별 중복 제외 개수, EMT/EMT-L 합격 이력을 처리한다. 수료 판정을 공통 서비스에서 재사용하고 Cloud Scheduler의 한국 시간 예약 실행으로 반월 마감 7일 전 알림 및 모듈 종료 요약을 만들 수 있다. Gmail SMTP 발송 코드가 있으며 현재 `cleanup-emt-visualization` Cloud Scheduler 작업이 서울 시간 매시간 ENABLED 상태인 것을 읽기 전용으로 확인했다. 개인·소속 기관 메일수신 교육자·현재 관리자별 수신 범위를 구분하고 발송 이력/중복 발송 방지/미리보기·실패 재처리를 제공하는 방안을 제안했다. 이번 요청은 의견 단계이므로 자동관리 메뉴, 스케줄러 설정, 실제 이메일 발송을 추가하거나 실행하지 않았다.
- 변경 파일: `app/(admin)/admin/users/page.tsx`, README, DECISIONS, PROJECT_STATUS. 전체 테스트 **271/271**, TypeScript, ESLint 오류·경고 0/0, Next.js 15.5.29 production build 통과. 기존 운영 명단·수료 기록·클라우드 예약 작업은 변경하지 않았다. **Hosting 미배포**.

## 2026-12-18 후속 — 관리자 단일 권한·두 명 제한 및 사용자 관리 공간 조정

- 일반/최고 관리자 구분을 없애고 관리자 단일 권한으로 통합했다. 관리자는 최대 두 명이며 같은 관리자 패널 조회·편집 및 임명·해촉 권한을 가진다. 정원이 찬 상태에서 세 번째 임명은 UI와 서버 모두 거절한다. 기존 관리자 중 한 명을 해촉한 뒤 새 관리자를 임명한다. 두 관리자 중 누구든 본인 또는 상대를 해촉할 수 있으며 일반 사용자로 전환된다. 관리자 없는 상태를 방지하기 위해 마지막 관리자 해촉은 차단했다.
- Firestore `admin_jobs/administrator_roles`의 `schemaVersion: 2` 정본에 이메일·임명 시각·임명자를 저장한다. 서버 트랜잭션에서 행위자 권한과 정원, 마지막 관리자 여부를 확인하며 정본에 없는 계정이나 기존 고정 이메일의 자동 권한 복원을 금지한다. 이전 두 단계 권한 문서는 전체 권한 보유자만 두 명 이내로 변환한다. 기존 위임 컬렉션의 단일 관리자는 정원 내에서 유지한다. 운영 조회(읽기 전용) 결과 정본과 기존 위임 관리자 문서는 여전히 없으며 최초 관리자 한 명으로 시작할 수 있다. 실제 운영 권한 변경은 하지 않았다.
- 관리자 관리 창의 역할 선택 및 기존 단계 표현을 제거했다. 현재 관리자 1/2 또는 2/2 표시, 임명, 해촉 및 자진 해촉 버튼을 제공한다. 본인 해촉 시 권한을 즉시 다시 확인하고 일반 사용자 홈으로 이동한다. 다른 관리자 해촉 시 서버 권한 검사에서 접근을 거절하며 AuthProvider의 포커스/주기 갱신에도 반영된다. 권한 해제는 Auth 계정·학습 기록 삭제를 수행하지 않는다. 현재 등록된 관리자 명단 및 Auth 계정 보호와 Auth 작업 공통 잠금은 유지한다.
- 사용자 관리 현재/보관 명단의 제목을 30px→18px(60%)로 변경했다. 교육연도 행을 사용자 등록·관리 버튼 아래로 옮겼고 검색을 같은 행에 배치했다. 버튼 여백과 아이콘 크기를 줄여 사이드바 옆 1110px 폭에서도 등록·관리 버튼 전체가 한 줄에 보인다.
- 모의 Firestore 회귀 검사와 실제 Chrome으로 세 번째 임명 거절, 두 관리자 동일 권한, 상대 해촉, 자진 해촉, 마지막 관리자 보호와 해촉 후 원래 이메일 권한 부활 방지를 확인했다. 실제 AuthProvider에서 두 관리자와 해촉된 사용자의 화면 권한 갱신을 검증했다. 사용자 관리 제목 18px 및 교육연도 행 위치, 1110px 가용 폭에서 제어 버튼 한 줄을 확인했다. 증적은 Git 제외 `.local/admin-two-20261218/`에 보관했다.
- 변경 파일: `lib/auth.ts`, `lib/auth-server.ts`, `components/AuthProvider.tsx`, `app/(admin)/{layout,admin/users/page}.tsx`, `app/api/user/admin-role/route.ts`, `app/api/admin/{admins,patients,patients/batch-delete,delete-user,instructor-login-history}/route.ts`, 관련 관리자·명단 회귀 검사, AGENTS, README, DECISIONS, PROJECT_STATUS, `docs/TRAINING_CYCLE_RESET_20261217.md`.
- 전체 테스트 **271/271**, TypeScript, ESLint 오류·경고 0/0, Next.js 15.5.29 production build 통과. 이번 작업에서 Firebase 운영 계정·명단·학습 기록 및 수료 기준을 변경하지 않았다. **Hosting 미배포**. 다음 배포 후 실제 관리자 로그인과 관리자 관리 창을 확인하며 임명·해촉은 지정된 계정에서만 실행한다.

## 2026-12-18 후속 — 최고관리자 2인 및 순차 승계 권한 관리

- 관리자 권한을 Firestore `admin_jobs/administrator_roles` 문서에 기록하는 방식으로 바꿨다. 최초 권한 목록이 없을 때만 기존 `admins`와 최초 최고관리자 `jhlee409@gmail.com`을 인식한다. 첫 권한 변경 이후 정본이 되어 고정 이메일로 예전 권한을 복원하지 않는다. 운영 Firestore 읽기 전용 조회 결과 신규 권한 문서는 아직 없고 기존 일반 관리자 문서는 0개였다. 실제 임명·해제 및 운영 데이터 변경은 수행하지 않았다.
- 현재 최고관리자만 일반/최고관리자 임명 및 일반 관리자 권한 해제를 할 수 있다. 최고관리자는 임명 순으로 최대 2명이며 세 번째 임명 시 가장 먼저 임명된 최고관리자를 일반 관리자로 전환한다. 대상 목록 변경 시 서버에서 예상 강등 대상과 현재 순서를 대조하고 중단한다. 현재 최고관리자 직접 해제는 거절하며 강등된 이전 최고관리자를 현 최고관리자가 일반 관리자 권한 해제할 수 있다. 권한 변경은 단일 Firestore 트랜잭션에서 재검증한다.
- 사용자 관리의 관리자 관리 창에서 일반/최고 관리자 유형 선택, 최고관리자 1·2번 순서 및 현재 인원, 일반 관리자 승격·해제, 세 번째 임명 전 강등 대상 확인을 제공한다. 일반 관리자에게 관리자 관리 창은 읽기 전용이다. 서버 역할 API `/api/user/admin-role`과 AuthProvider를 연결해 교육 직위에 관계없이 일반·최고 관리자에게 관리자 패널을 표시하며 해임된 계정은 포커스·관리자 세션 주기 조회 시 화면 권한을 갱신한다. 관리자 API 19개 모두 `requireAdmin` 서버 검사 적용을 확인했다.
- 관리자 계정 우회 삭제·비활성화·비밀번호 변경을 방지하기 위해 명단 편집·개별/일괄 삭제, Auth 미러링 및 직접 삭제·복구에서 임명된 관리자 계정을 보호한다. 최고관리자가 일반 관리자 권한을 먼저 해제한 뒤 일반 계정 정리를 할 수 있게 했다. 역할 변경과 Auth 작업은 공통 작업 잠금을 사용한다. 기존 EMT 특정 이메일 성공 메일은 유지한다.
- 모의 Firestore 및 실제 Chrome 검증에서 일반 관리자의 임명·삭제 거절, 2인 제한, 오래된 최고관리자 자동 일반 관리자 전환, 현재 최고관리자 해제 거절, 새 최고관리자의 이전 관리자 제거, 최초 고정 이메일 및 기존 컬렉션에 의한 권한 재부여 방지를 확인했다. UI의 읽기 전용 일반 관리자 창, 세 번째 임명 및 권한 해제와 실제 AuthProvider의 학습자·일반·최고 관리자·강등·해제 화면 갱신도 검증했다. 증적 `.local/admin-succession-20261218/`.
- 변경 파일: `lib/{auth,auth-server,roster-auth-sync}.ts`, `components/{AuthProvider,admin/AdminUserTable}.tsx`, `app/(admin)/{layout,admin/users/page}.tsx`, `app/(public)/{layout,courses/[category]/page}.tsx`, `app/api/user/admin-role/route.ts`, `app/api/admin/{admins,patients,patients/batch-delete,delete-user,auth-deletion,auth-restore,instructor-login-history}/route.ts`, `app/api/emt-send-email/route.ts`, 관련 권한·EMT·명단 회귀 검사, AGENTS, README, DECISIONS, PROJECT_STATUS.
- 전체 테스트 **271/271**, TypeScript, 전체 ESLint 오류·경고 0/0, Next.js 15.5.29 production build 통과. 운영 계정과 로그·학습 성과 및 수료 기준을 변경하지 않았다. **Hosting 미배포**. 다음 배포에서 실제 현재 최고관리자 로그인과 관리자 관리 창 조회를 확인한다. 임명과 해제는 사용자가 지정하는 시점·계정에서 진행한다.

## 2026-12-18 후속 — 교육연도 명단 보관 및 사용자 추가·삭제 이력

- 사용자 관리에 교육연도 드롭다운을 추가했다. 현재 관리 명단, 해당 교육연도의 진행 중 이력, 이미 종료한 연도의 보관 명단을 선택한다. 읽기 전용 이력에는 중도 삭제된 사용자도 남으며 비고 열을 마지막에 표시하고 추가·삭제 날짜를 한국 시간으로 표시한다. 동일 문서 ID의 재등록도 해당 ID의 이력으로 이어 표시한다. 조회 상태에서 수정·삭제·Auth 미러링 등 현재 명단 제어를 표시하지 않는다.
- Excel/수동 등록 시 서버의 교육주기 ID와 추가 시각을 저장한다. 개별·선택·중복 명단 삭제 시 해당 자료와 삭제 시각을 동일 Firestore 트랜잭션으로 보존한 뒤 원래 명단 행을 삭제한다. 초기화 중 명단 변경을 막고 명단 교체 대기 단계는 새 기수 준비 작업으로 처리한다.
- 교육주기마다 Firestore `admin_jobs/roster_history/cycles/{cycleId}`에 종료 명단 스냅샷 및 중도 삭제 이력을 저장한다. 기존 PC 도우미가 호출하는 관리자 report API에서 학습 기록 삭제 전 보관하고, 최신 도우미 삭제 단계에서도 안전하게 확인한다. 실패 시 학습 기록 삭제를 시작하지 않는다. 성공한 초기화 이후 이전 명단은 조회 전용이고 새 교육연도가 준비된다. 첫 연도는 한국 시간 학년도 기준으로 설정되며 명단 전환 시 다음 교육연도로 고정한다. 교육 수료 집계와 관련된 연도 필터·기준은 변경하지 않았다. 운영 Firestore 규칙 읽기 확인 결과 모든 클라이언트 직접 읽기·쓰기는 차단되어 있고 관리자 인증 서버 API가 이력을 제공한다. 평문 비밀번호를 이력에서 제외한다.
- 실제 Firebase 쓰기 대신 격리 모의 Firestore 검증에서 사용자 초기 명단과 중도 추가·삭제일 조회, 초기화 후 기존 연도 보존, 신규 연도 준비·전환, 비밀번호 미포함, 보관 실패 시 학습 기록 삭제 0건 및 미인가 이력 조회 거절을 확인했다. Chrome에서 연도 드롭다운, 비고 마지막 열, 삭제된 사용자 날짜, 보관 명단 수정·삭제·미러링 제한, 현재 관리 명단 복귀를 확인했다. 증적은 Git 제외 `.local/roster-history-20261218/`에 보관했다.
- 변경 파일: `lib/roster-history.ts`, `lib/training-cycle.ts`, `lib/training-cycle-backup.ts`, `app/api/admin/{patients,patients/batch-delete,roster-history,training-cycle}/route.ts`, `app/(admin)/admin/users/page.tsx`, `components/admin/{AdminUserTable,TrainingCyclePanel}.tsx`, `tests/{admin-api-access,training-cycle-reset}.test.mjs`, AGENTS, README, DECISIONS, PROJECT_STATUS, `docs/TRAINING_CYCLE_RESET_20261217.md`.
- 전체 테스트 **271/271**, TypeScript, ESLint 오류·경고 0/0, Next.js 15.5.29 production build 통과. 운영 Firebase 계정·명단·학습 기록의 변경은 실행하지 않았다. 이전에 삭제되어 기록이 존재하지 않는 사용자 또는 기록되지 않은 과거 중도 추가·삭제 날짜는 소급 생성할 수 없다. **Hosting 미배포**, 다음 배포 후 운영 시 관리자 읽기 확인 및 실제 초기화가 필요한 시점에 보관 여부를 확인한다.

## 2026-12-18 후속 — 기관 연간 일정 월 구분선·열 자동 맞춤 및 전체 기관 메일 정책

- 같은 월(2월전·2월후 등)의 오른쪽 경계에 2px 진한 구분선을 표시한다. 문자에서 월을 식별하고 기존 교육주기의 13월·14월 및 월 헤더 병합을 지원한다.
- 연간 일정은 표의 실제 표시 셀만 글자 크기에 맞춰 측정한 열 너비를 사용한다. 원본 열 너비·주석 길이에 따른 과도한 열 폭을 제거하고 병합/고정 열을 유지한다. 행 번호 폭, 행 높이, 셀 여백 및 주석 간격도 줄였다. 주석은 별도 영역에서 화면 너비에 맞춰 줄바꿈한다.
- 실제 AMC·세브란스·한림대성심병원 일정 XLSX 기존 보관본으로 격리 Chrome 검사. 세 기관 모두 13개 월 경계선과 본문 세로선이 일치하고 표 글자가 잘리지 않는다. 1366×768에서는 전체 일정 행과 주석이 표시되며 가로로 각각 21/22/23개 실제 열이 완전히 보인다(행 번호 제외). 1920×1080에서는 세 기관 모두 30개 열, 전체 일정 행 및 주석을 한 화면에서 확인했다. AMC 표 높이는 526→478px, 세브란스 311→269px, 한림대성심병원 442→402px다. 검증 JSON과 스크린샷은 Git 제외 `.local/admin-schedule-months-20261218/`에 보관했다.
- 최고관리자는 전체 교육기관의 진행 상황을 정리한 통합 표를 메일로 수신할 예정이며, 기관별 교육자는 소속 기관의 대상 기록만 수신하는 기존 설계를 적용한다. 구체적인 메일 발송 기능·조건·주기·표 항목은 이후 정의하며 이번에는 설계만 기록했다.
- 변경 파일: `components/admin/EducationSchedulePanel.tsx`, `lib/education-schedule.ts`, `tests/education-schedule.test.mjs`, README, DECISIONS, PROJECT_STATUS.
- 전체 테스트 **268/268**, TypeScript, 전체 ESLint 오류·경고 0/0, Next.js 15.5.29 production build 통과. 월 경계선, 병합된 월 헤더 및 주석·원본 열 폭과 무관한 열 자동 맞춤에 대한 회귀 검사를 추가했다.
- 운영 Storage 원본·기존 계정·학습·수료 기록에 대한 쓰기는 수행하지 않았으며, **Hosting 미배포**. 다음 배포에서 실제 관리자 화면을 확인한다.

## 2026-12-18 후속 — 사용자 표 도움말 및 연간 일정 세로 공간 확보

- 활성상태, 교육자, 메일수신여부의 제목·개별 셀 및 등록/수정 폼에 각각 '현재 프로그램에 참가한 사용자', '실제 교육을 담당하는 교육자', '해당 교육기관에서 각 피교육자의 교육 진도 및 각종 진행 상황을 메일로 전달받게 되는 교육자' 설명을 커서 도움말로 표시한다. 공통 정의를 재사용한다.
- 연간 일정 제목 글자 크기를 24px에서 14.4px(60%)로 변경하고 원본 파일명 표시와 하단 시트 탭을 제거했다. 다중 시트만 상단 선택 메뉴를 제공한다. 연도·기관 선택, 버전, 가져오기·업데이트 기능을 상단 한 줄에 모으고 일정 영역의 상하 여백·행 높이·주석 간격을 압축했다. 연간 일정의 열 너비는 원본 문자 단위 너비로부터 계산하여 워크북 조회 순서에 따른 표시 차이를 방지한다.
- 현재 운영 Storage의 실제 XLSX 3개를 읽어 로컬 Chrome 1366×768 격리 화면에서 세브란스 13행/주석 3개, AMC 24행/주석 3개, 한림대성심병원 20행/주석 1개가 세로 스크롤 없이 보이는 것을 확인했다. 세 일정의 표 높이는 각각 311/526/442px이고 표와 주석에 626px를 사용할 수 있다. 과거 AMC 다중 시트 보관본으로 상단 6개 시트 선택도 확인했다. 사용자 표·폼에서는 세 설명의 정확한 문구와 수정 값 전송을 확인했다.
- 변경 파일: `lib/user-roster.ts`, `components/admin/{AdminUserTable,RosterEntryForm,EducationSchedulePanel}.tsx`, `app/(admin)/admin/page.tsx`, `lib/education-schedule-workbook.ts`, README, DECISIONS, PROJECT_STATUS.
- 전체 검사 **267/267**, TypeScript, 전체 ESLint 오류·경고 0/0, Next.js 15.5.29 production build 통과. 로컬 브라우저 검사 결과와 화면은 Git 제외 `.local/admin-compact-20261218/`에 보관했다.
- 운영 Storage 전후 읽기 대조에서 엑셀 3개와 폴더 표식의 generation 및 MD5가 모두 동일했다. 원본 파일과 버전 보존, 계정·학습·수료 기록 유지, **Hosting 미배포**. 다음 배포 후 운영 관리자 화면을 확인한다.

## 2026-12-18 후속 — 사용자 명단 메일수신여부 열

- 사용자 관리 표와 신규/수정 폼에서 대표여부를 **메일수신여부**로 변경했다. yes로 지정된 교육자는 소속 교육기관의 피교육자 교육 미이수 여부와 매월 교육 이수 결과 메일 수신 대상으로 정의한다. 타 기관 기록은 수신 대상에서 제외한다. 교육자 및 수신 여부가 모두 yes여야 하며, 추후 구체적인 발송 시점·내용·조건을 정의한다. 이번 작업에서 메일 발송 기능 또는 기존 발송 동작을 변경하지 않았다.
- 조회 시 기존 대표여부 및 공백 포함 제목을 새 열과 호환하고, 새 값이 있으면 우선한다. 명단 등록(Excel 및 한 줄 추가)·수정은 명시된 열을 메일수신여부 yes/no로 저장하며 미설정은 조회 시 no로 표시한다. 기존 등록자의 데이터는 일괄 변환하지 않는다.
- 변경 파일: `lib/user-roster.ts`, `app/api/admin/patients/route.ts`, `app/(admin)/admin/users/page.tsx`, `components/admin/{RosterEntryForm,AdminUserTable}.tsx`, `tests/admin-api-access.test.mjs`, README, DECISIONS, PROJECT_STATUS.
- 검사: 전체 **267/267**, TypeScript, ESLint 오류·경고 0/0, Next.js 15.5.29 production build 통과. 시험용 명단으로 Chrome에서 기존 yes 및 새 no 표시, 수정 폼 저장값, 이전 열의 중복 표시 없음과 열 도움말을 확인했다. 증적은 Git 제외 `.local/roster-mail-receipt-20261218/`에 저장했다.
- **Hosting 미배포**, 기존 운영 명단/Auth/학습·수료 기록은 변경하지 않았으며 메일 발송도 실행하지 않았다.

## 2026-12-18 후속 — 일정표 최초 가져오기·업데이트 및 주석 분리

- 버튼을 **일정표 가져오기·업데이트**로 변경했다. 연도·교육기관 선택 여부 또는 빈 목록/목록 조회 중에도 파일 선택이 가능하다(업로드 중 중복 클릭만 방지). 서버가 업로드 파일명 자체에서 연도·기관·버전을 판별하며 빈 목록의 첫 파일, 신규 기관/연도, 기존 기관의 더 높은 버전을 등록한다. 업로드 후 해당 기관·연도를 자동 선택하고 최신 일정을 다시 조회한다. 이전 파일을 덮어쓰거나 삭제하지 않는다.
- 연간 일정 하단 별표 설명 행과 교육 프로그램 URL 안내 행을 별도 주석 영역으로 분리한다. 실제 AMC의 일정 24행 및 주석 3개, 세브란스 일정 13행 및 주석 3개, 한림대성심병원 일정 20행 및 주석 1개를 확인했다. 기존 엑셀 파일의 원본 바이트와 기타 워크시트 표시를 보존한다.
- 실제 Chrome 격리 검사에서 빈 목록의 최초 파일 가져오기(초기 조회 미완료 상태 포함), 실제 세 기관 파일 자동 선택, 주석 표시, 시험용 AMC v1.05 갱신·v1.04 유지·낮은 버전 거절을 검증했다. 원본 바이트 대조 시 SheetJS가 Buffer 객체에 보조 속성을 붙이는 동작을 확인해 파싱 대상 Buffer를 복사하도록 보완하고 재검사했다.
- 변경 파일: `components/admin/EducationSchedulePanel.tsx`, `app/api/admin/education-schedule/route.ts`, `lib/education-schedule.ts`, `lib/education-schedule-workbook.ts`, `tests/education-schedule.test.mjs`, README, DECISIONS, PROJECT_STATUS.
- 최종 전체 검사 **265/265**, TypeScript, 전체 ESLint 오류/경고 0/0, Next.js 15.5.29 production build 통과. 격리 브라우저 화면과 로그는 Git 제외 `.local/education-schedule-import-20261218/`에 보관했다.
- 운영 Storage를 읽기 전용으로 재조회한 결과 `education_schedule/`에 XLSX 0개로 사용자 설명과 일치했다. 이전 작업 시 조회했던 세 기관 파일은 검증용 보관본으로만 사용했다. 이번 작업에서 실제 파일을 올리거나 삭제하지 않았다. **Hosting 미배포**, 수료 기준 및 학습 기록 유지.

## 2026-12-18 후속 — 관리자 각 교육기관 연간 일정

- 관리자 사이드바 사용자 관리 바로 아래에 **각 교육기관 연간 일정** 메뉴를 추가했다. 연도·기관 드롭다운, 최신 버전·보관 수, 일정 업데이트(파일 선택)와 Excel 형태의 시트 표시를 제공한다. 현재/다음 연도와 기존 파일 연도를 표시한다.
- Storage `education_schedule/`에서 실제 파일명 `연간일정_기관_연도_v버전.xlsx`을 파싱하고 버전 요소를 숫자로 비교한다. 기존 2026년 AMC v1.04, 세브란스 v1.02, 한림대성심병원 v1.04를 확인했다. 실제 워크북 3개(표시 시트 8개, AMC 6개)를 읽어 표시값, 색상, 병합 셀, 시트 탭을 구현했다. 포맷만 남겨진 빈 행을 제외해 연간 일정의 실제 27/16/21행과 30개 열을 표시한다. 일정 표의 실무·감독·대상·모듈과 날짜 헤더는 스크롤 시 고정한다.
- 인증된 GET/POST `/api/admin/education-schedule`은 관리자 전용이며 선택한 기관·연도와 파일명 일치, 최신 버전보다 큰지, 정상 XLSX인지 검증한다. 원본 바이트를 신규 이름으로 저장하며 generation-match=0을 적용한다. 같은 이름 덮어쓰기나 이전 버전 삭제는 수행하지 않는다. 업로드 뒤 최신 목록/표를 다시 조회하고 다음 연도 첫 일정도 등록 가능하다.
- 브라우저 격리 검증: 실제 관리자 메뉴 순서, 연도·3기관 선택, AMC 6개 시트, 병합·색상, 1366/1920 화면 스크롤 확인. 격리 저장소에 시험용 AMC v1.05를 파일 선택으로 올려 새 표로 바뀌고 기존 v1.04 원본 바이트가 보존되며 낮은 버전 추가를 거절하는 것을 확인했다. 운영 Storage에는 쓰지 않았고 재조회로 원래 4개 객체(엑셀 3개 및 폴더 표식)의 세대와 MD5가 모두 동일함을 확인했다.
- 변경 파일: `app/(admin)/admin/page.tsx`, `components/admin/EducationSchedulePanel.tsx`, `app/api/admin/education-schedule/route.ts`, `lib/education-schedule.ts`, `lib/education-schedule-workbook.ts`, `tests/education-schedule.test.mjs`, README, DECISIONS, PROJECT_STATUS.
- 최종 전체 검사 **263/263**, TypeScript, 전체 ESLint 오류/경고 0/0, Next.js 15.5.29 production build 성공. 원본 조회 MD5 및 브라우저 결과/검사 로그는 Git 제외 `.local/education-schedule-20261218/`에 보관했다.
- **Hosting 미배포**, 실제 운영 파일의 추가·교체·삭제는 하지 않았다. 이전 학습/계정/수료 기록 및 기준도 유지한다. 다음 배포 후 관리자 계정으로 실제 일정 조회와 사용자 지정 새 버전 업로드를 확인한다.

## 2026-12-18 후속 — 내과전공의용 NVUGIB 강의 설명 안내 추가

- 운영 Storage `EGD_Hemostasis_training/lecture/Fundamentals_of_NVUGIB_Management.docx`의 기존 소개 문장 아래에 사용자가 지정한 '* 아래에 있는 진행 버튼을 눌러 오른쪽에 있는 전체 강의 동영상을 시청하세요. 작다고 느끼시는 분은 전체 화면으로 키워서 시청하세요.' 문단을 추가했다.
- 변경 전 객체 세대·메타세대 확인 후 조건부 저장했다. 재다운로드 SHA-256, 두 문단의 정확한 내용, DOCX 내부 본문 외 ZIP 엔트리와 접근 권한/메타데이터, 나머지 5개 Storage 객체의 세대·MD5 일치를 검증했다. Mammoth 웹 변환 결과도 두 문단 일치를 확인했다. 원본·수정본 및 증적은 `.local/nvugib-fundamentals-instruction-20261218/`에 보관했다.
- 문서 수정 및 PROJECT_STATUS 기록만 갱신했다. 이전 로컬 코드 검증 259/259 및 빌드 상태를 유지하며 이번 자료 변경은 문서 검증으로 확인했다. Hosting 미배포이며 수료 기준과 기존 운영 기록은 유지한다.

## 2026-12-18 후속 — 내과전공의용 강의 소개 및 NVUGIB 사전 영상 반복

- 사용자가 지정한 설명 문장을 그대로 담은 `Fundamentals_of_NVUGIB_Management.docx`를 새로 만들고 운영 Storage `EGD_Hemostasis_training/lecture/`에 신규 등록했다. 기존 파일이 없음을 확인하고 generation-match=0으로 생성했으며 재다운로드 내용·SHA-256·Storage MD5를 대조했다. 기존 객체 5개(두 본영상, 총론 문서·사전 영상, 폴더 표식)의 세대와 MD5는 동일하다.
- 총론 및 16개 증례에서 사용하는 `NvugibLearningViewer`의 사전 영상은 진행 전 음소거 자동 반복(autoPlay/loop) 상태다. 진행 버튼을 누르면 사전 영상을 일시정지하고 반복/자동 재생을 해제하며, 오른쪽 본영상 재생을 시작한다. 사전 영상이 없는 내과전공의용 강의는 새 설명과 진행 버튼을 표시한다. 시청 기록 제목·카테고리·80% 본영상 수료 조건·리포트 판정은 유지했다.
- 브라우저 격리 검증: 총론 실제 4.57초 사전 영상과 ESD_ulcer_01 실제 7.17초 사전 영상이 각각 끝에서 처음으로 다시 이어지는 것, 진행 후 정지 및 loop 해제, 진행 시 오른쪽 시험용 영상 재생을 확인했다. 새 DOCX의 웹 변환과 화면에서 문장 일치 확인도 완료했다. 운영 학습 기록에는 쓰지 않았다.
- 반영 파일: `app/(public)/courses/[category]/components/NvugibLearningViewer.tsx`, `tests/lint-refactor-hook-dependencies.test.mjs`, `tests/nvugib-case-materials.test.mjs`, README, DECISIONS, PROJECT_STATUS. 운영 Storage 새 DOCX와 로컬 검증 결과는 `.local/nvugib-preview-loop-20261218/`에 보관했다.
- 최종 검사 **259/259**, TypeScript, 전체 ESLint 0오류·0경고, Next.js 15.5.29 production build 통과. 신규 문서 ZIP 구조와 웹 표시를 확인했다. 다른 과정과 수료 기록을 변경하지 않았다. 검증용 사전 영상 임시 복사본 2개(1,156,498바이트)는 정리했다.
- Storage 문서 신규 등록 완료, **웹 Hosting 미배포**. 다음 배포 후 실계정에서 강의 및 증례 진입과 진행 동작을 확인한다.

## 2026-12-18 후속 — F1 NVUGIB 총론 두 강의에도 공통 학습 화면 적용

- 이전의 16개 증례 화면을 `NvugibLearningViewer`로 일반화했다. 총론 카드 두 개도 왼쪽 문서·사전 영상·진행, 오른쪽 기존 영상 플레이어를 사용한다. 인증된 자료 API는 기존 증례 코드와 별개로 허용된 총론 강의 ID 2개를 조회한다. `NVUGIB_overview`의 실제 문서 및 사전 영상은 필수이며, 본영상만 있는 `Fundamentals_of_NVUGIB_Management`는 제목과 진행 안내를 보여준 뒤 영상으로 진행한다. 나중에 실제 동일 이름의 부속 자료를 업로드하면 표시한다.
- 지난 증례 변경(f6d9fe9)과 이번 변경을 각각 Git diff로 대조했다. 수료 판정·시청 저장·교육자 리포트 관련 `lib/report-watch-time.ts`, `lib/hooks/useVideoWatchTime.ts`, `app/api/video/watch-time/route.ts`, `app/api/instructor/generate-report/route.ts` 차이는 0이다. 실제 본영상 시청 80% 기준, F1 카테고리와 두 강의의 원래 제목/로그 코드(`NVUGIB_overview`, `NVUGIB_Mx_basics_for_residents`)를 유지한다. 사전 영상/진행 전 영상 기록은 수료에 집계하지 않는다.
- 운영 Storage `EGD_Hemostasis_training/lecture/NVUGIB_overview.docx`의 구형 안내 문장 한 개를 '아래에 있는 진행 버튼을 눌러 오른쪽에 있는 전체 강의 동영상을 시청하세요.'로 교체했다. 나머지 본문/XML 외 ZIP 엔트리, 기존 객체 접근 권한·메타데이터를 보존하고 새 버전 재다운로드 SHA 검증을 마쳤다. 본영상 2개·사전 영상 1개·폴더 표식의 기존 세대와 MD5는 동일하다.
- 실제 강의 2편의 Chrome 격리 검증 4/4 통과. 1920×1080, 1366×768의 원래/신규 영상 표시 크기가 각각 총론 986×762 및 583×450, 내과전공의용 1355×762 및 800×450으로 동일했다. 총론 사전 영상(4.57초) 자동 재생, 본영상 진행 전 정지·기록 미시작, 진행 후 자동 재생을 확인했다. 내과전공의용 강의는 실제 사전 파일이 없어 진행 안내만 표시한다. 운영 학습 기록은 시험에 사용하지 않았다.
- 변경 파일: `app/(public)/courses/[category]/components/NvugibLearningViewer.tsx`(기존 NvugibCaseViewer 일반화), 같은 과정 `page.tsx`, `utils/stateInitializer.ts`, `app/api/nvugib-case/route.ts`, `lib/nvugib-materials.ts`, `tests/{nvugib-case-materials,nvugib-overview-lecture-card,lint-refactor-hook-dependencies}.test.mjs`, README, DECISIONS, PROJECT_STATUS.
- 최종 검사 **259/259**, TypeScript, 전체 ESLint 0오류·0경고, Next.js 15.5.29 production build 통과. 증적과 원본/수정 DOCX는 Git 제외 `.local/nvugib-overview-20261218/`에 저장했다. 독립 Word 페이지 렌더러가 지원되지 않아 문서 내부 구조 대조와 실제 웹 문서 변환을 수행했다. 검증용 임시 영상 복사본 3개(215,647,506바이트)를 정리했다.
- 운영 Storage DOCX만 갱신했다. **웹 Hosting 미배포**, 영상 원본·기존 학습 기록·수료 기준 유지. 다음 배포 후 운영 계정으로 총론과 증례의 진입/진행 및 수료 리포트를 확인한다.

## 2026-12-18 — F1 NVUGIB 증례 설명·사전 영상·진행 재구성

- 16개 증례 카드 선택 시 인증 API에서 같은 이름의 DOCX, `_prevideo.mp4`, 본영상 `.mp4`를 한 번에 읽는다. 왼쪽 문서와 사전 영상(음소거 자동 재생), 진행 버튼, 오른쪽 기존 FullScreenVideoPlayer를 배치했다. 작은 화면에서는 문서 자체 스크롤로 사전 영상과 진행 버튼을 계속 표시한다. 진행 전 본영상은 재생/시청 집계를 비활성화하고, 진행 시 사전 영상을 정지하고 본영상 자동 재생을 요청한다. 기존 80% 시청 판정·제목·카테고리·종료 처리를 유지한다.
- 본영상의 실제 메타데이터와 표시 영역 폭을 비교해 필요한 경우에만 외부 사이드바를 임시로 접고 기존 표시 높이를 유지한다. 모든 16개 영상의 헤더 해상도를 조회했다. 실제 ESD_ulcer_01(1000×750)·cancer_bleeding_01(1280×720)의 Chrome 격리 시험에서 1920×1080과 1366×768 각각 기존/신규 영상 크기가 동일했다. ESD 1016×762 및 600×450, cancer 1355×762 및 800×450. 4/4 조합 모두 사전 영상 자동 재생, 진행 전 본영상 정지·시청 집계 없음, 진행 후 사전 영상 정지 및 본영상 자동 재생을 확인했다. 운영 학습 기록은 시험에 사용하지 않았다.
- 운영 Firebase Storage `EGD_Hemostasis_training/cases/`에서 DOCX 16/16의 기존 안내를 새 문장으로 변경했다(15개 교체, 해당 안내가 없던 cancer_bleeding_02 한 개에 추가). 변경 전 파일 16개 다운로드 MD5와 기존 Storage 세대를 확인했다. DOCX ZIP의 본문 외 엔트리, 나머지 본문 문장, 접근 권한과 기존 사용자 정의/다운로드 메타데이터가 일치하고 갱신 후 재다운로드 SHA-256이 검증됐다. 나머지 객체 33개(영상 32개 및 폴더 표식)의 세대와 MD5는 일치했다. 전체 DOCX 웹 변환 16/16을 확인했다. Word 전용 LibreOffice 렌더러는 이 PC 런타임에 없어 독립 Word 페이지 이미지 검사는 미실시했다.
- 변경 파일: `app/api/nvugib-case/route.ts`, `app/(public)/courses/[category]/components/NvugibCaseViewer.tsx`, 같은 과정의 `page.tsx`, `components/FullScreenVideoPlayer.tsx`, `utils/stateInitializer.ts`, `components/viewers/CustomVideoPlayer.tsx`, `tests/nvugib-case-materials.test.mjs`, `tests/lint-refactor-hook-dependencies.test.mjs`, README, DECISIONS, PROJECT_STATUS.
- 최종 검사 전체 **258/258**, TypeScript, 전체 ESLint 0/0, Next.js 15.5.29 production build 통과. 앞선 전체 검사 1회에서 기존 교육주기 loopback 통신 검사가 fetch failed를 반환했으나 재검사에서는 통과했다. 해당 기능 코드는 이번 작업에서 변경하지 않았다.
- 원본/수정 문서, Storage 갱신 해시, 영상 해상도·화면 크기·Chrome 화면·검사 로그는 Git 제외 `.local/nvugib-case-20261218/`에 보존했다. 검증용 임시 MP4 복사본 네 개(109,158,005바이트)는 정리했다. **Storage DOCX 갱신은 완료했으며 웹 Hosting 배포는 아직 하지 않았다.** 운영 영상, 학습·수료 기록 및 기존 수료 기준은 유지했다. 다음 운영 배포 후 실제 피교육자 계정의 증례 화면을 확인한다.

## 2026-12-17 후속 — 운영 Hosting 배포 및 EMT 서명키 복구

- 사용자 요청에 따라 WebP 로그인 배경과 ESLint 정리본을 운영 Hosting에 배포했다. 전역 Firebase CLI15.11.0의 `firebase deploy --only hosting --project amcgi-bulletin --non-interactive` 종료0, Hosting **8d1efb46d7735d7c→e352dc6ddd07e301**, SSR **ssramcgibulletin-00126-ded→ssramcgibulletin-00128-jaj**(ACTIVE), 2026-12-17 20:21:34 KST 활성 릴리스를 확인했다.
- 배포 전 이전 운영 SSR에서 `EMT_IMAGE_VALIDATION_SECRET`이 누락되어 있는 것을 발견했다. 12월10일 정상 리비전 `ssramcgibulletin-00113-vez`의 기존 키를 같은 프로젝트 Secret Manager에 복원하고 바이트 일치를 확인했다. `firebase.json`의 `frameworksBackend.secrets`에 이름을 연결하여 이후 Hosting 배포에서도 유지한다. 새 리비전의 관리형 버전1 연결·기존 키 일치·평문 환경값 부재 및 기존 다른 환경값(변경0/추가0), 서비스 계정·메모리·시간제한 일치를 검증했다. 키 값은 출력·소스·검증 파일·배포 패키지로 복사하지 않았다. 기존 SSR 서비스 계정에 해당 비밀만 접근할 권한을 부여했다.
- 변경 파일: `firebase.json`, `tests/emt-image-rules.test.mjs`, README, `docs/EMT_IMAGE_RULES_20261210.md`, PROJECT_STATUS, DECISIONS. 추가한 비밀 연결 회귀 검사 포함 전체 웹 **255/255**, 이전 ESLint 0오류·0경고·TypeScript·Python API16/16 통과 및 최종 배포 빌드 완료를 확인했다. Hosting staging122개 정적 파일 중 WebP의 SHA 일치, SSR 비밀 연결과 `.local` 제외를 확인했다.
- 운영 직접 검증 **23/23**(화면/정적 이미지200, 미인증 보호 API401, Cloud Run `/health`200 및 `/analyze`, `/analyze-emtl` 빈 요청400), 운영 JS 번들 **23/23**이 로컬 배포 빌드와 SHA 일치했다. 로그인 HTML preload·50,538바이트 WebP, 관리자의 no-store 헤더, EMT P95/EMT-L turn50 프로필·수치·60Hz 기준을 확인했다. 운영 학생 데이터에 쓰거나 실제 분석·메일·수료·초기화 요청을 실행하지 않았다.
- 실제 Chrome에서 운영 로그인 배경과 입력 화면이 정상 표시되는 것을 확인했다. 인증 후 과정·관리자 기능은 사용자의 직접 로그인 이후 추가 확인한다. 배포·검증 증적은 Git 제외 `.local/hosting-release-20261217-eslint/`에 저장했다.

## 2026-12-17 후속 — ESLint 전수 정리 및 회귀 검증

- 전체 ESLint **오류 195→0, 경고 62→0**을 확인했다. 136개 `catch`의 명시적 `any`를 제거하고 공통 오류 처리에서 `unknown`의 메시지·코드·상태·스택·메일 진단을 확인한다. 명단/강의/Excel/리포트의 가변 필드는 안전한 동적 타입을 사용하고 Firebase/메일 옵션, 업로드 결과, 다운로드 응답에 구체적인 타입을 적용했다. 기존 ESLint 규칙과 검사 범위는 유지했다. `next build`의 기존 별도 lint 검사 정책은 유지하고 `npm run lint`를 독립 실행했다.
- 미사용 선언 및 Hook 의존성을 정리했다. 강의 목록과 사용자 프로필 조회가 불필요하게 반복되지 않고 관리자 화면 진입은 명단 조회만 한다. 영상 재생 중 종료 콜백이 갱신돼도 리스너 재등록·재생 위치 리셋 없이 최신 콜백을 사용한다. 교육/평가 사진은 `next/image`의 `unoptimized`·eager 원본 경로와 기존 화면 배치로 표시하고, EGD의 기존 사진 해시 목록과 로그인 WebP SHA-256이 그대로임을 확인했다.
- 기존 오류·경고 발생 소스 74개와 공용 명단 타입 `lib/user-roster.ts`, `next.config.ts` 주석을 변경했다. 관련 테스트 10개는 실제 공통 오류 처리 import·이미지 렌더링 변경에 맞춰 기존 검증을 유지했고, 오류 처리·바이너리와 비밀번호 제외 Excel 다운로드·Hook 조회 반복·영상 종료 저장에 대한 새 검사 8개(테스트 파일3개)를 추가했다. 변경 전후 파일 SHA·전체 목록은 Git 제외 `.local/eslint-cleanup-20261217/source-manifest.json`과 `changed-files.json`에 기록했다.
- 검사: **웹 254/254(기존246+신규8), Python EMT/EMT-L API 16/16, TypeScript, ESLint 0오류·0경고, Next.js 15.5.29 production build(71개 정적 페이지) 모두 통과**. 별도 Python 검사에 필요한 Flask3.0.0/flask-cors4.0.0만 Git 제외 검사 폴더에 설치했고 전역 패키지와 프로젝트 의존성은 유지했다. 기존 Browserslist 데이터 갱신 안내는 남아 있다.
- 실제 로컬 HTTP **19/19**(화면/정적 이미지200 8개, 미인증 보호 API401 11개)로 확인했다. 격리 Chrome의 로그인 배경 검사 10회 모두 WebP 요청 1회/URL API 요청0회, 응답 SHA 일치, 직전 WebP 최적화 화면 1366×768과 픽셀 차이0을 확인했다. CPX 원문/문진 기준, EMT·EMT-L 판정식 및 교육주기 초기화 정책은 유지했다.
- 운영 Hosting/Cloud Run 배포·실제 계정 로그인/제출·메일·학습/수료 쓰기·운영 초기화는 실행하지 않았다. 통과한 로컬 빌드를 보존하고 다음 배포시 운영 화면·계정 동작을 확인한다. 검사 로그/복구용 소스 사본은 `.local/eslint-cleanup-20261217/`에 있다.

## 2026-12-17 후속 — 로그인 배경 WebP 정적 제공

- 운영 Storage의 원본 PNG(1344×768, 1,286,713바이트)를 변경하지 않고 동일 해상도의 WebP 품질80으로 변환했다. `public/login-background.webp`는 50,538바이트(96.07% 감소), SHA-256 `04bd261b8d4f162d8ad3bbeec0391376ad4b9084334a2eb37a6ab7daf3079ad5`다.
- `app/login/page.tsx`의 배경 URL 조회 effect·상태를 제거하고 Hosting 정적 경로를 초기 HTML의 이미지 preload와 CSS 배경에 사용했다. 중앙·화면 채움·반투명 배경과 로그인 화면을 유지했다. 설치된 Firebase Next.js adapter가 `public`을 Hosting 정적 파일에 복사하는 것을 확인했다. 기존 URL API는 이전 클라이언트 호환용으로 유지한다.
- 동일 PC의 로컬 프로덕션 빌드, Chrome 1366×768, 브라우저 캐시 끔, 조건별 준비1회·측정5회 중앙값으로 비교했다. 제한 없음에서 페이지 이동→배경 수신 완료 **430→35ms(91.9% 감소)**, 10Mbps·40ms 지연에서 **1,604→332ms(79.3% 감소)**다. 이미지 요청 자체는 각각 295→21ms, 1,182→259ms다. 변경 후 초기 HTML의 preload·정적 WebP HTTP200·원본과 같은 해상도·응답 SHA 일치, 10회 모두 배경 API 요청0회·WebP 요청1회를 확인했다. 전후 화면 캡처의 RGB 채널 평균 절대차는 0.419/255였고 로그인 폼·배경 표시를 확인했다.
- 변경 파일: `app/login/page.tsx`, `public/login-background.webp`, README, PROJECT_STATUS, DECISIONS. 증적은 Git 제외 `.local/login-background-optimization-20261217/`에 있다. 전체 회귀 검사 **246/246**, TypeScript·프로덕션 빌드(71개 정적 페이지) 통과. 전체 ESLint 기존 오류195·경고62로 실패하며 로그인 파일에는 기존 `catch`의 `any` 1개가 남는다.
- 로컬 코드·빌드·화면 검증 완료. 운영 Hosting 배포 및 운영 CDN에서의 변경 후 로딩 시간은 미검증이다. 다음 Hosting 배포 후 `/login-background.webp`과 로그인 화면의 실제 요청을 확인한다.

## 2026-12-17 후속 — 로그인 배경 이미지 용량 점검

- 운영 로그인 배경 API와 이미지 응답 HTTP 200을 확인했다. Firebase Storage의 `templates/login_background.png`는 1344×768px, 1,286,713바이트였다. 한 차례 직접 요청에서 URL API 600ms, 이미지 요청·수신 464ms가 소요됐다. 브라우저 전체 로딩 시간은 측정하지 않았다.
- 원본을 수정하지 않고 메모리에서 WebP 품질 80으로 변환했을 때 동일 해상도 50,538바이트(96.1% 감소), 1280×731 48,266바이트, 960×549 35,276바이트였다. 해상도를 유지한 WebP와 Hosting 정적 파일을 통한 직접 로딩을 검토할 수 있다.
- 확인 결과만 기록했다. 이미지 파일, 소스, 운영 배포 및 Storage는 변경하지 않았다. 최적화 구현 시 원본 보존, 화면 품질과 초기 로딩 시간 비교가 다음 검사다.

## 2026-12-17 후속 — Firebase Hosting 배포 명령 실행 환경 점검

- CLI 설치는 정상이다. 전역 Firebase CLI 15.11.0, 프로젝트 로컬 CLI 15.1.0, Node.js 22.17.1을 확인했다. Windows 사용자의 저장된 PATH에는 `%APPDATA%\npm`이 있지만 현재 Codex에서 시작한 PowerShell 프로세스의 PATH에는 누락되어 `firebase` 명령을 찾지 못했다.
- 실제 Windows 사용자 권한에서 현재 프로세스 PATH에 npm 폴더를 추가한 뒤 `firebase --version`과 `firebase.cmd hosting:sites:list --project amcgi-bulletin --non-interactive`가 모두 종료 코드 0으로 성공했다. 프로젝트의 `npm.cmd run deploy -- --help`도 종료 코드 0으로 성공했다. 제한된 Codex 실행 환경에서는 CLI가 사용자 설정 파일을 열 때 EPERM도 발생했다.
- 이후 사용자가 보고한 `Not in a Firebase app directory (could not locate firebase.json)` 오류에 대해 `C:\Users\jhlee\OneDrive\문서\AIO-GI\firebase.json`의 존재와 기본 프로젝트 `amcgi-bulletin`을 재확인했다. 배포 전 해당 폴더로 이동해야 한다.
- `firebase` 명령 미인식이 재발했을 때 실제 Windows 사용자 PATH에 npm 경로가 등록되어 있으나 실행 중인 PowerShell에는 누락되어 있음을 재확인했다. 전역 `firebase.cmd` 직접 호출 및 현재 프로세스 PATH 추가 후 버전 조회(15.11.0), 로컬 `firebase.cmd` 버전 조회(15.1.0), `npm.cmd run deploy -- --help` 모두 성공했다. AIO-GI 폴더에서 `npm.cmd run deploy`를 실행하면 npm이 프로젝트 로컬 CLI를 찾아 전역 PATH 문제를 피할 수 있다.
- 변경 파일은 PROJECT_STATUS.md이며 소스, Firebase 구성, 사용자 환경 변수 및 운영 데이터는 변경하지 않았다. 실제 배포는 실행하지 않았다. 다음 배포에서는 올바른 사용자 터미널의 PATH를 확인하거나 프로젝트의 기존 npm 배포 명령을 사용한다. 배포 빌드와 운영 반영은 별도로 검증한다.

## 2026-12-17 후속 — 교육주기 초기화 최종 경고 및 확인

- 확인 문구 입력 후 교육주기 초기화 버튼을 누르면 브라우저 확인 창에서 대상 교육주기, 학습 저장 일시 중단, 기록 백업·검증 후 삭제, 제출·시각화 영상의 복구 불가를 알린다. 취소하면 확인 문구를 비워 다시 입력해야 하며 초기화 요청을 전송하지 않는다. 확인해야 기존 PC 도우미 reset API를 호출한다.
- 기존 연결·진행 중·교육주기 이름·확인 문구 조건을 버튼과 핸들러에서 확인한다. 백업 검증·조건부 삭제·수료 집계 절차는 유지했다.
- 변경 파일: `components/admin/TrainingCyclePanel.tsx`, `tests/training-cycle-reset.test.mjs`, AGENTS, README, `docs/TRAINING_CYCLE_RESET_20261217.md`, PROJECT_STATUS, DECISIONS.
- 로컬 검사: 전체 **246/246**, 초기화/관리자 확인 **37/37**, TypeScript 및 변경 컴포넌트 ESLint 통과. 실제 클릭 핸들러를 모의 실행해 취소 시 API 호출 0회, 확인 시 1회를 검증했다. 증적은 `.local/admin-reset-confirm-20261217/`에 저장했다.
- 이번 변경의 production build 재실행 및 운영 배포는 아직 하지 않았다. 운영 기록과 계정에는 변경이 없다. 다음 배포 시 최종 빌드와 관리자 화면을 확인한다.

## 2026-12-17 후속 — 관리자 중복 버튼 정리 및 기능 설명 통일

- 사용자 등록(Excel)은 첫 시트의 새 사용자를 기존 명단에 추가하고 신규 Auth 등록을 시도한다. 사용자 한 줄 추가도 같은 흐름이다. 사용자 정보 미러링은 현재 명단의 이메일을 기준으로 신규/기존 계정을 동기화하고 명단 밖의 일반 이메일 계정을 삭제한다. 최고관리자와 이메일 없는 계정을 보호하며 기존 계정 UID를 유지한다. 명단이 비정상이거나 도중에 바뀌면 명단 밖 계정 삭제를 차단한다. 사용자 관리 화면을 여는 것만으로 미러링하지 않는다.
- 중복 미리보기는 정규화된 이메일·이름·병원·년차·직위가 동일한 행을 찾는다. 별도 Firebase Auth 삭제 화면과 전체 로그 삭제 메뉴로의 중복 진입을 제거했다. 전체 로그 백업·삭제와 잔여 제출/시각화 영상 정리는 왼쪽 교육주기 초기화에서 수행한다. 중도 퇴사 등 특정 교육생 정리를 위한 선택 로그 백업·삭제 및 선택 제출 동영상 삭제는 접을 수 있는 '선택 교육생 자료 정리'에 배치했다. 기존 서버 API는 호환성을 위해 유지한다.
- 관리자 사이드바·헤더·사용자 관리·콘텐츠 관리·콘텐츠 업로드·교육자 접속 이력·교육주기 초기화·등록 폼·표 및 모달의 버튼/링크에 마우스 오버 기능 설명(title)을 추가했다. 사용자 정보 미러링, 등록 인원 표시와 명단 수정 후 안내를 명확히 했다.
- 변경 파일: `app/(admin)/admin/{page,users/page,contents/page,contents/upload/page,instructor-login-history/page}.tsx`, `app/(admin)/layout.tsx`, `components/admin/{AdminUserTable,AdminLectureListTable,RosterEntryForm,TrainingCyclePanel}.tsx`, `tests/admin-button-tooltips.test.mjs`, README, 초기화 안내 문서, PROJECT_STATUS, DECISIONS.
- 검사: 전체 **245/245** 통과, TypeScript 검사 및 Next.js 15.5.29 production build 통과. 변경 TSX에 린트 신규 지적 없음(기존 코드 비교 시 오류 14→11, 경고 4 유지). 초기 네트워크 검사 실패는 로컬 node_modules의 proxy-addr 2.0.7이 잠금 파일의 2.0.8과 불일치한 것이 원인이었다. 기존 캐시의 잠금 파일 무결성 검증 후 2.0.8을 복원해 재검사했다. package-lock 변경 없음. 증적은 Git 제외 `.local/admin-controls-20261217/`에 보관한다.
- 실제 학습 기록·명단·Auth·영상 및 수료 기준은 유지했다. 로컬 코드와 빌드 검증 완료. 운영 배포와 운영 관리자 계정에서의 브라우저 검증은 다음 배포 시 수행한다.

## 2026-12-17 후속 — 백업 경로 변경·전체 기록/리포트 삭제·제출 영상 정리

- 백업 경로를 **`C:\Users\admin\OneDrive - UOU\REA_products\AIO-GI관련\년도별학습성과백업`**으로 변경했다. 웹과 PC 도우미가 같은 상수를 사용하며 health 버전2/경로 일치까지 확인한다. 새 폴더에는 안내문과 Git 제외 설정만 준비했다. 종전 EGD 하위 백업은 이동·삭제하지 않았다.
- 관리자 수동 초기화에서 전체 과정/전체 교육생 리포트(Excel·CSV·JSON), 모든 이수·완료 로그, 시청 기록, 양쪽 EMT 분석 결과와 평가서를 독립 백업·검증한 후 운영본에서 삭제한다. 제출 결과/시각화 다섯 폴더의 비영상 결과 전부로 확대해 구형 PDF·Excel·CSV·JSON·문서·그래프 첨부도 포함한다. 리포트 확장자는 잘못 지정된 영상 MIME보다 우선한다. 이전 성적을 담는 원천 기록이 없어야 초기화 완료 처리하므로 새 기수 리포트에 누적되지 않는다.
- 남아 있는 피교육자 제출 영상과 분석 시각화 영상은 **파일 바이트를 다운로드/백업하지 않고 삭제**한다. 정확한 제출 폴더 경계만 허용하고 강의·시범·모범/demo/lecture/expert 등 영상은 보존한다. 모든 교육 콘텐츠·기준 자료·명단·Authentication도 유지한다. 이 항목은 아래 이전 기록의 ‘원본 영상 보존’ 중 제출 영상에 대한 정책을 대체한다.
- 영상 삭제 계획/완료 증명에는 경로·세대·크기·유형만 남긴다. 자동 만료된 404는 처리하고 교체된 세대/늦은 업로드는 재조회·조건부 삭제한다. 백업 손상은 기록·영상 모두 첫 삭제 전에 차단하며 부분 실패/영상 잔존은 새 교육주기 시작을 차단한다. 구형 백업의 오프라인 검증 호환성을 유지한다.
- 검사: 최종 전체 **243/243**, 초기화 관련 **34/34**, TypeScript·최종 production build(정적71페이지)·수정 모듈 lint 통과. 실제 로컬 HTTP **12/12**(화면200, 미인증API401, 잘못된Origin403, OPTIONS204)와 관리자 배포용 번들의 새 경로/영상 안내를 확인했다. 임시 웹 서버는 종료했으며 로그인 도우미는 최신 소스로 재시작해 새 경로·버전2·busy=false를 확인했다.
- 변경 파일: `lib/training-cycle-{backup,config,helper}.ts`, `components/admin/TrainingCyclePanel.tsx`, `tests/training-cycle-reset.test.mjs`, AGENTS·README·PROJECT_STATUS·DECISIONS, `docs/TRAINING_CYCLE_RESET_20261217.md`. 변경 전 소스 해시와 최종 증적은 Git 제외 `.local/training-cycle-followup-20261217/`에 있다.
- **운영 배포·실제 학습/성적 백업·초기화·제출 영상 삭제·명단/Auth 변경은 하지 않았다.** OneDrive 원격 동기화 완료와 실제 계정으로 초기화 실행/다른PC 복구는 미검증이다. 기존 저장소 전체 lint 문제는 이번 변경 범위가 아니다.
- 다음: 운영 반영 후 관리자가 종료할 교육주기와 도우미 연결을 확인해 수동 실행한다. 백업 검증·전체 삭제 완료 후 명단/Auth를 별도 교체하고 학습 시작을 누른다. 1월1일 자동 초기화는 계속 없다.

## 2026-12-17 — 수동 교육주기 초기화·전체 성적 독립 백업

- 달력 1월1일 초기화·연도 필터를 제거했다. 현재 교육주기의 기록을 배정 월별로 누적하며 13월·14월도 같은 주기에 남는다. 다음 달 자료 게시나 이전 사진/문서 삭제로 EGD 완료 수가 사라지지 않는다.
- 관리자 **교육주기 초기화** 메뉴를 구현했다. 확인 문구 입력 → 새 학습 저장 정지/진행 중 저장·분석 종료 대기 → 지정 OneDrive 폴더의 전체 리포트(Excel·CSV·JSON)/원본 기록 저장 → 디스크 flush/전 파일 SHA·Excel 재읽기 검증 → live 버전 일치 확인 → 조건부 삭제 → 명단 교체 대기 → 관리자 학습 시작 순서다. 백업 실패·원본 변경·부분 삭제 오류에 새 기수로 전환하지 않는다.
- 범위: 일반/EGD 완료 로그, EMT·EMT-L 평가서, video_watch_times, EMT·EMT-L 양쪽 emtJobs. 교육 콘텐츠·원본 영상·기준 자료·명단·Authentication·관리자/접속 감사 자료는 삭제하지 않는다. 기존 전체 로그 삭제 API는 새 메뉴를 안내하고 선택 로그/시청 정리도 초기화 쓰기 잠금을 따른다.
- 명단·Authentication은 사용자가 별도 관리한다. 메뉴를 여는 것만으로 계정이 바뀌지 않도록 기존 사용자 관리의 startup 자동 Auth 미러링을 제거했다. 사용자가 직접 누르는 관리/미러링 기능은 유지했다.
- PC 도우미 설치/대기 확인: `AIO-GI-Training-Cycle-Helper`, 이 사용자 로그인 트리거1개, 숨김 PowerShell7/Node, loopback3192. 실제 health에서 고정 백업 위치와 busy=false를 확인했다. 시작/로그인만으로 백업·삭제하지 않는다. Windows 기본 PowerShell의 실행 정책 오류는 설치된 PowerShell7 사용으로 해결했으며 시스템 정책은 바꾸지 않았다.
- 검사: 최종 전체 **230/230**, 초기화·인증/원본 보존·오류·동시 저장·계정 비변경 관련21개 포함. 타입 검사·최종 production build·새 모듈/공용/API targeted lint 통과. 변경한 기존 주요5파일은 수정 전후 오류28/경고3으로 증가없음. 최종 로컬 HTTP **13/13**(화면200, 미인증API401, 잘못된Origin403) 통과. 임시 웹 검증 서버는 종료하고 도우미는 유휴 대기로 유지했다.
- 문서/변경: AGENTS·README·이 문서·DECISIONS와 [전체 절차/보존·삭제 범위/복구](docs/TRAINING_CYCLE_RESET_20261217.md). 새 training-cycle 공용/백업/도우미 모듈, 관리자 API·화면, 학습 쓰기 잠금, 실행/설치/검증 스크립트와 관련 회귀 검사를 추가했다. .firebaseignore에 private .local을 제외했다. 이전 달력/일일 EGD 전용 시제품4개는 SHA 보존 후 정식 소스에서 제거했다.
- **실제 운영 사이트 배포·실제 학습/수료 기록 백업/삭제·명단/Auth 수정은 하지 않았다.** 백업 폴더에는 안내문과 Git 제외 설정만 준비했다. 실제 브라우저 관리자 계정으로 운영 초기화를 누르는 시험, OneDrive 클라우드 업로드 완료, 다른PC 복구는 미검증이다.
- 다음: 수정본의 운영 반영 후 관리자 화면에서 PC 도우미 연결을 확인한다. 종료할 기수의 이름과 백업 범위를 검토해 관리자가 수동 초기화를 실행하고, 명단/Auth 교체 후 학습을 시작한다. 소스/검사/작업 정의 증적은 Git 제외 `.local/training-cycle-reset-20261217/`에 있다.

## 2026-12-17 이전 초안 — 달력 연도 정책 폐기

- 로컬 소스 반영: 리포트는 현재 게시 사진/문서와 독립적으로 해당 완료 연도의 기록을 집계한다. 다음 달 교체·이전 교육 자료 삭제·월별 목록 행 제거 뒤에도 완료한 월의 실적을 유지한다. 한국 시간 1월 1일부터 기본 리포트는 새해 기록만 집계한다. 예년은 교육자 패널의 EGD 완료 연도에서 조회·내보내기할 수 있다.
- 기존 이름 기반/UID 기반 완료 로그를 이동·삭제·덮어쓰지 않는다. 신규 완료는 서버 완료 연도를 키와 본문·메타데이터에 넣고 같은 해 재시도의 첫 기록을 유지한다. 현재 학습 사진의 저장 세대·SHA 검증 및 진행/이탈 확인을 유지한다. 같은 계정·연도·배정 월·증례 코드는 한 건이며 13월·14월 교육 코드도 지원한다.
- 변경: lib/egd-completion.ts, 완료/이미지 URL/리포트/로그아웃 확인 API, 과정·교육자 페이지, 회귀 검사. 독립 백업은 lib/egd-completion-backup.ts, scripts/backup-egd-completions.mjs, scripts/Register-EgdBackupTask.ps1에 구현했다. README와 EGD 호환 안내를 갱신했다.
- 검사: 전체 **218/218**, 관련 집중 검사57/57와 마지막 보완 후31/31, 독립 백업7개 사례 통과. TypeScript·로컬 production build 통과. 공용/API 변경 모듈 lint 오류0. 리포트·과정·교육자 페이지의 기존 lint57오류/28경고는 수정 전후 동일하다. 로컬 HTTP7/7(화면200, 미인증 API401) 통과 후 자체 서버를 종료했다.
- 독립 백업 목적지는 사용자가 지정한 OneDrive의 `AIO-GI관련/EGD_Lesions_Dx_용_파일/년도별학습성과백업`이다. 원본 바이트·연도별 CSV·식별정보·검증 목록을 저장하고 재해시하며 이전 성공본을 자동 삭제하지 않는다. 완료 로그에 연결된 학습자만 식별정보에 포함한다. 인증키·비밀번호·토큰·환경 파일은 복사하지 않는다.
- **실제 복사·예약 등록은 승인 대기**: 자동 승인 검토가 원본 로그와 학습자 식별정보의 OneDrive 전송에 대한 구체적인 포함 자료 승인 부족을 이유로 최초 실행을 차단했다. 재시도하거나 우회하지 않았다. 운영 Firebase 자료는 수정하지 않았고 운영 배포도 하지 않았다. 매일18:00/로그인 시 예약은 코드만 준비했다.
- 다음: [정확한 백업 포함 항목](docs/EGD_ANNUAL_COMPLETION_20261217.md)의 전송 승인 후 최초 실제 백업·무결성 검사·예약 등록/실행을 확인한다. 운영 배포와 실제 로그인 계정의 완료 기록 쓰기·OneDrive 업로드 완료·다른 PC 복구는 미검증이다. 변경 전 소스와 검사 증적은 Git 제외 `.local/egd-annual-history-20261217/`에 있다.

## 2026-12-15 — EGD 증례 목록과 관리자 교차 점검

- 운영 Hosting **43084bd67d841a39**, SSR **ssramcgibulletin-00124-doy**에 배포했다. 두 과정 HTML HTTP 200, 배포 JS 해시 일치, 미인증 목록 API HTTP 401을 확인했다.
- F1·F2는 사진·질문·답변 세 파일이 있는 증례만 정렬해 표시한다. 동일 코드의 중복 사진 경로와 폴더 표시를 목록에서 정리하고, 강사 집계에서도 같은 목록과 사진 선택 순서를 사용한다. PNG가 있는 일반 증례의 사진 확인은 첫 번째 요청에서 끝난다.
- 두 과정에서 증례 코드 검색과 검색 결과 안의 이전·다음을 사용할 수 있다. 질문과 답변이 준비되면 진행이 활성화된다. 로그인 계정이나 과정을 바꿀 때 이전 목록 요청을 취소한다. Chrome 합성 화면에서 F1·F2 검색·건수·이전·다음·해제를 검증했다.
- 운영 데이터는 F1 10세트, F2 0세트다. F1은 12월 자료이며 그대로 대조한 세트의 해시는 기존 게시 기록과 일치했다. 현재 관리자 배정은 F1 118세트, F2 99세트가 코드화 가능한 상태다. 기존 한 달 전송은 선택 연차 전체를 교체하는 방식이며 이 PC의 기록으로는 이번 자료 감소 원인을 확인할 수 없었다. 웹 코드 배포만 진행했다.
- 웹 204/204, 타입 검사·변경 모듈 린트·프로덕션 빌드 통과. 저장소 전체에는 기존 린트 오류 198개가 남아 있다. 완료한 자체검사 브라우저와 재생성 가능한 캐시 622개(464,889,893바이트)를 정리했다. 이전 운영 SSR과 스토리지 대조·정리 증적은 비공개 .local/egd-cross-check-20261215/에 보존했다.

## 2026-12-15 — GitHub main 푸시 복구

- 로컬 `051`(`7087208`)과 GitHub `050`(`e3747db`)가 갈라져 일반 push가 거부됐다. `DECISIONS.md`와 `PROJECT_STATUS.md`의 날짜별 기록을 병합하고, 두 커밋을 부모로 둔 `62e48c6`을 일반 push로 게시했다.
- 인증된 시험 push, 실제 push, 원격 HEAD 재조회, `main...origin/main` 차이 0/0을 확인했다. 웹 테스트 202/202와 TypeScript 검사도 통과했다.
- 기존 미커밋 EGD 완료 관련 기록 두 건은 스테이징 상태로, 편집기 안내 수정은 작업 트리에 보존했다. 남은 문서 편집은 내용 검토 후 별도 커밋으로 처리할 수 있다.

## 2026-12-15 — EGD 사진 교체 전후의 학습기록 분리

- Firebase Hosting **3801e8488dbe59ef**, SSR **ssramcgibulletin-00122-boc**에서 F1·F2에 적용했다. 두 운영 과정 HTTP 200, 운영 과정 스크립트 SHA-256 일치 및 미인증 자료·완료·집계 API HTTP 401을 확인했다.
- 교체된 F1 사진 6장의 현재 바이트를 해시하고 교체 전 백업과 비교했다. 기존 학습기록 53개는 저장 세대·메타데이터·파일 해시가 동일하다. 같은 53개 경로를 운영 집계 코드에 읽기 전용으로 재현했을 때 새 사진 완료 0건이다. 새 사진의 합성 완료 6건을 더하면 정확히 6건으로 집계된다. 운영 계정의 시험 완료 기록은 생성하지 않았다.
- 과정 페이지, 증례 사진 URL, 완료 기록 API, 로그아웃 확인, 강사 보고서에서 연차·증례 코드와 사진 SHA-256을 함께 사용한다. 저장 세대가 바뀌어도 사진 바이트가 같으면 동일한 완료로 집계한다. 사진이 바뀐 채 이전 화면을 제출하면 증례를 다시 열도록 안내한다.
- 전체 검사 202/202, TypeScript 및 운영 빌드 통과. 전체 ESLint 오류 201개가 남아 있다. F1·F2의 기본 마커 표시·숨기기, 진행 후 기본 표시 유지, 번호 선택 시 기본 표시 대체, 번호 재클릭 시 숨김, 2배 돋보기와 다음 증례 초기화를 배포 후보의 실제 컴포넌트로 Chrome에서 확인했다. F2 동작 검사는 합성 문장 마커를 사용했다. 이 운영 버전의 기본 버튼 문구는 ‘표시 보이기’와 ‘표시 숨기기’다.
- 다음 자료 게시에서도 별도 기록 변경 없이 현재 사진의 해시가 변경을 구분한다. 직전 SSR 원본과 비공개 검증 자료는 .local/egd-completion-identity-20261215/에 보존했다.

## 2026-12-15 — 최신 F1·F2 교육 자료 게시와 웹 답변 번호 마커

- 운영 Firebase Hosting **4d88ca873dbc287e**, SSR **ssramcgibulletin-00121-mem**에 배포했다. F1·F2 공개 경로 HTTP 200, 두 과정의 실제 스크립트 SHA-256 일치, 미인증 자료 API HTTP 401을 확인했다.
- 최신 월별 배정 22개 구간에서 F1 117세트와 F2 99세트를 게시했다. 운영 사진 및 질문·답변 DOCX 전부 648개의 목록·크기·MD5·SHA-256 기록이 코드화 사본과 일치했다. 웹에서 해석되는 증례 키도 216개 모두 고유하다.
- 과정 페이지와 EgdSelectedImageViewer.tsx, EgdRichDocument.tsx, DOCX 콘텐츠 API 및 lib/egd-answer-marker-server.ts를 연동했다. 답변 문장 끝 번호를 누르면 사진과 2배 돋보기에 해당 도형만 표시되고 다시 누르면 원래 사진으로 돌아간다.
- 전체 자동 검사 201/201 및 타입 검사·운영 빌드 통과. 격리 Chrome에서 두 과정의 켜기·전환·끄기, 돋보기와 증례 이동을 검증했다. 실제 게시 바이트와 동일한 자료로 F1 증례의 번호 2개를 웹 변환기에 통과시켰다. F2 실자료의 번호가 있는 답변은 현재 0개여서 F2 클릭 검증에 합성 증례를 사용했다. 운영 수강 계정의 진행 기록 생성은 미검증이다. 전체 린트의 기존 204개 오류는 남아 있다.
- 기존 F1 코드 10개 중 사진 해시가 바뀐 6개를 비교했다. 다른 사진으로 바뀐 코드 중 6개에 기존 학습기록 파일 53개가 연결되는 것을 확인했다. 기존 학습기록의 수정·이관은 별도 범위다.
- 다음 F2에서 번호를 사용하려면 편집기에서 답변에 번호 마커를 작성하고 해당 교육 자료를 다시 게시한다. 이전 F1 교육 파일 30개, 직전 SSR 소스와 검증 결과는 Git에서 제외한 .local/egd-answer-publish-20261215/에 보존했다.

## 2026-12-15 — EGD 웹 기능과 교육 자료 게시 상태 확인

- 운영 F1·F2 과정 페이지가 같은 검증 스크립트를 제공하며 Hosting 1f3552a78168f1b3의 내용과 일치했다. 공용 2배 돋보기, 질문 DOCX 표시 레이어, 답변 공개와 이전·다음 증례 기능을 제공하는 웹 코드의 배포를 확인했다.
- 2026-12-15T11:35:03+09:00 읽기 전용 확인에서 운영 Storage의 F1은 PNG·질문·답변 10세트였고 질문 10개 모두 이전 ‘왼쪽에 있는 sidebar’ 안내였다. F2의 이미지·질문·답변은 각각 0개였다. 웹 코드 배포는 로컬에서 수정한 문서와 배정의 게시를 대신하지 않는다.
- 답변 DOCX의 문장별 마커 번호를 눌러 왼쪽 사진의 해당 표시를 켜고 끄는 기능은 Windows 학습자 미리보기에 있다. 웹 DOCX API는 질문 파일의 마커만 가져오므로 번호 버튼과 답변별 도형 연결은 웹 연동이 남았다.
- 이번 점검에서 운영 자료를 교체하지 않았다. 다음 작업은 F1과 F2의 게시 대상 월·증례를 정해 새 자료를 코드화하고 전송하는 것과 번호 마커 웹 연동이다. 집계 근거는 Git에서 제외한 .local/egd-f2-lens-20261215/published-audit-20261215.json에 보존했다.

## 2026-12-15 — EGD F2 사진을 2배 돋보기로 변경

- F1과 F2의 EGD Lesion Dx 사진을 클릭하면 포인터를 따라가는 2배 돋보기가 켜진다. 사진을 다시 클릭하거나 사진에서 벗어나거나 Esc를 누르면 닫힌다. 사진에 표시 중인 도형도 함께 확대된다.
- 과정 페이지의 F2 큰 사진 창 연결을 제거하고 EgdSelectedImageViewer.tsx의 공용 돋보기를 사용한다. 표시 토글과 증례 교체의 기존 동작을 유지했다. egd-rich-selected.test.mjs와 egd-case-navigation.test.mjs의 검사 및 EGD 사용 안내도 갱신했다.
- 전체 테스트 200/200, 관련 테스트 22/22, 타입 검사 통과. 로컬 프로덕션 빌드를 완료했다. 기존 전체 린트는 오류 204개와 경고 61개다.
- 추가 확인: 현재 과정 페이지의 실제 F1·F2 JSX와 공용 사진·답변·이동 컴포넌트를 합성 증례로 격리 Chrome에서 구동했다. 각 과정 14/14, 총 28/28이다. 2배 돋보기와 포인터 이동, Esc 및 재클릭, 사진·돋보기 마커 토글, 진행 성공·실패, 질문 접기·복원, 이전·다음 증례 전환을 비교했다. 진행 기록 응답은 모의 처리했으며 운영 계정이나 Firebase에는 연결하지 않았다. EGD 회귀 검사 49/49를 다시 확인했다.
- 운영 배포 완료. Firebase Hosting **1f3552a78168f1b3**과 SSR **ssramcgibulletin-00120-zin**에 게시했다. 실제 F2 과정 응답과 그 스크립트가 검증 후보의 SHA-256과 같은 것을 확인했다. 홈·로그인·F2 과정 HTTP 200, 미인증 프로필 HTTP 401이다.
- 운영 F2 계정으로 진행 기록을 생성하는 검사는 하지 않았다. 상기 브라우저 비교는 합성 증례 기준이다. 직전 Hosting 51652f3b9351afeb과 SSR ssramcgibulletin-00118-dod의 소스 복구본과 배포 검증은 Git에서 제외한 .local/egd-f2-lens-20261215/에 보존했다.

## 2026-12-12 — EGD Lesion Dx 마커 명칭

- F1·F2 사진의 버튼과 원본 불일치 안내를 **마커 보이기 / 마커 숨기기** 용어로 맞췄다. 질문 DOCX의 왼쪽 마커와 진행 후 답변 사진의 마커는 서로 독립적이다.
- EGD 관련 14/14, TypeScript와 변경 파일 ESLint 검사 통과. 새 편집기와 시험 배정에서 나온 질문·답변 DOCX를 웹의 변환기에서 확인했다. 운영 사이트 배포는 하지 않았다.

## 2026-12-11 — 요청한 로컬 백업 정리와 오류 재점검

- 이전 배포/개발 백업을 사용자 요청 범위에서 삭제하고 실제 소스·학습 입력·전문가 영상·설정/인증·Git과 현재 production build를 유지했다. 세 OneDrive 프로그램을 합친 정리는 백업 1,300개와 Office 임시 기록 1개, 2,520,108,065 논리 바이트다.
- 웹 200/200·Python API16/16·typecheck·production build·정리 후 HTTP5/5 통과. 기존 lint204오류·61경고와 audit74(치명0/높음38/중간35/낮음1)는 남아 있다. 운영 배포/실제 계정 쓰기는 수행하지 않았다.
- 영상 검사 도구 1개 오탐 보정 외에 실행 소스/EXE와 원자료를 바꾸지 않았다. 상세·삭제/보존 지문·임시 생성물 정리는 [로컬 백업 정리 기록](docs/LOCAL_BACKUP_CLEANUP_20261211.md)을 따른다. 다음은 기존 lint와 의존성 경고를 기능별 호환성 검증과 함께 정비하는 것이다.

<!-- EMT_IMAGE_RULES_20261210 -->

## 2026-12-11 — 빌드 경로 분리 및 정비

- Next 개발 출력은 `.next-dev/`로 분리했다. 배포 빌드와 로컬 프로덕션 실행은 `.next/`를 쓰도록 `next.config.ts`, TypeScript 경로 및 Git·Firebase 제외 설정을 맞췄다.
- Firebase의 이전 배포 준비 산출물과 완료된 브라우저 시험 프로필을 정리했다. 파일별 크기와 SHA-256은 `.local/maintenance-20261211/generated-cleanup.csv.gz`에 있다.
- 타입 검사와 프로덕션 빌드 통과. 개발 서버와 프로덕션 검증 서버를 동시에 두고 로컬 EGD F1·F2 화면을 열어 표시 및 화면 확장 기능의 진입 경로를 확인했다. Python EMT·EMT-L API 검사는 격리 시험 의존성으로 16/16을 통과했다.
- 전체 웹 테스트 199/200. 기존 프록시 의존성 검사 1건이 남아 있으며 전체 lint는 기존 오류 204건·경고 61건이다. 실제 인증·Firebase 자료 전송과 운영 배포는 별도 확인이 필요하다.

## 2026-12-11 — 과정 화면의 사이드바와 배너 토글

- 왼쪽 사이드바 오른쪽 위 아이콘으로 사이드바와 상단 배너를 함께 접는다. 본문이 남은 가로·세로 공간을 사용하고 왼쪽 위에 복원 아이콘이 남는다. 현재 학습 화면과 키보드 초점은 유지된다.
- `app/(public)/courses/[category]/page.tsx`의 레이아웃과 `app/(public)/layout.tsx`의 배너 표시 조건을 조정했다. 사용 방법은 README에 기록했다.
- 타입 검사와 로컬 프로덕션 빌드 통과. Edge에서 실제 로컬 EGD F1·F2 과정 화면의 접기와 복원, 같은 본문과 버튼 유지, 초점 유지, 홈 배너를 확인했다. 1440×900 F1 화면의 본문은 1098×780에서 1393×868로 넓어졌다. 전체 테스트 199/200이며 기존 네트워크 의존성 테스트 1건이 실패했다. 전체 lint는 기존 오류 204건과 경고 61건이다.
- 빌드와 실행 중인 개발 서버가 출력 폴더를 공유해 발생한 로컬 500 오류는 개발 서버의 자동 재시작으로 복구했다. 설정 파일의 SHA가 일치하고 F1·F2 페이지가 다시 열리는 것을 확인했다.
- 로컬 정본에 반영했다. 운영 배포 후 실제 계정에서 증례를 연 채 토글하는 흐름을 확인한다.

## 2026-12-11 — EGD Lesion Dx 사진과 질문창 토글

- F1·F2 사진에서 중복 증례명과 웹 그리기 UI를 제거했다. 사진 오른쪽 위 **표시 보이기 / 표시 숨기기**는 선택된이미지편집에서 저장해 게시한 도형을 제어한다. 증례는 표시를 숨긴 채 열리며 진행은 도형의 표시 상태를 바꾸지 않는다. 사진 클릭으로 F1은 2배 확대경, F2는 큰 원본 사진을 연다.
- 답변 오른쪽 위의 **질문창 숨기기 / 질문 다시보기**로 질문을 접고 펼친다. 접은 공간은 답변이 사용하고 새 증례는 질문을 펼친 상태로 시작한다.
- 과정 페이지에서 `EgdSelectedImageViewer.tsx`와 `EgdCaseDocuments.tsx`를 공용으로 사용한다. `EgdImageDisplayToggle.tsx`, 도형 렌더러, 회귀 검사와 사용 문서를 갱신하고 편집 전용 `EgdF1PilotViewer.tsx`를 제거했다.
- EGD 회귀 49/49, 로컬 프로덕션 빌드와 타입 검사 통과. Edge에서 두 사진 비율의 토글 위치, F1 클릭 확대경과 Esc, F2 확대 연결, 답변 공개 전후 사진 표시, 질문 접기·펼치기와 답변 높이를 확인했다. 전체 테스트 199/200이며 기존 네트워크 의존성 검사 1건이 실패했다. 전체 lint는 기존 오류 204건과 경고 61건이다.
- 로컬 정본에 반영했다. 운영 배포 시 실제 F1·F2 계정에서 적용 상태를 확인한다.

<!-- REA_WORKSPACE_CLEANUP_20261210 -->
## 2026-12-10 — 공유 임시 작업 공간 정리

완료 작업 폴더26개를 사용자 승인 후 제거하고 고유 복구 자료를 .local 및 각 정식 개발 폴더에 보존했다. 실행 코드·EXE·CSV/원자료·설정·정상 엔진은 변경하지 않았다. Git 복구와 활성 작업은 유지했다. 참조 위치·삭제/보존 근거는 [작업 공간 정리 기록](docs/REA_WORKSPACE_CLEANUP_20261210.md)을 따른다.

<!-- MAINTENANCE_20261210 -->
## 2026-12-10 — 세 프로젝트 정리·최적화·오류 점검

- 완료/변경: 이미지 검사 반복 처리 최적화·API 타입/const 정리·간접 의존성3종 보안 수정·생성물 정리. EMT1.1.1/EMT-L1.1.2 EXE를 재빌드·검증했다. [변경·측정·복구 기록](docs/MAINTENANCE_20261210.md).
- 검사: 웹200/200·API16/16·typecheck·production build·로컬HTTP·변경파일lint 통과. 실제62장 사진 PASS/해시 불변. 영상 계산·기준·원자료·이전 작업은 유지한다.
- 미해결: 전체lint204오류·62경고, audit치명0·높음38·중간35·낮음1. 실제로그인제출/메일/수료·전체GUI·다른PC는 미검증.
- 다음: 기존 타입/보안 항목을 영향별로 보완하고 확인된 범위로 배포한다. 이번에는 운영 배포를 하지 않았다.

## 2026-12-10 — EMT/EMT-L 이미지 업로드 규칙 운영 반영

- 중복 내시경 사진과 왼쪽 고정 정보 불일치를 서버에서 검사한다. 시간·SCV·점멸/사진 경계와 미세 캡처 잡음을 제외한다. 위반은 FAIL·‘이미지 업로드 규칙 위반’만 표시하고 영상 분석·수료로 진행하지 않는다.
- 변경: 과정 페이지, 새 emt-image-check API/이미지 정책·서버 검증·클라이언트 모듈, emt-upload/emt-processor, 새13개/기존 시험 fixture, .env.example, README와 기록. 원본의 기존 미배포 변경은 보존했다.
- 검사200/200·타입·운영 빌드 통과. 제공 BMP62장의 고정 정보 일치·고유 사진62장을 로컬에서 확인했다. Hosting b15fc5714757a8e2·SSR ssramcgibulletin-00113-vez의 검사 코드와 API 인증을 확인했다.
- 남은 확인: 실제 운영 계정의 제출·메일·수료 쓰기와 전체 브라우저 배치. 변형된 유사 사진의 전수 검출을 보장하는 기능으로 표현하지 않는다. [검증·운영·복구](docs/EMT_IMAGE_RULES_20261210.md).

<!-- EMT_COURSE_TITLE_20261210 -->
## 2026-12-10 — Basic 4번 EMT/EMT-L 항목명 변경

- 표시 이름을 **4. EGD Method Training (EMT) & EGD Method Training - Light (EMT-L)**로 변경했다. 과정 목록과 선택한 EMT 화면 제목에 공통 적용된다.
- 변경 파일: app/(public)/courses/[category]/config/courseConfig.ts, PROJECT_STATUS.md 및 docs/EMT_DEMO_REPLACEMENT_20261210.md의 추가 기록이다. 항목 ID egd-method와 기존 영상 연결·학습 식별자는 유지했다.
- 검증: 별도 운영 검증본의 Next.js 프로덕션 빌드와 타입검사를 통과했다. Hosting e4686fe4680547c8·SSR ssramcgibulletin-00112-vir에 반영하고 실제 과정 JS의 새 이름·새 영상 경로·기존 안내문과 SHA-256을 확인했다. 서버·빌드 환경값은 동일하다.
- 원본의 다른 미배포 수정은 보존하고 이번 배포에서 제외했다. 실제 로그인 브라우저의 배치·클릭은 이 검증에 포함하지 않았다. 다음 확인은 새로고침 후 4번 항목의 표시다.



<!-- EMT_DEMO_REPLACEMENT_20261210 -->
## 2026-12-10 — Basic EMT/EMT-L 시범 영상 교체 완료

- 두 버튼을 EMT_demo.mp4 / EMT-L_demo.mp4로 변경하고 요청한 제목·비교 안내문을 적용했다. 새 연결 확인 후 기존 *_expert_demo.mp4 두 개를 Storage에서 삭제했다. 복구본은 로컬에 보관했다.
- Hosting a50b6cd651459b12·SSR ssramcgibulletin-00111-sig에 이번 변경만 운영 반영했다. 기존 미배포 EGD 수정은 작업 트리에 보존했다.
- 변경 파일: 과정 page.tsx, PROJECT_STATUS.md, DECISIONS.md 및 docs/EMT_DEMO_REPLACEMENT_20261210.md와 같은 이름의 JSON. 검사 173/173·타입·빌드·Firebase dry-run 통과; 운영 과정 JS와 새 영상 두 파일의 전체 무결성·H.264 메타데이터, 기존 두 활성 객체 부재를 확인했다.
- 남은 확인: 실제 로그인 브라우저의 두 버튼 재생. 판정·학습 기록·기준 및 분석 Cloud Run 배포는 변경하지 않았다. 상세 검증·복구는 [교체 기록](docs/EMT_DEMO_REPLACEMENT_20261210.md)을 따른다.

## 2026-12-10 — 선택된이미지편집 연동

- F1/F2 질문·답변의 표·삽입그림·안전한 링크와 독립 편집기 표시보기를 연결했다. 처음 증례 진입과 진행 단계 전환 시 원본 사진에서 시작하고, 기존 F1 관리자 표시/API/권한과 완료기록 성공 조건을 유지한다.
- 질문DOCX customXml의 normalized 표시를 해당 Storage generation 원본 SHA-256과 대조한다. HTML5 parser의 고정 React 노드 모델로 렌더링하고 원격그림·스크립트·Word 외부파일 접근을 차단한다.
- 변경: EGD 문서/이미지API, 과정페이지, 표시·서식 뷰어, helper/type, parse5 직접 의존성, 합성fixture 및 회귀검사. 자세한 내용은 docs/EGD_SELECTED_EDITOR_20261210.md.
- 검증: 전체187/187, 신규14/14, TypeScript 통과. 관련 lint0오류/이미지권고3경고. 독립 EXE 실제 생성 DOCX의 표·그림·링크·표시·SHA 호환을 확인했다. 격리 사본 프로덕션 빌드 결과는 독립 프로젝트 개발자용자료/reports/web-build.log에 보관한다.
- 운영 사이트 배포·Firebase자료변경·실제 계정 월별 전송/학습은 하지 않았다. 다음 작업은 운영 반영 후 실제 계정에서 전송·표시보기·진행·수료 흐름을 검증하는 것이다.

# AIO-GI 프로젝트 상태

<!-- EMT_ROLL_P95_RELEASE_20261210:BEGIN -->
## 2026-12-10 — EMT P95 기준 운영 반영 완료

EMT는 **영상 회전속도 P95≥18.410575358114013°/초**·점수=P95−기준으로 AIO-GI/Firebase/Cloud Run에 반영했다. EMT-L의 전체시야60Hz목표·50°1px빈도≤3.58은 유지한다. 독립 EXE는 EMT1.1.0·EMT-L1.1.1로 변경하지 않았다.

운영 분석 리비전은 `emt-video-analysis-emt-roll-p95-v1-1210`(100%), Firebase Hosting `308b8888b5a3e324`·SSR `ssramcgibulletin-00110-qav`다. API16·웹173개, 타입·빌드를 통과하고 EMT13+EMT-L7개 배열을 재현했다. 린트210오류·61경고 및 실제 확인 범위의 한계는 [배포·복구 기록](docs/EMT_ROLL_P95_RELEASE_20261210.md)을 따른다. 아래의 이전 날짜별 기록은 당시 상태다. 이번 작업은commit/push를 포함하지 않으므로 다른PC에서는 제품 reports의 AIO_GI_EMT_ROLL_P95_PATCH_20261210.zip과manifest로 최신 소스를 확인한다.

Windows Firebase CLI의SSR 초기화/함수검색이 기본10초로 끝나면 현재 PowerShell에서 `$env:FUNCTIONS_DISCOVERY_TIMEOUT = '120'`을 설정하고 같은 배포 명령을 재시도한다. 초단위의CLI 초기화 설정이며 운영 영상 분석 제한300초를 바꾸는 설정이 아니다. 조치·재시도 결과는 배포 기록의deploymentNotes를 따른다.
<!-- EMT_ROLL_P95_RELEASE_20261210:END -->

## 2026-12-09 — EMT-L 기존60Hz·50°3.58유지 배포 완료

- 사용자 승인에 따라 기존 판정식을 유지하고 평가프로필emtl-turn50-60hz-v1을 코드/응답에 명시했다. 10Hz·150°연구 후보는 운영에 적용하지 않았다.
- 독립판1.1.1을 빌드·교체했다. AIO는 오래된CSV요청 설명을 정리하고 프로필/실제Hz/50°빈도·기준을 전달한다. 일반EMT분석·기준CSV·학습/수료자료는유지했다.
- Firebase Hosting ca793d1fbcd0d22f·SSR ssramcgibulletin-00108-ziq배포완료. CloudRun emt-video-analysis-emtl-turn50-v1-1209가100%트래픽이다. 실제웹이호출하는URL과기본URL의health에서60Hz·50°·3.58을확인했다.
- 검사:7편판정/점수동일·실제900쌍직렬/병렬동일, 독립판8+3/무결성5/기존회귀12통과(3생략), API6·웹164·타입·운영빌드통과. 후보200초합성PASS/FAIL47.58초/51.19초로예상판정. 임시QA객체·태그정리.
- 남은문제:기존린트211오류·61경고는남음. 실제교육영상클라우드업로드·실제제출/메일/학습기록쓰기·EXE GUI조작은수행하지않았다. 현재7편재현을독립집단정확도로표현하지않는다.
- 변경파일:독립판평가프로필·버전/테스트·EXE, AIO python-server app/local_turn_evaluation/route test 및 lib/emt-analysis/emt-processor·새웹계약테스트·기록이다.
- 다음:현재평가방식을유지하고새기준자료에서필요시추적·판별을확인한다. 연구10Hz기준을운영에혼용하지않는다.

[배포기록](docs/EMTL_TURN50_RELEASE_20261209.md)

## 2026-12-08 — EMT-L의 50° 꺾임 기준을 Cloud Run에 반영

- EMT-L `/analyze-emtl`에 독립 실행 파일의 판정식을 연결했다. 촬영 정지와 단절을 제외한 유효 이동 100px당 50° 이상 꺾임 3.58회 이하면 영상 PASS다. 기존 사진 수·190–210초 영상 조건과 제출·수료 연결, 일반 EMT `/analyze`를 유지했다.
- 변경 파일은 `python-server/app.py`, 추적·판정 모듈 10개, Dockerfile·SciPy 고정·배포 설정, 신규 API 테스트와 이 기록이다. 원본 영상 7편의 로컬 추적 자료에서 독립 실행 파일과 7/7 일치했고, 실제 영상 900쌍의 직렬·병렬 결과가 일치했다. Flask API 5개, 관련 웹 시험 20개, TypeScript를 통과했다.
- 첫 후보의 200초 동시 요청은 기존 300초를 넘겼다. 4vCPU·요청 동시성 1·추적 작업 4개로 설정한 새 후보에서 200초 합성 PASS와 FAIL은 각각 48.49초와 53.74초였다. 운영 기본 URL도 같은 합성 PASS를 49.20초에 처리했다.
- 서울 리전 `emt-video-analysis-emtl-turn50-p4-1208`가 100% 트래픽을 처리한다. Cloud Build ID는 `e93ed540-b8ca-4c31-b7eb-6907f0e5304f`다. 이전 `emt-video-analysis-00016-w44` 리비전은 복구 대상으로 보존했다. 임시 합성 객체와 시험용 태그를 정리했다.
- Node 전체 시험은 160/161이다. 이 변경 전부터 로컬 환경에서 실패한 `tests/dependency-network-compat.test.mjs`의 proxy trust 검사 1건은 남아 있다. 자동 승인에서 내부 AVI의 QA 버킷 복사를 거절했으므로 운영 직접 확인은 생성한 합성 영상으로 했다. 피교육자 자료·기존 수료 기록·Firebase Hosting 릴리스는 유지했다.

## 2026-12-08 — 독립 일반 EMT EXE와 Basic 과정 분석 결과 대조

- 독립 EMT 분석.exe 1.0.0과 AIO-GI 로컬 Flask /analyze에서 같은 영상 11개, BMP 62장과 기준 CSV를 사용했다. SVM 점수, Mean G, Std G, 영상 길이, 검출·전체 프레임, 최종 판정과 분석 메시지가 11/11 일치했다. 최대 점수 차이는 0이다.
- 실제 AIO-GI 제출·결과 처리 코드에 11개 분석 응답을 연결하고 모의 Firebase에서 수치 전달과 제출 판정을 확인했다. 기존 EMT 완료 회귀 시험은 2/2 통과했다.
- 활성 분석 서버 emt-video-analysis-00016-w44 및 templates/x_train.csv를 읽기 전용으로 확인했다. 분석은 같은 Windows 엔진에서 진행했다. 운영 제출·수료 기록·배포와 기준 조정은 하지 않았다.
- 이번 변경은 이 기록이다. 원시 비교 결과는 독립 EMT 프로젝트 개발자용자료/reports/AIO_PARITY_20261208.json에 있다.

## 2026-12-08 — 독립 EMT-L EXE와 Basic 과정 분석 결과 대조

- 독립 EMT-L 분석.exe 1.0.0과 AIO-GI의 로컬 Flask /analyze-emtl에 동일한 AVI 7개, 기준 CSV와 BMP 47장을 사용했다. SVM 점수·영상 시간·검출 프레임·최종 판정 7/7 일치, 최대 점수 차이 0이다. 동작 및 최종 판정은 합격 4·불합격 3건이다.
- 실제 AIO-GI 제출 및 결과 처리 코드에 7개 실제 분석 응답을 연결하고 모의 Firebase에서 점수 전달을 대조했다. 42·47·48장은 허용, 41·49·62장은 제출 거절을 확인했다. 기존 EMT 완료 회귀 시험 2개도 통과했다.
- 활성 분석 서버 emt-video-analysis-00016-w44 및 운영 기준 CSV를 읽기 전용으로 확인했다. Windows에서 같은 엔진으로 계산했고 운영 시험 제출·수료 기록·배포를 실행하지 않았다. 이번 변경은 이 기록이다.
- 다음 개발에서 비교할 원시 수치와 해시는 독립 프로젝트 개발자용자료/reports/AIO_PARITY_20261208.json에 있다.

## 2026-12-08 — 치명 보안 경고 6건 대응과 단계별 호환성 확인

- 완료: proxy-addr 2.0.8, websocket-driver 0.8.3, protobufjs 7.6.6을 적용했다. XML parser는 Storage SDK용 4.5.7과 AWS 도구용 5.12.1로 나눴다. 상위 SDK와 모든 직접 의존성 버전은 유지했다. 설정 파일 7개 SHA-256 변경 0개이며 Firebase 연결·자료와 업무 로직을 바꾸지 않았다.
- 검사: network 157/157, protobuf 159/159, XML 161/161 전체 검사를 각 단계에서 통과했다. 세 단계 모두 타입·Next.js 빌드(69/69)와 홈·로그인 200, 미인증 관리자·표시 API 401을 확인했다. 실제 설치된 패키지로 Express·Firebase WebSocket·Firestore 직렬화·Storage XML 업로드 프로토콜 호환성을 검사했다. 오프라인 잠금 파일 dry-run을 통과했다.
- 보안 감사: 운영 의존성 경고 70→61, 치명 6→0. 높음 33·보통 26·낮음 2건과 기존 린트 211 오류·61 경고는 남아 있다. 모든 보안 문제가 해결된 것은 아니다.
- 변경 파일: package.json, package-lock.json, SDK 호환성 검사 3개, README.md, PROJECT_STATUS.md, DECISIONS.md, docs/SECURITY_2026-12-08.md, docs/MAINTENANCE_2026-12-08.md. 패치 전 파일과 단계별 복원 자료는 REA/aio-security-20261208에 보관했다. 기존 정리 작업의 미커밋 변경을 유지했다.
- 한계·다음 작업: 실제 계정·영상·메일·외부 모델과 브라우저 전체 흐름은 미검증이며 운영에 배포하지 않았다. 로컬 임시 서버는 종료했고 새 컴파일 캐시는 정리했다. 운영 반영 전 실제 주요 기능과 배포 준비 의존성을 확인한다. 남은 의존성 경고와 EMT 저장·삭제·공개화·작업 수명 문제는 [보안 대응 기록](docs/SECURITY_2026-12-08.md)과 앞선 점검 보고서에 기록했다.


## 2026-12-08 — 불필요한 생성물 정리와 오류 점검

- 완료: 이전 .firebase·.next 산출물, 오래된 mindvault-out과 TypeScript 캐시를 정리했다. 새 실행용 빌드는 유지하고 재생성된 Webpack 캐시를 제거해 순수 프로젝트 용량을 약 1.36GiB 줄였다. node_modules·학습 원자료·환경 및 Firebase 설정을 보존했다. 사본 생성·연결 분리·운영 배포는 수행하지 않았다.
- 수정: 기존 학습 저장·이탈 확인을 유지하면서 두 홈 링크를 Next.js Link로 변경하고 불필요한 let 1개를 const로 바꿨다. lint를 ESLint CLI로 통일하고 typecheck 명령을 추가했다. README·구조 문서·개발 규칙·기술 결정을 현재 상태에 맞게 갱신했다.
- 변경 파일: app/(admin)/layout.tsx, app/(public)/layout.tsx, app/(public)/instructor/page.tsx, package.json, eslint.config.mjs, AGENTS.md, README.md, Project_structure.md, DECISIONS.md, PROJECT_STATUS.md, docs/MAINTENANCE_2026-12-08.md.
- 검사: 수정 후 자동 테스트 154/154, TypeScript, Next.js 15.5.29 빌드(69/69), Python 3개 구문 검사와 로컬 프로덕션 HTTP 확인을 통과했다. 홈·로그인 200, 미인증 관리자·표시 편집 API 401. 임시 서버는 종료했다. 보호 파일 8개 SHA-256 변경 0개다.
- 남은 문제: 린트 211 오류·61 경고, 운영 의존성 감사 70건(치명 6)이 남았다. EMT 평가서·완료 로그 저장 실패 처리, 오류 시 제출 영상 삭제, 서명 실패 시 공개화 시도와 응답 뒤 작업 수명도 후속 수정이 필요하다. 실제 영상·로그인·외부 AI·메일 및 운영 배포는 검증하지 않았다. 상세 근거와 다음 작업은 [정리·점검 보고서](docs/MAINTENANCE_2026-12-08.md)를 참조한다.


## 2026-12-07 — F1 EGD Variation 첫 안내 문구 수정

- lib/egd-variation.ts의 첫 안내를 ‘가장 먼저 보세요. 전체 과정 해설 동영상입니다’로 바꿨다. 기존 A1 동영상 연결과 시청 기록 기준은 유지했다.
- 안내 문구와 A1 연결을 확인했고 전체 자동 테스트 154개를 통과했다. 운영에는 배포하지 않았다.

## 2026-12-07 — EGD Lesion Dx 이전·다음 증례 이동

- 완료: F1·F2 증례 화면 상단에 이전·다음 화살표, 증례 이름·목록 위치와 마침을 추가했다. 현재 카드 목록 순서를 사용하고 처음의 이전·마지막의 다음은 비활성화한다. 목록으로 나갔다가 다시 고를 필요 없이 다른 증례를 바로 열 수 있다.
- 수료 확인: 카드·화살표·마침은 기존 confirmActiveLearningExit를 거친다. 미완료·전송 실패 안내와 두 선택지를 유지한다. 취소하면 현재 증례에 머물고, 이동 승인 또는 서버에서 확인된 완료 후에만 새 증례를 연다. 이동은 완료 로그를 생성하지 않으며 재방문도 해당 증례에서 진행을 다시 눌러야 한다.
- 상태 처리: 새 증례의 사진·F1 버전·문답·답변 공개·오류·F2 확대 창을 초기화하고 세 자료를 병렬로 읽는다. 중복 입력과 전송 중 이동을 막고 과정·선택 항목·사용자 변경 시 요청을 취소한다. 오류가 나도 상단과 안내를 유지하며 사진 없는 상태의 진행은 비활성화한다. 미완료 확인창을 확대 창과 확대경보다 위로 올렸다. 기존 관리자 편집 권한과 사진별 표시 보관은 유지한다.
- 변경 파일: app/(public)/courses/[category]/page.tsx, 새 app/(public)/courses/[category]/components/EgdCaseNavigation.tsx, components/LearningExitDialog.tsx, 새 tests/egd-case-navigation.test.mjs, README.md, DECISIONS.md, PROJECT_STATUS.md.
- 검증: 새 회귀 시험 8/8과 전체 자동 테스트 154/154 통과. 실제 과정 함수와 learning-session에 모의 API를 연결해 F1·F2의 미완료 취소·승인, 완료 확인 뒤 이동, 전송 실패, 새 증례·재방문의 진행 요구, 마침, 중복 입력, 이미지 오류와 취소된 요청의 늦은 응답 차단을 확인했다. 실제 이동 상단의 서버 렌더링으로 양 끝과 잠금 중 버튼 상태를 확인했다. 최종 Next.js 15.5.29 프로덕션 빌드와 TypeScript 검사를 통과하고 정적 생성 69/69를 완료했다.
- 확인 범위와 남은 작업: 자동 브라우저 조작은 현재 브라우저 주소를 충분히 확인할 수 없다는 제한으로 중단했다. 이후 앱 입력은 하지 않았으며 실제 브라우저 클릭·화면 배치는 검증하지 못했다. 운영 자료·학습 기록을 변경하거나 배포하지 않았다. 앞선 표시 보관·관리자 편집 제한과 함께 운영 반영 및 기존 표시 1건 이전은 별도 작업이다.

## 2026-12-07 — EGD 표시 편집 권한을 최고관리자·지정 관리자로 제한

- 확인 및 수정: 기존 EGD 편집 GET·PUT은 일반 교육자도 허용했다. 두 동작을 서버의 requireAdmin으로 제한해 최고관리자와 admins 명단에 있는 지정 관리자만 그리기·수정·삭제·저장을 할 수 있게 했다. 일반 교육자와 학습자의 저장된 표시 조회 및 기존 진행 흐름은 유지한다.
- 화면은 프로필 API가 확인한 canEditEgdAnnotations로 편집 버튼을 결정한다. 프로필은 로그인 이메일의 실제 관리자 여부를 계산하며 사용자 명단의 자칭 권한 필드는 사용하지 않는다. 교육자가 아닌 지정 관리자도 편집할 수 있다. 응답 캐시를 금지하고 서버가 매번 권한을 재확인해 같은 로그인 토큰·이미 열린 화면에서도 관리자 해제 후 저장은 403으로 거부한다.
- 변경 파일: app/api/egd-dx-f1-pilot/route.ts, app/api/user/profile/route.ts, app/(public)/courses/[category]/page.tsx, tests/egd-f1-pilot.test.mjs, 새 tests/egd-annotation-permissions.test.mjs, README.md, DECISIONS.md, PROJECT_STATUS.md.
- 검증: 전체 자동 테스트 146/146 통과. 새 권한 시험은 실제 auth-server와 api-auth를 모의 Firebase에 연결해 최고관리자·지정 관리자 허용, 일반 교육자·학습자 거부, 권한 회수 후 같은 토큰의 저장 거부, 다른 관리자의 프로필 조회 및 미인증 접근 차단을 확인했다. 기존 이미지별 표시 보관 시험 22개도 관리자 편집 조건으로 통과했다. Next.js 15.5.29 프로덕션 빌드와 TypeScript 검사를 통과하고 정적 생성 69/69를 완료했다.
- 운영 관리자 지정·해제와 자료·표시·학습 기록을 변경하지 않았고 배포하지 않았다. 앞선 이미지별 영속 보관 수정도 포함한 운영 반영 및 기존 표시 1건의 실제 이전이 다음 작업이다. 실제 로그인 화면 조작은 자동 검사와 구분한다.

## 2026-12-07 — F1 EGD 표시를 이미지 내용별로 영속 보관

- 완료: F1 선·도형을 `egdDxAnnotations/advanced-f1-image:sha256:{hash}`에 사진별로 저장하도록 수정했다. 서버가 정확한 Storage generation의 사진 바이트를 스트리밍해 해시를 계산하며, 파일명·월·순서·연도와 독립적으로 같은 파일의 표시를 찾는다. 같은 사진을 여러 증례에서 쓰면 표시를 공유한다. 다른 사진이 같은 파일명을 재사용해도 기존 표시를 상속하거나 덮어쓰지 않는다.
- 증례 풀 제외·Storage 사진 삭제와 표시 저장은 분리된다. 사진이 없어도 표시 문서는 남고, 같은 파일을 다시 올리면 다시 연결된다. 사진 자체를 복원하는 기능은 아니다. 크롭·회전·재인코딩 등 파일 내용 변경은 새 사진으로 처리한다. 명시적으로 도형을 지워 저장한 상태는 빈 배열과 편집 버전으로 유지해 재게시 시 예전 표시가 되살아나지 않는다.
- 구형 증례·시범 표시 문서는 보존한다. 원래 기록이 가리키는 사진 버전을 확인해 현재 사진과 해시가 같을 때만 새 문서를 추가한다. 이전 중 원본 기록이 바뀌거나 같은 사진에 서로 다른 구형 표시가 있으면 자동 덮어쓰기를 하지 않는다. 원본을 확인할 수 없는 기록은 남기고 편집 화면에 보관 안내를 표시한다. 저장 전 사진 교체 검사, 편집 버전 충돌 검사와 진행 이후 학습자 표시 흐름은 유지한다.
- 변경 파일: `app/api/egd-dx-f1-pilot/route.ts`, `app/(public)/courses/[category]/components/EgdF1PilotViewer.tsx`, 새 `lib/egd-annotation-store.ts`, 새 `scripts/migrate-egd-annotations.mjs`, `tests/egd-f1-pilot.test.mjs`, `.gitignore`, 복원한 `scripts/submitted-video-lifecycle.json`, README.md, DECISIONS.md, PROJECT_STATUS.md.
- 검증: 표시 관련 22개를 포함한 전체 자동 테스트 143/143 통과. 파일 삭제 후 다른 월·이름으로 재업로드, 동일 이름의 새 generation, 다른 사진의 이름 재사용, 원래 표시 보존, 명시적 삭제 유지, 별칭 간 편집 충돌, 이전 미리보기·반복 실행, 원본 누락·중복 표시 충돌·통신 실패·이전 중 동시 변경을 모의 Firestore와 합성 파일로 확인했다. Next.js 15.5.29 프로덕션 빌드와 TypeScript 검사를 통과하고 정적 생성 69/69를 완료했다. 완성 빌드의 임시 로컬 서버에서 로그인 HTTP 200, 미인증 표시 GET·PUT 모두 HTTP 401을 확인하고 서버를 종료했다.
- 운영 읽기 전용 사전 점검: 기존 표시 원본 1건, 이전 가능한 사진 1건, 원본 누락·표시 충돌·유효하지 않은 기록 0건이다. 실제 이전 쓰기와 운영 사진 삭제·업로드, 학습 기록 작성은 실행하지 않았다.
- 개발 환경 복원: 체크아웃에서 빠진 기존 제출 영상 5일 수명주기 준비 JSON을 기록·기존 테스트의 범위대로 복원하고 Git 제외 예외를 추가했다. 이 수명주기 정책은 운영에 적용하지 않았다. Windows가 기존 패키지 폴더 삭제를 거부해 npm ci가 중단됐으며, 잠금 파일을 유지한 npm install로 개발 의존성을 복원했다. Next.js 15.5.29, @types/ws 8.18.2를 확인했고 package.json과 package-lock.json은 변경하지 않았다.
- 남은 작업: 운영 배포와 기존 표시 1건의 실제 이전은 아직 실행하지 않았다. 새 서버를 반영한 뒤 월별 이미지를 교체하기 전에 README의 이전 명령을 미리보기·적용 순으로 실행한다. 그때까지 기존 원본 사진을 보존한다. 실제 로그인 계정의 화면 재선택 및 월별 운영 전송은 이번 모의 검사와 구분한다. F2의 기존 화면과 수료 기준은 변경하지 않았다.

## 2026-12-07 — EGD Lesion Dx 표시의 재선택·월별 재게시 유지 점검

- 완료: F1 표시 API·뷰어·사진 버전 발급과 별도 내시경이미지관리의 Firebase 전송 소스를 대조했다. 표시는 Firestore의 advanced-f1-case:{imageName}에 저장되며 파일명과 Storage generation이 모두 같을 때만 조회된다. 저장 성공 후 화면을 닫거나 재선택하는 것은 유지된다. 로컬 배정 해제나 폴더 변경만 하고 클라우드 파일을 바꾸지 않은 경우도 연결에 영향이 없다.
- 확인된 제한: 월·코드 변경으로 파일명이 달라지면 기존 기록을 찾지 못한다. 같은 사진·같은 이름이라도 삭제 후 재업로드하면 generation이 달라져 표시 응답은 null이다. 별도 전송기는 선택 직위의 images·instructions를 전체 삭제 후 업로드하므로 연간·월별 재게시에도 이 제한이 적용된다. 이때 기존 표시 문서는 남지만 같은 이름의 새 사진에서 다시 저장하면 그 문서를 덮어쓴다.
- 테스트: node --experimental-strip-types --test tests/egd-f1-pilot.test.mjs 10/10 통과. 추가 일회성 모의 Firestore 시험으로 반복 조회 유지, 이름 변경 시 미조회, 새 generation에서 기존 기록은 남지만 미표시, 같은 이름의 재저장으로 이전 표시 덮어쓰기를 확인했다. 운영 Firebase에 접근해 표시를 쓰거나 삭제하지 않았고 실제 계정의 화면 재선택·운영 배포본은 이번에 검사하지 않았다.
- 변경 파일: PROJECT_STATUS.md만 점검 결과로 갱신했다. 프로그램 소스·설정·기존 표시와 학습 기록은 변경하지 않았고 배포하지 않았다. DECISIONS.md의 기존 파일명·generation 연결 기록은 구현 이력으로 유지한다.
- 남은 문제와 다음 작업: 재게시를 넘는 영속 연결은 미구현이다. 현재 전송기가 제공하는 sha256 메타데이터를 활용해 과정 구분과 이미지 내용 식별값으로 표시를 독립 저장하는 방식을 권장한다. generation 기반 동시 변경 검사는 별도로 유지하고, 기존 표시를 원래 이미지 내용과 확인해 이전하며 원본 기록을 보존해야 한다. 내용이 달라진 사진에는 이전 표시를 자동으로 적용하지 않는다. 이는 검토 권장안이며 아직 설계 변경이나 구현을 확정한 것은 아니다.

## 2026-12-06 — 다른 PC에서 이어서 작업할 기준

- 소스는 [jhlee409/AIO-GI](https://github.com/jhlee409/AIO-GI)의 `main`이다. 인수인계 기록을 만들기 전 로컬과 GitHub의 기준 커밋 `ecb2e7c`가 일치했다. 이 커밋에는 EGD 리포트 이메일 조회, 관리자 명단 미러링과 로그 백업, 관리자 페이지 캐시 설정이 포함되어 있다. 현재 PC의 원본 작업 폴더는 `C:\Users\jhlee\OneDrive\문서\AIO-GI`다. 다른 PC의 설치와 환경 설정은 [README.md](README.md#다른-pc에서-이어서-작업)를 따른다.
- 2026-12-06 한국 시간 19시 55분 공개본을 재확인했다. 운영은 [amcgi-bulletin.web.app](https://amcgi-bulletin.web.app)이며 Hosting `506024ba33040d4a`, 연결 서버 `ssramcgibulletin-00100-zot`가 트래픽 100%를 처리한다. 운영 `/admin/users`는 HTTP 200과 `Cache-Control: no-store, max-age=0`을 반환했다. Storage의 활성 규칙은 `8fdebac2-6596-4dd2-9b06-36da5f2badb9`이고 정본 `storage.rules`와 일치한다. 아래의 버전 번호는 당시 작업 이력이다.
- 관리자 화면과 API를 이어서 작업할 때는 [관리자 사용자 화면](<app/(admin)/admin/users/page.tsx>), [명단 미러링](lib/roster-auth-sync.ts), [로그 백업](lib/log-archive.ts)을 확인한다. 관리자 화면을 열면 Auth 자동 미러링이 실행된다. 수동 미러링에서 명단 외 계정을 삭제할 때는 기존 EGD 기록과의 연결을 보존한다. 운영 Auth·로그 정리 동작은 이 인수인계에서 실행하지 않았다.
- EGD는 [리포트 API](app/api/instructor/generate-report/route.ts)에서 학습자·과정 월·증례 ID로 고유 건수를 계산한다. UID 소유자를 찾지 못하면 본문 이메일을 사용한다. Auth 재등록과 동일 증례 중복은 로컬 회귀 테스트로 확인했다. 운영 교육자 로그인으로 생성한 표와의 직접 대조는 남아 있다. 이 대조에는 교육자 화면 `/instructor`를 사용하고 운영 Auth와 수료 로그를 변경하지 않는다.
- 교육자 검증용 기준은 이전에 읽기 전용으로 대조한 운영 로그 1,551건이다. 전체 64명 기준 F1 4~12월의 고유 완료 건수는 151, 179, 218, 183, 193, 207, 200, 187, 33건이었다. 당시 F2 기록과 중복 로그는 없었다. 실제 비교 시 리포트의 병원·직위 필터와 로그 조회 시점이 다르면 해당 범위에서 기준값을 다시 계산한다.
- 인수인계 시 Node.js 22.17.1에서 자동 테스트 131개가 통과했다. 이번 갱신에서는 README.md, PROJECT_STATUS.md, DECISIONS.md만 변경했다.

## 2026-12-06 — 관리자 화면 캐시와 로그 백업 보호 운영 반영

- 사용자가 배포한 Hosting c5d7201c78730ec6의 관리자 스크립트가 로컬 Firebase 빌드 산출물과 일치하고 수동 사용자정보 미러링과 로그 백업 기능을 포함하는지 확인했다. 두 공식 운영 주소 모두 관리자 페이지 HTML에 최대 3,600초의 캐시 유효 기간을 보냈다.
- firebase.json에 관리자 페이지 전용 Cache-Control을 추가하고, 원래 파일 120개의 경로·해시 및 서버 연결 설정을 유지한 채 Hosting 버전 75ba061f5da51507을 공개했다. 두 운영 주소에서 /admin/users와 최신 관리자 스크립트를 확인했다. /admin과 /admin/users는 no-store, max-age=0을 보내며 로그인 페이지의 캐시 정책은 유지된다.
- 백업 기능의 전제인 이전_log 보호 규칙을 Storage에 별도로 배포했다. 운영 규칙이 storage.rules와 일치하는지 확인했고 기존 로그·영상 파일을 읽어 쓰거나 삭제하지 않았다. 운영 Auth 미러링은 실행하지 않았다.
- 관리자 API 미인증 응답 401과 명단·로그 백업 관련 로컬 자동 테스트 21개를 확인했다. 배포 확인은 로그인 없이 가능한 운영 HTML, 스크립트, 규칙과 접근 제어로 수행했다.

## 2026-12-06 — EGD 리포트 이메일 조회 운영 배포

- 한국 시간 19시 20분에 Firebase Hosting 버전 b13b7cc1b836cf7f와 연결 서버 ssramcgibulletin-00096-jop을 확인했다. 새 서버가 운영 트래픽 100%를 처리한다. 운영본에서 리포트 API와 UID 소유자 조회 모듈만 수정했으며, 관리자 페이지 및 Auth·로그 관리 API는 기존 운영본을 사용했다.
- 배포본의 의존성은 잠금 파일로 설치했다. 자동 테스트 113개, Next.js 15.5.29 빌드, 운영 교육자 경로 HTTP 200 및 미인증 리포트 API HTTP 401을 확인했다. 로컬에서 동일한 증례를 예전 UID와 새 UID로 완료한 모의 로그가 있어도 한 건만 집계됨을 확인했다.
- 운영 로그 1,551건을 읽기 전용으로 확인했다. 전체 64명 기준 F1 4~12월의 고유 완료 건수는 151, 179, 218, 183, 193, 207, 200, 187, 33건이고 F2는 0건이다. 운영 표본에서 동일 계정·월·증례의 중복 건과 본문 이메일 대체가 필요한 UID 기록은 0건이었다. 실제 교육자 리포트와의 대조는 기존 로그인 세션이 없어 교육자 로그인 후 진행한다.
- 운영 Auth 계정, 원본 로그, Storage 규칙과 수료 기준을 변경하지 않았다.

## 2026-12-06 — Auth 재등록 후 EGD Lesion Dx 월별 증례 수 보존

- EGD 리포트는 파일명의 UID로 현재 Auth 사용자와 보관된 소유 정보를 먼저 확인한다. 두 조회에서 UID 소유자를 찾지 못하면 로그 본문의 Email을 정규화해 리포트에 포함된 학습자와 연결한다. 같은 월의 같은 증례가 이전 UID와 새 UID에 모두 저장되어 있어도 한 번만 센다.
- 리포트 API와 lib/report-learners.ts의 UID 조회, lib/log-archive.ts의 선택 백업 대상 확인, 리포트와 Auth 회귀 테스트를 갱신했다. 로그 원본, 선택 로그 백업·삭제 범위와 수료 기준은 유지했다.
- 같은 이메일로 Auth를 재등록하고 보관된 UID 연결 정보가 없는 모의 환경에서 F1 4월 2건과 5월 1건이 유지됐다. 새 UID에서 기존 증례를 다시 완료해도 같은 수가 나왔다. 소유자가 확인된 다른 계정의 로그와 이메일 없는 미확인 로그는 집계에서 제외됐다. 전체 자동 테스트 131개, TypeScript 검사, Next.js 15.5.29 로컬 빌드를 통과했다. 운영 계정과 로그를 수정하지 않았고 배포하지 않았다.

## 2026-12-06 — 수동 미러링으로 명단 외 Auth 계정 삭제

- 관리자 화면에서 사용자정보_미러링을 누르고 확인하면 화면에 표시된 전체 명단과 Firestore 명단을 대조해 명단 외 이메일 계정을 Firebase Authentication에서 삭제한다. 이미 비활성화된 계정도 처리한다. 최고관리자 계정은 보호하고 로그인용 이메일이 확인되지 않는 계정은 유지한다.
- 관리자 화면 최초 진입 시에는 명단 외 계정을 비활성화한다. 명단이 비어 있으면 자동 미러링을 중단한다. 수동으로 빈 명단을 명시적으로 확인한 경우에는 전체 명단 외 이메일 계정을 처리한다. 명단이 달라졌거나 이메일이 유효하지 않으면 명단 외 계정 삭제를 중단한다.
- Auth UID와 소유 이메일을 Firestore에 먼저 기록해 이후 EGD 리포트와 선택 로그 백업에서 기존 기록의 소유자를 조회한다. 해당 계정의 Auth 삭제를 반복해도 이미 처리한 계정은 다시 삭제하지 않는다. 학습 기록과 수료 기준은 유지한다.
- 변경 파일은 관리자 사용자 페이지, app/api/admin/auth-push/route.ts, lib/roster-auth-sync.ts, lib/report-learners.ts, app/api/instructor/generate-report/route.ts, lib/log-archive.ts와 관련 테스트다.
- 로컬 자동 테스트 130개, TypeScript 검사, Next.js 15.5.29 빌드를 통과했다. 모의 관리자 화면에서 최초 자동 미러링, 확인 취소, 수동 명단 대조, 삭제 건수, 빈 명단 확인을 검증했다. 모의 Auth 및 리포트에서 소유 정보 저장 실패 시 계정 보호와 삭제된 UID의 EGD 수료 집계를 확인했다. 운영 Firebase를 변경하거나 배포하지 않았다.

## 2026-12-06 — 명단 Auth 미러링과 확인된 로그 백업·삭제

- 관리자 첫 화면에서 명단을 열고 Auth 미러링을 시작한다. 사용자정보_미러링 버튼으로 다시 실행할 수 있다. 엑셀과 한 줄 추가는 이메일로 기존 명단을 확인하고 신규 행만 저장해 Auth에 등록한다. Auth 실패 행에는 명단 ID가 남아 해당 행만 다시 등록할 수 있다. 사용자 정보 수정 때 이메일을 유지하고, 변경 요청한 비밀번호만 미러링 때 반영한다. 명단 외 Auth 계정은 UID를 보존하도록 비활성화하고 최고관리자와 빈 명단을 보호한다.
- 로그 백업 및 삭제는 전체 또는 선택 범위를 지원한다. Storage의 log와 log_EGD_Lesion_Dx 원본을 각각 날짜가 붙은 ZIP으로 이전_log에 보관한다. log ZIP에 Firestore 시청 기록과 EMT-L 분석 이력도 담는다. 두 ZIP을 Storage에서 다시 읽고 내용·무결성을 확인한 다음에만, 백업한 세대 번호나 마지막 갱신 시각이 일치하는 원본을 삭제한다. 진행 중 EMT-L 작업과 소유자가 불명확한 선택 범위의 동명이인 로그를 보존한다.
- 관리자 페이지와 명단 추가·수정 폼, 사용자 표, 명단·Auth·로그 API, lib/roster-auth-sync.ts, lib/log-archive.ts, lib/user-roster.ts, Firebase Storage 규칙, JSZip 의존성과 관련 테스트를 변경했다.
- 자동 테스트 127개와 Next.js 15.5.29 빌드·타입 검사를 통과했다. 모의 화면에서 최초 1회 미러링, 실패 ID만 재등록, 한 줄 추가, ZIP 두 개 경로 표시를 확인했다. 모의 저장소에서 ZIP 검증 실패와 원본 갱신 시 삭제 방지를 확인했고, 루프백 HTTP에서 Storage SDK가 정확한 세대 번호를 삭제 조건으로 전송하는 것도 확인했다.
- 실제 운영에서 log와 log_EGD_Lesion_Dx 경로가 존재함을 읽기만 해 확인했다. 운영 기록·수료 기준과 기존 Firebase 규칙은 변경하지 않았다. 운영에 반영할 때는 이전_log의 Storage 보호 규칙과 앱 배포가 모두 필요하다.

## 2026-12-06 — 관리자 명단 보호와 제출 영상 보관 규칙 준비

- 사용자 명단, 필터, 교육자 진단과 명단 엑셀 내보내기에서 비밀번호를 제외했다. Auth는 기존 관리자 등록 버튼으로, 서버가 선택한 명단의 문서 ID와 컬렉션에서만 비밀번호를 읽어 등록한다. 운영의 기존 로그인 절차와 계정·수료 자료는 유지했다.
- 관리자 표는 문서 ID로 선택을 기억한다. 중복 기록은 명단을 열 때 삭제하지 않고 미리보기에서 보존 대상과 삭제 대상을 보여준다. 같은 교육연도·직위·사용자 기록 중 최신 행을 보존하며, 서버가 삭제 직전에 보존 대상과 중복 관계를 다시 확인한다. 최고관리자 명단은 단건·일괄 삭제에서 보호하고, 관리자 임명과 해제는 최고관리자에게 제한했다.
- scripts/submitted-video-lifecycle.json에 MT·SHT·EMT/EMT-L·LHT 제출 MP4·AVI의 생성 후 5일 규칙을 준비했다. 수동 영상 정리에서 평가서를 제외했다. 운영 버킷을 읽기만 해서 현재 규칙 0개, 적용 시 삭제 대상 영상 7개, EMT 평가서 등 텍스트·문서 11개 제외를 확인했다. 운영 버킷에 규칙을 적용하거나 배포하지 않았다.
- 변경 파일은 관리자 명단 페이지와 AdminUserTable, lib/user-roster.ts, 명단 조회·삭제·Auth 등록/복원·관리자 변경·교육자 진단·명단 엑셀·제출 영상 삭제 API, tests/admin-api-access.test.mjs와 영상 수명주기 JSON이다. 자동 테스트 121개, Next.js 15.5.29 빌드와 타입 검사, 모의 표 정렬·검색 뒤 선택 ID와 모의 엑셀 내보내기 검증이 통과했다.
- 자동 Auth 연동과 로그 백업 후 삭제는 설계 논의로 남겼다. 운영 적용 시에는 기존 버킷 규칙과 적용 대상을 재확인한 뒤 제출 영상의 수명주기 규칙을 별도로 반영한다.

## 2026-12-06 — 관리자 사용자 관리 점검과 등록 공백 정리

- 사용자 등록 API(app/api/admin/patients/route.ts)는 이메일과 비밀번호 필드의 앞뒤 공백을 Firestore 저장 전에 제거한다. 숫자 셀은 문자열로 저장하고 필드 내부 공백과 기타 명단 값은 유지한다. 기존 명단 및 Auth는 변경하지 않았다. tests/admin-api-access.test.mjs를 갱신했고 자동 테스트 113개와 TypeScript 검사가 통과했다. 배포하지 않았다.
- 운영 버킷의 수명주기 삭제 규칙이 비어 있다. 제출 영상은 MT·SHT 0개, EMT 1개(170일), LHT 6개(최고 599일)다. EMT 시각화용 시간 단위 작업은 3시간 초과 파일만 대상으로 하고 최근 4회가 HTTP 401이었다. 제출 영상과 평가서가 EMT 결과 경로를 공유하므로 영상 자동 정리는 파일 유형과 경로를 명시해야 한다.
- 화면에서 최초 명단을 불러올 때 중복 삭제를 시도하고, 여러 사용자 선택을 문서 ID 대신 정렬 위치로 기억한다. 사용자 행 삭제는 Firestore만 처리한다. 현재 사용자가 0명이면 이전 patients 자료를 읽으며 운영에 옛 명단 14건이 남아 있다. 학습년을 기준으로 기존 보고를 보관하고 새 명단과 Auth를 검증한 뒤 전환하는 절차가 필요하다.
- 저장·표시되는 평문 비밀번호 처리, 최고관리자의 명단 삭제 허용, 추가 관리자의 다른 관리자 권한 부여·회수 가능 여부, 학습년을 구분하지 않는 로그 및 EMT-L 분석 이력은 개선 검토 사항이다. 메일 버튼은 Gmail 숨은참조 작성 화면을 열고, 교육자 접속 시간은 퇴장 또는 마지막 활동으로 추정한다. 운영 삭제나 발송은 수행하지 않았다.

## 2026-12-06 — EMT-L 과거 합격 표시 운영 배포 및 검증

- 17시 32분(한국 시간)에 Hosting 라이브 버전 714a15dcb4cd2ec3을 공개했다. 연결 서버 ssramcgibulletin-00094-sog이 운영 트래픽 100%를 처리한다. 격리 배포 폴더에서 자동 테스트 112개와 Next.js 15.5.29 빌드를 통과했다.
- 17시 34분에 관리자 권한이 있는 교육자 계정으로 이전과 같은 조건의 운영 리포트(64명·32개 항목)를 새로 생성했다. 새 서버에서 응답한 리포트에서 완료 로그가 없고 EMT-L 분석 이력만 합격인 해당 학습자의 EMT가 no에서 yes로 바뀌었다. 같은 조건에 해당하는 전체 2개 EMT 셀이 변경됐고 EMT yes는 9명에서 11명으로 늘었다. 나머지 셀은 이전 운영 리포트와 일치했다.
- 기존 학습·수료·분석 기록과 수료 기준은 유지했다. Python 분석 리비전은 emt-video-analysis-00016-w44로 유지됐다. 소스는 검증했던 그대로 배포했으며, 이 작업에서 변경한 프로젝트 파일은 이 기록이다.

## 2026-12-06 — 완료 로그가 없는 EMT-L 합격의 리포트 표시

- 교육자 리포트의 EMT 행에서 완료 로그와 함께 Firestore의 확정된 EMT-L 분석 합격 이력을 읽는다. 이메일로 계정을 연결하고, 합격 후 불합격하거나 재시도해도 한 번의 합격을 인정한다. 기존 완료·분석 기록과 수료 판정은 유지했다.
- 운영 데이터를 읽기만 하는 로컬 검증으로 64명·32개 항목의 수정 전후 리포트를 대조했다. 운영에서 누락됐던 EMT-L 단독 합격자와 동일 조건의 관리자 권한 계정은 EMT에서 no → yes로 바뀌었고, EMT yes는 9명에서 11명으로 늘었다. EGD Lesion Dx와 Basic orientation을 포함한 나머지 셀은 일치했다.
- 리포트 API(app/api/instructor/generate-report/route.ts)와 회귀 테스트(tests/report-record-read-failure.test.mjs)를 수정했다. 자동 테스트 112개와 Next.js 15.5.29 타입 검사 및 운영 빌드를 통과했다. 운영 기록을 변경하거나 배포하지 않았다. 운영 리포트 검증은 이후 배포 시 진행한다.

## 2026-12-06 — 교육자 운영 리포트 작성 및 원본 대조

- 운영 사이트의 교육자 패널에서 관리자 권한이 있는 교육자 계정으로 전체 병원·직위와 Simulator Basic Course, EGD Lesion Dx F1·F2를 선택했다. 64명·32개 항목의 리포트를 두 번 작성했고 표 값이 일치했다. 버튼 클릭부터 화면의 작성 버튼이 돌아올 때까지 12.42초와 2.97초였고, 동일 요청의 운영 Cloud Run 응답 시간은 11.22초와 2.01초였다.
- EGD 완료 로그 1,551건을 계정·과정 월·증례로 다시 집계한 값이 F1·F2의 22개 과정 월 행에서 각 계정의 표시값과 일치했다. F1 12월에는 3건인 계정 1명, 10건인 계정 3명이 있었다. Basic orientation(Sim)은 80% 이상인 1명에게 yes를 표시했고, 나머지 계정은 0%, 1%, 7%였다. 운영 원본 시청 기록과 일치했다.
- EMT 행에는 9명이 yes였다. 운영 분석 이력에서 EMT-L만 합격한 교육 대상 계정 1명을 확인했으나, 해당 계정의 합격 완료 로그가 Storage에 없어 실제 표에서는 no였다. 현행 리포트는 emtJobs의 합격 결과를 읽지 않고 완료 로그를 읽는다. 과거 완료 로그가 남지 않은 경위는 확인되지 않았다.
- 운영 빌드의 리포트 소스를 모의 데이터로 실행해 기존 EMT-L 합격 로그와 EMT-L 버전이 적힌 공통 EMT 로그가 모두 EMT yes로 표시됨을 확인했다. 모의 시청률 80%는 yes, 79.99%는 79%였다. 분석 이력에만 남은 과거 합격의 리포트 반영이 남아 있다.
- 소스와 운영 학습·수료 기록을 변경하지 않았다. 프로젝트 변경 파일은 이 기록이다.

## 2026-12-06 — 동영상·리포트·수료 처리 Firebase 운영 배포

- 17시 01분(한국 시간)에 Firebase Hosting의 운영 버전 f6541dc39cdec0ac을 공개했다. 연결 서버 ssramcgibulletin-00092-pet이 운영 트래픽 100%를 처리한다. 이전 운영 버전은 8a46e82d538f98ce와 ssramcgibulletin-00090-wam이다.
- 공통 동영상 플레이어, Basic orientation을 포함한 실제 재생 80% 수료, 리포트 조회 최적화, EGD Lesion Dx의 계정별 월별 고유 증례 합산, EMT·EMT-L 공통 수료를 배포했다. EMT 또는 EMT-L 합격은 EMT 완료로 기록하고 기존 EMT-L 합격도 인정한다. 별도 Python 분석 서버는 emt-video-analysis-00016-w44로 유지됐다.
- 배포용 소스 252개가 프로젝트와 일치했다. npm 잠금 파일로 설치하고 자동 테스트 110개와 Next.js 15.5.29 운영 빌드를 통과했다. 운영 로그인·일반 콘텐츠·Basic 과정·교육자 페이지가 HTTP 200을 반환했고 화면의 JavaScript 파일이 배포 빌드와 일치했다. 리포트 생성·EMT 업로드·EGD 완료 저장 API는 인증 없는 요청에서 모두 HTTP 401을 반환했다.
- 이번 배포 작업으로 변경한 프로젝트 파일은 PROJECT_STATUS.md다. 운영 검증은 페이지 응답과 API 인증 확인까지 진행했다. 학습자 계정으로 실제 수행을 제출하거나 운영 기록을 변경하지 않았다. 이미 덮어써져 남아 있지 않은 과거 EGD 기록은 복원할 수 없다.

## 2026-12-06 — EMT와 EMT-L의 공통 완료 기록

- EMT와 EMT-L 중 어느 방식으로 합격해도 기존 EMT 경로에 완료 로그를 저장한다. 실제 응시 방식은 로그의 Version 필드로 남긴다. 교육자 리포트와 학습 종료 확인은 과거 EMT-L 합격 로그도 EMT 완료로 인정한다.
- 리포트의 실습 완료는 EMT 한 행에 표시한다. 양쪽의 별도 분석 기준과 평가서 형식, 교육자 이메일 전송 흐름은 기존과 같다. 이후 불합격한 시도는 이전 합격 로그를 변경하지 않는다.
- 분석 처리, 과정 화면과 종료 확인 API, 리포트 제목 매칭, 테스트와 사용 문서를 갱신했다. 모의 분석에서 각 방식으로 단독 합격할 때 같은 키를 쓰고 이후 불합격 시 완료를 보존하는 것을 확인했다. 자동 테스트 110개와 Next.js 15.5.29 빌드가 통과했다. Firebase에는 배포하지 않았다.

## 2026-12-06 — 완료 이력 보존과 EGD Lesion Dx 월별 증례 집계

- 새 EGD 진행 기록은 Firebase 로그인 UID와 F1·F2, 과정 월, 증례 ID로 별도 저장한다. 같은 계정이 같은 증례를 다시 완료해도 첫 기록을 덮어쓰지 않는다. 기존 로그는 확인 가능한 이메일로 계정에 연결하고, 중복 파일과 04월·4월 표기를 통합해 한 계정의 월별 고유 증례 수를 표시한다.
- 영상 리포트는 같은 계정과 영상에 적합한 기록 중 최고 시청률을 사용한다. Basic orientation의 화면 제목과 저장 파일명을 Sim 행에 연결하며, 실제 재생 시간 80% 이상 기록이 있으면 이후 미달 회차가 있어도 yes를 표시한다. EMT-L 합격 로그는 EMT와 별도 행에서 표시한다.
- 일반 완료 로그는 이메일을 우선 사용하며 이름이 바뀐 경우 이전 이름과 직위로 저장된 제목도 찾아 계산한다. 구 사용자 목록은 이메일 중복을 제거해 현재 목록과 함께 읽는다. 이전 리포트에는 원래 생성 시각을 표시하고 Excel은 증례 수와 시청률을 숫자 셀로 내보낸다.
- 모의 계정으로 서로 다른 UID의 동일 증례 분리, 양쪽의 반복 저장, 월별 부분 학습 합산과 중복 제거, 이전 합격 유지 및 80% 기준을 검증했다. 자동 테스트 106개, 타입 검사, Next.js 15.5.29 빌드가 통과했다. 운영 원본을 읽기만 한 로컬 리포트에 기존 EGD 로그 1,551건이 반영됐고, F1 12월 분포 3·10·10·10건이 유지됐다. Basic orientation yes 1건과 EMT-L 행을 확인했다.
- 기존 로그와 Firebase 운영 데이터를 변경하지 않았고 배포하지 않았다. 이전에 덮어써져 남아 있지 않은 기록은 재구성할 수 없다.

## 2026-12-06 — 교육자 리포트 조회와 집계 속도 개선

- 운영 Cloud Run의 최근 리포트 성공 요청 네 건은 1.82~19.52초였다. 기존 리포트는 선택 항목과 관계없이 일반 로그, EGD Lesion Dx 로그, 모든 대상자의 영상 시청 기록을 조회하고 영상 셀마다 사용자의 기록 전체를 다시 훑었다.
- 리포트 API는 선택 행에 필요한 기록만 읽고, EGD 로그는 해당 월 제목의 파일명만 포함한다. Storage와 Firestore 읽기를 병행하고, 로그는 목록에서 확인한 같은 객체 버전의 본문을 서버 메모리에서 재사용한다. 시청 기록 조회는 한 요청에 최대 30명의 이메일을 묶으며, 학습자별 영상 제목을 한 번 정리한다.
- 운영 데이터를 읽기만 한 로컬 전후 비교에서 55명·141행 전체 리포트의 첫 실행은 27.72초에서 6.71초로 줄었고, 같은 서버의 반복 요청은 6.70초였다. 영상 시청 조회 요청은 55회에서 2회로 줄었고 읽은 문서는 양쪽 5,870건이다. 반복 요청은 로그 본문 2,539건의 재다운로드를 없앴다. 전체 표와 최근 변경 강조 셀이 일치했다.
- 같은 시험에서 영상 강의만 선택하면 4.11초이며 Storage 로그를 읽지 않았다. 메모리에 해당 로그가 있는 상태에서 F1 EGD Lesion Dx만 선택하면 0.48초, PBL F2만 선택하면 0.53초였고 두 경우 모두 영상 시청 기록을 조회하지 않았다. 선택한 표는 전체 리포트의 해당 행과 일치했다.
- 리포트 API, 로그 본문 조회 모듈, 시청 기록 조회·제목 매칭을 수정했다. 캐시 버전 변경·교체 재시도, 선택 범위, 기존 집계와 읽기 실패를 포함한 자동 테스트 102개, 타입 검사, Next.js 15.5.29 빌드를 통과했다. Firebase 배포 및 운영 데이터 변경은 하지 않았다.

## 2026-12-06 — 교육자 리포트의 EGD 증례 수와 완료 표시 점검

- 운영 Hosting 라이브 버전은 8a46e82d538f98ce다. 운영과 로컬의 미배포 80% 변경본을 나누어 리포트 핸들러에 같은 모의 데이터를 적용했다. 자동 테스트 100개와 모의 재현 11개를 확인했고 이번에는 계산 코드와 운영 데이터를 수정하지 않았다.
- Storage의 EGD 완료 로그 1,551건을 현재 계정 및 월별 항목과 대조했다. 저장된 로그는 모두 집계 규칙을 통과했다. 현재 F1 12월 증례 10개에서 저장된 완료 건수 분포는 3·10·10·10건이다. 최근 30일에 Cloud Run에서 확인한 완료 저장 요청 209건은 모두 HTTP 200이었다.
- 로그 파일명은 직위·이름·과정·증례로 구성되어 동명이인 두 계정이 같은 증례를 완료하면 덮어쓰기가 발생한다. 운영에 해당 계정 조합 한 쌍이 있고 그 경로의 확인 가능한 48건은 한 계정에만 속한다. 버킷 버전 관리는 꺼져 있으며 다른 계정의 과거 완료·덮어쓰기 여부는 현재 기록으로 확인할 수 없다. 모의 검사에서 이름 변경 후 정상 10건이 9건으로 누락되고, 같은 증례의 별도 파일 때문에 11건으로 증가하는 경우와 04월·4월의 불일치를 재현했다. 운영의 현재 EGD 로그에서는 이 세 형태의 오류가 확인되지 않았다.
- 영상 시청 기록 5,877건을 검사했다. 운영에서 Basic orientation의 시청 시간이 80% 이상인 계정 1개가 리포트의 Sim 제목과 연결되지 않고 별도의 완료 로그도 없어 no로 계산된다. 앞선 로컬 변경에는 이 제목 별칭과 중간 시청 기록 반영이 포함돼 있다. 별칭 기록이 동점이면 31%와 94% 중 조회 순서에 따라 31%를 반환하는 경우를 재현했으며 운영 자료에서는 같은 종류의 오류가 없었다.
- CPX는 기존 설계대로 대화 시작 로그에 yes를 표시하며 PBL은 마지막 단계 완료 로그를 요구한다. 리포트의 다시 열기는 직전 표에 연결된다. XLSX는 EGD 증례 수와 동영상 시청률을 문자열로 내보낸다. 리포트가 users에만 의존해 patients에만 남아 있는 계정 9개를 포함하지 않는 조건도 확인했다.
- 다음 수정에서는 기존 로그를 보존하면서 신규 기록에 로그인 계정과 안정적인 증례 ID를 사용하고 같은 증례를 한 번만 센다. 과거 기록은 계정 일치 근거가 있는 경우에만 복구한다. 영상 별칭의 최고 시청률 선택, 출력 셀의 값 유형과 이전 리포트의 표시도 함께 확인한다.

## 2026-12-06 — 공통 동영상 플레이어와 80% 리포트 판정

- 일반 콘텐츠 목록과 상세를 브라우저 Firebase SDK로 읽고, 동영상에는 교육 과정의 CustomVideoPlayer를 연결했다. 변경 범위는 contents 페이지 두 개, VideoViewer, CustomVideoPlayer 및 과정 플레이어의 연결이다.
- 로그인한 학습자의 과정 영상과 일반 콘텐츠 영상에 실제 재생 시간 기록을 적용했다. 80%에 도달하면 교육자 리포트에 yes를 표시하고 미달은 내림한 시청률을 표시한다. 저장된 시청 기록이 없으면 0%다. EGD Variation의 과거 시작 로그는 보존하며 시청 완료를 판단할 때 사용하지 않는다.
- 교육자 리포트에서 재생 화면과 공유하는 EGD Variation 코드 44개를 표시한다. 강의 목록에만 남은 P3는 제외한다. MT·SHT·EMT·LHT의 시범 영상은 실습 제출과 별도 행에 표시한다. 일반 콘텐츠 영상은 등록 시 일반 콘텐츠 동영상 카테고리에서 해당 자료 ID로 시청 시간을 조회한다. CPX, PBL, EGD Lesion Dx 및 실습 제출의 기존 판정을 유지한다.
- 시청 시간 저장 API와 집계, 학습 세션 및 리포트의 두 진입점을 갱신했다. 이전 시간 기록을 읽을 수 있고, 실제 재생 시간으로 저장된 중간 기록은 종료 전 리포트에도 반영한다. 영상 파일과 Firebase의 기존 데이터는 수정하지 않았다.
- 자동 테스트 100개와 Next.js 15.5.29의 프로덕션 빌드 및 타입 검사가 통과했다. 모의 리포트에서 미시청 0%, 79.95%의 79% 표시, 80%의 yes, 시작 로그와 실습 제출의 구분, 일반 영상의 자료 ID 구분을 확인했다. 격리 Chrome에서 12초 영상의 공통 버튼, 일시정지와 전체화면, 탐색을 통한 건너뛰기, 실제 시청 저장, 80% 이전 종료 확인창과 기준 통과 후 바로 닫히는 동작을 확인했다.
- 운영 배포는 하지 않았다. Firebase 실계정과 운영 데이터로 테스트하는 작업은 향후 배포 검증에 포함한다.

## 2026-12-06 — 운영 F2 PBL 14개 증례 이미지 전수 검증

- 운영 공개 목록 14개를 검사했다. 공개된 증례 버전과 기존 이미지 경로를 대조하고 실제 Storage 이미지 48개를 읽어 객체 크기와 해시, PNG 디코딩을 확인했다. 누락이나 로드 오류는 없었으며 증례 갱신이나 재배포가 필요하지 않았다.
- 운영 Chrome에서 전체 14개 증례를 열었다. 과제 전까지 공개되는 이미지 44개는 화면에서 로드 완료를 확인했다. 과제 단계의 이미지 4개는 수료 기록을 생성하지 않도록 공개 Storage의 실제 파일에서 읽기와 디코딩을 확인했다.
- 10번의 이미지 네 개가 운영 화면에서 표시됐다. ‘2014 내시경·생검’은 기존 Storage의 `EGD and biopsy report iin 2014.png` 객체로 열렸고, 표시된 해상도는 1338×1006이었다.
- 검증 전후 운영 공개 세대와 게시 버전을 대조했다. 원자료와 기존 수료 코드를 포함한 보호 파일 67개의 SHA-256이 모두 일치했다.

## 2026-12-06 — F2 PBL 유지보수판 배포와 06번 이미지 복구

- Firebase Hosting `8a46e82d538f98ce`와 연결 서버 `ssramcgibulletin-00090-wam`을 운영에 반영했다. 새 서버 트래픽은 100%이고 비인증 관리 API는 401이다. 잠금 파일의 Next.js 15.5.29에서 자동 테스트 98개와 프로덕션 빌드가 통과했다.
- 관리자 화면에서 새 `AIO-GI관련/PBL증례` 폴더의 06번 XLSX와 PNG를 원본과 대조한 사본으로 06번만 갱신했다. 4단계 학습 흐름이 보존됐고 다른 증례의 공개 상태와 버전은 일치했다.
- 06번 공개 버전 `72eff203-2a8a-499e-983b-a1e4a8d4b245`에 ‘이식 후 위암 자료’ PNG 한 개가 자동 게시됐다. 원본과 파일 크기 653,537바이트 및 MD5가 일치했다. 운영의 이전 06번 주소에서 증례를 열어 1510×1003 이미지의 로드 완료를 확인했다. 공개 목록은 14개다.
- 원자료와 기존 수료 코드를 포함한 보호 파일 67개의 SHA-256이 모두 일치했다. 검증은 과제 단계 진입 전에 끝냈다.

## 2026-12-06 — 관련 폴더 이동 반영과 F2 PBL 유지보수

- AIO-GI 웹 소스는 기존 프로젝트에서 관리한다. 원자료 기준 위치는 `C:\Users\jhlee\OneDrive - UOU\REA_products\AIO-GI관련` 아래의 `PBL증례`와 `CPX증례`로 갱신했다. 로컬 3013 서버를 새 PBL 경로와 기존 로컬 공개 상태로 다시 실행했다.
- 내시경이미지관리에서 새 위치의 내시경영상처리를 열도록 실행 파일을 갱신했다. 설치본 자체 검사 173개가 통과했다. 내시경영상처리 설치본은 보존했고 개발 도구와 엔진 캐시의 등록 경로를 갱신했다.
- 재생성 가능한 빌드 캐시 795,219,875바이트와 교체가 끝난 이전 의존성 785,245,804바이트를 정리했다. 로컬 미리보기와 원자료·복구 사본은 보존했다.
- 쓰이지 않는 F2 PBL 래퍼 14개와 빈 페이지 14개를 삭제했다. 기존 증례 주소는 번호가 같은 공통 화면으로 연결한다. 로컬에서 두 주소 형식의 28개 리다이렉트, 증례 14개와 문항 31개, PNG 응답 48개를 확인했다.
- 기존 Storage에서 확장자가 포함된 이름의 이미지가 존재하면 조회 7회가 1회로 줄어든다. 기존 48개 이미지 이름을 대조해 10번 이름을 실제 객체에 맞췄다. 06번 ‘이식 후 위암 자료’ PNG는 새 위치의 로컬 원자료에 있으나 기존 운영 Storage 경로에는 확인되지 않았다. 이후 운영에서 06번 갱신으로 PNG를 게시했다.
- 잠금 파일대로 로컬 Next.js를 15.0.8에서 15.5.29로 맞췄다. 설치 스크립트도 `npm ci`를 사용한다. 자동 테스트 98개, 타입 검사, 프로덕션 빌드, PBL 범위 ESLint가 통과했다.
- 이동한 PBL 원본 XLSX 14개와 PNG 48개 등 배포 전과 대조한 보호 파일 67개의 SHA-256이 일치했다. CPX 코드 문서 20개가 새 위치에 있다. 기존 수료 판정과 기록 코드는 그대로 유지했다. 이번 웹 변경은 로컬 검증까지 마쳤다.

## 2026-12-06 — F2 PBL 복수 체크박스와 관리 기능 운영 검증

- Firebase Hosting `f46c83428629531f`와 연결 서버 `ssramcgibulletin-00088-del`을 운영에 반영했다. 서버 트래픽은 새 버전 100%이며, 비인증 관리 API 요청은 401이다. Next.js 15.5.29 빌드와 PBL 관련 테스트 7개가 통과했다.
- 최종 운영 사이트에서 01번의 오답 포함 제출이 거절되고 정답 다섯 개만 고르면 통과하는 것을 확인했다. 앞 단계로 이동했다 돌아왔을 때 선택과 보기 순서가 유지됐다. 검증은 수료 기록이 생성되기 전에 닫았다.
- 02번의 첫 갱신은 Chrome이 폴더 상대 경로를 파일명에 포함해 XLSX 검증에서 실패했다. 기존 공개 상태를 복구하고, PblCaseCatalog에서 XLSX와 PNG의 파일명을 명시해 재배포했다. 로컬 Chrome의 폴더 입력 시험으로 요청에 들어가는 파일명이 수정된 것을 확인했다.
- 재배포 뒤 관리자 계정으로 02번을 웹에서 내려 공개 목록에서 빠진 것을 확인하고 같은 원자료로 갱신했다. 공개 목록은 14개로 돌아왔고, 새 공개 버전에 PNG 5개가 자동 업로드됐으며 5개 모두 원본의 크기와 MD5가 일치했다. 증례 재개방, 검사 선택, 검사 메뉴·내시경·식도내압·pH-임피던스 이미지 표시도 확인했다.
- 배포 전후 보호 파일 67개가 일치했다. 이 검사에는 원자료 XLSX 14개와 PNG 48개, 기존 수료 로직과 잠금 파일이 포함된다.

## 2026-12-06 — F2 PBL 복수 체크박스와 관리 화면 개편

- 01번 면역화학염색 문항에서 기존 정답 다섯 개와 유사 오답 HER3 한 개를 체크박스로 표시한다. 이미 게시된 같은 문항도 새 화면에서 읽을 수 있다. 보기는 학습 시도마다 섞으며, 기존 단일 선택, 복수 선택, 의견 문항과 수료 흐름은 유지한다.
- 증례 관리를 갱신, 웹에서 삭제, 새 증례 등록으로 나눴다. 갱신·삭제는 개별 및 전체 체크박스를 사용하고, 웹에서 삭제한 증례는 갱신에서 복구한다. 새 증례 등록에 미사용 번호와 Stretta 양식의 Sheet1을 사용한다. 지정한 PNG는 문제지와 함께 반영한다.
- 변경 코드는 PblCaseCatalog, PblCasePlayer, PblF2CasePage, pbl-case, 원자료·Sheet1 파서, 공개 API 및 상태 저장 모듈이다. README와 PBL 구성 및 진행 원칙에 등록 방식과 오답 보기 작성법을 기록했다.
- Next.js 15.5.29의 자동 테스트 96개, 타입 검사, 프로덕션 빌드와 정적 페이지 69개 생성을 확인했다. 격리 서버에서 14개 증례 페이지, 문항 31개, PNG 48개를 열고, 일부 및 전체 공개 삭제·갱신과 시험용 XLSX·PNG 등록을 확인했다. 원자료 XLSX 14개와 PNG 48개, 수료·세션·로그 코드와 잠금 파일의 해시 66개가 일치했다. PblF2CasePage의 변경은 새 증례를 받는 타입 정의에 한한다.
- 격리 Chrome에서 관리 작업 세 개, 전체 선택, Stretta 웹 삭제 및 재갱신, 새 증례 등록과 이미지 로드가 동작했다. 01번은 오답을 포함한 제출에 재시도 안내를 표시하고 정답 다섯 개만 선택했을 때 통과했다. 이전 단계 재방문 시 체크 상태와 순서가 유지됐고 재시작에서 오답 위치가 바뀌었다.
- 기존 로컬 미리보기 3013에 변경을 반영했다. 운영 배포와 종단 시험 결과는 위의 운영 검증 항목에 기록했다.

## 2026-12-06 — F2 PBL 관리 기능 운영 배포

- 격리한 릴리스 사본에서 잠금 파일대로 Next.js 15.5.29를 설치했다. 자동 테스트 94개, 프로덕션 빌드와 정적 페이지 69개 생성을 확인했다.
- Firebase Hosting cc6b8da6308d1a3c 및 연결 서버 함수 ssramcgibulletin-00084-beb을 운영에 반영했다. 서버 트래픽은 새 버전 100%이고 운영 로그인 화면 200, 새 관리 API의 비인증 요청 401을 확인했다.
- 원자료 엑셀 14개와 PNG 48개, 수료 흐름 및 잠금 파일 5개의 해시가 배포 전과 일치했다.
- 운영 브라우저에서 관리자 로그인 화면으로 돌아와 재로그인이 필요하다. Stretta의 운영 삭제·갱신 시험은 관리자 인증 후 이어서 진행한다.

## 2026-12-06 — F2 PBL 원자료 이동과 증례 공개 관리

- 새 Sheet1 양식이 들어 있는 증례 엑셀 14개를 확인했다. 종전 원자료 폴더의 모든 내용은 `C:/Users/jhlee/OneDrive - UOU/REA_products/PBL증례`로 옮겼다. 이동 전후 파일·폴더 항목 307개와 증례 엑셀 14개의 SHA-256이 일치했다.
- Advanced F2 PBL에 증례 관리 화면을 연결했다. 하나 또는 여러 증례를 선택하거나 전체를 선택해 웹에서 삭제하고 원자료로 갱신할 수 있다. 삭제는 공개 상태에만 반영하며, 갱신으로 다시 공개할 수 있다. 원자료와 학습 기록에는 변경을 쓰지 않는다.
- `lib/pbl-f2-sheet.ts`에서 Stretta 양식의 Sheet1을 읽고, `lib/pbl-f2-import.ts`에서 필요한 PNG를 확인한다. `lib/pbl-f2-publication.ts`, `app/api/pbl-f2/route.ts`, `PblCaseCatalog.tsx`에서 검증 버전과 공개 상태를 관리한다. 로컬에서는 새 원자료 경로를 직접 사용한다. 운영 방식은 관리자가 브라우저에서 PBL증례 폴더를 선택해 반영하며, 선택한 문제지와 그 안에서 지정한 PNG만 전송한다.
- Next.js 15.5.29 로컬 Chrome에서 한 건·전체 삭제와 재갱신, 이전 요청 충돌 처리, 시험용 엑셀 제목 게시와 원상 갱신을 확인했다. 14개 증례, 이미지 48개, 문항 31개가 복구됐고 원자료 엑셀과 PNG의 해시가 시험 전후 같았다. 타입 검사와 자동 테스트 94개가 통과했다.
- 로컬 관리는 `/pbl-preview`의 증례 관리에서 열 수 있다. 검증은 로컬이고 Firebase 운영 배포와 운영 계정·권한의 종단 시험은 이후 작업이다.

## 2026-12-06 — F2 PBL 14개 공통 학습 화면과 원본 Sheet1 통일

- 기존 F2 증례 14개 진입점을 `PblF2CasePage.tsx`와 Stretta 공통 학습 화면에 연결했다. `data/pbl/f2-cases.json`에는 나머지 13개 원본의 문답, 자료 공개 순서, 정리와 과제를 담았다. 02번 학습 흐름과 증례 식별자, 기록 형식 및 마지막 단계 도달 시의 완료 처리를 유지한다.
- 원본의 복수 정답 문항을 07·10·12번에서 복원했다. 01번은 면역화학염색 다섯 항목을 직접 입력하고 원본에 실린 동의어를 인정한다. 10번의 추적 치료 판단은 선택을 받은 뒤 저자 해설로 진행한다.
- 원자료 엑셀 13개에 Stretta와 같은 열의 Sheet1을 저장했다. 02번은 먼저 적용한 양식을 사용한다. 기존 핵심지식·지식 시트의 XML과 연결 파일, 셀 값과 서식, 11번 Bayes 계산식을 보존했다. 수정본 13개를 Excel에서 열어 검증했고, 원본 위치에 저장한 뒤 검증본과 해시가 일치했다.
- 13개 기존 숙제 폴더를 같은 증례 폴더의 `제출된F2숙제`로 이름만 바꿨다. 02번을 포함한 14개 폴더의 이름을 확인했고, 이름 변경 대상의 제출 파일 6개와 하위 폴더는 전후 목록·크기·수정 시간이 일치했다.
- Next.js 15.5.29 로컬 Chrome에서 14개 증례와 이미지 48개, 문항 31개를 확인했다. 각 증례에서 600픽셀·3배 클릭·드래그 돋보기, 이전 단계 다시 보기, 완료·과제와 체험 기록 미전송을 확인했다. 타입 검사와 자동 테스트 92개가 통과했다.
- 로컬 목록은 `/pbl-preview`다. 수정 전 엑셀 13개는 `C:/Users/jhlee/AppData/Local/Temp/aio-gi-f2-pbl-originals-20261206`에 보관했다. 기존 Firebase 운영 화면은 로컬 시험과 별도로 유지한다.

## 2026-12-06 — Stretta 돋보기 조작과 원본 Sheet1 문제지 양식

- 02번 로컬 화면에서 이미지를 한 번 누르면 600픽셀·3배 돋보기가 켜진다. 드래그로 옮기고 다시 누르거나 Esc로 닫는다. 좁은 화면에서는 지름을 조정한다. `PblEvidenceViewer.tsx`와 공통 진행 원칙을 갱신했다.
- `pbl-f202-case.ts`의 증례 정리는 원본 Sheet1 마지막 정리 세 문단을 사용한다. 원문 표기의 내용과 철자를 보존했고, 기존 질문·과제와 학습 완료 흐름을 유지했다. 기존 회귀 검사에 세 문단을 확인하는 검사를 추가했다.
- 지정된 원본 `PBL_amc_F2_02_Stretta.xlsx`에서 Sheet1을 재구성했다. 제목과 증례 ID, 단계·유형, 학습자가 볼 내용, 공개 자료 파일명, 정답·해설, 힌트·다음 단계 칸을 사용한다. 원본의 `핵심지식` 시트는 워크시트와 연결 파일의 바이트, 셀 값과 서식이 수정 전과 같다. 수정 전 파일은 `C:/Users/jhlee/AppData/Local/Temp/aio-gi-stretta-original-20261206/PBL_amc_F2_02_Stretta.xlsx`에 보관했다.
- Next.js 15.5.29 로컬 Chrome에서 데스크톱 마우스 및 모바일 터치로 클릭 전 확대 미작동, 클릭·드래그, 지름·배율, 정리와 과제 진행을 확인했다. 자동 테스트 90개와 타입 검사가 통과했다. 새 Sheet1의 표시와 통합 문서 저장본, 수식 검사를 확인했다.
- 변경 범위는 Stretta 02번 로컬 화면과 원본 엑셀이다. 나머지 증례 및 Firebase 배포는 이후 작업이다.

## 2026-12-06 — Stretta 열린 단계 다시 보기와 이미지 돋보기

- `PblCasePlayer.tsx`에서 이미 연 단계를 다시 열고 답 선택과 해설을 유지한다. 최초 도달 단계와 보는 단계를 별도로 관리해 다시 보기와 수료 진행을 분리했다. 미리보기의 처음부터 버튼은 답과 열린 단계도 초기화한다.
- `PblEvidenceViewer.tsx`에서 검사 버튼을 한 줄에 두고 제목과 여백을 줄였다. 자료 패널을 넓히고 별도 확대 창을 500픽셀·3배 돋보기로 교체했다. 좁은 화면에서는 지름을 패널 폭에 맞춘다. 증례 정리 질문은 `pbl-case.ts`, `pbl-f202-case.ts`와 검토용 엑셀에서 제거했다. 공통 지침도 화면에 맞춰 갱신했다.
- Next.js 15.5.29 로컬 Chrome에서 열린 탭 재선택, 답과 해설 유지, 아직 열리지 않은 탭 잠금, 마우스·키보드·터치 돋보기, 증례 정리와 과제, 처음부터 초기화, 체험 기록 미전송을 확인했다. 1440×900에서 검사 메뉴 기본 높이는 450픽셀에서 약 736픽셀로 늘었다. 데스크톱 돋보기 500픽셀·3배와 390픽셀 모바일의 검사 버튼 한 줄을 확인했다. 자동 테스트 90개와 타입 검사를 통과했다.
- 적용 범위는 02번의 로컬 시험이다. 다른 증례와 원본 자료, 기존 학습 완료 기준을 유지한다. 실제 계정의 Firebase 로그 재검증과 배포는 이후 작업이다.

## 2026-12-06 — F2 PBL 02 Stretta 로컬 시험

- F2 PBL 공통 원칙을 `PBL구성및진행원칙.md`로 분리하고 `AGENTS.md`에서 참조하도록 했다. `docs/pbl/02_Stretta_검토용_문제지.xlsx`는 원문 행을 따라 환자 정보, 질문, 자료, 인정할 답과 과제를 확인할 수 있는 별도 검토용 파일이다.
- `components/pbl/PblF202Page.tsx`에만 새 흐름을 연결했다. `pbl-f202-case.ts`에 증례 내용을 두고 `pbl-case.ts`, `PblCasePlayer.tsx`, `PblEvidenceViewer.tsx`에서 문항, 자료 표시, 회고와 과제를 처리한다. GF0008과 GF0009를 모두 제출해야 결과가 열린다. 자료는 높이를 화면에 맞춰 표시하며 큰 화면에서 2배·3배로 확대할 수 있다. 기존 과제의 파일명과 제출처를 사용한다.
- `app/pbl-preview/stretta/`는 로컬 개발 모드에서 작업자가 지정한 원자료 이미지 다섯 장을 제공한다. 체험 화면에서 학습 기록을 쓰지 않는다. 정규 F2 진입점의 기존 증례 ID, 마지막 단계 진입 시 완료 처리와 로그 형식, 나가기 확인은 유지했다.
- `npm test` 90개와 TypeScript 검사를 통과했다. 잠금 파일의 Next.js 15.5.29와 Chrome으로 데스크톱·390px 모바일에서 복수 응답 누락·오답·정답, 정답 후 자료 공개, 확대, 이미지 오류 후 재시도, 회고, 과제, 초기화 및 체험 기록 미전송을 확인했다. 엑셀은 저장 후 서식과 내용을 검사했다.
- 원본 엑셀과 나머지 13개 증례는 수정하지 않았다. 이번 시험은 로컬이며 실제 피교육자 계정의 Firebase 로그 전송은 시험 범위에 포함하지 않았다. 02번을 검토한 뒤 공통 화면을 적용할 다음 증례를 정한다.

## 2026-12-06 — 운영 교육 영상·음성 음량 보정

- 교육 자료 122개를 확인했다. 화면에서 사용하지 않는 `prevideo` 30개와 오디오 트랙이 없는 영상 22개를 제외하고 측정했으며, −14 LUFS에서 3 LU 이상 벗어난 파일 57개를 보정 후보로 선정했다.
- 검증을 통과한 영상 54개와 MP3 1개를 기존 Firebase Storage 경로에 반영했다. 출력 음량은 −15.2~−13.7 LUFS, 최대 트루 피크는 −1.1 dBTP였다. 보정 전후의 영상 패킷 SHA-256, 재생 길이, 영상 프레임 수와 프레임률을 대조했고, 업로드된 바이트는 검증한 파일과 일치했다.
- `EGD_variation/I2.mp4`는 음량과 최대 피크의 두 조건을 동시에 맞추지 못해 원본을 남겼다. `Simulator_training/NexPowder/Nexpowder 사용법과 cases.mp4`는 원본의 MP4 편집 목록을 복원하지 못해 화면 순서가 달라지는 것을 확인했고 원본을 남겼다. 제출·분석 영상 7개를 포함한 다른 파일 74개의 버전이 기존과 일치했다.
- Chrome에서 운영 재생 API로 대표 영상 3개의 재생이 시작되는 것을 확인했다. 메모리 훈련용 MP3는 −23.7에서 −14.6 LUFS로 보정됐고, 기존 다운로드 API가 보정본과 일치하는 바이트를 제공했다. 시험용 Auth 계정을 제거했다. 화면과 수료 기준은 기존 코드를 사용한다.
- 보정 전 원본은 로컬 `C:/Users/jhlee/AppData/Local/Temp/aio-gi-audio-level-20261206/originals`에 보관했다. 같은 작업 폴더의 `inventory.json`은 원래 경로와 로컬 파일 이름의 대응표다.

## 2026-12-06 — Lectures Default 파일 정리

- 운영 Firebase Storage의 `Lectures/Default.docx`, `Lectures/Default.mp4`, `Lectures/Default_prevideo.mp4`를 확인한 버전에 한해 삭제했다. 삭제 후 실제 강의 영상 13개를 포함한 나머지 객체의 이름과 버전이 모두 일치했다.
- 음량 검토를 위해 저장소 메타데이터를 집계했다. 영상 128개와 음성 1개가 약 4.75 GB였다. 이 중 7개 영상은 제출 또는 분석용 경로에 있었다. 음량과 재생·수료 기준에는 변경을 적용하지 않았다.

## 2026-12-06 — 시뮬레이터 prevideo와 빈 default 폴더 정리

- 운영 Firebase Storage의 `Simulator_training`에서 APC, Hemoclip, Injection, PEG 및 `default`에 있는 `prevideo` 5개를 삭제했다. 삭제 후 대상 파일이 모두 없어졌고, 각 코스의 실제 안내 영상 4개와 영향받는 폴더의 다른 객체 이름 및 버전이 삭제 전과 일치했다.
- `default/default.docx`는 Word 본문과 이미지가 없는 빈 문서였으며, 현재 소스와 Firestore 콘텐츠 목록에서 사용 경로가 없었다. 빈 문서와 0바이트 폴더 표식을 삭제한 뒤 `default/`에 남은 객체가 없음을 확인했다. 재생 흐름과 수료 기준 코드는 변경하지 않았다.

## 2026-12-06 — 지혈술 코스 000번 자료와 빈 default 폴더 정리

- 운영 Firebase Storage의 `EGD_Hemostasis_training` 아래 `cases`, `default`, `lecture`에서 `000.mp4`와 `000.docx`를 각각 삭제했다. `default`는 해당 파일을 정리한 뒤 0바이트 폴더 표식만 남아 삭제했다.
- 삭제 후 000번 파일 6개와 `default/` 아래 객체가 모두 사라졌다. 강의 영상 2개와 증례 영상 16개를 포함한 나머지 객체의 이름과 버전이 삭제 전과 일치했다. 화면 재생과 수료 기준 코드는 기존 상태를 유지했다.

## 2026-12-06 — 운영 F1 EGD Lesion Dx 피교육자 검증

- 운영 Firebase Storage의 `EGD_Dx_training/Default/`에는 `Default/`, `Default/images/`, `Default/instructions/`의 0바이트 폴더 표식 세 개만 남아 있었다. 현재 사이트 참조가 없어 각각 확인한 버전에 한해 삭제했다. 조회 결과 `Default/`가 비었고, F1·F2 객체의 이름과 버전이 삭제 전과 일치했다.
- 삭제 후 Chrome에서 검증용 F1 피교육자로 로그인했다. 운영 홈페이지에서 `Advanced course for F1`과 `3. EGD lesion Dx`를 차례로 열어 증례 카드 10개를 확인했다.
- 10개를 각각 열어 사진이 브라우저에서 표시되고 질문 문서의 본문이 화면에 나오는 것을 확인했다. 모든 증례에서 `진행`이 HTTP 200을 반환했고, 실제 완료 기록이 Storage에 생성된 뒤 답변 문서의 본문이 화면에 표시됐다.
- 검증용 Firebase Auth 계정, 사용자 문서, 로그인 세션 한 건과 시험 완료 기록 10건을 정리했다. 기존 증례와 수료 기준에 대한 코드 변경은 없었다.

## 2026-12-06 — EGD Lesion Dx 임시 000번 자료 정리

- 운영 Firebase Storage의 `EGD_Dx_training` 아래 `F1`, `F2`, `Default`에서 각각 `images/000.png`와 `instructions/000.docx`, `instructions/000_1.docx`, `instructions/000_2.docx`를 삭제했다.
- 삭제 후 000번 객체 12개가 운영 목록에서 사라졌다. 나머지 목록의 SHA-256이 삭제 전 기준값과 일치했고, F1 증례 이미지 10개와 문서 20개가 남아 있다. EGD 화면·표시·수료 기록 관련 테스트 23개가 통과했다. 이번 작업은 Storage 자료 정리와 프로젝트 기록 갱신으로 완료했다.

## 2026-12-06 — CPX 임시 00번 자료 정리

- 운영 Firebase Storage의 `AI_patient_Hx_taking/case/00.docx`와 `AI_patient_Hx_taking/reference/00.xlsx`를 삭제했다. 삭제 후 두 객체가 라이브 목록에서 사라졌고, 01~10번 증례 Word·Excel 20개는 모두 남아 있음을 확인했다.
- 피교육자용 CPX는 등록 증례 01~10을 사용한다. 기존 수료 기준과 소스는 변경하지 않았다. 예전 자료 API에서 00번을 직접 요청하면 파일을 찾을 수 없다.

## 2026-12-06 — CPX 음성 운영 배포와 피교육자 확인

- 잠금 파일대로 `npm ci`로 설치한 Next.js 15.5.29 환경에서 빌드했다. 정적 페이지 69개 생성, 빌드 중 타입 검사, 회귀 테스트 88개를 통과했다. 증례 10개와 수료 판단에 관련된 보호 대상 18개 파일의 SHA-256이 일치했다.
- 09:06 KST에 Firebase Hosting `cfc0d711b8f6c1e7`과 서울 리전 Node.js 22 함수 `ssramcgibulletin-00082-jog`를 운영에 반영했다. 새 리비전이 트래픽의 100%를 처리하며 `/cpx` 200과 인증 없는 음성 준비 요청 401을 확인했다.
- 첫 운영 검증에서 환자 음성 API가 HTTP 500을 반환했다. `next.config.ts`에 `ws`를 Node.js가 직접 로드하는 외부 서버 패키지로 지정해 재빌드·재배포했다. 운영 시험 후 사용한 검증용 계정, 로그인 세션, 교육 시작 기록을 삭제했다.

### 운영 사이트 피교육자 시험

Chrome에서 검증용 피교육자로 로그인하고 스피커에서 재생한 고정 한국어 질문을 실제 인텔 내장 마이크로 입력했다. 수동 녹음 종료 직후 UI에 나타난 전사를 전송했다. 각 증례에서 채팅 답변이 도착하기 전에 음성 연결 준비 API가 204를 반환했고, 반복 재생은 캐시 적중 및 최초 WAV와 바이트 일치를 확인했다.

| 증례 | 확인한 한국어 전사 구절 | 전송 → 첫 재생 | 시험 질문 끝 → 첫 재생 | 반복 버튼 → 재생 |
| --- | --- | ---: | ---: | ---: |
| 토혈 | 흑변은 사흘 전부터 보셨나요? | 4.07초 | 약 5.50초 | 0.38초 |
| 연하곤란 | 혹시 물을 마실 때 사레가 들지는 않으셨나요? | 3.27초 | 약 4.72초 | 0.39초 |

- 연하곤란 첫 질문에서 ‘물’을 한 번 잘못 인식했다. 다른 표현으로 다시 물었을 때 ‘물’, ‘사레’, 부정 표현이 정확히 인식됐다. 자동 종료 시험에서는 토혈 녹음에 주변 소리가 섞였고 연하곤란은 26초 안에 전사가 시작되지 않았다. 위 시간은 수동 종료 시험에서 브라우저의 첫 `playing` 이벤트를 기준으로 기록했다. 운영의 소음 환경별 자동 종료 성능은 남은 검증 항목이다.
- 이번에 변경한 파일은 `next.config.ts`, `PROJECT_STATUS.md`, `DECISIONS.md`다. 등록 증례 10개의 공통 음성 경로는 앞선 로컬 시험에서 비교했고, 운영 계정 시험 범위는 토혈과 연하곤란이다.

## 2026-12-06 — CPX 답변 생성 중 음성 연결 준비

### 적용 내용

- 등록된 CPX의 음성 모드 일반 문진을 전송할 때, 화면이 채팅 API와 음성 연결 준비 요청을 동시에 시작한다. 준비 요청은 인증된 계정·증례·질문 식별자에 연결해 최대 12초간 보관하고 한 번만 사용한다. 이 구간에는 아직 확정되지 않은 환자 문장이나 음성을 보내지 않는다.
- 환자 문장이 완성되면 준비된 연결을 낭독에 쓴다. 연결이 만료됐거나 다른 서버 인스턴스에 도착한 요청은 같은 API가 새 연결을 열어 처리한다. 음성 전사 일치 검증과 검증된 WAV의 15분 재사용을 유지한다. 반복 WAV가 이미 있으면 이번에 준비한 연결은 합성 없이 닫는다.
- 변경 파일은 `app/(public)/cpx/page.tsx`, `app/api/cpx/tts/route.ts`, `lib/cpx-realtime-voice.ts`, `tests/cpx-interview.test.mjs`와 프로젝트 기록이다. 증례 JSON 10개, 체크리스트와 문답 관련 서버 코드 등을 포함한 18개 파일의 SHA-256 해시가 일치했다.

### 로컬에서 확인한 병목과 변화

- 내장 스피커의 고정 합성 질문을 실제 내장 마이크로 다시 녹음했다. 같은 녹음을 사용한 10개 증례에서 직전 Realtime 방식과 연결 준비 방식을 비교했다. 10개 모두 준비 연결을 썼고, 9개는 환자 답변이 생성되는 동안 연결이 열렸다.
- 이전 → 개선의 중앙값은 전사 0.75 → 0.79초, 환자 문장 생성 1.33 → 1.47초, 첫 음성 연결 대기 1.02 → 0.00초, 낭독 요청부터 공급자 응답 종료까지 1.53 → 1.46초였다. 연결 자체의 중앙값은 두 방식 모두 1.02초였고, 최종 검증·WAV 응답 준비는 약 1ms였다.
- 발화 종료 대기 1.3초와 전사·문답·확인된 음성 수신을 합산한 중앙값은 **6.19 → 5.06초**였다. 10개 중 9개가 빨라졌고, 혈변은 개선 경로에서 합성을 한 번 재시도해 더 걸렸다. 스피커에서 두 방식의 시작음을 모두 식별한 8개 증례의 중앙값은 **6.48 → 5.67초**였다. 피교육자의 전사 확인·전송 대기는 측정 범위 밖이다.
- 10개가 모두 같은 WAV를 캐시에서 재사용했고 서버 반환은 2~7ms였다. 자동 테스트 88개와 TypeScript 검사를 통과했다.

| 증례 | 답변 뒤 첫 연결 대기 | 첫 음성 수신 | 실제 재생 감지 | 반복 WAV 반환 |
| --- | --- | --- | --- | --- |
| 연하곤란 | 1505 → 14ms | 7.38초 → 5.43초 | 7.84초 → 5.88초 | 3ms |
| 황달 | 1010 → 0ms | 5.71초 → 4.63초 | 6.11초 → 5.05초 | 3ms |
| 소화불량 | 1409 → 0ms | 6.57초 → 4.83초 | — | 2ms |
| 혈변 | 995 → 0ms | 6.32초 → 8.22초 | 6.76초 → 9.30초 | 3ms |
| 복통 | 1009 → 0ms | 6.14초 → 4.91초 | — | 3ms |
| 변비 | 1017 → 0ms | 5.55초 → 5.09초 | 6.00초 → 5.68초 | 7ms |
| 토혈 | 1014 → 0ms | 5.86초 → 5.25초 | 6.29초 → 5.65초 | 3ms |
| 설사 | 1082 → 0ms | 5.66초 → 5.00초 | 6.07초 → 5.40초 | 3ms |
| 구토 | 1028 → 0ms | 9.17초 → 5.04초 | 9.57초 → 5.47초 | 4ms |
| 명치 통증 | 1087 → 0ms | 6.24초 → 5.97초 | 6.67초 → 6.39초 | 3ms |

### 배포 준비 상태

- 작업 폴더에 설치된 Next.js는 15.0.8이었으며 잠금 파일은 15.5.29다. 원래 작업 폴더의 설치를 바꾸지 않고 격리 환경에 `npm ci`로 잠금 버전을 설치했다. Next.js 15.5.29 프로덕션 빌드와 정적 페이지 69개 생성이 통과했다. 빌드한 로컬 앱의 `/cpx` 응답은 200, 인증 없이 음성 연결 준비를 요청했을 때는 401이었다.
- Firebase 프로젝트 `amcgi-bulletin`의 `ssramcgibulletin` 운영 함수가 활성 상태이며, Node.js 22와 OpenAI 환경변수 설정을 사용 중임을 읽기 전용으로 확인했다. 이 로컬 검증 이후의 운영 배포 결과는 맨 위에 정리했다. 인스턴스가 달라 준비 연결을 찾지 못하는 경우 기존 신규 연결 경로가 작동한다.

## 2026-12-06 — CPX 10개 증례 음성 인식과 첫 재생 개선 적용

### 완료

- 등록된 10개 증례에 GPT-Transcribe 한국어 파일 전사와 증례별 문진 용어 힌트를 적용했다. 기간 표현은 이틀, 사흘, 나흘, 일주일, 두 주, 석 달 등을 발화 뜻대로 옮긴다. ‘재균 치료’ 표기 보정은 헬리코박터 제균 치료 이력이 문진에 포함된 소화불량·토혈·구토 경로에 적용한다.
- 10개 증례에서 녹음 자동 종료 무음 대기 1.3초와 Realtime Mini의 빠른 낭독 요청·검증 경로를 사용한다. 낭독 전사는 3일과 사흘, 7일과 이레, 1주와 일주일, 2개월과 두 달처럼 같은 기간의 표기를 인정한다. 다른 기간이나 뒤집힌 부정 표현은 일치로 판단하지 않는다.
- 검증한 WAV를 같은 사용자·증례·문장·음성 설정으로 다시 요청하면 최대 15분 재사용한다. 합성이나 재생이 실패한 답변은 문장으로 읽을 수 있다. 연하곤란은 기존 Realtime 음색을 사용하고, Realtime에서 선택할 수 없는 변비의 Nova와 명치 통증의 Onyx는 각각 Shimmer와 Cedar로 연결했다. 각 환자의 말투와 병력은 기존 설정을 사용한다.
- 변경 범위는 CPX 전사·합성 API, 음성 모듈과 화면, 기존 테스트 및 음성 설정 안내다. 실행 증례 JSON 10개와 체크리스트·문답 맥락·채팅 경로·면담 모듈을 포함한 15개 파일은 SHA-256 해시가 일치했다.

### 로컬 검증

- `npm test` 88개와 TypeScript 검사를 통과했다. PC 내장 스피커로 고정 합성 질문을 재생하고 내장 마이크로 재녹음해, 증례별로 같은 녹음을 기존·신규 API 경로에 보냈다. 신규 경로는 열 질문의 목표 용어와 기간을 모두 보존했다. 기존 경로에서 ‘사술’로 나온 사흘, ‘오상복부’로 나온 우상복부, 흑변, ‘도주’로 나온 두 주, 혈당이 신규 경로에서 정확히 전사됐다.
- 10개 증례 모두 검증된 WAV 응답과 서버 재요청의 동일 바이트를 확인했다. 캐시 반환 시간은 4~6ms였다. 이전 방식은 연하곤란과 토혈에서 Realtime, 다른 8개에서 기존 MP3였다. 첫 음성 수신 시간은 자동 종료·전사·문답·합성 응답까지의 합계로, 중앙값은 기존 5.53초에서 신규 6.26초였다. 실제 스피커 파형에서 시작점을 양쪽 모두 식별한 7개 증례의 중앙값은 6.08초에서 6.72초였다.
- 첫 음성 수신과 재생 감지 시간은 전사 확인·전송을 기다리는 시간을 제외했다. 파형을 분리하기 어려운 소화불량·복통·명치 통증은 수신까지만 비교했다. 시험은 합성 음성을 실제 마이크로 받은 조건이다. 사람의 발음과 주변 잡음이 있는 환경은 별도로 확인할 범위다. 운영 배포는 하지 않았다.

| 증례 | 마이크 시험 핵심 표현 | 첫 음성 수신 기존 → 신규 | 실제 재생 감지 기존 → 신규 | 신규 캐시 반환 |
| --- | --- | --- | --- | --- |
| 연하곤란 | 사레·사흘 전 | 8.76초 → 6.97초 | 9.33초 → 7.46초 | 4ms |
| 황달 | 황달·사흘 전 | 5.02초 → 6.27초 | 5.56초 → 6.75초 | 5ms |
| 소화불량 | 조기 포만감·석 달 전 | 5.97초 → 5.93초 | — | 4ms |
| 혈변 | 선홍색 혈변·나흘 전 | 6.02초 → 6.29초 | 6.51초 → 6.72초 | 4ms |
| 복통 | 우상복부·이틀 전 | 5.02초 → 9.70초 | — | 6ms |
| 변비 | 배변·일주일 전 | 5.46초 → 5.74초 | 5.10 → 6.17초 (재측정) | 4ms |
| 토혈 | 흑변·사흘 전 | 5.73초 → 5.80초 | 6.20초 → 6.25초 | 6ms |
| 설사 | 배변 절박감·이틀 전 | 5.59초 → 6.48초 | 6.08초 → 6.92초 | 4ms |
| 구토 | 분출성 구토·두 주 전 | 5.08초 → 5.47초 | 5.62초 → 5.89초 | 4ms |
| 명치 통증 | 혈당 조절·석 달 전 | 5.19초 → 6.26초 | — | 5ms |

## 2026-12-06 — 토혈 제균 치료 전사와 첫 재생 속도 개선

### 적용 내용

- 토혈 전사에 ‘제균 치료’와 ‘헬리코박터 제균 치료’ 힌트를 넣었다. 전사 결과에서 독립된 ‘재균’ 뒤에 ‘치료’가 이어지는 경우 표기만 ‘제균’으로 보정한다. 시간, 부정어와 다른 문진 내용은 전사 결과를 사용한다.
- 토혈의 자동 녹음 종료 무음 대기를 1.8초에서 1.3초로 조정했다. Realtime 음성은 연결 직후 세션 설정과 독립 음성 응답 요청을 연달아 보내며, 낭독에 최소 추론 수준을 사용한다. 기존과 같은 전체 전사 일치 조건을 통과한 WAV만 재생한다. 요청 형식 오류나 대사 불일치는 기존 순서로 한 번 재시도한다. 검증된 WAV의 동일 계정·문장·음성 설정별 15분 재사용을 유지한다.
- 변경 파일은 `app/api/cpx/transcribe/route.ts`, `lib/cpx-stt.ts`, `app/(public)/cpx/page.tsx`, `lib/cpx-realtime-voice.ts`, CPX 전사·녹음·음성 테스트 및 프로젝트 기록이다.

### 로컬 검증

- 내장 스피커의 합성 질문 3개를 실제 내장 마이크로 다시 녹음하고 각 녹음을 세 경로에 동일하게 전달했다. ‘헬리코박터 제균 치료’는 이번 표본에서 세 경로의 API 전사 원문이 모두 정확했다. ‘아스피린’, 8시와 부정어도 보존됐다. 흑변 질문의 ‘사흘’은 세 경로 모두 오인식했다.
- 기존 MP3 → 직전 WAV → 개선 WAV의 첫 재생 시간은 제균 치료 6.86 → 7.29 → 6.45초, 아스피린 5.80 → 7.58 → 6.82초, 흑변 5.11 → 7.44 → 6.81초였다. 중앙값은 각각 5.80초, 7.44초, 6.81초다. 발화 뒤 자동 종료 대기와 API 처리·스피커 재생 감지 시간을 합산했으며, 전사 확인과 보내기 클릭 대기는 제외했다.
- 동일한 고정 환자 대사를 기존·개선 Realtime 요청으로 각 두 번 실행했을 때 전체 합성 시간 중앙값은 3.07초에서 2.38초로 줄었다. 실제 마이크 표본의 개선 WAV 세 건을 다시 요청하자 모두 캐시에 적중했고, 동일한 바이트가 5ms에 반환됐다.
- `npm test` 88개와 TypeScript 검사 통과. 실제 사용자 음색, 잡음과 발화 내 쉼에 따른 자동 종료 동작은 사용자 마이크 시험의 확인 범위다. 이번 작업은 로컬 시험이며 운영 배포는 수행하지 않았다.

## 2026-12-06 — 토혈 음성 인식·환자 음성 로컬 시험

### 적용 내용

- 토혈에서 한국어 `gpt-transcribe`로 녹음 파일을 전사하고, 약 이름·시각·기간·수량·부정어를 보존하도록 지시했다. 토혈 문진의 핵심 용어를 힌트로 전달한다. 환자 음성은 연하곤란에서 사용하던 `gpt-realtime-2.1-mini`의 공통 구현을 호출하며 토혈 환자 음색과 기존 속도 설정을 사용한다.
- 합성에서 반환한 전사가 환자 답변과 일치하는 WAV를 같은 계정·문장·음성 설정으로 재요청하면 15분간 메모리에서 재사용한다. 취소되거나 일치 검사를 통과하지 않은 결과는 캐시에 기록하지 않는다. 구어체 수량·시각 표기를 숫자와 대조하면서 수치 변경과 부정어 반전은 불일치로 처리한다.
- 변경 파일은 `app/api/cpx/transcribe/route.ts`, `app/api/cpx/tts/route.ts`, `lib/cpx-dysphagia.ts`, `lib/cpx-realtime-voice.ts`로 옮긴 공통 합성 구현, `tests/cpx-interview.test.mjs`와 프로젝트 기록이다. 환자 문답과 수료 판단은 기존 로직을 사용한다.

### 검증과 남은 확인

- `npm test` 88개와 TypeScript 검사 통과. 캐시 재사용, 다른 계정·발언·음성 설정의 구분, 전사 불일치 재시도와 재사용 방지를 테스트했다.
- 로컬에서 실제 API의 두 전사 경로에 같은 합성 질문을 넣었다. 아스피린, 아침 8시와 부정어가 양쪽에서 인정됐다. 한 건의 전사 응답 시간은 기존 1.525초, 신규 1.818초였다.
- 같은 환자 문장 합성 요청 한 건에서 기존 MP3 1.393초, 신규 WAV 첫 합성 3.394초, 신규 WAV 재요청 0.006초를 확인했다. 재요청은 캐시 적중으로 표시됐고 두 WAV의 바이트가 모두 일치했다. 이 값은 서버 요청 시간이다.
- PC 내장 스피커로 고정 합성 질문 3개를 재생하고 실제 내장 마이크로 받은 각 녹음을 두 방식에 동일하게 전달했다. ‘아스피린’은 기존 ‘아스피릴’, 신규 ‘아스피린’이었다. ‘흑변’, 8시와 사흘, 부정어는 양쪽에서 보존했다. ‘제균 치료’는 양쪽에서 ‘재균 치료’로 전사했다.
- 발화 종료 뒤 기존 자동 녹음 종료 대기 1.8초, 각 API 호출과 실제 스피커 재생 감지까지를 합산했다. 기존 → 신규 시간은 아스피린 7.25 → 8.82초, 흑변 5.60 → 7.36초, 헬리코박터 5.99 → 8.07초였다. 새 문장 합성은 세 표본에서 모두 더 오래 걸렸다. 사용자 확인·전송 대기는 이 측정에서 제외했다.
- 실사용자의 발화 비교용 로컬 화면을 별도로 열어 두었다. 환경별 발음과 잡음, 브라우저 재생은 실제 발화 측정으로 추가 확인한다. 로컬 시험 범위에서 진행했다.

## 2026-12-06 — CPX 전체 10개 증례 토큰 절감과 음성 검토

### 적용 내용

- `lib/cpx-interview-server.ts`에서 GPT-6.2 Sol(추론 수준 low)을 유지한다. 증례별 고정 지침과 전체 병력을 간결한 형식으로 묶어 30분 명시적 캐시에 둔다. 학습자의 전체 대화는 같은 요청에서 캐시 경계 뒤에 전달한다.
- 면담 후 피드백은 전체 대화를 한 번만 전달한다. 의사의 발언 번호, 환자의 되묻기와 답변 연결, 종료 질문 표식, 증례별 필수 문진 기준을 포함한다. 토혈의 미질문과 추가 확인 분류를 유지한다. 회귀 시험은 `tests/cpx-interview.test.mjs`에서 검증한다.

### 검증

- 실제 OpenAI API를 사용해 증례별 단일 병력 질문, 복합 질문, 누락 피드백을 전후 한 번씩 실행했다. 가상 면담 10개 증례에서 전후 요청 60건 모두 예상대로 응답했다. `npm test` 87개와 TypeScript 검사도 통과했다.
- 전후 각 30건의 전체 입력 토큰 108,616 → 102,013(6.1% 감소). 후속 질문 10건에서 입력 45,616 중 44,469토큰을 캐시에서 재사용했다. 신규 캐시 쓰기와 출력을 포함해 표준 요금으로 환산한 전체 표본 비용은 $0.2937 → $0.1823(37.9% 감소), 캐시가 재사용된 후속 질문 표본은 $0.1177 → $0.0092(92.2% 감소)였다. [OpenAI API 공식 요금](https://developers.openai.com/api/docs/pricing)

### 음성 검토와 다음 확인

- OpenAI 공식 종료 예정일은 나머지 9개 증례의 기존 환자 음성 `gpt-4o-mini-tts`가 2027-01-06, 마이크 인식 `gpt-4o-mini-transcribe`가 2027-02-26이다. 연하곤란에서 사용 중인 `gpt-realtime-2.1-mini`와 `gpt-transcribe` 경로를 이전 후보로 두고, 음성 이전은 합성부터 검증한다. [음성 합성 이전 안내](https://developers.openai.com/api/docs/guides/text-to-speech) · [전사 이전 안내](https://developers.openai.com/api/docs/guides/transcription)
- 이전 합성 음성 시험의 전사 문자 오류는 두 STT 모델 모두 1/81이었다. 실제 마이크에서 의학용어·숫자·부정어의 정확도를 대조한다. 합성은 기존 1.75초와 Realtime 3.00초였으므로, 반복 답변의 검증된 오디오 재사용과 연결 초기화 시간 단축을 평가한다. 발화 종료부터 첫 재생까지 구간별로 측정한다.
- 이번 작업은 로컬 텍스트 검증과 음성 이전 검토까지 진행했다. 운영 캐시 적중률과 실제 마이크·오디오 재생 시간은 추후 측정한다.

## 2026-12-06 — CPX OpenAI 모델 성능·비용 점검

- 로컬의 10개 구조화 증례에서 환자 문답과 필수 문진 피드백에 GPT-6.2 Sol(추론 수준 low)을 쓰는 것을 확인했다. 구조화 증례에 해당하지 않는 기존 경로는 GPT-6 Luna를 쓴다. 연하곤란은 GPT-Transcribe와 GPT-Realtime-2.1-mini, 나머지 9개는 기본값 GPT-4o mini Transcribe와 GPT-4o mini TTS를 쓴다.
- 가상의 토혈 문진으로 Sol, Astra, Terra를 동일 입력과 추론 수준에서 비교했다. 전체 API 호출 9건이 응답했다. 세 모델은 복합 질문에서 한 항목씩 되물었고 구어체 소변량 질문에 증례대로 답했다. 피드백에서는 흑변의 다른 표현과 토혈 시각을 인정하고, 물었지만 답을 듣지 못한 출혈량을 추가 확인으로 분류했다. 토혈 색을 포함한 미질문 항목은 12개였다. 응답 시간은 환자 문답 두 건에서 각각 Sol 1.55~3.16초, Astra 3.57~4.81초, Terra 2.02~2.98초였다.
- 세 요청의 토큰 사용량을 캐시 미적용 표준 텍스트 요금으로 환산하면 Sol $0.0305, Astra $0.1224, Terra $0.0150이다. 토혈 문답 한 건의 입력은 약 5,800토큰이었다. [OpenAI API 공식 요금](https://developers.openai.com/api/docs/pricing)
- 변경 파일은 이 상태 기록이다. 이번 비교 범위는 토혈 텍스트 표본이며, 이용 중인 배포 환경의 실제 월간 사용량과 음성 품질은 별도 확인 대상이다. 현재 Sol을 기본으로 쓰는 구성을 권고한다. 비용 조정이 필요해지면 증례 지침과 병력 입력의 캐시 재사용을 먼저 계측한다. 학습자가 실제로 물은 항목을 누락으로 반복 판정하는 사례에서는 마지막 피드백에 한해 상위 모델과 비교한다.

## 2026-12-06 — CPX 증례 번호 파일 준비

- Firebase Storage에 올릴 로컬 사본으로 CPX증례 폴더에 01.xlsx~10.xlsx와 01.docx~10.docx를 추가했다.
- 원본과 복사본 20쌍의 SHA-256이 모두 일치했다. 원래 이름으로 된 문서는 그대로 보관했다.

## 2026-12-06 — CPX 학습 Excel 양식 통일

### 완료한 작업과 변경 파일

- 황달의 Excel을 기준으로 나머지 9개의 Excel 시트를 같은 구조로 편집했다. ‘8. 임상정보’ 아래에 주 증상, 현병력, 동반증상, 과거력 및 검사 이력, 사회력, 가족력을 배치했고, 범주 안에서 번호를 다시 매겼다.
- 환자 문진과 해당 의미를 D·E열에 나란히 두고, 권장답안과 증례 해설을 이어 배치했다. 구토의 두 행이 공유하던 해설 두 건은 병합 관계를 유지했다. 원래 내용과 해설은 수정하지 않았다.
- 작업 범위는 CPX Excel 9개와 프로젝트 기록이다.

### 검증 결과

- 문진 172행을 옮겼고 문진 원문, 해설, 권장답안 등 471개 셀 값을 원본과 대조했다. 9개 파일의 전체 시트를 렌더링했고, Microsoft Excel에서 읽기 전용으로 열어 목록과 첫 항목을 확인했다. 수식 검사도 통과했다. 기준인 황달 파일은 원본 해시를 확인했다.

## 2026-12-06 — CPX 참고 Word의 6절 구성 통일

### 완료한 작업과 변경 파일

- 토혈 Word를 기준으로 나머지 9개 증례의 Word를 ‘역할과 알고 있는 범위’, ‘질문을 한 가지씩 다루는 방법’, ‘증례 문답’, ‘면담을 마무리하는 순서’, ‘면담 뒤 필수 문진을 판단하는 방법’, ‘필수 문진 항목’ 순서로 구성했다.
- 공통 역할·대화 처리·마무리·피드백 기준을 토혈 지침과 맞췄다. 3절 문답은 주증상의 경과, 동반 증상, 과거력·복약 등 각 증례 범주에 맞춰 묶고 범주별 환자 설정을 함께 배치했다. 6절은 현재 필수 문진의 항목과 범위, 대응하는 문답 번호를 담았다.
- 작업 범위는 CPX 참고 Word 9개와 프로젝트 기록이다.

### 검증 결과

- Word 9개 61페이지를 렌더링해 1~6절과 표, 페이지 배치를 확인했다. 기존 문답 126개와 원래 환자 설정 171개를 대조했고, 원래 설정에 근거한 문답을 보강해 162개를 정리했다. 필수 문진 149개의 판정 범위를 대조했다.

## 2026-12-06 — CPX 10개 증례 대화 지침과 참고 파일 정리

### 완료한 작업과 변경 파일

- 토혈 Word에는 질문의 관련성을 묻는 표현과 짧은 공감, 주호소로 돌아오는 문장을 보완했다. 나머지 9개 Word는 각 증례의 원래 환자 정보와 검사 질문을 바탕으로 문진 예시 126개, 증례별 대처, 필수 문진을 담았다.
- `CPX증례` Excel 10개를 대조했다. 연하곤란·소화불량·혈변·변비·구토·명치 통증 파일의 117개 셀에서 반복 접두사 `1)`와 꺾쇠 기호만 제거했다. 모든 파일의 원래 문구와 서식, 문진 번호를 보존했다.
- `data/cpx-review/dialogue-contexts.json`에 10개 증례의 관련 문진과 공감 표현을 기록했다. `lib/cpx-interview-server.ts`가 현재 증례의 맥락을 사용한다. `tests/cpx-interview.test.mjs`에 10개 반복 검사를, `구성및대화원칙.md`에 공통 응답 원칙을 반영했다.
- 명치 통증 Word의 연령은 원본 파일명의 73세로 표기했다. 실행 설정에 있는 72세는 이번 대화 개정 범위에서 보존했다.

### 검증 결과

- Word 10개 43페이지를 렌더링했다. Excel 6개는 117개 지정 문자열과 나머지 셀의 원본 일치, 서식과 계산 설정을 검증했다. 표식이 없었던 Excel 4개는 원본 해시를 확인했다.
- 인증만 대체한 로컬 채팅 API에서 기존 OpenAI 모델을 사용해 10개 증례를 확인했다. 무관한 질문에 관련성을 되묻고, 첫 공감에 한 문장으로 답하고, 반복 공감 뒤 주호소로 돌아왔다. 각 증례의 실제 병력 질문도 정상적으로 답했다.
- `npm test` 87개와 TypeScript 검사를 통과했다. 기존 CPX 수료 판단과 증례별 기존 마무리 흐름을 유지했다.

### 검증 범위

- 로컬 텍스트 면담으로 확인했다. Firebase에는 배포하지 않았다.

## 2026-12-06 — 토혈 CPX의 질문 관련성 확인과 짧은 공감

### 완료한 작업과 변경 파일

- 토혈 환자에게 질문의 진료 맥락이 분명하지 않으면 “제 증상의 원인을 찾는 데 중요한 질문인가요?”라고 되묻는다. 의사가 이유를 설명하면 해당 항목을 확인하고, 증례에서 제공하지 않은 내용은 환자가 모르는 것으로 답한다.
- 공감은 환자의 걱정을 한 문장으로 답한다. 같은 공감 표현이 연달아 이어지면 주호소로 돌아갈 수 있게 안내한다. 출혈 후 소변량 감소와 직장 스트레스는 맥락에 맞으면 정상적으로 답한다.
- `lib/cpx-interview-server.ts`에 토혈 전용 응답과 판정 지침을, `tests/cpx-interview.test.mjs`에 회귀 검사를, `구성및대화원칙.md`에 적용 원칙을 반영했다.

### 검증 결과와 범위

- 개정 전후 실제 OpenAI 응답을 로컬에서 비교했다. 맥락 없는 빈뇨·다뇨·혈뇨와 회사 복지는 관련성을 되물었다. 공감, 소변량 감소, 직장 스트레스, 다른 출혈 여부를 확인하려는 후속 질문도 확인했다. 주변 배뇨 질문은 필수 문진의 소변량 감소 항목을 충족하지 않았다.
- 전체 테스트 86개와 TypeScript 검사를 통과했다. 원본 Excel은 해시로 일치를 확인했다. 작업 범위는 로컬 토혈 CPX 코드와 기록이다.

## 2026-12-06 — 토혈 CPX Word 지침 로컬 적용

### 완료한 작업과 변경 파일

- 토혈 `cpx_07`에서 Word 지침에 맞춰 복합 질문 안의 한 항목부터 되묻고, 의사가 동의하면 해당 항목만 답한다. 환자 역할, 종료 질문, 시각 사실은 `data/cpx/cpx_07_hematemesis.json`과 `lib/cpx-interview-server.ts`에 반영했다.
- 필수 문진 15개는 뜻이 같은 질문을 한 번 인정한다. 복합 발언에서 물었으나 답하지 않은 부분은 ‘물었으나 추가 확인 필요’로 표시한다. `lib/cpx-interview.ts`에 피드백 형식을, `app/(public)/cpx/page.tsx`와 `components/CpxHematemesisFeedback.tsx`에 검사 설명 직후의 목록 및 종료 인사를 반영했다.
- `구성및대화원칙.md`에 토혈 증례의 적용 범위를 적었다. 다른 9개 증례의 종료와 피드백 방식, 기존 수료 로직, 원본 Excel을 유지했다.

### 검증 결과

- `npm test` 84개와 TypeScript 검사가 통과했다. `tests/cpx-interview.test.mjs`, `tests/cpx-scenario-registry.test.mjs`, `tests/cpx-structured-scenario.test.mjs`에 토혈과 다른 증례의 동작을 대조하는 검사를 반영했다.
- 인증만 대체한 로컬 채팅 API에서 실제 OpenAI 모델로 가상 문진을 실행했다. 시각과 양을 묻자 시각부터 되물었고, 동의 뒤에는 아침 8시만 말했다. ‘짜장처럼 까만 변’은 흑변 문진으로 인정했고, 양은 ‘추가 확인 필요’로 분류했다. 검사 설명 직후 미질문 12개와 추가 확인 1개를 표시하고 ‘참고하시기 바랍니다. 감사합니다.’로 끝나는 렌더링을 확인했다.

### 검증 범위

- 로컬 텍스트 면담과 피드백 렌더링을 확인했다. Firebase에는 배포하지 않았다.

## 2026-12-06 — 토혈 CPX 환자 역할과 학습 자료 개정

### 완료한 작업과 변경 파일

- 요청한 `CPX증례/07_hematemesis_PUD_M50.docx`에 단일 항목 문답 61개, 문맥에 따른 되묻기, 환자의 마무리 질문 순서, 면담 후 필수 문진 15개 판정 기준을 작성했다.
- `CPX증례/07_hematemesis_PUD_M50.xlsx`는 최초 원본을 기준으로 복원했다. 문장 앞에 반복된 `1)`과 꺾쇠만 제거했다. 문진 번호, 질문 번호, 증례 해설 번호, 원문 설명과 서식은 보존했다.
- Word 지침은 두 번째 환자 질문에 의사가 답하면 즉시 미질문 항목을 안내하고 ‘참고하시기 바랍니다. 감사합니다.’로 끝내도록 보완했다. 앞서 물었으나 답을 못 들은 항목은 추가 확인으로 안내한다.
- 프로그램 소스, 실행 모델 및 수료 기준에는 변경이 없다.

### 검증 결과

- Word의 7페이지와 문답 61개, 필수 문진 15개, 마무리 질문 2개를 확인했다. 복원한 Excel은 원본과 전체 셀과 서식을 대조해 B3:B21의 지정 기호 외에는 모두 일치함을 확인했다. 후속 Word 개정본에서 2번 질문 뒤 피드백 시작과 종료 문구를 확인하고 기존 표 내용과 대조했다.

### 남아 있는 확인과 다음 작업

- 문서 개정 당시의 실행 앱은 되묻기가 나온 의사 발언을 누락 판단의 근거에서 제외했다. 토혈 증례의 후속 적용과 검증은 위 항목에 기록했다.

## 2026-12-05

### 완료한 작업

- `npm test`로 Node 회귀 검사 명령을 통일했다. 기존 TypeScript 검사 파일도 같은 명령으로 실행한다.
- 강사 리포트에 필요한 기록의 조회가 실패하면 HTTP 503과 재시도 안내를 반환한다. 일반 로그와 EGD Lesion Dx 로그의 목록, 메타데이터, 파일 내용, Firestore 시청 기록 조회에 적용한다.
- 리포트 조회 실패 시 기존 강사 화면의 오류 메시지를 사용한다. 모든 조회가 성공하고 완료 기록이 없으면 기존대로 미완료로 판정한다.
- 동영상 시청 종료 기록을 저장한 직후 확인 로그에만 사용한 Firestore 재조회 1회를 제거했다. 기존 80% 시청 기준, 완료 로그 생성 조건, 최종 시청 세션 저장과 강사 리포트 판정은 유지했다.

### 변경 파일

- 테스트 진입점과 사용 안내는 `package.json`, `README.md`를 갱신했다.
- 리포트 조회는 `app/api/instructor/generate-report/route.ts`, `lib/hooks/useCalculateAccumulatedWatchTime.ts`를 수정했다.
- 최종 시청 저장은 `app/api/video/watch-time/route.ts`를 수정했다.
- 회귀 검사는 `tests/report-record-read-failure.test.mjs`를 추가하고 `tests/watch-time-completion-logs.test.mjs`를 갱신했다.
- 프로젝트 기록은 `AGENTS.md`, `PROJECT_STATUS.md`, `DECISIONS.md`에 작성했다.

### 테스트 결과

- Node.js 22.17.1에서 `npm test` 60개가 통과했다.
- `node node_modules/typescript/bin/tsc --noEmit --incremental false --pretty false`가 통과했다.
- 모의 서비스에서 학습 기록 조회 실패 응답 5종과 성공한 조회에서 완료 및 미완료가 구분되는 경우를 검증했다.
- 79.99%에서 완료 로그가 생성되지 않고 80%에서 생성되는 기존 테스트에 최종 저장 후 확인용 Firestore 읽기 0회 검사를 추가했다.

### 남아 있는 확인과 다음 작업

- 테스트 Firebase와 브라우저에서 강사 리포트의 조회 실패 메시지와 재시도 흐름을 확인한다.
- 배포 작업 전에 일반 프로덕션 빌드와 테스트 Firebase에서 주요 동작을 검증한다.

## 2026-12-05 — Advanced F1 EGD Lesion Dx 시범 표시

### 완료한 작업

- Advanced F1의 기존 증례 화면에 경계점 그리기, 확대 영역 드래그 지정, 미리보기, 저장을 추가했다. 교육자 또는 관리자의 첫 저장으로 시범 증례 한 개가 지정된다.
- 기존 진행 버튼에서 완료 기록 전송에 성공한 뒤 답변과 저장된 경계를 함께 표시한다. 학습자는 해당 부위 확대와 전체 보기를 전환할 수 있다.
- 원본 사진, 문답 DOCX, 완료 기록 전송 시점과 수료 기준을 유지했다. F2 화면은 기존 뷰어를 사용한다.

### 변경 파일

- `app/(public)/courses/[category]/page.tsx`, `app/(public)/courses/[category]/components/EgdF1PilotViewer.tsx`
- `app/api/egd-dx-f1-pilot/route.ts`, `app/api/egd-dx-image-url/route.ts`, `app/api/user/profile/route.ts`, `lib/egd-f1-pilot.ts`
- `tests/egd-f1-pilot.test.mjs`, `README.md`, `PROJECT_STATUS.md`, `DECISIONS.md`

### 테스트 결과

- `npm test` 65개 통과. 경계와 확대 좌표, 편집 권한, 단일 증례 제한, 이미지 버전과 저장 충돌, 사진 링크 대체 경로를 다룬다.
- TypeScript 검사 통과. 기존 F1의 진행 및 답변 코드, F2 분기, DOCX API, 완료 기록 API에 대한 변경이 없는 것도 비교했다.
- Chrome에서 모의 증례를 사용해 경계점 찍기, 확대 영역 드래그, 미리보기와 저장, 진행 전후 표시, 확대 및 전체 보기 전환을 확인했다.

### 남은 확인과 다음 작업

- 교육자가 테스트 Firebase에 연결된 환경에서 실제 시범 증례를 선택하고 병변 경계와 확대 위치를 검토한 뒤 저장한다.
- 실제 계정의 권한, 사진 링크, Firestore 저장과 재열기를 확인한다. 운영 Firebase 데이터 작성과 배포는 아직 진행하지 않았다.

## 2026-12-05 — Advanced F1 시범 표시 편집 개선

### 완료한 작업

- 확대 영역과 도형을 독립적으로 저장하거나 삭제할 수 있다. 기존 증례에서 모든 표시를 삭제해도 첫 시범 증례 지정은 유지된다. 구형 경계·확대 기록은 편집할 때 불러올 수 있다.
- 경계에 더해 자유곡선, 직선, 투명한 내부의 화살표, 타원, 사각형, 굵은 사각형을 추가했다. 사각형은 여러 개를 추가하고 선택해서 위치, 가로·세로 길이, 회전, 선 굵기를 조절할 수 있다.
- 확대 영역 지정과 그리기 도구는 동시에 활성화되지 않는다. 확대 미리보기에서는 직선과 화살표를 그릴 수 있다.
- 기존 진행 이후 표시 흐름, DOCX, 원본 사진 및 수료 기준은 유지했다.

### 변경 파일

- `app/(public)/courses/[category]/components/EgdF1PilotViewer.tsx`, `EgdF1PilotDrawing.tsx`
- `app/api/egd-dx-f1-pilot/route.ts`, `lib/egd-f1-pilot.ts`, `tests/egd-f1-pilot.test.mjs`
- `README.md`, `PROJECT_STATUS.md`, `DECISIONS.md`

### 테스트 결과

- `npm test` 68개와 TypeScript 타입 검사 통과.
- Chrome 모의 증례에서 경계만 저장·삭제, 확대만 저장·삭제, 확대 상태에서 선과 화살표 그리기, 도형 여러 개 추가 및 개별 삭제, 사각형 크기·회전·굵기 조절, 진행 전후 표시를 검증했다.
- 기존 경계 기록을 읽은 뒤 경계만 삭제하거나 저장한 확대 범위만 삭제하는 API 회귀 검사를 통과했다.

### 남아 있는 확인과 다음 작업

- 사용자가 자신의 증례에서 기존 표시를 불러와 저장과 삭제를 확인한다. 테스트에는 모의 자료를 사용했다. 운영 Firebase 데이터 변경 및 배포는 아직 진행하지 않았다.

## 2026-12-05 — Advanced F1 사진 확대경과 다중 선택

### 완료한 작업

- F1의 확대 영역 지정·저장과 사진 클릭 시 열리던 확대 화면을 지름 300px, 3배 확대경으로 대체했다. 사진을 클릭하면 확대경이 포인터를 따라 움직이고, 다시 클릭하거나 `Esc`를 누르면 닫힌다.
- 표시를 개별 체크하거나 전체 선택해 한 번에 삭제할 수 있다. 기존 개별 도형 편집과 저장도 사용한다.
- 화살표를 삼각형 머리와 내부가 투명한 사각형 꼬리로 이어지는 윤곽으로 변경했다.
- 기존에 저장된 확대 영역 좌표는 복구 자료로만 남기고 새 화면과 응답에서는 사용하지 않는다. 기존 도형과 DOCX, 수료 처리, F2 확대 창은 유지했다.

### 변경 파일

- `app/(public)/courses/[category]/page.tsx`, `app/(public)/courses/[category]/components/EgdF1PilotViewer.tsx`, `EgdF1PilotDrawing.tsx`
- `app/api/egd-dx-f1-pilot/route.ts`, `lib/egd-f1-pilot.ts`, `tests/egd-f1-pilot.test.mjs`
- `README.md`, `PROJECT_STATUS.md`, `DECISIONS.md`

### 테스트 결과

- `npm test` 69개와 TypeScript 타입 검사가 통과했다.
- Chrome 모의 증례에서 지름 300px과 표시 배율 3배, 포인터 추적과 클릭 및 `Esc` 닫기, 개별 및 전체 선택 삭제 후 저장, 투명한 화살표 꼬리, 진행 전·후의 도형 표시를 확인했다.

### 남아 있는 확인과 다음 작업

- 실제 증례 화면에서 확대경과 기존 기록의 저장을 확인한다. 운영 Firebase에는 배포하지 않았다.

## 2026-12-05 — Advanced F1 전체 증례 표시 편집과 확대경 조정

### 완료한 작업

- Advanced F1 EGD Lesion Dx 전체 증례에 경계·도형 편집을 적용했다. 각 증례의 도형과 편집 버전을 따로 저장한다.
- 증례별 기록이 아직 없는 기존 시범 증례에는 저장해 둔 시범 표시를 불러온다. 그 증례를 수정하거나 표시를 모두 지워 저장하면 증례별 기록을 읽는다.
- 확대경은 지름 600px, 화면에 표시된 사진 기준 2배로 조정했다. 사진 칸이 600px보다 좁아도 큰 확대경을 표시할 수 있도록 사진 칸 밖에서 렌더링한다.

### 변경 파일

- `app/(public)/courses/[category]/components/EgdF1PilotViewer.tsx`, `app/api/egd-dx-f1-pilot/route.ts`, `lib/egd-f1-pilot.ts`
- `tests/egd-f1-pilot.test.mjs`, `README.md`, `PROJECT_STATUS.md`, `DECISIONS.md`

### 테스트 결과

- `npm test` 70개, TypeScript 검사 통과.
- 서로 다른 두 증례의 독립 저장과 편집 버전, 기존 시범 기록 조회, 기존 표시 삭제 후 시범 기록이 다시 나타나지 않는 경우를 모의 Firestore로 검증했다.
- Chrome 모의 증례에서 사진 칸이 확대경보다 좁은 상태로 지름 600px, 표시 배율 2배, 포인터 추적, 표시 편집과 진행 후 표시를 확인했다.

### 남아 있는 확인과 다음 작업

- 테스트 Firebase에서 기존 시범 증례와 다른 증례를 열어 저장 및 재조회한다. 운영 배포는 별도 단계에서 진행한다.

## 2026-12-05 — 로컬 용량 정리와 오류 수정

### 완료한 작업

- 실행에 쓰이지 않는 Google 웹폰트 로딩과 Noto Sans KR 패키지 참조를 제거했다. 화면은 기존 전역 CSS의 Arial, Helvetica 및 시스템 대체 글꼴을 사용한다.
- Windows 설정 스크립트는 npm 설치가 실패하면 오류로 종료한다. 두 설치 스크립트는 전체 개발 도구의 지원 조건에 맞는 Node.js 버전을 확인하고 필요한 환경 변수 예시 파일이 없을 때 오류로 종료한다.
- 관리자 강의 목록은 빈 목록과 등록된 목록 사이를 전환할 때 같은 순서로 React 훅을 호출한다. 강의 선택은 화면 순서가 바뀌어도 같은 강의를 가리킨다.
- 이전 Firebase 배포 산출물 약 926MB를 OneDrive 밖의 `%LOCALAPPDATA%\AIO-GI\Maintenance-2026-12-05-1796464448720\firebase-build`에 옮겼다. 재생성 가능한 프로덕션 Webpack 캐시, TypeScript 캐시, 예전 실행 로그와 미사용 폰트 패키지 약 299MB를 삭제했다. 프로젝트 파일의 논리 크기는 약 2.17GB에서 0.93GB로 줄었다. 개발 서버의 캐시 크기는 실행 중에 변동된다.

### 변경 파일

- `app/layout.tsx`, `package.json`, `package-lock.json`, `setup.ps1`, `setup.sh`
- `components/admin/AdminLectureListTable.tsx`, `app/(public)/courses/[category]/components/EgdF1PilotViewer.tsx`의 미사용 타입 import
- `README.md`, `PROJECT_STATUS.md`, `DECISIONS.md`

### 테스트 결과

- `npm test` 70개, TypeScript 검사, `git diff --check`, 잠금 파일을 이용한 오프라인 `npm ci --dry-run` 통과.
- Windows PowerShell과 Git Bash에서 구버전 Node.js, npm 실패, 환경 변수 예시 파일 누락, 정상 실행, 기존 환경 설정 파일 보존을 모의로 확인했다.
- Chrome에서 모의 강의로 기존 훅 오류와 삭제 대상 변경을 재현했다. 수정 후 빈 목록에서 강의 로드, 정렬 후 선택 유지, 일괄 삭제와 빈 목록 복귀를 확인했다.
- 격리된 복사본에서 기본 `npm run build`로 정적 생성 단계 69개를 통과했다. 같은 복사본의 프로덕션 서버에서 홈과 로그인 HTTP 200을 확인했다. 로컬 개발 서버도 포트 3000에서 다시 실행해 로그인 HTTP 200을 확인했다.
- 루트 환경 설정 파일과 Firebase 설정, 추적 중인 EMT-L CSV의 해시가 작업 전과 일치한다.

### 남아 있는 확인과 다음 작업

- 전체 ESLint 검사에는 기존 코드의 오류 333건과 경고 30건이 남아 있다. 관리자 강의 목록의 훅 순서 오류는 해결했다.
- 운영 Firebase에 배포하기 전에 테스트 계정으로 강의 목록과 Advanced F1 증례 저장을 확인한다. 로컬 환경 설정 원본이 있으므로 배포 준비 산출물은 다음 배포에서 다시 생성할 수 있다.

## 2026-12-05 — Advanced F1 전체 증례 검증과 Firebase Hosting 배포

### 완료한 작업

- Firebase Storage의 Advanced F1 목록 10개를 기준으로 세대가 고정된 실제 사진 10개와 DOCX 20개를 읽었다.
- Chrome에서 모든 증례의 지름 600px, 표시 배율 2배, 포인터 추적과 닫기를 확인했다. 증례마다 경계와 직선을 저장하고 다시 열었으며 개별 삭제와 전체 삭제를 저장해 재확인했다. 저장·삭제 30건은 모의 Firestore를 사용했다.
- 답변과 저장 표시가 기존 진행 로그 전송이 성공한 뒤 표시되는 것을 확인했다. 전송 실패를 모의한 첫 증례에서 답변이 열리지 않았으며, 재시도 후 열렸다. 기존 DOCX 처리와 수료 판정 소스의 해시는 배포 준비 전과 일치한다.
- Next.js 15.5.29와 Sharp 0.35.6을 적용했다. Firebase 어댑터의 Sharp 선택적 의존성을 해당 버전과 맞췄다. EMT 이미지 합성은 원래 크기에서 합성한 뒤 최종 크기로 줄여 합성 오류를 해결했다.
- 2026-12-05 19:23 KST에 `amcgi-bulletin` Hosting에 배포했다. 릴리스 `aa5a9ab4bab4de85`와 서버 함수 개정 `ssramcgibulletin-00078-tur`이 활성 상태다. 직전 Hosting 릴리스는 `4f12f4ed2ed3d4b5`, 함수 개정은 `ssramcgibulletin-00077-pam`이다.

### 변경 파일

- `package.json`, `package-lock.json`, `lib/emt-analysis.ts`, `README.md`, `PROJECT_STATUS.md`, `DECISIONS.md`

### 테스트 결과

- 회귀 테스트 70개, TypeScript 검사 및 Firebase CLI 사전 배포 검증이 통과했다. 프로덕션 빌드에서 정적 생성 단계 69개를 완료했다.
- 합성 PNG로 EMT 이미지 격자 출력 1240×1754를 확인했다. Firebase 패키지의 로그인 200, 미인증 표시 API 401 및 공개 파일 136개를 검사했다.
- 운영 로그인과 Advanced F1 경로에서 HTTP 200, 미인증 표시 API에서 HTTP 401을 확인했다. 운영 강의 페이지가 새 확대경과 표시 API가 들어 있는 클라이언트 파일을 제공하는 것도 확인했다.

### 남아 있는 확인과 다음 작업

- 실제 운영 계정으로 로그인해 학습하는 검증은 별도다. 표시 쓰기와 삭제는 시험용 저장소에서 수행했다.
- 현재 실행 중인 로컬 개발 서버는 기존 설치본을 사용한다. 원본 프로젝트의 잠금 파일에는 배포와 같은 버전을 기록했다.
- Firebase CLI의 웹 프레임워크 연동은 지원 범위 경고를 출력한다. 이번 릴리스의 패키징, 서버 함수와 운영 응답은 위와 같이 확인했다.

## 2026-12-05 — CPX 연하곤란 로컬 파일럿과 증례 감수 준비

### 완료한 작업

- 연하곤란 한 증례만 서버에서 기존 증례 자료를 읽고, 개방형·복합·맥락 질문을 처리하도록 변경했다. 기존 두 마무리 질문 뒤 연습용 문진 피드백을 표시한다.
- 한국어 질문 전사와 환자 음성을 새 모델에 연결했다. 음성 전사 결과가 확정 환자 문장과 다르면 한 번 재시도하고, 답변 텍스트를 계속 보여 준다.
- C:\Users\jhlee\OneDrive - UOU\REA_products\CPX증례에 전문가 감수용 Word 문서 10개를 증례별로 저장했다. 질문 순서와 답변, 면담 종료, 누락 기준과 감수 쟁점을 정리했고, 전체 40페이지와 저장 파일의 SHA-256을 확인했다.
- 활성 증례 JSON 10개 및 기존 학습 시작 기록, 수료 판정의 소스 해시가 작업 전과 일치한다.

### 변경 파일

- CPX 화면과 채팅·전사·음성 API, `lib/cpx-dysphagia*.ts`, `data/cpx-review/dysphagia-checklist.json`
- CPX 회귀 테스트, 패키지와 잠금 파일, `.env.example`, `README.md`, `PROJECT_STATUS.md`, `DECISIONS.md`

### 로컬 비교 결과

- 같은 합성 한국어 질문 네 개에서 전사 문자 단위 편집 거리 1/81 → 1/81, 중앙값 0.69초 → 0.70초. 남은 차이는 사래와 사레의 표기였다.
- 동일 환자 문장 세 번에서 음성 생성 중앙값 1.75초 → 3.00초. 기존 MP3와 신규 WAV 모두 생성됐다. 초기 비교에서 확인한 문장 불일치는 재시도 검증과 화면 답변 표시로 다뤘다.
- 기존 흐름의 포괄 질문 고정 응답과 새 흐름의 3개월 전 시작 및 악화 답변을 비교했다. 체중과 숫자가 있는 음성, 증례 외 정답 요청, 예정된 마무리 질문 두 개와 근거 있는 누락 피드백을 확인했다.
- 회귀 테스트 74개, TypeScript 검사, 프로덕션 빌드 69개 정적 생성 단계와 격리한 Chrome의 마이크·전사 수정·피드백·기존 증례 전환 검증을 통과했다.

### 남아 있는 확인과 다음 작업

- 비교는 합성 음성과 시험용 사용자로 실행했다. 실제 사용자 마이크 환경과 교육자 감수 결과는 추후 운영 반영 판단에 사용한다.
- 감수 자료의 DxReview는 목표 진단에 확인이 필요한 증례에 표시했다. 10번 나이는 활성 JSON 72세와 참고 파일명 M73의 차이를 적었다.
- 이번 수정은 로컬 파일럿이며 운영 배포에는 이전 릴리스가 적용되어 있다.

## 2026-12-05 — CPX 전체 증례 문답 자문안 개정

- 전문가 자문용 Word 문서 10개를 증례별 면담 한 세트로 개정했다. 240개 문답에서 시작 시점과 경과, 검사 경험과 결과 등 독립된 문진 항목을 따로 묻는다.
- 첫 개방형 질문에는 환자가 주호소를 짧게 답한다. 포괄 질문, 복합 질문, 모호한 표현과 갑작스러운 화제 전환은 환자가 범위를 확인한 뒤 문진을 이어 가는 예시로 정리했다. 마무리와 누락 피드백도 한 항목씩 진행한다.
- C:\Users\jhlee\OneDrive - UOU\REA_products\CPX증례의 개정안 10개, 전체 60페이지와 저장 파일 해시를 확인했다. 07번 토혈은 기존 문서가 열려 있어 같은 폴더에 CPX_전문가_감수안_개정.docx로 저장했다.
- 이번 개정은 전문가 자문 자료에 적용했다. 다음 작업은 증례별 감수 의견으로 환자 답변 범위와 누락 기준을 확정한 뒤 파일럿에 반영하는 것이다.

## 2026-12-05 — CPX 감수안 권장답변과 필수 문진 정리

- 활성 JSON과 Firebase의 원본 증례 Word를 대조해 마무리 환자 질문을 확인했다. 참고 Excel의 의사 권장답변 20개를 각 감수안에 원문 그대로 옮겼다. 황달 02번은 병력이 일치하는 참고표 11.xlsx의 D24·D25를 사용했다.
- 10개 감수안에서 전문가 확인 사항, 추가 의견, 감수자 및 날짜 이하를 삭제했다. 필수 문진을 예시 문답 번호와 연결하고, 표현이 달라도 같은 대상과 시점을 확인했다면 누락에서 제외하도록 정리했다.
- 원문의 권장답변, 기존 면담 예시 240개, Word 50페이지와 저장한 10개 파일의 해시를 확인했다. 07번 최신 문서는 CPX_전문가_감수안_개정.docx다.
- 이번 변경 범위는 자문 문서와 프로젝트 기록이다. 프로그램 적용은 전문가 검토 이후의 작업이다.

## 2026-12-05 — 연하곤란 파일럿의 한 항목 문답과 누락 피드백

### 완료한 작업과 변경 파일

- cpx_01만 독립 병력 항목을 한꺼번에 물으면 환자가 어느 것부터 말씀드리면 될지 되묻는다. 같은 항목 안의 대안이나 예시 질문에는 답한다. 넓은 질문과 문맥이 모호한 질문도 좁혀 달라고 요청한다.
- 필수 문진을 8개 묶음 안의 16개 확인 항목으로 평가한다. 표현과 순서가 달라도 같은 대상과 시점을 물어 확인한 발언은 인정한다. 되묻기만 한 턴은 근거에서 제외하며, 확인한 범위는 다시 제안하지 않는다.
- lib/cpx-dysphagia-server.ts, lib/cpx-dysphagia.ts, data/cpx-review/dysphagia-checklist.json, app/(public)/cpx/page.tsx 및 tests/cpx-dysphagia-pilot.test.mjs를 갱신했다.
- 활성 증례 JSON 10개, 채팅 라우팅, 음성 API, 기존 시작·수료 로직과 의존성의 보호 해시 19개가 작업 전과 일치한다.

### 로컬 검증

- 자동 테스트 77개 및 TypeScript 검사 통과. 격리본에서 Next.js 15.5.29 빌드와 정적 페이지 69개 생성을 확인했다.
- 로컬 HTTP 경로에서 프로젝트가 설정한 OpenAI 연결과 가상 면담을 사용했다. 시작 시점·경과 및 고형식·액체의 복합 질문은 각각 되묻고, 시작 시점만 표현을 바꿔 확인했을 때 악화 경과만 제안했다. 8개 필수 문진 묶음을 모두 확인한 면담에서 누락 0건을 확인했다.
- 격리 Chrome과 가상 계정에서 되묻기 전달, 일부 확인과 누락 0건 표시, 타 증례 전환 및 기존 학습 시작 기록을 확인했다. 운영 Firebase에는 배포하거나 시험 기록을 남기지 않았다.
- 실제 피교육자의 다양한 음성 전사와 질문 변형을 추가로 확인하는 것이 다음 시험 항목이다.

## 2026-12-05 — CPX 전체 10개 증례의 한 항목 문답과 누락 피드백

### 완료한 작업과 변경 파일

- 연하곤란에서 시험한 되묻기와 의미 기반 누락 판정을 모든 구조화 증례에 적용했다. data/cpx-review/checklists.json에 최신 Word 감수안 10개의 62개 문진 묶음과 130개 필수 확인 항목을 반영했다.
- lib/cpx-interview-server.ts와 lib/cpx-interview.ts에 공통 로직을 구성하고 CPX 화면과 채팅 API를 연결했다. 이전 연하곤란 전용 서버·체크리스트·테스트를 공통 구조로 옮겼다. 기존 증례 선택·인사·마무리 질문·음성 설정·시작 기록을 보존했다.
- tests/cpx-interview.test.mjs와 tests/cpx-chat-route.test.mjs에서 10개 증례 기준과 기존 호출 경로를 검증한다. README의 모델 및 체크리스트 안내를 갱신했다.

### 로컬 검증과 다음 작업

- 가상 면담을 실제 OpenAI 연결로 검증했다. 10개 모두 복합 질문에 되물었고, 같은 뜻의 질문을 확인으로 인정했다. 일부 문진에서는 해당 증례의 빠진 질문만 표시했고, 전체 필수 문진을 확인하면 모두 누락 0건이었다. 02번 발열과 오한의 대체 인정, 06번 배변 도움의 대체 인정, 08번 휴지에 묻은 피와 변에 섞인 피의 구분도 확인했다.
- 격리 Chrome의 가상 계정에서 10개 화면, 증례별 피드백, 기존 학습 시작 기록을 확인했다. 자동 테스트 77개와 TypeScript 검사, Next.js 15.5.29 빌드 및 정적 페이지 69개 생성이 통과했다.
- 활성 증례 원문 10개 및 채팅 외 음성 API, 기존 수료·로그 판정, 의존성 등 보호 파일 23개의 해시가 작업 전과 일치했다. 이번 변경은 로컬 시험이며 운영 배포는 수행하지 않았다. 실제 학습자의 마이크와 다양한 발화에 대한 점검은 이후 확인 항목이다.

## 2026-12-05 — CPX 전체 증례의 마무리와 최신 답변 표시

- 문진 답변 뒤의 단독 “알겠습니다”와 명시적인 종료 발언을 마무리 신호로 처리한다. 기존 환자 질문을 차례로 한 번씩 묻고 면담이 끝나면 증례별 감수안에 따른 누락 피드백을 자동으로 표시한다. 이어서 병력을 묻는 질문은 문진으로 처리한다.
- 음성 모드에서도 마무리 질문과 종료 인사를 읽을 수 있다. 마지막 환자 질문 뒤에는 음성 응답이나 화면 버튼으로 피드백을 열 수 있다. 이미 확인한 필수 문진은 보완 목록에서 제외된다.
- 대화 창 안에서 최신 환자 답변의 시작과 피드백 화면의 제목이 보이도록 자동으로 스크롤한다. 사용하지 않는 전송 함수와 예전 스크롤 복원 코드를 제거했다.
- 변경 파일은 `app/(public)/cpx/page.tsx`, `lib/cpx-interview-server.ts`, `lib/cpx-interview.ts`, `tests/cpx-interview.test.mjs`와 프로젝트 기록이다.
- 자동 테스트 79개와 변경 파일 ESLint 검사를 통과했다. 격리된 로컬 HTTP에서 실제 OpenAI 연결로 연하곤란과 토혈의 복합 질문, 두 마무리 질문, 종료와 누락 피드백을 확인했다. 시작 시점을 다른 말로 물으면 각각 악화 경과와 반복 토혈만 해당 항목의 누락으로 표시했다.
- 최종 Next.js 빌드에서 정적 생성 단계 69개를 통과했다. Chrome에서는 시험 응답 20개로 넘치는 대화에서 이전 답변을 보던 중에도 최신 답변이 나타나는 것을 확인했다. 바깥 화면의 스크롤 위치는 같았다. 토혈의 종료 버튼과 연하곤란 음성 모드의 종료 발언으로 피드백을 열었다. 시험 복사본의 재생성 가능한 Webpack 캐시 342 MiB를 정리했다.
- 원본 프로젝트에서 자동 테스트 79개, TypeScript 검사와 `git diff --check`를 다시 통과했다. 변경한 코드와 테스트 파일의 ESLint 오류 및 경고는 0건이다. 저장소의 소스 디렉터리 검사에서는 해당 변경 파일 밖에 오류 325건과 경고 28건이 남아 있다.
- 증례 원문 10개, 기존 수료·로그 판정 및 음성 API 등 수정 대상에서 제외한 검증 파일 21개의 해시가 일치한다. 변경본의 실제 마이크와 환자 음성 재검증 후 운영 배포를 판단한다.

## 2026-12-05 — CPX의 자연스러운 종료 발언과 증례별 문진 검토

- `lib/cpx-closing-flow.ts`와 `lib/cpx-interview-server.ts`에서 명확한 종료 발언과 환자에게 질문 기회를 주는 물음형 표현을 인식한다. 환자의 문진 답 뒤에 단독으로 한 맞장구나 감사도 인식한다. 실제 병력 질문이 이어지면 문진을 계속한다.
- 첫 환자 마무리 질문은 “혹시 이게 심각한 병인가요?” 한 문장으로 묻는다. 기존 두 번째 검사 질문과 이미 표시된 이전 첫 질문은 이어서 처리한다.
- 10개 증례의 필수 문진을 임상 지침과 원문에 대조해 `data/cpx-review/checklists.json`에 독립 질문 34개를 추가했다. 총 62묶음, 164개다. 출혈·의식 변화·탈수 등 증례별로 먼저 물을 내용을 앞에 배치하고, 독립 항목은 빠진 내용만 제안하도록 기준을 나눴다.
- `구성및대화원칙.md`에 출처, 10개 권장 순서, 추가 문답과 원문 근거를 기록했다. `AGENTS.md`와 `README.md`에서 향후 CPX 작업의 필수 참조 문서로 연결했다. 06 변비의 이번 방귀 배출 여부는 원문에 답이 없어 감수 대상으로 남겼다.
- `tests/cpx-closing-flow.test.mjs`와 `tests/cpx-interview.test.mjs`에서 종료 변형, 정상 문진과 구별, 기존 대화 호환, 독립 항목 평가를 검증한다. 새 코드 적용 뒤 실제 마이크 점검과 Firebase 배포는 별도다.
- 자동 테스트 81개와 변경 코드 ESLint 검사를 통과했다. 문서에 추가한 34개 문답을 체크리스트와 증례 원문에 대조했다. 실제 OpenAI 연결에서 10개 증례의 새 문진 12개와 혈변·토혈의 독립적인 누락 피드백을 확인했다.
- 프로덕션 빌드에서 TypeScript와 정적 생성 단계 69개를 통과했다. 활성 증례 원문 10개와 음성·시작 기록 등 변경하지 않은 검증 파일 15개를 원본 해시와 대조했다.

## 2026-12-06 — CPX 전문가 감수안을 새 증례 작성 템플릿으로 개정

- `C:\Users\jhlee\OneDrive - UOU\REA_products\CPX증례`의 10개 기존 폴더에 `CPX_전문가_감수안.docx`를 각 한 개씩 갱신했다.
- 각 파일의 완성 예시에 최신 권장 순서, 단일 항목 문답, 마무리, 필수 문진과 누락 판정을 실었다. 전체 문답 예시 252개와 필수 문진 164개를 연결했다. 교육용 참고표의 의사 권장답변 20개는 원문을 유지했다.
- 뒤의 새 증례 작성 양식 세 부분에서 환자 설정과 정보 공개 범위, 순서에 따른 질문·답변 및 인정 범위, 복합 질문에서의 되묻기·마무리·누락 예시를 입력할 수 있다.
- Word에서 전체 79페이지를 렌더링해 문답표, 이어지는 머리글과 작성란의 페이지 구성을 검사했다. 저장본 10개의 해시와 폴더별 Word 파일 한 개를 확인했다. 갱신 전 10개 파일은 OneDrive 증례 폴더 밖에 보관했다.
- 변경 범위는 감수안 10개와 프로젝트 기록이다. 전문가가 채운 작성 양식이 들어오면 `구성및대화원칙.md`에 따라 새 증례 자료와 문진 기준을 반영한다.
