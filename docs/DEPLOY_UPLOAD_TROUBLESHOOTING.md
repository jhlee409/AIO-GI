# Firebase 배포 ZIP 업로드 요청 실패

## 실패 단계와 확정 범위

`functions: Upload Error: Failed to make request to https://storage.googleapis.com/gcf-v2-uploads-...`는 함수 소스 ZIP을 Google Cloud Storage의 임시 서명 URL로 PUT하는 단계에서 발생한다. 앞선 `ensuring required API secretmanager.googleapis.com is enabled` 줄 자체가 실패 원인을 뜻하지 않는다.

현재 설치된 Firebase CLI의 `lib/gcp/storage.js`는 서명 URL을 받아 ZIP 스트림을 보내며, `lib/apiv2.js`는 fetch 예외를 `Failed to make request to ...`로 감싼다. AbortError는 별도의 `Timeout reached ...` 문구를 사용한다. 따라서 이 메시지만으로 앱 코드 오류·Secret Manager 권한 오류·업로드 용량 초과·명시적 제한 시간 초과를 확정할 수 없다. 원래 예외 코드를 확인한다. 이전의 함수 탐색 10초 제한과 이번 업로드 실패는 서로 다른 단계다.

## AIO-GI에서 사용할 재시도 명령

프로젝트 폴더에서 실행한다. 이 문서 작성 작업에서는 아래 배포를 실행하지 않았다.

```powershell
Set-Location -LiteralPath 'C:\Users\admin\Documents\large_project\AIO-GI'
npm run deploy -- --project amcgi-bulletin --debug
```

현재 deploy 스크립트는 `FUNCTIONS_DISCOVERY_TIMEOUT=120`, `FIREBASE_FUNCTIONS_DISCOVERY_OUTPUT_PATH=true`와 `firebase deploy --only hosting`을 사용한다. 화면/Next.js API 배포에는 생성되는 SSR 함수 업로드도 포함된다. 이 설정이 업로드 네트워크 오류 자체를 고친다는 뜻은 아니며, 프로젝트의 배포 범위와 기존 탐색 설정을 유지하고 상세 원인을 얻기 위한 명령이다. 실패한 서명 URL을 수동 재사용하지 않고 새 배포 실행이 발급하는 URL을 사용한다.

반복 실패하면 해당 실행 폴더의 `firebase-debug.log`에서 `[apiv2] error from fetch` 다음 원래 예외와 `code`를 확인한다. 전체 로그에는 인증 정보·서명 URL·환경 정보가 포함될 수 있으므로 외부 전달은 필요한 오류 코드와 서명 쿼리를 제거한 문장으로 제한한다.

- `ECONNRESET` 또는 `socket hang up`: 연결이 도중에 끊긴 증거다. 같은 설정으로 일시 재시도하고 네트워크/프록시 경로를 대조한다.
- `ENOTFOUND` 또는 `EAI_AGAIN`: DNS 조회 상태를 해당 PC에서 확인한다.
- `ETIMEDOUT` 또는 `AbortError`: 실제 요청 제한 시간 또는 연결 지연을 구분한다.
- HTTP 403/서명 오류: 서버 오류 본문의 코드·시각·사용한 CLI와 업로드 요청을 확인한다.
- 파일 크기 오류 또는 크기 관련 서버 응답: 실제 CLI가 출력한 ZIP 크기와 패키지 구성을 확인한다. 일반 프로젝트 폴더 크기로 추정하지 않는다.

## 2026-12-28 현재 PC의 읽기 전용 확인

- 사용자는 `firebase deploy`를 직접 실행했다고 답했다. 오류가 발생한 PC가 현재 PC인지는 확정되지 않았다.
- 현재 PC의 실제 네트워크에서 `storage.googleapis.com` DNS 성공과 인증 없는 HEAD HTTP 400, `cloudfunctions.googleapis.com` HEAD HTTP 404 응답을 받았다. 이는 HTTPS 연결 가능 여부만 확인하며, 인증된 ZIP 업로드 성공이나 실패 당시 상태의 증거가 아니다. 제한된 도구 샌드박스에서 나타난 ENOTFOUND는 실제 PC 원인으로 사용하지 않았다.
- 프로젝트 루트에 이번 실패의 `firebase-debug.log`가 없어 원래 예외 코드와 ZIP 크기는 확인하지 못했다.
- 선언/잠금 파일의 firebase-tools는 16.0.1, 현재 로컬 설치는 15.1.0, PATH의 전역 설치는 15.14.0이다. 환경 불일치는 확인했지만 이번 업로드 실패의 직접 원인으로 확정하지 않았다. 기존 node_modules·전역 CLI·잠금 파일은 변경하지 않았다. 설치 정리가 필요하면 AGENTS.md의 별도 임시 경로 설치·검증·교체 규칙을 따른다.
- 배포·규칙/권한/secret 변경·운영 학습 기록 변경은 하지 않았다. 애플리케이션 소스도 변경하지 않았다. 문서의 명령과 설치 CLI 업로드 오류 매핑·현재 연결만 점검했으며 전체 기능 검사/빌드는 재실행하지 않았다.

## 공식 근거

- [Cloud Run functions generateUploadUrl](https://docs.cloud.google.com/functions/docs/reference/rest/v2/projects.locations.functions/generateUploadUrl): 함수 소스 ZIP의 임시 서명 업로드 URL과 PUT 방식.
- [Firebase CLI](https://firebase.google.com/docs/cli): 배포 명령과 배포 대상.
- [Firebase 함수 초기화 시간 초과](https://firebase.google.com/docs/functions/tips#avoid_deployment_timeouts_during_initialization): 탐색 단계의 제한 시간으로 이번 업로드 오류와 구분한다.
