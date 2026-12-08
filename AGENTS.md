# AIO-GI 개발 규칙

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
