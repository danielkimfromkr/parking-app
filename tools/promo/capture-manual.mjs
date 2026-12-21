// 매뉴얼용 화면 캡처 (Playwright + Microsoft Edge). 데모 서버에서 찍는다.
//   node tools/promo/capture-manual.mjs   → docs/manual/img/*.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startDemoServer, DEMO } from './demo-server.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const IMG_DIR = path.resolve(here, '../../docs/manual/img');

export async function captureManual() {
  fs.rmSync(IMG_DIR, { recursive: true, force: true });
  fs.mkdirSync(IMG_DIR, { recursive: true });
  const server = await startDemoServer(3198);
  const browser = await chromium.launch({ channel: 'msedge' });
  const opts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR', timezoneId: 'Asia/Seoul' };
  const shots = [];
  const shoot = async (page, name, { full = false, clip } = {}) => {
    await page.waitForTimeout(350);
    const file = path.join(IMG_DIR, `${name}.png`);
    await page.screenshot({ path: file, fullPage: full, clip });
    shots.push(name);
  };
  const scrollTo = (page, sel, offset = 60) => page.evaluate(([s, o]) => {
    const el = document.querySelector(s); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - o);
  }, [sel, offset]);

  try {
    // 1. 첫 로그인 → 비밀번호 바꾸기 (신규 직원)
    {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      await page.goto(server.url);
      await page.getByLabel('사번').fill(DEMO.newcomer.empNo);
      await page.getByLabel('비밀번호').fill(DEMO.newcomer.password);
      await shoot(page, '01-login');
      await page.getByRole('button', { name: '로그인' }).click();
      await page.getByLabel('임시 비밀번호').waitFor();
      await page.getByLabel('임시 비밀번호').fill(DEMO.newcomer.password);
      await page.getByLabel('새 비밀번호', { exact: true }).fill('new-pass-1002');
      await page.getByLabel('새 비밀번호 확인').fill('new-pass-1002');
      await shoot(page, '02-change-password');
      await ctx.close();
    }

    // 2. 일반 사용 흐름
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    await page.goto(server.url);
    await page.getByLabel('사번').fill(DEMO.user.empNo);
    await page.getByLabel('비밀번호').fill(DEMO.user.password);
    await page.getByRole('button', { name: '로그인' }).click();
    await page.getByText('A 구역').first().waitFor();

    const d = new Date(server.tomorrow + 'T00:00:00');
    await page.locator('.dates button').filter({ hasText: String(d.getDate()) }).first().click();
    await shoot(page, '03-reserve-top');

    await scrollTo(page, '.legend', 70);
    await shoot(page, '04-map-a');
    await page.getByRole('tab').filter({ hasText: 'B 구역' }).click();
    await shoot(page, '05-map-b');

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('#nlq').fill('내일 오후 2시부터 3시간, 전기차');
    await page.locator('#nlgo').click();
    await page.locator('.recs .slot').first().waitFor();
    await shoot(page, '06-nl');

    await page.locator('.recs .slot').first().click();
    await page.locator('#plate').waitFor();
    await page.locator('#name').fill(DEMO.user.name);
    await page.locator('#plate').fill('12가 3456');
    await shoot(page, '07-book', { full: true });

    await page.getByRole('button', { name: '예약 확정' }).click();
    await page.getByText('예약이 확정됐어요').waitFor();
    await shoot(page, '08-mine');

    await page.getByRole('button', { name: '예약 취소' }).first().click();
    await shoot(page, '09-cancel-confirm');
    await page.getByRole('button', { name: '유지하기' }).click();

    await page.getByRole('button', { name: '배치도에서 보기' }).first().click();
    await page.waitForTimeout(500);
    await shoot(page, '10-view-on-map');
    await ctx.close();
  } finally {
    await browser.close();
    await server.close();
  }
  console.log(`캡처 ${shots.length}장: ${IMG_DIR}`);
  return shots;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await captureManual();
}
