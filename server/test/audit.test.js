import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import {
  makeApp, agentFor, loginAs, m, tomorrow, reservationBody, cancelReservation, PASSWORD, ADMIN_EMP_NO,
} from './helpers.js';

let app;
let db;
let date;

beforeEach(() => {
  ({ app, db } = makeApp());
  date = tomorrow();
});

/** audit_log 행을 action으로 골라 시간순(id 오름차순)으로 돌려준다. */
function auditRows(action) {
  return db.prepare('SELECT * FROM audit_log WHERE action = ? ORDER BY id').all(action);
}

/** 감사 행 하나를 검사: 사번·reservation_id 확인, at은 ISO 시각. */
function expectAuditRow(row, { empNo, action, reservationId }) {
  expect(row).toBeDefined();
  expect(row.emp_no).toBe(empNo);
  expect(row.action).toBe(action);
  expect(row.reservation_id ?? null).toBe(reservationId ?? null);
  expect(row.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/);
  expect(Number.isNaN(Date.parse(row.at))).toBe(false);
}

describe('감사 기록 (audit_log)', () => {
  it('관리자의 직원 등록은 employee_add 로 남고, 누가 누구를 등록했는지 적힌다', async () => {
    const admin = await agentFor(app, ADMIN_EMP_NO, '관리자');
    const res = await admin.post('/api/admin/employees').send({ empNo: 'ALICE01', name: '앨리스', password: 'temp-pass-1' });
    expect(res.status).toBe(201);
    const rows = auditRows('employee_add').filter((r) => JSON.parse(r.detail).target === 'ALICE01');
    expect(rows).toHaveLength(1);
    expectAuditRow(rows[0], { empNo: ADMIN_EMP_NO, action: 'employee_add' });
  });

  it('감사 기록은 고치거나 지울 수 없다(DB가 거부)', async () => {
    await agentFor(app, 'ALICE01', '앨리스');
    const before = db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n;
    expect(before).toBeGreaterThan(0);
    expect(() => db.prepare("UPDATE audit_log SET emp_no = 'X'").run()).toThrow(/append_only/);
    expect(() => db.prepare('DELETE FROM audit_log').run()).toThrow(/append_only/);
    expect(db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n).toBe(before);
  });

  it('로그인은 login 으로 남는다', async () => {
    await agentFor(app, 'ALICE01', '앨리스');
    const res = await request(app).post('/api/login').send({ empNo: 'ALICE01', password: PASSWORD });
    expect(res.status).toBe(200);
    const rows = auditRows('login');
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expectAuditRow(rows[rows.length - 1], { empNo: 'ALICE01', action: 'login' });
  });

  it('로그인 실패는 login_failed 로 남는다', async () => {
    await agentFor(app, 'ALICE01', '앨리스');
    const res = await request(app).post('/api/login').send({ empNo: 'ALICE01', password: 'wrong-password' });
    expect(res.status).toBe(401);
    const rows = auditRows('login_failed');
    expect(rows).toHaveLength(1);
    expectAuditRow(rows[0], { empNo: 'ALICE01', action: 'login_failed' });
  });

  it('예약은 reserve 로 남고 reservation_id가 응답 id와 같다', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const res = await alice
      .post('/api/reservations')
      .send(reservationBody({ date, slot: 'A02', start: m(9), end: m(10) }));
    expect(res.status).toBe(201);

    const rows = auditRows('reserve');
    expect(rows).toHaveLength(1);
    expectAuditRow(rows[0], { empNo: 'ALICE01', action: 'reserve', reservationId: res.body.id });
    const detail = JSON.parse(rows[0].detail);
    expect(detail).toMatchObject({ slot: 'A02', date, start: m(9), end: m(10) });
  });

  it('겹쳐서 거부된 예약은 reserve_rejected 로 남는다', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const bob = await agentFor(app, 'BOB01', '밥');
    await alice
      .post('/api/reservations')
      .send(reservationBody({ date, slot: 'A02', start: m(9), end: m(10) }));

    const res = await bob
      .post('/api/reservations')
      .send(reservationBody({ date, slot: 'A02', start: m(9, 30), end: m(10, 30) }));
    expect(res.status).toBe(409);

    const rows = auditRows('reserve_rejected');
    expect(rows).toHaveLength(1);
    // 거부된 예약은 만들어진 예약이 없으므로 reservation_id는 비어 있다.
    expectAuditRow(rows[0], { empNo: 'BOB01', action: 'reserve_rejected', reservationId: null });
  });

  it('본인 취소는 cancel 로 남고 reservation_id가 그 예약 id다', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const booked = await alice
      .post('/api/reservations')
      .send(reservationBody({ date, slot: 'A02', start: m(9), end: m(10) }));
    expect(booked.status).toBe(201);

    expect((await cancelReservation(alice, booked.body.id)).status).toBe(204);
    const rows = auditRows('cancel');
    expect(rows).toHaveLength(1);
    expectAuditRow(rows[0], { empNo: 'ALICE01', action: 'cancel', reservationId: booked.body.id });
  });

  it('타인 취소 시도는 cancel_denied 로 남고 reservation_id가 대상 예약 id다', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const bob = await agentFor(app, 'BOB01', '밥');
    const booked = await alice
      .post('/api/reservations')
      .send(reservationBody({ date, slot: 'A02', start: m(9), end: m(10) }));

    expect((await cancelReservation(bob, booked.body.id)).status).toBe(403);
    const rows = auditRows('cancel_denied');
    expect(rows).toHaveLength(1);
    expectAuditRow(rows[0], { empNo: 'BOB01', action: 'cancel_denied', reservationId: booked.body.id });
  });
});

