import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import {
  makeApp, agentFor, addEmployee, PASSWORD, m, dateFromNow, tomorrow, reservationBody, cancelReservation,
} from './helpers.js';

let app;
let db;
let date;

beforeEach(() => {
  ({ app, db } = makeApp());
  date = tomorrow();
});

/** 요청 본문을 만들어 POST 한다. 기본은 내일 A01 09:00~10:00. */
function book(agent, overrides = {}) {
  return agent.post('/api/reservations').send(reservationBody({ date, ...overrides }));
}

describe('예약 겹침 차단', () => {
  it.each([
    ['완전히 같은 시간', m(9), m(10)],
    ['앞이 겹침', m(8, 30), m(9, 30)],
    ['뒤가 겹침', m(9, 30), m(10, 30)],
    ['새 예약이 기존 안에 포함(앞쪽 30분)', m(9), m(9, 30)],
    ['새 예약이 기존 안에 포함(뒤쪽 30분)', m(9, 30), m(10)],
    ['새 예약이 기존을 포함', m(8, 30), m(10, 30)],
  ])('%s → 409 overlap', async (_label, start, end) => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const first = await book(alice); // 기존 예약 09:00~10:00
    expect(first.status).toBe(201);

    const res = await book(alice, { start, end });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('overlap');
  });

  it('맞닿음(기존 끝=새 시작)은 겹침이 아니므로 201', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    expect((await book(alice)).status).toBe(201); // 09:00~10:00

    const res = await book(alice, { start: m(10), end: m(11) });
    expect(res.status).toBe(201);
  });

  it('맞닿음(새 끝=기존 시작)도 겹침이 아니므로 201', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    expect((await book(alice)).status).toBe(201); // 09:00~10:00

    const res = await book(alice, { start: m(8), end: m(9) });
    expect(res.status).toBe(201);
  });

  it('같은 자리라도 다른 날짜면 201', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    expect((await book(alice)).status).toBe(201);

    const res = await book(alice, { date: dateFromNow(2) });
    expect(res.status).toBe(201);
  });

  it('같은 시간이라도 다른 자리면 201', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    expect((await book(alice, { slot: 'A02' })).status).toBe(201);

    const res = await book(alice, { slot: 'A03' });
    expect(res.status).toBe(201);
  });

  it('다른 사람이 같은 자리·겹치는 시간에 예약하면 409', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const bob = await agentFor(app, 'BOB01', '밥');
    expect((await book(alice, { slot: 'A02' })).status).toBe(201);

    const res = await book(bob, { slot: 'A02', start: m(9, 30), end: m(10, 30) });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('overlap');
  });

  it('취소한 뒤 같은 시간에 다시 예약하면 201', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const first = await book(alice);
    expect(first.status).toBe(201);

    const cancelled = await cancelReservation(alice, first.body.id);
    expect(cancelled.status).toBe(204);

    const again = await book(alice);
    expect(again.status).toBe(201);
  });
});

describe('예약 동시성', () => {
  it('같은 자리·날짜·시간에 20명이 동시에 요청하면 201은 1건, 나머지는 409, DB에도 1건만 남는다', async () => {
    const agents = [];
    for (let i = 0; i < 20; i++) {
      const empNo = `USER${String(i).padStart(2, '0')}`;
      agents.push(await agentFor(app, empNo, `사용자${i}`));
    }

    const results = await Promise.all(
      agents.map((agent) => book(agent, { slot: 'A02', start: m(14), end: m(15) })),
    );

    const created = results.filter((r) => r.status === 201);
    const rejected = results.filter((r) => r.status !== 201);
    expect(created).toHaveLength(1);
    expect(rejected).toHaveLength(19);
    for (const r of rejected) {
      expect(r.status).toBe(409);
      expect(r.body.error).toBe('overlap');
    }

    const row = db.prepare("SELECT COUNT(*) AS n FROM reservations WHERE status = 'active'").get();
    expect(Number(row.n)).toBe(1);
  });
});

