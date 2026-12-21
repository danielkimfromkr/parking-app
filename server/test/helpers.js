// 테스트 공용 헬퍼. 계약은 docs/api.md 기준이다.
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createEmployee } from '../src/auth.js';

export const PASSWORD = 'password123';
export const ADMIN_EMP_NO = 'ADM01';

/**
 * 독립 메모리 DB를 가진 앱을 만든다.
 * env는 기본값과 합쳐지고(opts.env로 덮어쓸 수 있음), 나머지 opts(parseNl, now 등)는 그대로 넘어간다.
 */
export function makeApp(opts = {}) {
  const { env = {}, ...rest } = opts;
  return createApp({
    env: { ADMIN_EMP_NOS: ADMIN_EMP_NO, ...env },
    ...rest,
  });
}

/**
 * 직원을 DB에 바로 등록한다(관리자가 등록하고 첫 비밀번호 변경까지 마친 상태).
 * mustChange: true 면 임시 비밀번호 상태로 둔다.
 */
export function addEmployee(app, empNo, name = '테스트', password = PASSWORD, { mustChange = false } = {}) {
  return createEmployee(app.locals.db, app.locals.now, { empNo, name, password, mustChange }, 'test');
}

/** 직원을 등록하고 로그인한 supertest agent를 돌려준다(쿠키가 agent에 저장됨). */
export async function agentFor(app, empNo, name = '테스트', password = PASSWORD) {
  addEmployee(app, empNo, name, password);
  return loginAs(app, empNo, password);
}

/** 이미 가입된 사번으로 로그인한 agent를 돌려준다. */
export async function loginAs(app, empNo, password = PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/login').send({ empNo, password });
  if (res.status !== 200) {
    throw new Error(`로그인 실패 ${empNo}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return agent;
}

/** 로컬 시간대 기준 YYYY-MM-DD. */
function ymd(d) {
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mo}-${da}`;
}

/** 기준 시각(기본: 지금) 로부터 days일 뒤 날짜(로컬). */
export function dateFromNow(days, now = new Date()) {
  return ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
}

/** 오늘 기준 내일 날짜 'YYYY-MM-DD'(서버 로컬 시간대). */
export function tomorrow(now = new Date()) {
  return dateFromNow(1, now);
}

/** 자정부터의 분. m(9) = 540, m(10, 30) = 630. */
export function m(h, min = 0) {
  return h * 60 + min;
}

/**
 * 예약 취소 요청. 서버는 DELETE에 X-Requested-With 헤더를 요구할 수 있어(CSRF 방어) 항상 붙인다.
 */
export function cancelReservation(agent, id) {
  return agent.delete(`/api/reservations/${id}`).set('X-Requested-With', 'parking-app');
}

/** 예약 요청 본문. 기본값은 내일 09:00~10:00, A01 자리. */
export function reservationBody(overrides = {}) {
  return {
    slot: 'A01',
    date: tomorrow(),
    start: m(9),
    end: m(10),
    name: '홍길동',
    plate: '12가3456',
    ...overrides,
  };
}
