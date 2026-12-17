# AIO-GI 유지보수 2026-12-18

## 최적화 및 동작 검증

- `lib/education-schedule-storage.ts`에서 Storage 객체 목록의 generation·size를 재사용하고 동일 generation의 XLSX 해석 결과를 제한된 메모리에 캐시한다. 최신 목록은 매 요청 조회하고 원본 교체 시 바로 다시 읽으며 새 생성 버전으로 승인 문안을 무효화한다. 자동관리 종합의 목록 중복 조회를 줄이고 보고서/EGD 게시 목록/교육주기와 최신 버전 확인을 병렬화했다. 리포트 행·이메일 열 인덱싱의 첫 일치 원칙 및 기존 수료 기준을 유지한다.
- 실제 Firebase 운영 자료 읽기 전용 비교에서 3개 기관 연속 GET과 전체 종합 미리보기는 매 측정 전후 계획·수료 요약·메일 문안 SHA256 일치. 3회 중 두 번째·세 번째 반복 실행 평균을 비교한 결과 3개 기관 일정 조회 830.5→316ms(약 62% 감소), 전 센터 종합 1728.5→1333.5ms(약 23% 감소). 첫 실행은 SDK 초기화 및 동시 테스트/정리 부하의 영향을 받아 개선 수치로 사용하지 않는다. 반복 조회 3개 기관 목록/메타데이터/다운로드 호출 9→3, 종합 조회 10→2, 활성 3기관 예정 일정 목록 호출 3→1(모의 회귀 검사). 실제 소요 시간은 네트워크·서버 부하에 따라 달라진다.
- 동일 이름의 generation 변경, 최신 버전 업로드, 동시 요청 병합, 실패 후 재시도, 관리자 권한 및 승인 검증의 회귀 테스트를 추가했다.

## 설치 환경과 오류 점검

- 오래된 설치본에서 protobufjs, fast-xml-parser, websocket-driver의 잠금 파일 불일치 및 불필요 설치 항목이 확인되었다. npm 10.3 ci --dry-run이 활성 개발 서버의 SWC 파일 unlink를 시도하여 Windows EPERM이 발생했다. 임시 경로에서 잠금 파일대로 npm ci 설치 1234개·npm ls --all 성공을 확인하고 확인된 기존 AIO-GI 개발 서버를 종료한 뒤 정본 node_modules를 교체했다. package-lock.json 및 프로젝트 환경설정을 변경하지 않았다. npm ls --all 및 Sharp 이미지 처리·Firebase Admin import 정상.
- 전체 웹 테스트 283/283, TypeScript, ESLint 통과. Python 3.13 로컬 환경에 Flask·Flask-CORS가 없어서 requirements에 명시된 Flask 3.0.0 / Flask-CORS 4.0.0을 임시 검사 전용 경로에 설치한 뒤 EMT/EMT-L API 계약 테스트 16/16 통과. 기존 Python 설치와 서버 requirements는 변경하지 않았다. Cloud Run의 Python 컨테이너 전체 재빌드 검사는 별도 범위다.
- 실제 npm audit 결과 낮음 1·중간 36·높음 38·치명 0(총 75). 호환성에 영향이 있는 자동 audit fix나 패키지 버전 갱신은 수행하지 않았다. 잠금 파일에 정의된 버전으로 설치 환경을 일치시키는 작업만 수행했다.

## 정리 및 보호 범위

- 오래된 Firebase staging, 이전 .next-dev, Python 바이트코드, 복구 후 이전 부분 설치본을 정본에서 제거했다. OneDrive의 파일별 삭제가 지연되어 명시적인 임시 폴더로 옮긴 후 해당 폴더에서 삭제했다. 생성 파일의 경로·크기·시간 목록과 주요 파일 SHA256, 보호 원본의 SHA256을 `.local/maintenance-20261218/`에 기록했다. 환경 파일·Firebase 설정·원자료·output·production 빌드 파일 등 27개 보호 파일의 정리 전후 SHA256/크기 일치 확인. 개발 서버 재시작 시 .next-dev는 정상적으로 재생성된다. 최신 .next production 빌드 및 유효한 컴파일 캐시를 보존한다.
- 정본에서 제거한 총 논리적 용량은 1,885,833,157바이트(기존 중단된 부분 설치본 425,747,019바이트 포함)다. 개발 서버 재시작·새 의존성·production 빌드·유지보수 기록까지 반영한 동일 생성/의존성 디렉터리(.firebase, .next, .next-dev, .local, node_modules) 실측 2,811,101,457→1,464,160,517바이트, 1,346,940,940바이트 감소(약 47.9%). 모든 임시 삭제·설치 폴더 실제 삭제 완료.
- Next.js 15.5.29 production build 통과. 3000 포트의 기존 개발 서버를 재기동하여 /login HTTP 200, 인증 없는 /api/admin/automatic-education HTTP 401을 확인했다. Browserslist 데이터 업데이트 안내는 남아 있다.
- 기존 수료 기준·업로드 원자료·운영 로그·일정표·Auth 및 관리자 데이터 변경 없음. 실제 이메일 발송 및 Firebase/Cloud Run 배포 없음.
