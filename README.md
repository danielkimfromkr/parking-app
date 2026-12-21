# 지하 1층 주차 예약 (사내용)

React(Vite) 프런트 + Express API + SQLite. 화면과 흐름은 `handoff/mvp.html`과 같고, 시안은 `handoff/design-1~3.png`입니다.

## 실행
```
npm install
copy .env.example .env     # 값을 채웁니다 (아래 참고)
npm run employee -- add <사번> <이름>   # 직원 등록(임시 비밀번호가 출력됨). 관리자부터 등록하세요
npm run dev                # API http://localhost:3001 , 화면 http://localhost:5173
npm test                   # 서버 자동 테스트
npm run build && npm start # 운영: 빌드한 화면까지 Express가 서비스 (http://localhost:3001)
```
Node 22.5 이상이 필요합니다(내장 `node:sqlite` 사용). DB 파일은 `data/parking.db`에 생기고 git에는 올라가지 않습니다. 주차면은 첫 실행 때 `data/주차면.csv`에서 읽어 옵니다.

## .env
| 이름 | 설명 |
|---|---|
| `API_PORT` | API 서버 포트. 기본 3001 (화면 개발 서버가 이 포트로 API를 넘겨요) |
| `ADMIN_EMP_NOS` | 관리자 사번(쉼표 구분). 직원 등록, 비밀번호 초기화, 이용 기록 조회 권한 |
| `ANTHROPIC_API_KEY` | 말로 예약용 Claude 키. **비우면 말로 입력창이 화면에서 사라집니다** |
| `CLAUDE_MODEL` | 기본 `claude-opus-5-5` |
| `COOKIE_SECURE` | HTTPS로 서비스하면 `true` |
| `TRUST_PROXY` | 기본 `loopback`(같은 서버의 프록시만 믿음). 로그인 잠금을 IP별로 셀 때 씁니다 |
| `DB_PATH` | 기본 `./data/parking.db` |
| `TZ` | 기본 `Asia/Seoul` |

## 규칙
- 같은 자리·날짜에 시간이 겹치는 예약은 서버가 막습니다(409). 끝나는 시각과 시작 시각이 같은 것은 겹침이 아닙니다.
- 스스로 가입할 수 없습니다. 관리자가 `npm run employee -- add`(여러 명은 `import <csv>`)나 `POST /api/admin/employees`로 등록하고, 직원은 첫 로그인 때 비밀번호를 바꿉니다.
- 같은 사번·같은 IP에서 연속 5회 틀리면 15분 잠깁니다. 로그아웃·비밀번호 변경 때 서버에서 세션을 지웁니다. 취소는 본인 예약만 됩니다.
- 로그인·예약·거부·취소는 모두 `audit_log`에 남고(DB가 수정·삭제를 막음), 관리자는 `GET /api/audit`로 봅니다.
- API 상세는 `docs/api.md`.

## 알려진 한계
- 사내 SSO 연동은 아직 없습니다.
- 서버 한 대(프로세스 하나) 기준입니다.

## 체험판 (GitHub Pages)

**서버 없는 체험판**을 `gh-pages` 브랜치로 GitHub Pages에 올립니다: `npm run build:demo` 후 `web/dist`를 `gh-pages` 브랜치에 올리면 됩니다.

- `npm run build:demo`로 만듭니다. 이 빌드에서는 API를 서버 대신 브라우저 안의 데모(`web/src/demo.js`)가 처리하고, 데이터는 그 브라우저의 localStorage에만 저장됩니다.
- 데모 계정: `D1001` / `demo1234` (또는 `D1002` / `demo1234`)
- 예약 규칙(7일·30분 단위·겹침 차단·본인 예약만 취소)은 같지만, 여러 사람이 실제로 함께 쓰는 공유 저장소는 아닙니다.
- '말로 예약'은 Claude 대신 간단한 규칙으로 문장을 읽습니다. 실제 서비스에서는 서버가 Claude API로 읽습니다.
- 일반 빌드(`npm run build`)에는 데모 코드가 들어가지 않습니다.

## 소개영상·매뉴얼 다시 만들기

Playwright(`playwright-core`)가 이 PC의 Microsoft Edge로 데모 서버를 움직여 만듭니다. 실제 DB는 건드리지 않습니다.

```
npm run build
node tools/promo/record-video.mjs     # docs/intro.webm (30초)
node tools/promo/build-manual.mjs     # docs/manual/주차예약-매뉴얼.pdf
```
