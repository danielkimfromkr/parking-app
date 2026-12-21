# API 계약

모두 JSON, 같은 출처(same-origin). 인증은 httpOnly 쿠키 `sid`(SameSite=Lax, 12시간). 쿠키 값은 무작위 토큰이고 서버는 그 해시만 `sessions` 테이블에 둔다. 로그아웃·비밀번호 변경·초기화 때 서버에서 지운다. 오류 본문은 `{ "error": "<코드>", "message": "<한국어 안내>" }`.
시간은 **자정부터의 분(정수)**: 09:00 = 540, 24:00 = 1440. 날짜는 `YYYY-MM-DD`(서버 로컬 시간대).
예약 규칙: 오늘부터 7일 이내, 06:00(360) ~ 24:00(1440), 30분 단위, `start < end`, 이미 끝난 시간(`end <=` 지금)은 불가.
사번: 영문·숫자 3~20자. 이름 1~30자. 차량번호 1~20자. 비밀번호 8자 이상.

## 인증
| 메서드 경로 | 본문 | 성공 | 오류 |
|---|---|---|---|
| POST /api/login | `{empNo,password}` | 200 `{empNo,name,mustChangePassword}` + 쿠키 | 401 `invalid_credentials`, 423 `locked`(같은 사번·같은 IP에서 연속 5회 실패 시 15분) |
| POST /api/logout | - | 204 | - |
| GET /api/me | - | 200 `{empNo,name,isAdmin,mustChangePassword}` | 401 `unauthorized` |
| POST /api/password | `{currentPassword,newPassword}` | 204 (다른 기기 로그인은 끊김) | 400 `invalid_credentials`/`invalid_input` |

스스로 가입하는 API는 없다. 직원은 관리자가 등록한다(`POST /api/admin/employees` 또는 `npm run employee`).
임시 비밀번호로 로그인한 직원(`mustChangePassword:true`)은 비밀번호를 바꾸기 전까지 `/api/me`·`/api/password`·`/api/logout` 말고는 403 `password_change_required`.

## 설정·자리 (설정은 로그인 불필요, 나머지는 로그인 필요 → 없으면 401 `unauthorized`)
- GET /api/config → `{ nlEnabled: boolean, days: 7, today: "YYYY-MM-DD" }`
- GET /api/slots → `[{ id:"A01", zone:"A", type:"일반"|"경차"|"전기차"|"장애인", distance: 21 }]` (40개)
- GET /api/availability?date=YYYY-MM-DD → 그 날짜의 **활성 예약 점유 구간** `[{ slot, date, start, end, mine: boolean, reservationId?: string }]`. 타인 예약에는 이름·차량번호·사번을 넣지 않는다. `reservationId`는 `mine:true`일 때만. 날짜 형식 오류 400 `invalid_input`.

## 예약
- POST /api/reservations `{slot,date,start,end,name,plate}`
  - 201 `{ id, slot, date, start, end, name, plate }`
  - 400 `invalid_input`(형식·범위·30분 단위·과거·없는 자리), 409 `overlap`(같은 자리·날짜에 시간이 겹치는 활성 예약이 있음. 맞닿는 것(끝=시작)은 겹침이 아님)
- GET /api/reservations/mine → 본인의 **활성** 예약 `[{ id, slot, date, start, end, name, plate }]`
- DELETE /api/reservations/:id → 204. 본인만. 타인 것 403 `forbidden`, 없는 id 404 `not_found`, 본인의 이미 취소된 예약은 204(멱등).

## 말로 예약
- POST /api/nl `{ text }` (text 1~200자)
  - 200 `{ criteria: { date, start, end, type, zone }, recommendations: [{ id, zone, type, distance }] }`
    - `criteria`는 서버가 정규화한 값. date `YYYY-MM-DD`, start/end 분(30분 단위로 반올림), type은 `일반|경차|전기차|장애인`(말하지 않으면 `일반`), zone은 `A|B|null`.
    - `recommendations`는 조건에 맞는 빈 자리를 출구 거리 오름차순으로 최대 3개(없으면 빈 배열).
  - 404 `nl_disabled`(API 키 없음), 400 `nl_parse_failed`(모델 응답을 못 읽음·요청 거절) / `out_of_range`(7일 밖 날짜), 429 `rate_limited`(한 사람이 1분에 10번 초과), 502 `nl_upstream`(Claude 호출 실패)
  - 서버는 `claude-opus-5-5`(`CLAUDE_MODEL`로 변경)에 구조화된 출력으로 조건만 묻는다. 거절되면 서버 측 대체 모델(`fallbacks: "default"`)이 한 번 더 시도한다.

## 관리자 (`ADMIN_EMP_NOS`에 든 사번만, 아니면 403 `forbidden`)
- GET /api/audit?from=ISO&to=ISO&empNo=&action=&limit=200 → `[{ id, at, empNo, action, reservationId, detail }]` 최신순
- POST /api/admin/employees `{empNo,name,password}` → 201 `{empNo,name}` (임시 비밀번호. 첫 로그인 때 바꾸게 됨) / 409 `already_registered`
- POST /api/admin/reset-password `{empNo,newPassword}` → 204 (그 직원의 로그인은 모두 끊기고, 다음 로그인 때 바꾸게 됨. 없는 사번 404 `not_found`)

## 감사 기록 action 값
`employee_add, login, login_failed, logout, password_change, password_change_failed, password_reset, reserve, reserve_rejected, cancel, cancel_denied`
`audit_log`는 DB 트리거로 수정·삭제가 막혀 있다(덧붙이기만).
`reserve`/`cancel`은 DB 변경과 같은 트랜잭션에서 기록한다. 겹치는 활성 예약은 API 확인과 별도로 DB 트리거도 거부한다. `detail`은 JSON 객체(예: `{slot,date,start,end}`).

## 서버 팩토리 (테스트용)
`server/src/app.js`는 `createApp(opts) → { app, db }`를 내보낸다.
opts: `dbPath`(기본 `:memory:`), `slotsCsv`(기본 `../data/주차면.csv`), `env`(`{ADMIN_EMP_NOS, ANTHROPIC_API_KEY, CLAUDE_MODEL, COOKIE_SECURE, TRUST_PROXY}`), `parseNl`(`async (text, ctx) => 모델이 준 원본 객체`; 주면 말로 예약이 켜진다, 키가 있으면 기본 구현이 생긴다), `now`(`() => Date`, 기본 `new Date()`).
