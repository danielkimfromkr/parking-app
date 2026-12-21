// 30초 소개영상 녹화 (Playwright + 이 PC의 Microsoft Edge).
//   node tools/promo/record-video.mjs        → docs/intro.webm
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startDemoServer, DEMO } from './demo-server.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '../../docs');
const tmpDir = path.join(outDir, '.video-tmp');
const SIZE = { width: 390, height: 844 };

// 화면 위에 자막·제목 카드를 띄우는 도우미(페이지 안에 심는다)
const OVERLAY = () => {
  const css = `
  #pv-cap{position:fixed;left:14px;right:14px;bottom:96px;z-index:99999;background:rgba(17,24,39,.86);color:#fff;
    font:700 19px/1.45 'Malgun Gothic','Apple SD Gothic Neo',sans-serif;padding:14px 16px;border-radius:16px;
    text-align:center;opacity:0;transform:translateY(10px);transition:opacity .35s,transform .35s;pointer-events:none}
  #pv-cap.on{opacity:1;transform:none}
  #pv-cap small{display:block;font-weight:500;font-size:14.5px;opacity:.85;margin-top:3px}
  #pv-card{position:fixed;inset:0;z-index:100000;background:linear-gradient(160deg,#3C75BA,#24528A);color:#fff;
    display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:30px;
    font-family:'Malgun Gothic','Apple SD Gothic Neo',sans-serif;opacity:0;transition:opacity .45s;pointer-events:none}
  #pv-card.on{opacity:1}
  #pv-card .k{font-size:15px;letter-spacing:.08em;opacity:.8;margin-bottom:14px}
  #pv-card h1{font-size:34px;line-height:1.3;margin:0 0 14px}
  #pv-card p{font-size:17px;line-height:1.6;margin:0;opacity:.95}
  #pv-card ul{list-style:none;padding:0;margin:18px 0 0;font-size:17px;line-height:2}
  #pv-card .p{display:inline-block;margin-top:22px;background:#fff;color:#24528A;font-weight:800;border-radius:999px;padding:8px 18px;font-size:15px}
  #pv-tap{position:fixed;z-index:99998;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;
    background:rgba(60,117,186,.35);border:2px solid rgba(60,117,186,.9);pointer-events:none;opacity:0;transition:opacity .2s}`;
  const ensure = () => {
    if (document.getElementById('pv-cap')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    for (const id of ['pv-cap', 'pv-card', 'pv-tap']) { const d = document.createElement('div'); d.id = id; document.body.appendChild(d); }
  };
  window.__pv = {
    cap(html) { ensure(); const c = document.getElementById('pv-cap'); if (!html) { c.classList.remove('on'); return; } c.innerHTML = html; c.classList.add('on'); },
    card(html) { ensure(); const c = document.getElementById('pv-card'); if (!html) { c.classList.remove('on'); return; } c.innerHTML = html; c.classList.add('on'); },
    tap(x, y) { ensure(); const t = document.getElementById('pv-tap'); t.style.left = x + 'px'; t.style.top = y + 'px'; t.style.opacity = 1; setTimeout(() => { t.style.opacity = 0; }, 350); },
  };
};

export async function recordVideo() {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  const server = await startDemoServer(3199);
  const browser = await chromium.launch({ channel: 'msedge' });
  const context = await browser.newContext({
    viewport: SIZE, deviceScaleFactor: 1, locale: 'ko-KR', timezoneId: 'Asia/Seoul',
    recordVideo: { dir: tmpDir, size: SIZE },
  });
  await context.addInitScript(OVERLAY);
  const page = await context.newPage();
  const started = Date.now();
  const wait = (ms) => page.waitForTimeout(ms);
  // PROMO_SNAP_DIR 이 있으면 장면마다 스크린샷을 남긴다(영상 점검용)
  let snapN = 0;
  const snap = async () => {
    if (!process.env.PROMO_SNAP_DIR) return;
    fs.mkdirSync(process.env.PROMO_SNAP_DIR, { recursive: true });
    await page.screenshot({ path: path.join(process.env.PROMO_SNAP_DIR, `s${String(++snapN).padStart(2, '0')}.png`) });
  };
  const cap = async (html) => { await page.evaluate((h) => window.__pv.cap(h), html); if (html) { await wait(400); await snap(); } };
  const card = async (html) => { await page.evaluate((h) => window.__pv.card(h), html); if (html) { await wait(500); await snap(); } };
  // 누르는 곳을 잠깐 동그라미로 보여 주고 누른다
  const tap = async (locator) => {
    await locator.scrollIntoViewIfNeeded();
    const b = await locator.boundingBox();
    if (b) await page.evaluate(([x, y]) => window.__pv.tap(x, y), [b.x + b.width / 2, b.y + b.height / 2]);
    await wait(180);
    await locator.click();
  };

  try {
    await page.goto(server.url);
    await page.getByLabel('사번').waitFor();

    // 0~3초: 제목
    await card(`<div class="k">사내 지하 1층</div><h1>주차 예약,<br>이제 앱으로</h1><p>빈 자리 확인부터 예약·취소까지<br>휴대폰에서 바로</p>`);
    await wait(2800);
    await card('');
    await wait(400);

    // 3~7초: 사번 로그인
    await cap('사번과 비밀번호로 로그인');
    await page.getByLabel('사번').pressSequentially(DEMO.user.empNo, { delay: 70 });
    await page.getByLabel('비밀번호').pressSequentially(DEMO.user.password, { delay: 25 });
    await tap(page.getByRole('button', { name: '로그인' }));
    await page.getByText('A 구역').first().waitFor();

    // 7~12초: 배치도
    const d = new Date(server.tomorrow + 'T00:00:00');
    await tap(page.locator('.dates button').filter({ hasText: String(d.getDate()) }).first());
    await cap('빈 자리와 출구까지 거리를 한눈에<small>회색 빗금은 이미 예약된 자리예요</small>');
    await wait(1200);
    // 구역 탭이 화면 위쪽에 오게 내려서 배치도가 자막에 가리지 않게
    await page.evaluate(() => { const z = document.querySelector('.zones'); window.scrollTo({ top: z.getBoundingClientRect().top + window.scrollY - 64, behavior: 'smooth' }); });
    await wait(1700);
    await snap();
    await tap(page.getByRole('tab').filter({ hasText: 'B 구역' }));
    await wait(1300);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
    await wait(600);

    // 12~18초: 말로 예약
    await cap('말로 하면 빈 자리를 추천해 드려요');
    await page.locator('#nlq').click();
    await page.locator('#nlq').pressSequentially('내일 오후 2시부터 3시간, 전기차', { delay: 55 });
    await tap(page.locator('#nlgo'));
    await page.locator('.recs .slot').first().waitFor();
    await cap('조건을 읽고 출구에서 가까운 빈 자리 3곳');
    await page.evaluate(() => { const z = document.querySelector('.nl'); window.scrollTo({ top: z.getBoundingClientRect().top + window.scrollY - 64, behavior: 'smooth' }); });
    await wait(2000);
    await snap();

    // 18~24초: 예약 확정
    await tap(page.locator('.recs .slot').first());
    await page.locator('#plate').waitFor();
    await cap('이름과 차량번호만 넣고 예약 확정');
    await page.locator('#name').fill('');
    await page.locator('#name').pressSequentially(DEMO.user.name, { delay: 60 });
    await page.locator('#plate').pressSequentially('12가 3456', { delay: 60 });
    await tap(page.getByRole('button', { name: '예약 확정' }));
    await page.getByText('예약이 확정됐어요').waitFor();

    // 24~27초: 내 예약
    await cap('내 예약에서 확인하고 언제든 취소');
    await wait(1500);
    await tap(page.getByRole('button', { name: '예약 취소' }).first());
    await wait(1300);
    await tap(page.getByRole('button', { name: '유지하기' }));
    await cap('');

    // 남은 시간을 끝 카드로 채워 30초에 맞춘다
    await card(`<h1>안심하고 쓰는<br>주차 예약</h1><ul><li>✔ 겹치는 예약은 서버가 자동 차단</li><li>✔ 사번 로그인 · 본인 예약만 취소</li><li>✔ 예약·취소 기록 보관</li></ul><span class="p">지하 1층 주차 예약</span>`);
    const left = 30_000 - (Date.now() - started) - 300;
    await wait(Math.max(2500, left));
  } finally {
    const video = page.video();
    await context.close();
    await browser.close();
    await server.close();
    const src = await video.path();
    const dest = path.join(outDir, 'intro.webm');
    fs.copyFileSync(src, dest);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    console.log(`영상: ${dest} (${((Date.now() - started) / 1000).toFixed(1)}초 분량)`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await recordVideo();
}
