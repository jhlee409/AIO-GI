# AIO-GI 의존성 보안 경고 해소 및 호환 검증 — 2026-12-28

전체 의존성 audit은 중간15·낮음1(총16)에서 **모든 등급0건**으로 바뀌었다. 실행 의존성만 검사해도0건이다. 보안 검사를 필터링하거나 무시하지 않았고 `npm audit fix --force`는 사용하지 않았다. 기존 미커밋 집계 최적화와 문서 변경을 보존했다. 운영 배포·실제 학습 기록/수료/명단/Authentication 변경·학습성과 백업/복구/초기화/삭제와 외부 메일 발송은 하지 않았다.

## 변경한 라이브러리

| 대상 | 이전 → 현재 | 호환 범위 |
| --- | --- | --- |
| 앱 uuid | 13.0.0 → 13.0.1 | 기존 ESM·버퍼·ID 형식 |
| SDK 하위 uuid | 8.3.2 / 9.0.1 / 11.1.0 → 11.1.1 | CommonJS 호출 유지, ID/바이트 왕복 |
| Storage fast-xml-parser | 4.5.7 → 5.12.1 | 실제 SDK multipart 초기화/완료 XML·순서·Unicode |
| @humanfs/node | 0.16.7 → 0.16.8 | 전체 ESLint 실행 |
| @tootallnate/once | 2.0.0 → 2.0.1 | 이벤트 성공/오류·리스너 해제 |
| Ajv | 6.12.6 → 6.14.0, 8.17.1 → 8.20.0 | ESLint6계열·CLI8계열 검증기 각각 유지 |
| postcss-selector-parser | 6.1.2 → 6.1.6 | 속성·중첩 선택자·Tailwind 빌드 |
| qs | 6.14.1 → 6.17.2 | 기존6.17.2 설치 경로도 유지, 한글/중첩/배열 쿼리 |
| semver | 6.3.1 → 6.3.2 | ESLint 플러그인6계열 유지 |

Firebase Admin13.6.0, Google Cloud Storage7.17.3, Next.js15.5.29와 다른 직접 기능 패키지의 잠금 버전은 유지했다. Node22.18.0/npm10.9.3/Firebase CLI16.0.1의 공용 기준도 바꾸지 않았다. 앱 uuid 패치 외에는 패키지 overrides로 검증한 하위 버전을 지정했다. UUID8/9→11과 XML4→5는 하위 라이브러리 주 버전 변경이므로 격리 설치와 실제 SDK 호환 검사를 거쳐 반영했다. Firebase Admin14 전체 업그레이드로 범위를 넓히지 않았다.

공식 수정 버전은 [uuid 게시자 권고](https://github.com/uuidjs/uuid/security/advisories/GHSA-w5hq-g745-h8pq)와 [XML parser 게시자 권고](https://github.com/NaturalIntelligence/fast-xml-parser/security/advisories/GHSA-7cfw-w2rf-f3jc)를 대조했다. 하위 버전 지정은 [npm overrides 문서](https://docs.npmjs.com/cli/v10/configuring-npm/package-json/#overrides)를 따른다. 실제 패키지 지문은 package-lock.json에 고정한다.

## 설치와 오류 점검

격리 폴더에서 package/lock만 해석하고 `npm ci`로1033개 패키지를 설치한 뒤 호환15/15를 검사했다. 첫 prefix 해석의 자기 참조와 npm이 유지한 규격 불일치 XML nested lock은 격리 상태에서 발견해 제거·재해석했다. 최종 lock에는 로컬 링크가 없고 ci/실제 설치 트리/metadata 계약이 일치한다. 처음 실패·수정 로그와 최종 lock delta는 비공개 증적에 보존했다.

정식 설치로 전환하기 전 동일 체크아웃의 도우미 소유권·유휴·loopback과 활성 개발/배포 프로세스가 없음을 확인했다. 기존 도우미를 중지하고 기존 node_modules를 직전 복구 폴더로 이동한 뒤 새 설치본을 배치했다. 같은 PC 백업 경로·Origin/API·프로토콜3·설정1로 도우미를 재시작해 연결과 활성 예약 작업/두 트리거·유휴를 확인했다. 시작으로 실제 기록 작업을 실행하지 않는다.

| 최종 검사 | 결과 |
| --- | --- |
| 웹 전체 회귀 | 490/490 통과, 실패·건너뜀0 |
| 격리 SDK/통신/도구 호환 | 15/15 통과, 새 회귀6개 포함 |
| TypeScript / 전체 ESLint | 모두 통과 |
| Production build | 통과 |
| 전체 / 실행 의존성 audit | 각각0건·종료 코드0 |
| npm ls --all / 고정 도구 준비 상태 | 종료 코드0·잠금 metadata 일치 |
| 최종 로컬 HTTP | 6/6 통과 |
| 빌드 추적98개 | 이전 설치/구형 XML 경로 참조0 |

호환 검사는 Firestore Admin/클라이언트의 UTF-8·64비트·타임스탬프 직렬화, GCS multipart의 모의 transport, WebSocket, 로컬 SMTP, Firebase CLI 압축, UUID의 각 실제 소비자, Ajv의6/8계열, 쿼리·CSS·이벤트 처리를 포함한다. 실제 Firebase/외부 SMTP에 쓰지 않았다. 로컬 HTTP는 로그인·기본 과정·관리자 HTML200, 인증 없는 두 관리자 API401, 리포트 GET405를 확인하고 임시 서버를 종료했다. 실제 로그인 후 업로드·학습 저장·메일 및 운영 배포는 별도 검증 범위다.

Sharp의 선택형 WASM 보조 파일에 대한 npm ls informational extraneous 표시는 이전 설치에도 있었으며, 새 설치의 잠금 metadata 불일치는0이다. deprecated stub 타입 안내나 Node experimental 경고를 보안 audit 경고와 합산하지 않는다. 보안 경고0은 현재 프로젝트 의존성 audit의 결과이며 모든 종류의 보안 위험 부재를 뜻하지 않는다.

## 보존·복구·다른 PC

- 직전 소스: `.local/dependency-remediation-20261228/previous/source-before.zip` (474개 기존 추적/미커밋 입력, CRC/SHA 검증).
- 직전 설치: 같은 previous 폴더의 node_modules·package.json·package-lock.json. 이전 metadata도 일치하며 운영/Git/배포에 포함하지 않는다.
- 원자료·환경·인증/Firebase/PC 설정31개는 시작/종료 지문이 같다. app/lib/components/python-server의 기존 기능 소스와 이전 집계 최적화·회귀를 그대로 유지했다.
- 검증 후 임시 stage와 더 오래된 유지보수 소스 ZIP만 정리했다(10개/2,155,956바이트). 기존 마지막 SSR·증례 복구본 및 학습성과 백업은 유지했다. 과거 문서의 경로/경고 수치는 그 시점의 이력이며 현재 소스 복구 위치는 위 경로다.

다른 PC는 최신 package.json/package-lock.json을 받은 뒤 시작 파일의 잠금 설치 안내를 따른다. PC별 설정·비밀값을 옮기거나 전역 Node/CLI를 교체하지 않는다. 이번 요청에서 Git 커밋/푸시는 하지 않았다. 비공개 상세는 `.local/dependency-remediation-20261228/RESULT.json`, audit-final/runtime-final, lock-delta-final, tests-final/build-final 및 helper 로그를 확인한다.
