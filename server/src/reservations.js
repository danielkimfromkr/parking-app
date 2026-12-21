import crypto from 'node:crypto';
import { tx, isOverlapError } from './db.js';
import { record } from './audit.js';
import { HttpError, bad } from './errors.js';

export const DAYS = 7;
const MIN_START = 360;   // 06:00
const MAX_END = 1440;    // 24:00
const STEP = 30;
export const TYPES = ['일반', '경차', '전기차', '장애인'];

export const dateKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function validDays(now) {
  const base = now();
  return Array.from({ length: DAYS }, (_, i) => dateKey(new Date(base.getFullYear(), base.getMonth(), base.getDate() + i)));
}

function parseDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
}

const isStep = (n) => Number.isInteger(n) && n % STEP === 0;

/** 시간 범위 검증. 통과하면 그대로, 아니면 400. */
export function checkRange(date, start, end, now) {
  const dt = parseDate(date);
  if (!dt) throw bad('날짜 형식이 올바르지 않아요.');
  if (!validDays(now).includes(date)) throw bad(`예약은 오늘부터 ${DAYS}일 안의 날짜만 할 수 있어요.`);
  if (!isStep(start) || !isStep(end)) throw bad('시간은 30분 단위로 정해 주세요.');
  if (start < MIN_START || end > MAX_END || start >= end) throw bad('시간 범위가 올바르지 않아요. (06:00~24:00, 시작이 종료보다 빨라야 해요)');
  const endTs = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), 0, end).getTime();
  if (endTs <= now().getTime()) throw bad('이미 지난 시간은 예약할 수 없어요.');
}

function cleanText(v, max, label) {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max) throw bad(`${label}을(를) 1~${max}자로 입력해 주세요.`);
  return v.trim();
}

/**
 * 예약 생성. BEGIN IMMEDIATE 트랜잭션 안에서 '겹침 확인 + 저장'을 한 번에 하므로
 * 동시에 요청해도 같은 자리·날짜에 시간이 겹치는 활성 예약은 하나만 만들어진다.
 */
export function createReservation(db, now, user, body) {
  const b = body && typeof body === 'object' ? body : {};
  const { slot, date, start, end } = b;
  const name = cleanText(b.name, 30, '이름');
  const plate = cleanText(b.plate, 20, '차량번호');
  checkRange(date, start, end, now);
  if (typeof slot !== 'string') throw bad('자리를 선택해 주세요.');

  const rejected = () => tx(db, () => {
    record(db, now(), { empNo: user.empNo, action: 'reserve_rejected', detail: { slot, date, start, end, reason: 'overlap' } });
    return { conflict: true };
  });
  try {
    return insertReservation(db, now, user, { slot, date, start, end, name, plate });
  } catch (e) {
    // DB 트리거가 막은 경우(두 번째 안전장치)도 같은 409로 돌려준다
    if (isOverlapError(e)) return rejected();
    throw e;
  }
}