describe('관리자 API', () => {
  it('일반 사용자의 GET /api/audit는 403', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const res = await alice.get('/api/audit');
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('forbidden');
  });

  it('관리자는 GET /api/audit를 200 최신순 목록으로 받는다', async () => {
    const admin = await agentFor(app, ADMIN_EMP_NO, '관리자');
    await agentFor(app, 'ALICE01', '앨리스');
    await request(app).post('/api/login').send({ empNo: 'ALICE01', password: 'wrong-password' });

    const res = await admin.get('/api/audit');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThanOrEqual(3);

    // 최신순: id가 내림차순이어야 한다.
    const ids = res.body.map((r) => Number(r.id));
    for (let i = 1; i < ids.length; i++) {
      expect(ids[i - 1]).toBeGreaterThan(ids[i]);
    }
    // 가장 최근 기록은 마지막에 한 로그인 실패다.
    expect(res.body[0].action).toBe('login_failed');
    expect(res.body[0].empNo).toBe('ALICE01');
  });

  it('empNo 필터는 해당 사번 기록만 돌려준다', async () => {
    const admin = await agentFor(app, ADMIN_EMP_NO, '관리자');
    await agentFor(app, 'ALICE01', '앨리스');
    await agentFor(app, 'BOB01', '밥');

    const res = await admin.get('/api/audit?empNo=ALICE01');
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThan(0);
    for (const r of res.body) expect(r.empNo).toBe('ALICE01');
  });

  it('action 필터는 해당 action 기록만 돌려준다', async () => {
    const admin = await agentFor(app, ADMIN_EMP_NO, '관리자');
    await agentFor(app, 'ALICE01', '앨리스');
    await request(app).post('/api/login').send({ empNo: 'ALICE01', password: 'wrong-password' });

    const res = await admin.get('/api/audit?action=login_failed');
    expect(res.status).toBe(200);
    expect(res.body.length).toBe(1);
    for (const r of res.body) expect(r.action).toBe('login_failed');
  });

  it('관리자가 비밀번호를 재설정하면 새 비밀번호로 로그인되고 옛 비밀번호는 안 된다', async () => {
    const admin = await agentFor(app, ADMIN_EMP_NO, '관리자');
    await agentFor(app, 'ALICE01', '앨리스');
    const newPassword = 'brand-new-pw-1';

    const res = await admin.post('/api/admin/reset-password').send({ empNo: 'ALICE01', newPassword });
    expect(res.status).toBe(204);

    const ok = await request(app).post('/api/login').send({ empNo: 'ALICE01', password: newPassword });
    expect(ok.status).toBe(200);

    const old = await request(app).post('/api/login').send({ empNo: 'ALICE01', password: PASSWORD });
    expect(old.status).toBe(401);

    expect(auditRows('password_reset').length).toBeGreaterThanOrEqual(1);
  });

  it('일반 사용자의 reset-password는 403이고 비밀번호는 바뀌지 않는다', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    await agentFor(app, 'BOB01', '밥');

    const res = await alice
      .post('/api/admin/reset-password')
      .send({ empNo: 'BOB01', newPassword: 'hacked-pw-123' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('forbidden');

    const still = await loginAs(app, 'BOB01', PASSWORD);
    expect((await still.get('/api/me')).status).toBe(200);
  });
});
