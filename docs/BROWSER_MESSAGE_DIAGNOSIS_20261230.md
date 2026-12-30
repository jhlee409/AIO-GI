# 브라우저 메시지 채널 오류 진단 · 2026-12-30

## 결론과 확인 범위

관리자 읽기 전용 점검에서 관찰한 메시지 채널 오류2건은 Chromium 확장 메시지 처리 계층의 오류 문구와 일치한다. 수신 측이 비동기 응답을 예고한 뒤 실제 응답 전에 연결이 닫히는 경우다. AIO-GI의 계산·열람 권한·학습 저장 코드가 원인이라는 근거는 발견하지 못했다. 기능 소스를 수정하거나 전역 오류 숨김 처리를 추가하지 않았다.

특정 확장 프로그램의 이름/ID와 응답이 끊긴 세부 사유까지 확인한 것은 아니다. 당시 증적은 오류 문구·시각·페이지 URL만 포함하며 스택·확장 ID가 없고 원래 임시 탭도 종료됐다. 페이지 URL이 표시된 사실만으로 AIO-GI 소스에서 발생한 오류라고 판정하지 않는다.

## 원인 근거

- [Chromium ExtensionMessagePort 원본](https://chromium.googlesource.com/chromium/src/+/f8e2179212be0413adc088ddf75b8490e2e5e65d/extensions/browser/api/messaging/extension_message_port.cc)의 kClosedWhileResponsePendingError와 기존 증적의 문구가 일치한다. CloseChannel은 asynchronous_reply_pending_ 상태에서 이 오류를 반환한다.
- [Chrome 공식 메시지 문서](https://developer.chrome.com/docs/extensions/develop/concepts/messaging)는 확장 메시지 수신자가 true를 반환해 응답 채널을 유지하고 나중에 응답하는 절차를 설명한다. [Chromium 통합 검사](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/extensions/api/messaging/messaging_apitest.cc)에도 비동기 응답을 예고한 수신 페이지가 닫힐 때 같은 오류를 확인하는 사례가 있다.
- app/components/lib/public의 소스256개와 기존 운영 빌드 JS119개를 조사했다. 확장 sendMessage 호출·runtime 메시지 연결/리스너 및 기존 오류 문구에 대한 탐지 결과는0개다. 정적 검색은 이 조사 범위의 근거이며 모든 외부 환경 결함을 배제하는 수단은 아니다.
- 빌드에 있는 chrome 참조3종은 Firebase의 확장 환경 감지, Auth 허용 도메인의 chrome-extension 프로토콜 비교, SheetJS 파일 저장의 chrome.downloads 기능 감지다. 이들은 EGD 열람 중 해당 확장 메시지를 보내는 구현이 아니다.

## 이번 검증

| 항목 | 결과 |
| --- | --- |
| Chrome 새 탭 | 읽기 전용 F2 화면 로드 → F1 화면 이동 → 새로고침, 오류/경고0건 |
| 내장 브라우저 새 탭 | 동일한 세 단계, 오류/경고0건 |
| 읽기 전용 보호·EGD 표시 규칙 자동 검사 | 15/15 통과, 실패0 |
| 기존 기능 코드·의존성·환경/확장 설정 변경 | 없음 |
| 실제 학습 기록 변경·백업·복구·초기화·삭제·추가 배포 | 실행하지 않음 |

이번 브라우저 세션은 로그아웃 상태였다. 위 재현 검사는 공개 과정 화면과 스크립트의 로드/이동/새로고침이며 로그인된 전체 갤러리·수료 저장의 재검사로 간주하지 않는다. 앞선 네 역할의 실제 계정 열람 결과는 [운영 검증 문서](EGD_PRODUCTION_VERIFICATION_20261230.md)에 별도 보존한다. F1 화면의 제목을 F2 번호로 기다린 검사 도구의 선택자 오류1건은 실제 제목3번을 확인해 보정했으며 AIO-GI 콘솔 오류로 집계하지 않았다.

자동 검사는 모의 자료와 VM/정책 검사로 실행했다. 명령은 npm run test -- tests/egd-readonly-audit.test.mjs tests/egd-display-rules.test.mjs 이며 의존성을 재설치하거나 서버를 배포하지 않았다.

## 제한과 후속 기준

브라우저 보안 정책이 chrome://extensions 자동 접근을 차단했다. 다른 경로나 도구로 우회하지 않았으며 확장을 끄거나 브라우저 설정을 변경하지 않았다. 따라서 특정 확장 프로그램을 지목하거나 문제가 영구적으로 해결됐다고 보고하지 않는다.

재발 시 확장 ID 또는 스택이 포함된 오류 내역이 있어야 소유 확장을 특정할 수 있다. AIO-GI 코드 스택·실패한 API·기능 이상이 함께 확인되면 그 범위만 수정한다. 이번 오류를 숨기기 위해 unhandledrejection 전체 무시, preventDefault 또는 포괄적인 try/catch를 추가하지 않는다.

근거: Git 제외 .local/browser-message-diagnosis-20261230/diagnosis.json, focused-tests.log. 최초 관찰 원문은 .local/egd-display-release-20261230/admin-live-readonly-20261230.json에 보존했다. 비밀번호·토큰·계정 이름/이메일·사진/DOCX 내용·서명URL을 진단 자료에 저장하지 않았다. 진단 단계에서는 문서를 로컬 갱신했으며, 이후 사용자 요청으로 관련 문서와 개발 기록을 GitHub에 공유한다. 운영 배포는 실행하지 않았다.
