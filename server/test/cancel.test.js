import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { makeApp, agentFor, m, tomorrow, reservationBody, cancelReservation } from './helpers.js';

let app;
let db;
let date;

beforeEach(() => {
  ({ app, db } = makeApp());
  date = tomorrow();
});

/** 예약을 하나 만들고 응답 본문(id 포함)을 돌려준다. */
async function reserve(agent, overrides = {}) {
  const res = await agent
    .post('/api/reservations')
    .send(reservationBody({ date, start: m(9), end: m(10), ...overrides }));
  expect(res.status).toBe(201);
  return res.body;
}

describe('본인 예약 취소', () => {
  it('본인이 취소하면 204, mine 목록과 availability에서 사라진다', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const booked = await reserve(alice, { slot: 'A02' });

    const cancelled = await cancelReservation(alice, booked.id);
    expect(cancelled.status).toBe(204);

    const mine = await alice.get('/api/reservations/mine');
    expect(mine.status).toBe(200);
    expect(mine.body.map((r) => r.id)).not.toContain(booked.id);

    const avail = await alice.get(`/api/availability?date=${date}`);
    expect(avail.status).toBe(200);
    const stillThere = avail.body.some((e) => e.slot === 'A02' && e.start === m(9));
    expect(stillThere).toBe(false);
  });

  it('타인이 취소하려 하면 403 forbidden이고 예약은 그대로 활성', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const bob = await agentFor(app, 'BOB01', '밥');
    const booked = await reserve(alice, { slot: 'A02' });

    const res = await cancelReservation(bob, booked.id);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('forbidden');

    const mine = await alice.get('/api/reservations/mine');
    expect(mine.body.map((r) => r.id)).toContain(booked.id);

    const row = db.prepare('SELECT status FROM reservations WHERE id = ?').get(booked.id);
    expect(row.status).toBe('active');
  });

  it('없는 id를 취소하면 404 not_found', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const res = await cancelReservation(alice, 'no-such-reservation-id');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not_found');
  });

  it('본인이 이미 취소한 예약을 다시 취소하면 204(멱등)', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const booked = await reserve(alice);
    expect((await cancelReservation(alice, booked.id)).status).toBe(204);

    const again = await cancelReservation(alice, booked.id);
    expect(again.status).toBe(204);
  });

  it('미로그인 상태에서 취소하면 401', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const booked = await reserve(alice);

    const res = await request(app)
      .delete(`/api/reservations/${booked.id}`)
      .set('X-Requested-With', 'parking-app');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('unauthorized');
  });
});

describe('availability 공개 범위', () => {
  it('타인 예약은 mine:false, 이름·차량번호·사번·reservationId가 없다', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const bob = await agentFor(app, 'BOB01', '밥');
    await reserve(alice, { slot: 'A02', name: '앨리스', plate: '11가1111' });

    const res = await bob.get(`/api/availability?date=${date}`);
    expect(res.status).toBe(200);
    const entry = res.body.find((e) => e.slot === 'A02');
    expect(entry).toBeDefined();
    expect(entry.mine).toBe(false);
    expect(entry).not.toHaveProperty('name');
    expect(entry).not.toHaveProperty('plate');
    expect(entry).not.toHaveProperty('empNo');
    expect(entry).not.toHaveProperty('reservationId');
    expect(JSON.stringify(entry)).not.toContain('앨리스');
    expect(JSON.stringify(entry)).not.toContain('11가1111');
  });

  it('내 예약은 mine:true이고 reservationId가 예약 id와 같다', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const booked = await reserve(alice, { slot: 'A02' });

    const res = await alice.get(`/api/availability?date=${date}`);
    expect(res.status).toBe(200);
    const entry = res.body.find((e) => e.slot === 'A02');
    expect(entry).toBeDefined();
    expect(entry.mine).toBe(true);
    expect(entry.reservationId).toBe(booked.id);
  });
});
