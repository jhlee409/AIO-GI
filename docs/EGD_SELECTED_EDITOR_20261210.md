# EGD 선택된이미지편집 호환 — 2026-12-10

## 구현
- F1/F2 질문·답변의 표준 DOCX를 mammoth HTML 변환 후 HTML5 parser로 읽고 고정된 React 노드로 렌더링한다. 표·문서 내 PNG/JPEG/GIF/WebP 그림·http(s)/mailto 링크와 기본 문단/목록/서식을 지원한다. 원문 text 응답은 이전 클라이언트 호환을 위해 유지한다.
- HTML 문자열을 직접 삽입하지 않는다. 스크립트/이벤트/CSS/외부 그림/SVG/iframe/파일 링크를 버리고, 새 창 링크에는 noopener noreferrer를 적용한다. Word 외부 파일 참조는 명시적으로 비활성화한다.
- 편집기 표시는 질문 DOCX의 `customXml/selected-image-annotations.json` part에서 읽는다. schemaVersion=1, imageSha256=SHA-256, shapes=기존 PilotMark 모델이다. 명시적인 빈 shapes는 정상 상태다.
- F1/F2 이미지 서명 URL을 가능한 경우 Storage generation에 고정하고 그 버전을 문서 API에 보낸다. 서버가 정확한 세대의 원본 사진 바이트를 해시하여 payload의 SHA와 일치할 때만 가져온 표시를 제공한다. 불일치/잘못된 형식/조회 실패는 문서는 유지하며 표시만 생략하고 안내한다.
- F1/F2는 표시를 숨긴 채 증례를 연다. 사진 오른쪽 위의 `표시 보이기`와 `표시 숨기기`는 질문 DOCX로 전달된 편집기 도형을 제어한다. 진행으로 답변을 열어도 사용자가 고른 표시 상태는 유지된다. 웹 그리기 UI를 제거했다.
- 진행으로 답변을 열면 그 오른쪽 위의 `질문창 숨기기` 및 `질문 다시보기`로 질문의 표시와 높이를 조절한다. F1 사진의 클릭 확대경과 F2 큰 원본 사진 열기를 제공한다.
- 증례 전환 시 서식 본문·가져온 도형·안내를 초기화하고, 취소한 요청의 늦은 응답을 차단한다. 그림만 있는 답변도 진행할 수 있다. 완료 기록 전송 성공 뒤 답변을 여는 기존 조건은 유지한다.

## 의존성 결정
이미 잠금 파일과 설치본에 있는 parse5 5.1.1을 운영 직접 의존성으로 명시한다. 잠금의 기존 배포 URL/무결성 값은 유지한다. HTML을 정규식으로 처리하지 않고 HTML5 parser로 분석하기 위한 선택이다. package.json·package-lock.json을 함께 적용하고 새 환경에서는 정상 npm ci로 설치한다. API의 출력 모델은 HTML/CSS/임의 속성을 운반하지 않는다.

## 검증
- 전체 자동 검사 187/187 통과(기존173+신규14).
- 새14개는 표/링크/그림 렌더, 악성·잘못된 HTML, 외부그림 차단, MIME/파일링크, raw text 호환, payload 유효성/명시 삭제, F1/F2 실제 Storage 세대·SHA 결합과 실패재시도, 실제 React 컴포넌트 표시보기·진행 분리, 실제 EXE 생성DOCX 호환, 실제 문서API의 모의Storage·인증·경로검사를 포함한다.
- 새 EXE에서 생성한 합성 case_1.docx/2.docx와 PNG를 tests/fixtures/selected-editor에 보관했다. mammoth 경고0, 질문 표·그림·링크, 답변 표·링크, 도형2개(line·회전rectangle), 이미지 SHA 일치를 확인했다.
- TypeScript 검사 통과. 신규/관련 컴포넌트와 helper 및 DOCX API targeted ESLint는0오류·img요소 권고3경고다. 전체 저장소 기존 린트 문제는 이번 검증과 구분한다.
- 본 사본에는 운영 자격증명·.env를 복사하지 않았다. 운영 배포/실제 계정/월별 전송/학습기록 쓰기/브라우저 수동 화면 검사는 실행하지 않았다. source 적용 후 정본의 기존 환경으로 프로덕션 빌드를 확인한다.

## 적용 파일과 다음 작업
reports/apply-manifest.json은 정본 적용 전 SHA와 수정본 SHA를 제공한다. 정본에 적용할 때 각 beforeSha256을 확인하고, 같은 파일에 외부 변경이 있으면 병합한다. 상태·결정·README 기록은 정본의 다른 현재 변경을 보존해 추가한다. 로컬 확인 후 운영 반영은 별도 절차이며 데이터 이전이나 업로드를 자동 실행하지 않는다.
