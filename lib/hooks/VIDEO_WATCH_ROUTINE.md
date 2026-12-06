# 동영상 시청 기록

과정 영상과 일반 콘텐츠 영상은 공통 재생 버튼을 사용한다. 로그인한 학습자가 영상을 재생하면 실제로 재생한 시간을 기록한다. 일시정지, 대기, 재생 위치 이동 중인 시간은 제외된다.

## 플레이어와 과정 종료

일반 콘텐츠는 브라우저 Firebase SDK로 세부 자료를 읽고 VideoViewer가 CustomVideoPlayer에 연결한다. 교육 과정도 같은 CustomVideoPlayer를 사용하며, FullScreenVideoPlayer가 과정별 닫기·종료 콜백을 호출한다. 학습 화면을 나갈 때 완료 여부를 확인하던 기존 과정은 같은 확인 절차를 유지한다. EGD Variation의 재생 시작 이벤트도 보관한다.

## 저장과 리포트

- useVideoWatchTime은 재생 중 약 30초 간격과 80%에 처음 도달했을 때 중간 기록을 보낸다. 닫기, 정지, 자연 종료와 화면 이탈 시 최종 기록을 저장한다.
- Firestore의 video_watch_times에서 사용자의 영상별 기록을 읽는다. 기존 최종 기록과 실제 재생 시간으로 저장된 중간 기록 중 가장 높은 회차의 비율을 사용한다.
- 교육자 리포트는 80% 이상이면 yes, 그전에는 내림한 정수 시청률을 표시한다. 시청 시간 기록이 없으면 0%다. 같은 계정의 영상이 이미 한 번 완료됐으면 이후 부분 시청으로 완료가 취소되지 않는다. Storage의 재생 시작 로그는 수료 근거로 쓰지 않는다.
- PEG, NVUGIB 총론, EUS, EGD Variation 등은 기준에 도달했을 때 강사용 완료 로그를 Storage에 별도로 기록한다.
- MT·SHT·EMT·LHT의 시범 영상은 실습 제출과 별도 행으로 표시한다. 일반 콘텐츠는 일반 콘텐츠 동영상 카테고리에서 자료 ID로 찾는다. EGD Lesion Dx, CPX, PBL과 실습 제출은 각 항목의 기존 완료 판정을 따른다.

완료 기준과 제목 별칭은 [report-watch-time.ts](../report-watch-time.ts)에서 관리한다. 저장과 리포트는 [시청 시간 API](../../app/api/video/watch-time/route.ts)와 [리포트 API](../../app/api/instructor/generate-report/route.ts)를 확인한다.
