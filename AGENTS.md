# AIO-GI 개발 규칙

<!-- MAINTENANCE_20261210 -->
## 유지보수 후 확인

- docs/MAINTENANCE_20261210.md의 현재 릴리스/남은 lint·audit·미배포 범위를 먼저 확인한다.
- 이미지 검사 최적화 시 정보 영역/허용 오차·양방향 비교·receipt/HMAC·실제 사진 보존을 유지하고 기능 검사와 타입/빌드를 수행한다.
- .firebase/.next 캐시와 build 정리는 활성 프로세스·절대 경계·링크·재생성 근거를 확인하고 SHA/크기를 기록한다. 정상 production build와 원자료·인증/설정·연구/복구 입력을 보존한다.

<!-- EMT_ROLL_P95_RELEASE_20261210:BEGIN -->
## EMT / EMT-L 판정 정본

- EMT 현행 프로필은 emt-roll-p95-60hz-v1, P95≥18.410575358114013°/초다. OneDrive의 EMT 분석/개발자용자료/src/local_roll_evaluation.py와 python-server/local_roll_evaluation.py를 대조한다. EMT-L은 emtl-turn50-60hz-v1·50°1px빈도≤3.58을 유지한다.
- 독립판과 서버의 실행 래퍼/병렬화 차이를 판정식 변경과 구분한다. 공통 추적기와 시간축·유효쌍·점수를 같은 입력으로 검증한다. src/analysis.py 또는 구형SVM 통합 도구를 현행 경로로 오인하지 않는다.
- 공용 서버의 두API를 함께 검사·배포하고, 웹의 P95/프로필 전달·작업 저장·보고서·화면을 함께 확인한다. 최신 운영 식별자·검증·복구는 docs/EMT_ROLL_P95_RELEASE_20261210.md를 따른다.
<!-- EMT_ROLL_P95_RELEASE_20261210:END -->

## 작업 시작

- [PROJECT_STATUS.md](PROJECT_STATUS.md)와 [DECISIONS.md](DECISIONS.md)를 읽고 현재 개발 상태와 결정 사항을 확인한다.
- 기존에 구현한 기능과 관련 테스트를 확인하고 중복 개발하지 않는다.
- CPX 증례나 동반 증상, 환자 답변, 면담 마무리 또는 누락 피드백을 추가·수정할 때 작업 전에 [구성및대화원칙.md](구성및대화원칙.md)를 반드시 읽는다. 해당 원칙에 따라 원문 근거와 필수 문진을 대조하고 테스트한다.

- F2 PBL 증례의 질문, 자료 공개, 정답, 회고 또는 과제를 수정할 때 [PBL구성및진행원칙.md](PBL구성및진행원칙.md)를 먼저 확인한다.

## 정리와 점검

- 파일 삭제 전 실행 코드·스크립트·테스트의 참조와 재생성 가능 여부를 확인한다. output의 학습 CSV, secret·expert_videos와 환경·Firebase 설정은 단순 캐시로 취급하지 않는다.
- .next와 .firebase 정리 전 관련 로컬 서버를 확인한다. 프로덕션 빌드를 검증한 뒤에는 실행 결과를 유지하고 불필요한 컴파일 캐시만 정리한다.
- npm test·npm run typecheck·npm run lint·npm run build 결과와 실제 서비스 검증 범위를 구분해 기록한다. 빌드 성공을 린트 오류 해소나 운영 배포로 기록하지 않는다.

## 작업 종료

- [PROJECT_STATUS.md](PROJECT_STATUS.md)에 완료한 작업, 변경 파일, 테스트 결과, 남은 문제와 다음 작업을 갱신한다.
- 중요한 설계 변경은 [DECISIONS.md](DECISIONS.md)에 이유와 함께 기록한다.
- 작업을 끝내기 전에 기록 파일과 소스코드의 현재 상태가 일치하는지 확인한다.

<!-- EMT_IMAGE_RULES_20261210 -->
## EMT 이미지 검사 유지보수

- 이미지 규칙은 lib/emt-image-policy.ts·emt-image-check.ts와 docs/EMT_IMAGE_RULES_20261210.md를 따른다. 첨부 구조의 가변 표시와 캡처 잡음을 정상 정보 차이로 취급하지 않는다. OCR과 원본 사진의 서버 보관을 추가하지 않는다.
- 서버가 발급한 증명 없이 이미지 개수나 클라이언트 해시만으로 분석을 허용하지 않는다. 위반 시에는 FAIL과 이미지 업로드 규칙 위반만 노출하고 영상 업로드·분석·수료 진행을 차단한다.
- 운영 EMT_IMAGE_VALIDATION_SECRET은 기존 값을 보존한다. 새 환경에서만 무작위 키를 생성하고 비밀값을 출력·Git·보고서·검증 사본으로 복사하지 않는다. 배포에서 이 환경값이 누락되지 않았는지 확인한다.
- 같은 회차 재시도는 분석을 중복 시작하지 않아야 한다. 실제 운영 사진·계정·메일·수료 쓰기 검증과 합성/모의 검사를 구분해 기록한다.
