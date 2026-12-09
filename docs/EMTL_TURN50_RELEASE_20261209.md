# EMT-L 50° 평가 유지·배포 완료

2026-12-09

독립 EMT-L과 AIO-GI는 기존 전체시야60Hz목표 추적·50°1px빈도·유효 이동100px당3.58이하PASS를 유지한다. 이번 변경은 이를평가프로필 `emtl-turn50-60hz-v1`로 명시하고 API/웹에 수치를 전달·공개하는 보강이다. 10Hz·150°·0.672217 연구 후보는 적용하지 않았다.

## 반영 결과

- 독립판1.1.1: `C:\Users\admin\OneDrive - UOU\REA_products\EMT-L 분석\EMT-L 분석.exe`. SHA-256 `292325e52593b2ad1bcd6d591bfc39888b1b01921f4b3452472cc63d43116e11`.
- AIO-GI: EMT-L 요청의 무시되는 CSV·전처리 인자를 정리하고 실제 평가 프로필/Hz/각도/빈도/기준/횟수/경로를 전달한다. 일반 EMT의 SVM 분석 함수는 변하지 않았다.
- Firebase Hosting 버전 `ca793d1fbcd0d22f`, SSR `ssramcgibulletin-00108-ziq`에 배포했다. 홈/로그인200, 미인증 프로필401을 확인했다.
- Cloud Run `emt-video-analysis-emtl-turn50-v1-1209`가100%트래픽을 처리한다.4vCPU·2GiB·동시성1·300초제한을 유지한다. 이미지digest `sha256:0498a7d7efa0de58f285eed9a7ced5ec7cf52b982b29f7cfb95f6a29a3fe1283`, CloudBuild `aaf7ed58-0b89-4ebb-9814-475c49be1229`.
- AIO-GI가 실제 호출하는 서비스URL과기본URL 양쪽의 `/health`에서60Hz·50°·1px·3.58정책을 확인했다.60fps미만은기존처럼실제fps를쓰며프레임을복제하지않는다.

## 검증

- 기존7편에서 독립판/AIO의빈도·점수·판정이일치한다. pass1은3.154168합격, fail2는4.182914불합격이다.
- 실제원본900프레임쌍의직렬/병렬4추적행과링크가정확히일치했다(최대차이0).
- 독립판프로필8개·제출조건3개·무결성5개통과. 기존회귀는12개통과/3개범위별생략이다. EXE의실제GUI조작검증과구분한다.
- PythonAPI6개·Node164개·타입검사·Next운영빌드통과. 기존린트211오류·61경고는남아있다.
- 후보에정상길이200초합성PASS/FAIL을요청해각각47.58초/51.19초에예상판정을확인했다. 실제교육영상은업로드하지않았다. QA객체2개와임시태그는정리했다.
- 현재기준자료의재현이며독립피교육자집단의정확도검증을주장하지않는다. 실제제출·메일·학습기록을작성하지않았다.

## 변경 파일

독립판 `src/local_turn_evaluation.py`, `src/project.json`, `src/project_config.py`, `src/MainForm.cs`, `tests/test_local_turn_evaluation.py`, 빌드EXE·BUILD/INTEGRITY기록이다. 추적·원본legacySVM·기준CSV는유지했다.

AIO는 `python-server/app.py`, `python-server/local_turn_evaluation.py`, `python-server/test_emtl_turn_route.py`, `lib/emt-analysis.ts`, `lib/emt-processor.ts`, `tests/emt-analysis-profile.test.mjs` 및인계문서다. Firebase의자료·규칙과수료기준은변경하지않았다.

## 복구

- 독립판원본은 `개발자용자료/recovery/before-1.1.1-turn50-profile-20261209`에보존했다.
- AIO변경전파일은 이작업의 `baseline/AIO_PRE_RELEASE`에있다.
- CloudRun복구: `gcloud run services update-traffic emt-video-analysis --project amcgi-bulletin --region asia-northeast3 --to-revisions emt-video-analysis-emtl-turn50-p4-1208=100`.
- Firebase이전Hosting버전은 `339e74cc5217cd72`, SSR소스세대는 `1796692626622661`이다. 서버까지복구하려면이전SSR소스도함께반영한다. 이전소스ZIP과대조기록은 `REA/firebase-deploy-audit-20261209`에보존했다.

[최종검증·배포원자료](EMTL_TURN50_RELEASE_20261209.json)
