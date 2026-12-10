# Basic EMT 시범 동영상 교체 — 2026-12-10

Basic course의 EMT 모듈 두 버튼을 사용자가 지정한 영상으로 연결하고 제목과 안내를 변경했다.

| 버튼 | 새 Storage 경로 | 삭제한 기존 경로 |
|---|---|---|
| EMT 수행 동영상 | Simulator_training/EMT/EMT_demo.mp4 | Simulator_training/EMT/EMT_expert_demo.mp4 |
| EMT-L 수행 동영상 | Simulator_training/EMT/EMT-L_demo.mp4 | Simulator_training/EMT/EMT-L_expert_demo.mp4 |

제목: **EMT 및 EMT-L 수행 시범 동영상**

안내: EMT와 EMT-L 수행 시범 동영상입니다. 각각 2개의 동영상이 매칭되어 재생되는데 하나는 pass 된 시범이고 하나는 fail 한 시범입니다. 무엇이 다른지 직접 비교해보고 미러링을 통해 pass 하시길 바랍니다.

## 운영 반영과 검증

- Hosting: a50b6cd651459b12; SSR: ssramcgibulletin-00111-sig. 이전 Hosting 308b8888b5a3e324와 SSR ssramcgibulletin-00110-qav는 복구 대상으로 남아 있다.
- 운영 기준 Git f521d533a4101aa4ef1996f906bbf76ba1e35d2b에 이번 경로·문구만 적용한 별도 빌드를 배포했다. 원본 작업 트리의 미배포 EGD 수정은 보존했고 이번 운영 배포에서 제외했다.
- 배포 검증본 검사 173/173 및 현재 원본 작업 트리 검사 187/187, TypeScript, 프로덕션 빌드와 Firebase dry-run을 통과했다. 운영 Basic 응답과 실제 과정 JS의 SHA-256·새 경로·제목·안내를 확인했다.
- 새 영상 두 개를 전체 다운로드해 CRC32C·MD5·SHA-256과 H.264 메타데이터를 검증했다. 운영 새 파일의 세대와 내용은 변경하지 않았다.
- 기존 두 영상은 로컬 복구본 검증 및 새 운영 연결 확인 후, 확인한 generation/metageneration 조건으로 삭제하고 활성 객체가 없음을 확인했다.
- SSR 함수의 buildConfig.source만 갱신해 서버 환경값과 빌드 환경값의 해시가 유지되는지 확인했다. 비밀 환경파일을 사본에 복사하는 접근은 자동 검토에서 거절되어 사용하지 않았다. 검증본에는 공개 Hosting 설정만 사용했다.
- EMT/EMT-L 판정 서비스·기준·영상 업로드·수료 처리 및 시청 항목 식별자 EMT Exemplary / EMT-L Exemplary는 변경하지 않았다. 실제 로그인 계정의 재생·80% 완료 기록 생성은 검증 범위에 포함하지 않았다.

## 복구와 다음 확인

복구 영상과 수정 전 소스는 C:\Users\admin\Documents\large_project\AIO-GI\.local\rea-workspace-recovery-20261210\emt-demo-20261210\recovery에 보관한다. 이전 웹 버전으로 되돌릴 때에는 기존 영상 두 개를 원래 이름으로 먼저 복구한 뒤 이전 SSR·Hosting 버전을 적용한다. 새 영상 두 개는 보존한다. 자격 증명은 복구 자료에 포함하지 않는다.

다음 확인은 로그인한 Basic EMT 화면에서 각 버튼의 실제 재생과 비교 화면을 확인하는 것이다. 원시 버전·해시·검증 결과는 이 문서와 같은 이름의 JSON에 있다.

## 추가 — Basic 4번 항목 이름 변경

2026-12-10에 courseConfig.ts의 표시 이름을 **4. EGD Method Training (EMT) & EGD Method Training - Light (EMT-L)**로 확장했다. 공통 설정으로 과정 목록과 선택 화면 제목에 적용되며 egd-method 식별자는 그대로다. 기존 동영상 연결·안내문과 Storage 상태는 유지했다. 프로덕션 빌드와 타입검사를 통과했고 Hosting e4686fe4680547c8·SSR ssramcgibulletin-00112-vir의 실제 과정 JS에서 새 이름과 기존 연결을 검증했다. 서버 환경값과 빌드 환경값의 해시가 동일하며 다른 미배포 수정은 제외했다. 이번 검증은 실제 로그인 화면의 배치·클릭 검증을 포함하지 않는다. 복구 기준은 직전 Hosting a50b6cd651459b12·SSR ssramcgibulletin-00111-sig다.
