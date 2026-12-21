// 사용자·관리자 매뉴얼 PDF 만들기 (Playwright + Microsoft Edge 의 PDF 인쇄).
//   node tools/promo/build-manual.mjs            → 화면을 새로 찍고 docs/manual/주차예약-매뉴얼.pdf
//   node tools/promo/build-manual.mjs --no-capture  → 이미 찍은 화면으로 PDF만
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { captureManual, IMG_DIR } from './capture-manual.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(here, '../../docs/manual');

if (!process.argv.includes('--no-capture')) await captureManual();

const img = (name) => `data:image/png;base64,${fs.readFileSync(path.join(IMG_DIR, `${name}.png`)).toString('base64')}`;
const shot = (name, cap) => `<figure class="shot"><img src="${img(name)}"><figcaption>${cap}</figcaption></figure>`;
const today = new Date();
const issued = `${today.getFullYear()}. ${today.getMonth() + 1}. ${today.getDate()}.`;

const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>지하 1층 주차 예약 사용 설명서</title>
<style>
  @page { size: A4; margin: 16mm 16mm 18mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif; color: #1f2937; font-size: 10.5pt; line-height: 1.65; margin: 0; }
  h1, h2, h3 { color: #1e3a5f; line-height: 1.3; }
  h2 { font-size: 17pt; border-bottom: 2px solid #3C75BA; padding-bottom: 5px; margin: 0 0 12px; break-after: avoid; }
  h3 { font-size: 12.5pt; margin: 16px 0 6px; break-after: avoid; }
  p { margin: 0 0 8px; }
  section { break-before: page; }
  .cover { height: 255mm; display: flex; flex-direction: column; justify-content: center; padding: 0 8mm;
    background: linear-gradient(160deg, #3C75BA, #24528A); color: #fff; border-radius: 6mm; }
  .cover .k { letter-spacing: .1em; opacity: .85; font-size: 11pt; }
  .cover h1 { color: #fff; font-size: 34pt; margin: 8px 0 14px; }
  .cover p { font-size: 13pt; opacity: .95; }
  .cover .meta { margin-top: 40mm; font-size: 10.5pt; opacity: .85; }
  .toc ol { font-size: 12pt; line-height: 2.1; padding-left: 20px; }
  .row { display: flex; gap: 8mm; align-items: flex-start; margin: 6px 0 10px; break-inside: avoid; }
  .row .text { flex: 1; }
  .shot { margin: 0; width: 58mm; flex: none; text-align: center; break-inside: avoid; }
  .shot img { width: 100%; border: 1px solid #d0d7e2; border-radius: 3mm; box-shadow: 0 1mm 3mm rgba(0,0,0,.08); }
  .shot figcaption { font-size: 8.5pt; color: #6b7280; margin-top: 3px; }
  .pair { display: flex; gap: 6mm; justify-content: center; margin: 6px 0 12px; }
  ol.steps { padding-left: 18px; margin: 4px 0 8px; } ol.steps li { margin-bottom: 4px; }
  .note { background: #eef4fb; border-left: 4px solid #3C75BA; padding: 8px 12px; border-radius: 0 6px 6px 0; margin: 8px 0 12px; break-inside: avoid; }
  .warn { background: #fff4e5; border-left-color: #e8890c; }
  table { border-collapse: collapse; width: 100%; margin: 6px 0 12px; font-size: 9.5pt; break-inside: avoid; }
  th, td { border: 1px solid #d0d7e2; padding: 5px 8px; text-align: left; vertical-align: top; }
  th { background: #eef4fb; color: #1e3a5f; }
  code { font-family: Consolas, monospace; background: #f1f4f8; padding: 1px 4px; border-radius: 3px; font-size: 9.5pt; }
  pre { background: #1f2937; color: #e5e7eb; padding: 9px 12px; border-radius: 6px; font-size: 9pt; white-space: pre-wrap; break-inside: avoid; }
  .sw { display: inline-block; width: 11px; height: 11px; border-radius: 3px; border: 2px solid; vertical-align: -1px; margin-right: 4px; }
</style></head><body>

<div class="cover">
  <div class="k">사내 지하 1층 주차장</div>
  <h1>주차 예약<br>사용 설명서</h1>
  <p>빈 자리 확인부터 예약·취소까지,<br>휴대폰과 PC에서 바로 쓰는 방법을 안내합니다.</p>
  <div class="meta">직원용 · 관리자용 &nbsp;|&nbsp; 발행 ${issued}</div>
</div>

<section class="toc">
  <h2>차례</h2>
  <ol>
    <li>시작하기 — 로그인과 첫 비밀번호 바꾸기</li>
    <li>예약 화면 보는 법 — 날짜·시간·배치도</li>
    <li>자리 골라 예약하기</li>
    <li>말로 예약하기</li>
    <li>내 예약 확인·취소</li>
    <li>예약 규칙과 자주 묻는 질문</li>
    <li>관리자 안내 — 직원 등록, 비밀번호 초기화, 이용 기록</li>
    <li>설치·운영 안내 (담당자용)</li>
  </ol>
  <div class="note">이 설명서의 화면은 데모 데이터로 찍었습니다. 이름·사번·차량번호는 예시입니다.</div>
</section>

<section>
  <h2>1. 시작하기</h2>
  <h3>로그인</h3>
  <div class="row">
    <div class="text">
      <p>회사에서 안내한 주소로 들어가면 로그인 화면이 나옵니다.</p>
      <ol class="steps">
        <li><b>사번</b>과 <b>비밀번호</b>를 입력합니다.</li>
        <li><b>로그인</b>을 누릅니다.</li>
      </ol>
      <div class="note">계정은 스스로 만들 수 없습니다. 계정이 없거나 비밀번호를 잊었으면 <b>관리자에게 요청</b>하세요. 관리자가 임시 비밀번호를 알려 줍니다.</div>
      <div class="note warn">비밀번호를 <b>5번 연속</b> 틀리면 <b>15분 동안</b> 로그인이 잠깁니다. 15분 뒤 다시 시도하거나 관리자에게 초기화를 요청하세요.</div>
    </div>
    ${shot('01-login', '로그인 화면')}
  </div>
  <h3>처음 로그인할 때: 비밀번호 바꾸기</h3>
  <div class="row">
    <div class="text">
      <p>임시 비밀번호로 처음 로그인하면 <b>비밀번호 바꾸기</b> 화면이 먼저 나옵니다. 바꾸기 전에는 예약 화면으로 넘어가지 않습니다.</p>
      <ol class="steps">
        <li><b>임시 비밀번호</b>에 관리자에게 받은 비밀번호를 넣습니다.</li>
        <li><b>새 비밀번호</b>를 두 번 입력합니다. (8자 이상)</li>
        <li><b>비밀번호 바꾸고 시작</b>을 누르면 예약 화면으로 이동합니다.</li>
      </ol>
      <p>비밀번호를 바꾸면 다른 기기에 로그인되어 있던 것은 자동으로 로그아웃됩니다.</p>
    </div>
    ${shot('02-change-password', '첫 로그인 — 비밀번호 바꾸기')}
  </div>
</section>

<section>
  <h2>2. 예약 화면 보는 법</h2>
  <div class="row">
    <div class="text">
      <p>로그인하면 아래쪽 메뉴의 <b>예약하기</b> 화면이 열립니다.</p>
      <table>
        <tr><th>영역</th><th>설명</th></tr>
        <tr><td>말로 입력</td><td>조건을 문장으로 쓰면 빈 자리를 추천합니다. (4장) 이 칸은 회사에서 기능을 켰을 때만 보입니다.</td></tr>
        <tr><td>날짜</td><td>오늘부터 7일 안의 날짜를 고릅니다.</td></tr>
        <tr><td>시간</td><td>시작·종료 시간을 30분 단위로 고릅니다. (06:00 ~ 24:00)</td></tr>
        <tr><td>구역 탭</td><td>A 구역 / B 구역을 바꿔 봅니다. 탭에 <b>빈 자리 수</b>가 표시됩니다.</td></tr>
        <tr><td>배치도</td><td>고른 날짜·시간 기준으로 자리마다 종류와 출구까지 거리가 나옵니다.</td></tr>
      </table>
      <p>날짜나 시간을 바꾸면 배치도가 바로 다시 계산됩니다.</p>
    </div>
    ${shot('03-reserve-top', '예약하기 화면 위쪽')}
  </div>
  <h3>배치도 읽는 법</h3>
  <div class="row">
    <div class="text">
      <p>칸 하나가 주차면 하나입니다. 칸에는 <b>자리 번호</b>, <b>종류</b>, <b>출구까지 거리(m)</b>가 적혀 있습니다.</p>
      <p>
        <span class="sw" style="border-color:#9aa4b2"></span>일반 &nbsp;
        <span class="sw" style="border-color:#2e9e5b;background:#e6f5ec"></span>경차 &nbsp;
        <span class="sw" style="border-color:#2196d3;background:#e3f2fb"></span>전기차 &nbsp;
        <span class="sw" style="border-color:#e8890c;background:#fff3e4"></span>장애인 &nbsp;
        <span class="sw" style="border-color:#c5ccd6;border-style:dashed"></span>예약됨
      </p>
      <ul>
        <li><b>회색 빗금</b> 칸은 고른 시간에 이미 다른 사람이 예약한 자리입니다. 누를 수 없습니다.</li>
        <li><b>출구·엘리베이터</b> 표시가 있는 쪽이 출구입니다. 숫자가 작을수록 출구에 가깝습니다.</li>
        <li>배치도 아래에 <b>출구에서 가장 가까운 빈 자리</b>를 알려 줍니다. 눌러서 바로 예약할 수 있습니다.</li>
        <li>장애인 전용 자리는 해당 차량만 이용해 주세요.</li>
      </ul>
    </div>
    ${shot('04-map-a', 'A 구역 배치도')}
  </div>
  <div class="pair">${shot('05-map-b', 'B 구역 배치도')}</div>
</section>

<section>
  <h2>3. 자리 골라 예약하기</h2>
  <div class="row">
    <div class="text">
      <ol class="steps">
        <li>예약하기 화면에서 <b>날짜</b>와 <b>시간</b>을 고릅니다.</li>
        <li>배치도에서 빈 자리를 누릅니다. <b>자리 예약</b> 화면으로 넘어갑니다.</li>
        <li>자리 번호, 날짜·시간, 출구까지 거리, 배치도 위치를 확인합니다.</li>
        <li><b>이름</b>과 <b>차량번호</b>를 입력합니다.<br>
            <b>다음 예약에도 이 정보 쓰기</b>를 켜 두면 다음부터 자동으로 채워집니다.</li>
        <li><b>예약 확정</b>을 누릅니다.</li>
      </ol>
      <p>다른 자리를 보려면 <b>다른 자리 고르기</b>나 위쪽 <b>‹</b>를 누릅니다.</p>
      <div class="note"><b>동시에 같은 자리를 누른 경우</b><br>두 사람이 같은 자리·같은 시간을 동시에 예약하면 먼저 처리된 한 명만 성공합니다. 나머지 사람에게는 "방금 다른 분이 이 자리를 예약했어요"라는 안내가 나오니 다른 자리를 골라 주세요.</div>
    </div>
    ${shot('07-book', '자리 예약 화면')}
  </div>
</section>

<section>
  <h2>4. 말로 예약하기</h2>
  <div class="row">
    <div class="text">
      <p>원하는 조건을 평소 말하듯 쓰면, Claude(AI)가 날짜·시간·차량 종류를 읽고 <b>출구에서 가까운 빈 자리를 최대 3곳</b> 추천합니다.</p>
      <ol class="steps">
        <li>맨 위 입력칸에 조건을 씁니다.<br>예) <code>내일 오후 2시부터 3시간, 전기차</code></li>
        <li><b>추천</b>을 누르거나 Enter를 누릅니다.</li>
        <li>읽어 낸 조건(날짜·시간·종류)이 칩으로 표시됩니다. 맞는지 확인합니다.</li>
        <li>추천 자리를 누르면 자리 예약 화면으로 넘어갑니다. 이후는 3장과 같습니다.</li>
      </ol>
      <table>
        <tr><th>이렇게 써 보세요</th></tr>
        <tr><td>모레 9시부터 6시까지</td></tr>
        <tr><td>금요일 오전에 경차, A 구역</td></tr>
        <tr><td>오늘 3시부터 2시간 장애인 자리</td></tr>
      </table>
      <div class="note">종류를 말하지 않으면 <b>일반</b> 자리로 찾습니다. 7일 밖의 날짜는 예약할 수 없다고 안내합니다.<br>
      한 사람이 1분에 10번까지 쓸 수 있습니다. 이 칸이 보이지 않으면 회사에서 기능을 끈 것이니 배치도에서 직접 고르세요.</div>
    </div>
    ${shot('06-nl', '말로 예약 — 추천 결과')}
  </div>
</section>

<section>
  <h2>5. 내 예약 확인·취소</h2>
  <div class="row">
    <div class="text">
      <p>아래쪽 메뉴의 <b>내 예약</b>을 누르면 내가 한 예약만 보입니다.</p>
      <ul>
        <li><b>예정</b> 탭: 앞으로 쓸 예약. 괄호 안 숫자가 건수입니다.</li>
        <li><b>지난 예약</b> 탭: 이미 끝난 예약.</li>
        <li><b>배치도에서 보기</b>: 그 예약의 날짜·시간으로 배치도를 열고 자리를 강조해 보여 줍니다.</li>
      </ul>
    </div>
    ${shot('08-mine', '내 예약')}
  </div>
  <h3>예약 취소</h3>
  <div class="row">
    <div class="text">
      <ol class="steps">
        <li>취소할 예약의 <b>예약 취소</b>를 누릅니다.</li>
        <li>확인 버튼이 나오면 <b>취소하기</b>를 누릅니다. 마음이 바뀌면 <b>유지하기</b>.</li>
      </ol>
      <p>취소한 자리는 바로 다른 사람이 예약할 수 있게 됩니다. 쓰지 않을 예약은 미리 취소해 주세요.</p>
      <div class="note">다른 사람의 예약은 취소할 수 없습니다. 예약·취소 기록은 누가 언제 했는지 모두 남습니다.</div>
    </div>
    ${shot('09-cancel-confirm', '취소 확인')}
  </div>
</section>

<section>
  <h2>6. 예약 규칙과 자주 묻는 질문</h2>
  <h3>예약 규칙</h3>
  <table>
    <tr><th style="width:32%">항목</th><th>규칙</th></tr>
    <tr><td>예약할 수 있는 날짜</td><td>오늘부터 7일 안</td></tr>
    <tr><td>예약할 수 있는 시간</td><td>06:00 ~ 24:00, 30분 단위</td></tr>
    <tr><td>겹치는 예약</td><td>같은 자리·같은 날 시간이 겹치면 예약되지 않습니다. 앞 예약이 끝나는 시각에 시작하는 것(예: 9~12시 다음 12~15시)은 됩니다.</td></tr>
    <tr><td>지난 시간</td><td>이미 끝난 시간은 예약할 수 없습니다. 오늘 예약은 시작 시간을 지금 이후로 고르세요.</td></tr>
    <tr><td>취소</td><td>본인 예약만, 언제든지</td></tr>
    <tr><td>로그인 유지</td><td>12시간. 지나면 다시 로그인합니다.</td></tr>
  </table>
  <h3>자주 묻는 질문</h3>
  <table>
    <tr><th style="width:38%">질문</th><th>답변</th></tr>
    <tr><td>"이미 지난 시간이에요"라고 나와요.</td><td>오늘 날짜에서 시작 시간이 이미 지났습니다. 시간을 지금 이후로 바꾸세요.</td></tr>
    <tr><td>"방금 다른 분이 이 자리를 예약했어요"라고 나와요.</td><td>방금 다른 사람이 같은 시간에 예약했습니다. 배치도에서 다른 자리를 고르세요.</td></tr>
    <tr><td>로그인이 잠겼어요.</td><td>5번 연속 틀려서 15분 잠긴 상태입니다. 기다리거나 관리자에게 비밀번호 초기화를 요청하세요.</td></tr>
    <tr><td>비밀번호를 잊었어요.</td><td>관리자에게 초기화를 요청하면 임시 비밀번호를 받습니다. 그걸로 로그인한 뒤 새 비밀번호로 바꿉니다.</td></tr>
    <tr><td>말로 입력하는 칸이 없어요.</td><td>회사에서 기능을 켜지 않은 상태입니다. 배치도에서 직접 고르세요.</td></tr>
    <tr><td>말로 입력했는데 다른 조건으로 읽었어요.</td><td>칩에 표시된 조건을 확인하고, 날짜·시간을 숫자로 더 분명하게 다시 써 보세요. 또는 배치도에서 직접 고르세요.</td></tr>
    <tr><td>다른 사람 예약의 이름이 보이나요?</td><td>아니요. 다른 사람 예약은 "예약됨"으로만 보이고 이름·차량번호는 보이지 않습니다.</td></tr>
  </table>
</section>

<section>
  <h2>7. 관리자 안내</h2>
  <p>관리자는 서버 설정 <code>ADMIN_EMP_NOS</code>에 사번이 들어 있는 사람입니다. 관리자는 아래 일을 합니다. 명령은 서버의 <code>parking-app</code> 폴더에서 실행합니다.</p>
  <h3>직원 등록</h3>
  <pre>npm run employee -- add &lt;사번&gt; &lt;이름&gt;        # 한 명
npm run employee -- import 직원명단.csv       # 여러 명 (열: emp_no,name)
npm run employee -- list                    # 등록된 직원 보기</pre>
  <p>등록하면 <b>임시 비밀번호</b>가 화면에 한 번만 나옵니다. 어디에도 저장되지 않으니 바로 본인에게 전달하세요. 직원은 첫 로그인 때 비밀번호를 바꿉니다.</p>
  <p>API로도 등록할 수 있습니다: <code>POST /api/admin/employees</code> <code>{empNo, name, password}</code></p>
  <h3>비밀번호 초기화</h3>
  <pre>npm run employee -- reset &lt;사번&gt;</pre>
  <p>새 임시 비밀번호가 나옵니다. 그 직원의 로그인은 모두 끊기고, 다음 로그인 때 비밀번호를 바꾸게 됩니다. 잠긴 로그인도 풀립니다.</p>
  <h3>이용 기록 보기</h3>
  <p>누가 언제 로그인·예약·취소했는지는 모두 기록되고, 기록은 고치거나 지울 수 없습니다. 관리자로 로그인한 상태에서 아래 주소로 봅니다.</p>
  <pre>GET /api/audit?from=2026-12-01&amp;to=2026-12-31&amp;empNo=&amp;action=&amp;limit=200</pre>
  <table>
    <tr><th style="width:30%">기록 종류(action)</th><th>뜻</th></tr>
    <tr><td>employee_add</td><td>직원 등록</td></tr>
    <tr><td>login / login_failed / logout</td><td>로그인 성공 / 실패 / 로그아웃</td></tr>
    <tr><td>password_change / password_reset</td><td>본인 비밀번호 변경 / 관리자 초기화</td></tr>
    <tr><td>reserve / reserve_rejected</td><td>예약 / 겹침 등으로 거부된 예약 시도</td></tr>
    <tr><td>cancel / cancel_denied</td><td>취소 / 남의 예약 취소 시도</td></tr>
  </table>
</section>

<section>
  <h2>8. 설치·운영 안내 (담당자용)</h2>
  <h3>구성</h3>
  <table>
    <tr><th style="width:25%">부분</th><th>내용</th></tr>
    <tr><td>화면</td><td>React (Vite). <code>npm run build</code>로 만든 파일을 서버가 함께 제공합니다.</td></tr>
    <tr><td>서버</td><td>Node.js 22 이상 + Express. 예약 규칙과 겹침 차단은 모두 서버가 판단합니다.</td></tr>
    <tr><td>저장소</td><td>SQLite 파일 하나 (<code>data/parking.db</code>). 주차면 목록은 <code>data/주차면.csv</code>에서 읽습니다.</td></tr>
    <tr><td>말로 예약</td><td>서버가 Claude API를 부릅니다. API 키는 서버의 <code>.env</code>에만 둡니다.</td></tr>
  </table>
  <h3>처음 설치</h3>
  <pre>npm install
copy .env.example .env          # 값 채우기 (아래 표)
npm run employee -- add &lt;관리자 사번&gt; &lt;이름&gt;
npm run build
npm start                       # http://서버주소:3001</pre>
  <h3>.env 설정</h3>
  <table>
    <tr><th style="width:30%">이름</th><th>설명</th></tr>
    <tr><td>API_PORT</td><td>서버 포트. 기본 3001</td></tr>
    <tr><td>ADMIN_EMP_NOS</td><td>관리자 사번 (쉼표로 여러 명)</td></tr>
    <tr><td>ANTHROPIC_API_KEY</td><td>말로 예약용 키. 비우면 말로 입력칸이 숨겨집니다.</td></tr>
    <tr><td>CLAUDE_MODEL</td><td>말로 예약에 쓸 모델. 기본 claude-opus-5-5</td></tr>
    <tr><td>COOKIE_SECURE</td><td>HTTPS로 서비스하면 true</td></tr>
    <tr><td>TRUST_PROXY</td><td>앞단 프록시 설정. 기본 loopback</td></tr>
    <tr><td>DB_PATH / TZ</td><td>DB 파일 위치 / 시간대 (기본 Asia/Seoul)</td></tr>
  </table>
  <h3>운영 팁</h3>
  <ul>
    <li><b>백업</b>: <code>data/parking.db</code> 파일을 서버를 잠시 멈추고 복사하면 됩니다.</li>
    <li><b>주차면 변경</b>: <code>data/주차면.csv</code>를 고치고 서버를 다시 켜면 반영됩니다.</li>
    <li><b>점검</b>: <code>npm test</code>로 예약 규칙 자동 테스트를 돌릴 수 있습니다.</li>
  </ul>
</section>
</body></html>`;

fs.mkdirSync(OUT_DIR, { recursive: true });
const htmlPath = path.join(OUT_DIR, 'manual.html');
fs.writeFileSync(htmlPath, html);
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
await page.setContent(html, { waitUntil: 'load' });
const pdfPath = path.join(OUT_DIR, '주차예약-매뉴얼.pdf');
await page.pdf({
  path: pdfPath, format: 'A4', printBackground: true, preferCSSPageSize: true,
  displayHeaderFooter: true,
  headerTemplate: '<span></span>',
  footerTemplate: '<div style="width:100%;font-size:8px;color:#8a94a3;text-align:center;font-family:Malgun Gothic,sans-serif">지하 1층 주차 예약 사용 설명서 · <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
});
await browser.close();
if (!process.env.KEEP_HTML) fs.rmSync(htmlPath);
console.log(`매뉴얼: ${pdfPath}`);