describe('예약 입력 검증 (400 invalid_input)', () => {
  async function expectInvalid(pending) {
    const res = await pending;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invalid_input');
  }

  it.each([
    ['시작이 30분 단위가 아님', { start: m(9, 15), end: m(10) }],
    ['끝이 30분 단위가 아님', { start: m(9), end: m(9, 45) }],
    ['start === end', { start: m(10), end: m(10) }],
    ['start > end', { start: m(11), end: m(10) }],
    ['06:00 이전 시작', { start: m(5), end: m(6) }],
    ['24:00 초과 끝', { start: m(23, 30), end: m(24, 30) }],
    ['없는 자리 Z99', { slot: 'Z99' }],
    ['빈 이름', { name: '' }],
    ['빈 차량번호', { plate: '' }],
  ])('%s', async (_label, overrides) => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    await expectInvalid(
      alice.post('/api/reservations').send(reservationBody({ date, ...overrides })),
    );
  });

  it('7일 밖 날짜는 400', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    await expectInvalid(book(alice, { date: dateFromNow(8) }));
  });

  it('이미 지난 시간(끝 <= 지금)은 400', async () => {
    // 고정 시각을 2026-12-21 10:00 으로 두고, 같은 날 09:00~10:00 예약을 시도한다.
    const fixedNow = new Date(2026, 11, 21, 10, 0);
    const past = makeApp({ now: () => fixedNow });
    const alice = await agentFor(past.app, 'ALICE01', '앨리스');
    await expectInvalid(
      alice.post('/api/reservations').send(
        reservationBody({ date: dateFromNow(0, fixedNow), start: m(9), end: m(10) }),
      ),
    );
  });
});

describe('DB 차원의 겹침 차단 (두 번째 안전장치)', () => {
  it('API를 거치지 않고 DB에 겹치는 활성 예약을 넣어도 거부된다', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    expect((await book(alice, { slot: 'A05' })).status).toBe(201); // 09:00~10:00
    const insert = db.prepare(
      `INSERT INTO reservations (id, slot_id, date, start_min, end_min, emp_no, name, plate, status, created_at)
       VALUES (?, 'A05', ?, ?, ?, 'ALICE01', '앨리스', '12가3456', 'active', '2026-01-01T00:00:00Z')`,
    );
    expect(() => insert.run('direct-1', date, m(9, 30), m(10, 30))).toThrow(/reservation_overlap/);
    // 맞닿는 시간은 허용
    expect(() => insert.run('direct-2', date, m(10), m(11))).not.toThrow();
  });

  it('같은 DB 파일을 쓰는 서버 두 개에 동시에 요청해도 1건만 성공한다', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parking-test-'));
    const dbPath = path.join(dir, 'p.db');
    const s1 = makeApp({ dbPath });
    const s2 = makeApp({ dbPath });
    try {
      const cookies = [];
      for (let i = 0; i < 10; i++) {
        const empNo = `P${String(i).padStart(2, '0')}`;
        addEmployee(s1.app, empNo);
        const res = await request(s1.app).post('/api/login').send({ empNo, password: PASSWORD });
        cookies.push(res.headers['set-cookie'][0].split(';')[0]);
      }
      // 짝수 번째는 서버 1, 홀수 번째는 서버 2로 같은 자리·시간을 동시에 요청
      const results = await Promise.all(cookies.map((cookie, i) =>
        request((i % 2 ? s2 : s1).app).post('/api/reservations').set('Cookie', cookie)
          .send(reservationBody({ date, slot: 'B07', start: m(13), end: m(14) }))));
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(9);
      const n = s2.db.prepare("SELECT COUNT(*) AS n FROM reservations WHERE slot_id = 'B07' AND status = 'active'").get().n;
      expect(n).toBe(1);
    } finally {
      s1.db.close();
      s2.db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
