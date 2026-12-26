# AIO-GI 운영장애 자동 감시

**운영 적용 (2026-12-26)** 사용자 배포 리비전 ssramcgibulletin-00179-bep에서 메트릭 9개와 경보 정책 9개를 활성화했다. 알림 채널은 0개다. 관리자 실제 화면에서 감시 카드 5개와 과거 미종료 분석 11건을 조회하고 확인창 취소 및 원본 불변을 검증했다. 분석 대기열·수행 결과 메일 처리·메일 장애 점검의 활성화 후 Monitoring 시계열도 확인했다. 분석 서버는 실제 연결 성공, 자동 정리는 첫 실행 대기였으며 두 경보의 초기 활성화 후 신호는 자연 예약 실행을 기다린다.

## 관리자 화면

관리자 패널의 운영장애 관리에서 분석 대기열, 수행 결과 메일 처리, 메일 장애 점검, 분석 서버 연결, 자동 정리의 최근 실행·성공·실패 시각을 확인한다. 예정 실행보다 오래 갱신되지 않으면 `예정 실행 지연`, 처음 가동되기 전에는 `첫 실행 대기`, 교육주기 초기화 중 정상 중단은 `교육주기 중단`으로 표시한다. 대기·처리·지연 건수는 실행 시작 시점의 집계다.

자동 감시 상태만 1분마다 읽으며, 장애 목록과 처리 이력은 새로고침으로 다시 조회한다. 확인창·선택·조치 중 자동 조회를 중단한다. 감시 기록은 `admin_jobs/operations_health/components`에 저장하고 교육·평가·수료 원장과 분리한다. 개인정보, 제출 영상 경로, SMTP 주소, AI 문진 내용은 감시 로그에 들어가지 않는다.

`과거 미종료 분석` 탭은 이전 형식 또는 다른 주기의 pending/processing 기록을 표시한다. 오래된 미활동 기록을 선택하고 `과거 기록 검토 완료`를 눌러 근거를 입력한다. 검토 기록은 `admin_jobs/operations_legacy_analysis/reviews`에 저장되며 해당 분석의 원본 상태·영상·합격 결과·수료 로그·작업 대기열을 갱신하지 않는다. 기존에 확인한 11건은 이 탭의 조회 대상이다. 현재 활동 중인 기록은 안전하게 표시하고 선택을 제한한다.

## 감시 주기와 Cloud Monitoring

기존 인증된 Scheduler와 Cloud Tasks 작업은 기존 동작을 유지한다. 2분 주기의 reconciliation에서 분석 큐 및 수행 결과 메일 처리 결과를 기록하고, 이전 SMTP 발송 중 상태가 15분 이상 남거나 확실하지 않은 발송 기록에 대해 **조회만** 수행한다. 분석 서버는 기존 OIDC 인증의 `/health`만 15분마다 점검하며 분석 자체를 실행하지 않는다. 자동 정리는 기존 매시 실행에서 정리 결과를 기록한다. 모니터링용 Firestore 기록 실패가 원래 업무 결과를 바꾸지 않도록 별도의 구조화 Cloud Logging 이벤트와 최대 5초 쓰기 대기를 사용한다.

Cloud Monitoring 정책은 다음과 같다.

| 경보 | 조건 |
| --- | --- |
| 분석 큐 감시 미실행 | 12분 동안 완료 신호 없음 |
| 수행 결과 메일 감시 미실행 | 12분 동안 완료 신호 없음 |
| 메일 장애 점검 미실행 | 12분 동안 완료 신호 없음 |
| 비공개 분석 서버 점검 미실행 | 45분 동안 완료 신호 없음 |
| 자동 정리 감시 미실행 | 150분 동안 완료 신호 없음 |
| 실행 오류 | 분석·메일·정리·연결 검사 및 감시 기록 오류 |
| 분석 정체 | 활성 작업 잠금 없이 5분 이상 지연된 분석 |
| 메일 확인 필요 | 실패·접수 불확실·발송 중 만료·장기 지연 |
| Scheduler 직접 오류 | 두 Scheduler의 ERROR 로그가 5분 동안 2건 이상 |

로그 카운터와 경보 정책은 각각 9개이며 Cloud Run 리비전 변경 때 기존 리비전의 시계열을 함께 집계한다. `paused`는 예정된 교육주기 중단으로 기록한다. Cloud Scheduler 직접 ERROR 정책은 연속·반복 오류를 대상으로 하므로 교육주기 초기화로 인한 정상 중단도 운영 상태와 함께 검토한다.

Cloud Logging의 JSON 구조화 로그를 기반으로 하는 카운터와 Cloud Monitoring 결측 경보를 사용한다. 결측 정책은 활성화 후 적어도 한 건의 관측 신호가 필요하다. [Cloud Logging 로그 기반 카운터](https://docs.cloud.google.com/logging/docs/logs-based-metrics/counter-metrics) · [Cloud Monitoring 결측 경보](https://docs.cloud.google.com/monitoring/alerts/metric-absence) · [Cloud Scheduler 로그 확인](https://docs.cloud.google.com/scheduler/docs/viewing-logs)

## 배포 이후 별도 경보 설정

다음은 구성만 출력하는 로컬 명령이다. Google Cloud 인증 또는 외부 연결, 경보 생성, 메일 발송이 없다.

```powershell
node scripts/setup-operations-monitoring.mjs --dry-run
```

웹 코드를 운영에 배포한 뒤 경보 생성을 승인받은 경우 아래 명령을 실행한다. 초기 생성은 알림 채널이 비어 있으므로 Cloud Monitoring 콘솔에서 경보를 확인할 수 있다. 기존 운영 리소스는 삭제하지 않고, 같은 경보·메트릭을 재실행하면 중복 생성하지 않는다. 기존 정의와 충돌하거나 수정된 정책을 발견하면 알려 주고 멈춘다.

```powershell
node scripts/setup-operations-monitoring.mjs --apply
```

관리자에게 실제 경보를 전달하려면 현재 관리자에게 승인된 **이미 생성·확인된** 기존 Cloud Monitoring 알림 채널을 선택한 후 그 리소스 이름을 명시한다. 관리자 변경 시 채널 수신자를 함께 확인한다.

```powershell
node scripts/setup-operations-monitoring.mjs --apply --channel projects/amcgi-bulletin/notificationChannels/123456789
```

예시 숫자를 운영 알림 채널 ID로 바꿔 사용한다. 복수 채널은 `--channel`을 반복한다. 이 스크립트는 메일을 직접 보내거나 알림 채널을 생성하지 않는다. 채널을 명시하지 않은 재실행은 기존 알림 채널을 보존한다. 정책 및 로그 메트릭 API의 실제 활성화, 첫 감시 신호의 집계 및 경보 표시 확인은 배포 후 별도 승인 범위에서 실시한다. 새 코드의 로컬 검증 과정에서는 운영 설정과 알림 채널을 변경하지 않는다.
