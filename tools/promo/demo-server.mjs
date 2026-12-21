// 소개영상·매뉴얼 촬영용 데모 서버. 실제 DB(data/parking.db)는 건드리지 않고 임시 DB를 새로 만든다.
// - 데모 직원과 다른 사람 예약 몇 건을 미리 넣는다.
// - API 키 없이도 '말로 예약' 화면을 보여 주기 위해, Claude 대신 정해진 답을 돌려주는 대역을 쓴다.
//   (실제 서비스에서는 .env 의 ANTHROPIC_API_KEY 로 Claude 가 문장을 읽는다)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TZ = process.env.TZ || 'Asia/Seoul';
const { createApp } = await import('../../server/src/app.js');
const { createEmployee } = await import('../../server/src/auth.js');
const { createReservation } = await import('../../server/src/reservations.js');

export const DEMO = {
  user: { empNo: 'D1001', name: '김하늘', password: 'demo-pass-1001' },
  newcomer: { empNo: 'D1002', name: '이바다', password: 'temp-pass-1002' }, // 첫 로그인 화면용
  others: [
    { empNo: 'D2001', name: '박서준', password: 'demo-pass-2001' },
    { empNo: 'D2002', name: '최유나', password: 'demo-pass-2002' },
  ],
};

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function startDemoServer(port = 3199) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parking-demo-'));
  const now = () => new Date();
  const t = new Date();
  const tomorrow = ymd(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1));

  const { app, db } = createApp({
    dbPath: path.join(dir, 'demo.db'),
    env: { ADMIN_EMP_NOS: 'D9000' },
    // Claude 대역: "내일 오후 2시부터 3시간, 전기차" 를 읽은 결과
    parseNl: async () => ({ date: tomorrow, start: '14:00', end: null, durationHours: 3, type: '전기차', zone: null }),
  });

  createEmployee(db, now, { ...DEMO.user, mustChange: false }, 'demo');
  createEmployee(db, now, { ...DEMO.newcomer, mustChange: true }, 'demo');
  for (const o of DEMO.others) createEmployee(db, now, { ...o, mustChange: false }, 'demo');

  // 내일, 다른 사람들 예약: 배치도에 '예약됨' 자리가 보이게
  const taken = [
    ['A01', 540, 1080, 0], ['A03', 480, 1140, 1], ['A06', 600, 960, 0], ['A07', 540, 1080, 1],
    ['A12', 540, 1200, 0], ['A15', 720, 1080, 1], ['B02', 540, 1080, 0], ['B05', 600, 1020, 1],
    ['B14', 780, 1080, 0], ['B11', 540, 900, 1],
  ];
  for (const [slot, start, end, who] of taken) {
    const o = DEMO.others[who];
    createReservation(db, now, { empNo: o.empNo }, { slot, date: tomorrow, start, end, name: o.name, plate: who ? '34나 5678' : '56다 7890' });
  }

  const server = await new Promise((resolve) => { const s = app.listen(port, () => resolve(s)); });
  return {
    url: `http://localhost:${port}`,
    tomorrow,
    db,
    async close() {
      await new Promise((r) => server.close(r));
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