function insertReservation(db, now, user, { slot, date, start, end, name, plate }) {
  return tx(db, () => {
    if (!db.prepare('SELECT 1 FROM slots WHERE id = ?').get(slot)) throw bad('없는 자리예요.');
    const clash = db.prepare(
      `SELECT id FROM reservations WHERE slot_id = ? AND date = ? AND status = 'active' AND start_min < ? AND ? < end_min LIMIT 1`,
    ).get(slot, date, end, start);
    if (clash) {
      record(db, now(), { empNo: user.empNo, action: 'reserve_rejected', detail: { slot, date, start, end, reason: 'overlap' } });
      return { conflict: true };
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO reservations (id, slot_id, date, start_min, end_min, emp_no, name, plate, status, created_at)
       VALUES (?,?,?,?,?,?,?,?, 'active', ?)`,
    ).run(id, slot, date, start, end, user.empNo, name, plate, now().toISOString());
    record(db, now(), { empNo: user.empNo, action: 'reserve', reservationId: id, detail: { slot, date, start, end } });
    return { reservation: { id, slot, date, start, end, name, plate } };
  });
}

/** 본인 예약만 취소. 행은 지우지 않고 status만 바꾼다. 결과: 'ok' | 'forbidden' | 'not_found' */
export function cancelReservation(db, now, user, id) {
  return tx(db, () => {
    const r = db.prepare('SELECT id, emp_no, slot_id, date, start_min, end_min, status FROM reservations WHERE id = ?').get(String(id));
    if (!r) return 'not_found';
    if (r.emp_no !== user.empNo) {
      record(db, now(), { empNo: user.empNo, action: 'cancel_denied', reservationId: r.id, detail: { owner: r.emp_no } });
      return 'forbidden';
    }
    if (r.status === 'active') {
      db.prepare(`UPDATE reservations SET status = 'cancelled', cancelled_at = ? WHERE id = ?`).run(now().toISOString(), r.id);
      record(db, now(), { empNo: user.empNo, action: 'cancel', reservationId: r.id,
        detail: { slot: r.slot_id, date: r.date, start: r.start_min, end: r.end_min } });
    }
    return 'ok';
  });
}

export function listMine(db, user) {
  return db.prepare(
    `SELECT id, slot_id, date, start_min, end_min, name, plate FROM reservations
     WHERE emp_no = ? AND status = 'active' ORDER BY date, start_min`,
  ).all(user.empNo).map((r) => ({ id: r.id, slot: r.slot_id, date: r.date, start: r.start_min, end: r.end_min, name: r.name, plate: r.plate }));
}

/** 날짜별 점유 구간. 타인 예약에는 신원 정보를 넣지 않는다. */
export function availability(db, user, date) {
  if (!parseDate(date)) throw bad('날짜 형식이 올바르지 않아요.');
  return db.prepare(
    `SELECT id, slot_id, date, start_min, end_min, emp_no FROM reservations WHERE date = ? AND status = 'active' ORDER BY slot_id, start_min`,
  ).all(date).map((r) => {
    const mine = r.emp_no === user.empNo;
    const o = { slot: r.slot_id, date: r.date, start: r.start_min, end: r.end_min, mine };
    if (mine) o.reservationId = r.id;
    return o;
  });
}

export function listSlots(db) {
  return db.prepare('SELECT id, zone, type, distance_m FROM slots ORDER BY id').all()
    .map((s) => ({ id: s.id, zone: s.zone, type: s.type, distance: s.distance_m }));
}

/** 조건에 맞는 빈 자리를 출구 거리 오름차순으로 최대 3개. */
export function recommend(db, { date, start, end, type, zone }) {
  const busy = db.prepare(
    `SELECT DISTINCT slot_id FROM reservations WHERE date = ? AND status = 'active' AND start_min < ? AND ? < end_min`,
  ).all(date, end, start).map((r) => r.slot_id);
  return listSlots(db)
    .filter((s) => s.type === type && (!zone || s.zone === zone) && !busy.includes(s.id))
    .sort((a, b) => a.distance - b.distance || (a.id < b.id ? -1 : 1))
    .slice(0, 3);
}

/** 모델이 준 원본 조건을 검증·정규화한다(MVP의 applyNL과 같은 규칙). */
export function normalizeCriteria(raw, now) {
  const fail = () => new HttpError(400, 'nl_parse_failed', '조건을 읽지 못했어요. 다시 말해 주시거나 직접 골라 주세요.');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw fail();
  const isHHMM = (v) => typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v);
  const okNullable = (v, test) => v === null || v === undefined || test(v);
  if (!okNullable(raw.date, (v) => typeof v === 'string' && !!parseDate(v))
    || !okNullable(raw.start, isHHMM) || !okNullable(raw.end, isHHMM)
    || !okNullable(raw.durationHours, (v) => typeof v === 'number' && Number.isFinite(v))
    || !okNullable(raw.type, (v) => TYPES.includes(v))
    || !okNullable(raw.zone, (v) => v === 'A' || v === 'B')) throw fail();

  const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  const days = validDays(now);
  const date = raw.date ?? days[0];
  if (!days.includes(date)) throw new HttpError(400, 'out_of_range', `예약은 오늘부터 ${DAYS}일 안의 날짜만 할 수 있어요.`);
  const nowMin = now().getHours() * 60 + now().getMinutes();
  let s = raw.start != null ? toMin(raw.start) : Math.ceil(nowMin / STEP) * STEP;
  let e;
  if (raw.end != null) e = toMin(raw.end);
  else {
    const h = raw.durationHours;
    e = s + (h > 0 && h <= 18 ? Math.round(h * 2) * STEP : 120);
  }
  s = Math.max(MIN_START, Math.min(1410, Math.round(s / STEP) * STEP));
  e = Math.max(s + STEP, Math.min(MAX_END, Math.round(e / STEP) * STEP));
  return { date, start: s, end: e, type: raw.type ?? '일반', zone: raw.zone ?? null };
}
