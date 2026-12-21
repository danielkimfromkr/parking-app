import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import {
  makeApp, agentFor, addEmployee, loginAs, PASSWORD, ADMIN_EMP_NO, tomorrow, reservationBody,
} from './helpers.js';

let app;
let db;

beforeEach(() => {
  ({ app, db } = makeApp());
});

describe('직원 등록은 관리자만', () => {
  it('스스로 가입하는 API는 없다 (남의 사번을 먼저 차지할 수 없음)', async () => {
    const res = await request(app).post('/api/register').send({ empNo: 'BOSS01', name: '사칭', password: PASSWORD });
    expect(res.status).toBe(404);
    expect(db.prepare('SELECT COUNT(*) AS n FROM employees').get().n).toBe(0);
  });

  it('관리자는 POST /api/admin/employees 로 직원을 등록한다(201)', async () => {
    const admin = await agentFor(app, ADMIN_EMP_NO, '관리자');
    const res = await admin.post('/api/admin/employees').send({ empNo: 'ALICE01', name: '앨리스', password: 'temp-pass-1' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ empNo: 'ALICE01', name: '앨리스' });
  });

  it('일반 직원의 직원 등록은 403', async () => {
    const alice = await agentFor(app, 'ALICE01', '앨리스');
    const res = await alice.post('/api/admin/employees').send({ empNo: 'BOB01', name: '밥', password: 'temp-pass-1' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('forbidden');
  });

  it('같은 사번을 다시 등록하면 409 already_registered', async () => {
    const admin = await agentFor(app, ADMIN_EMP_NO, '관리자');
    addEmployee(app, 'ALICE01');
    const res = await admin.post('/api/admin/employees').send({ empNo: 'ALICE01', name: '다른이름', password: PASSWORD });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('already_registered');
  });

  it.each([
    ['사번 2자(너무 짧음)', { empNo: 'AB', name: '앨리스', password: PASSWORD }],
    ['사번에 특수문자', { empNo: 'AL-ICE', name: '앨리스', password: PASSWORD }],
    ['사번 21자(너무 김)', { empNo: 'A'.repeat(21), name: '앨리스', password: PASSWORD }],
    ['비밀번호 7자(짧음)', { empNo: 'ALICE01', name: '앨리스', password: 'short07' }],
  ])('%s → 400 invalid_input', async (_label, body) => {
    const admin = await agentFor(app, ADMIN_EMP_NO, '관리자');
    const res = await admin.post('/api/admin/employees').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invalid_input');
  });
});

describe('첫 로그인 비밀번호 변경', () => {
  it('임시 비밀번호로 들어오면 비밀번호를 바꾸기 전에는 예약 API가 403 password_change_required', async () => {
    addEmployee(app, 'ALICE01', '앨리스', 'temp-pass-1', { mustChange: true });
    const alice = request.agent(app);
    const login = await alice.post('/api/login').send({ empNo: 'ALICE01', password: 'temp-pass-1' });
    expect(login.status).toBe(200);
    expect(login.body.mustChangePassword).toBe(true);

    const blocked = await alice.get('/api/slots');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error).toBe('password_change_required');
    expect((await alice.get('/api/me')).body.mustChangePassword).toBe(true);

    const changed = await alice.post('/api/password').send({ currentPassword: 'temp-pass-1', newPassword: 'my-own-pass-9' });
    expect(changed.status).toBe(204);
    expect((await alice.get('/api/slots')).status).toBe(200);
    expect((await request(app).post('/api/login').send({ empNo: 'ALICE01', password: 'temp-pass-1' })).status).toBe(401);
    expect((await request(app).post('/api/login').send({ empNo: 'ALICE01', password: 'my-own-pass-9' })).status).toBe(200);
  });

  it('지금 비밀번호가 틀리면 바뀌지 않는다', async () => {
    const alice = await agentFor(app, 'ALICE01');
    const res = await alice.post('/api/password').send({ currentPassword: 'wrong-password', newPassword: 'my-own-pass-9' });
    expect(res.status).toBe(400);
    expect((await request(app).post('/api/login').send({ empNo: 'ALICE01', password: PASSWORD })).status).toBe(200);
  });

  it('비밀번호를 바꾸면 다른 기기의 로그인은 끊기고 지금 기기는 유지된다', async () => {
    const pc = await agentFor(app, 'ALICE01');
    const phone = await loginAs(app, 'ALICE01');
    expect((await pc.post('/api/password').send({ currentPassword: PASSWORD, newPassword: 'my-own-pass-9' })).status).toBe(204);
    expect((await pc.get('/api/me')).status).toBe(200);
    expect((await phone.get('/api/me')).status).toBe(401);
  });
});

describe('로그인', () => {
  it('맞는 사번·비밀번호로 로그인하면 200 과 {empNo,name}', async () => {
    addEmployee(app, 'ALICE01', '앨리스');
    const res = await request(app).post('/api/login').send({ empNo: 'ALICE01', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ empNo: 'ALICE01', name: '앨리스', mustChangePassword: false });
    expect(res.headers['set-cookie']?.some((c) => c.startsWith('sid='))).toBe(true);
  });

  it('틀린 비밀번호는 401 invalid_credentials', async () => {
    addEmployee(app, 'ALICE01');
    const res = await request(app).post('/api/login').send({ empNo: 'ALICE01', password: 'wrong-password' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('invalid_credentials');
  });

  it('없는 사번은 401 invalid_credentials', async () => {
    const res = await request(app).post('/api/login').send({ empNo: 'NOBODY1', password: PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('invalid_credentials');
  });

  it('연속 5회 실패 후에는 맞는 비밀번호도 423 locked', async () => {
    addEmployee(app, 'ALICE01');
    const wrong = () => request(app).post('/api/login').send({ empNo: 'ALICE01', password: 'wrong-password' });

    for (let i = 1; i <= 4; i++) {
      expect((await wrong()).status).toBe(401);
    }
    // 5번째 실패는 401 이거나 이미 잠금(423)일 수 있다.
    expect([401, 423]).toContain((await wrong()).status);

    const locked = await request(app).post('/api/login').send({ empNo: 'ALICE01', password: PASSWORD });
    expect(locked.status).toBe(423);
    expect(locked.body.error).toBe('locked');
  });

  it('다른 곳(IP)에서 내 사번으로 5번 틀려도 내 자리에서는 로그인된다', async () => {
    addEmployee(app, 'ALICE01');
    for (let i = 0; i < 5; i++) {
      await request(app).post('/api/login').set('X-Forwarded-For', '10.0.0.99')
        .send({ empNo: 'ALICE01', password: 'wrong-password' });
    }
    const attacker = await request(app).post('/api/login').set('X-Forwarded-For', '10.0.0.99')
      .send({ empNo: 'ALICE01', password: PASSWORD });
    expect(attacker.status).toBe(423);

    const owner = await request(app).post('/api/login').set('X-Forwarded-For', '10.0.0.5')
      .send({ empNo: 'ALICE01', password: PASSWORD });
    expect(owner.status).toBe(200);
  });

  it('잠금 후 15분이 지나면 다시 로그인할 수 있다(가변 시계)', async () => {
    let clock = new Date(2026, 11, 21, 10, 0, 0);
    const timed = makeApp({ now: () => clock });
    addEmployee(timed.app, 'ALICE01');
    const wrong = () => request(timed.app).post('/api/login').send({ empNo: 'ALICE01', password: 'wrong-password' });
    for (let i = 0; i < 5; i++) await wrong();

    const login = () => request(timed.app).post('/api/login').send({ empNo: 'ALICE01', password: PASSWORD });
    expect((await login()).status).toBe(423);

    // 14분 뒤에도 아직 잠겨 있다.
    clock = new Date(clock.getTime() + 14 * 60 * 1000);
    expect((await login()).status).toBe(423);

    // 15분을 넘기면 풀린다.
    clock = new Date(clock.getTime() + 60 * 1000 + 1000);
    expect((await login()).status).toBe(200);
  });
});

describe('비밀번호 저장', () => {
  it('비밀번호는 평문이 아니라 해시로 저장된다', async () => {
    addEmployee(app, 'ALICE01');
    const row = db.prepare('SELECT pw_hash FROM employees WHERE emp_no = ?').get('ALICE01');
    expect(row).toBeDefined();
    expect(typeof row.pw_hash).toBe('string');
    expect(row.pw_hash.length).toBeGreaterThan(0);
    expect(row.pw_hash).not.toContain(PASSWORD);
  });
});

describe('세션', () => {
  it('세션 쿠키 원문은 DB에 저장되지 않는다(해시만)', async () => {
    addEmployee(app, 'ALICE01');
    const res = await request(app).post('/api/login').send({ empNo: 'ALICE01', password: PASSWORD });
    const token = res.headers['set-cookie'][0].split(';')[0].slice('sid='.length);
    const rows = db.prepare('SELECT token_hash FROM sessions').all();
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).not.toBe(token);
  });

  it('로그아웃하면 그 쿠키를 다시 써도 401 (서버에서 세션을 지운다)', async () => {
    addEmployee(app, 'ALICE01');
    const login = await request(app).post('/api/login').send({ empNo: 'ALICE01', password: PASSWORD });
    const cookie = login.headers['set-cookie'][0].split(';')[0];
    expect((await request(app).get('/api/me').set('Cookie', cookie)).status).toBe(200);

    expect((await request(app).post('/api/logout').set('Cookie', cookie)).status).toBe(204);
    expect((await request(app).get('/api/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('관리자가 비밀번호를 초기화하면 그 직원의 기존 로그인은 끊긴다', async () => {
    const admin = await agentFor(app, ADMIN_EMP_NO, '관리자');
    const alice = await agentFor(app, 'ALICE01');
    expect((await admin.post('/api/admin/reset-password').send({ empNo: 'ALICE01', newPassword: 'temp-pass-2' })).status).toBe(204);
    expect((await alice.get('/api/me')).status).toBe(401);
  });

  it('12시간이 지나면 세션이 만료된다', async () => {
    let clock = new Date(2026, 11, 21, 8, 0, 0);
    const timed = makeApp({ now: () => clock });
    const alice = await agentFor(timed.app, 'ALICE01');
    expect((await alice.get('/api/me')).status).toBe(200);
    clock = new Date(clock.getTime() + 12 * 60 * 60 * 1000 + 1000);
    expect((await alice.get('/api/me')).status).toBe(401);
  });

  it('위조한 쿠키는 401', async () => {
    const res = await request(app).get('/api/me').set('Cookie', 'sid=not-a-real-session');
    expect(res.status).toBe(401);
  });
});

describe('미로그인 접근 차단', () => {
  it('로그인하지 않으면 주요 API가 모두 401', async () => {
    const date = tomorrow();
    const anon = request(app);

    const me = await anon.get('/api/me');
    expect(me.status).toBe(401);
    expect(me.body.error).toBe('unauthorized');

    const slots = await anon.get('/api/slots');
    expect(slots.status).toBe(401);
    expect(slots.body.error).toBe('unauthorized');

    const avail = await anon.get(`/api/availability?date=${date}`);
    expect(avail.status).toBe(401);
    expect(avail.body.error).toBe('unauthorized');

    const create = await anon.post('/api/reservations').send(reservationBody({ date }));
    expect(create.status).toBe(401);
    expect(create.body.error).toBe('unauthorized');
  });

  it('로그아웃 후에는 /api/me가 401', async () => {
    const alice = await agentFor(app, 'ALICE01');
    expect((await alice.get('/api/me')).status).toBe(200);

    const out = await alice.post('/api/logout');
    expect(out.status).toBe(204);

    const me = await alice.get('/api/me');
    expect(me.status).toBe(401);
  });
});
