import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS slots (
  id TEXT PRIMARY KEY, zone TEXT NOT NULL, type TEXT NOT NULL, distance_m INTEGER NOT NULL
);
-- 직원은 관리자(또는 서버 관리 명령)만 등록한다. 스스로 가입하는 길은 없다.
CREATE TABLE IF NOT EXISTS employees (
  emp_no TEXT PRIMARY KEY, name TEXT NOT NULL, pw_hash TEXT NOT NULL,
  must_change_pw INTEGER NOT NULL DEFAULT 1,      -- 관리자가 정한 임시 비밀번호면 1
  created_at TEXT NOT NULL
);
-- 로그인 세션. 쿠키 원문은 저장하지 않고 SHA-256 해시만 둔다. 로그아웃·비밀번호 변경 때 지운다.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  emp_no TEXT NOT NULL REFERENCES employees(emp_no) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_emp ON sessions(emp_no);
CREATE TABLE IF NOT EXISTS reservations (
  id TEXT PRIMARY KEY,
  slot_id TEXT NOT NULL REFERENCES slots(id),
  date TEXT NOT NULL, start_min INTEGER NOT NULL, end_min INTEGER NOT NULL,
  emp_no TEXT NOT NULL REFERENCES employees(emp_no),
  name TEXT NOT NULL, plate TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  created_at TEXT NOT NULL, cancelled_at TEXT,
  CHECK (start_min < end_min)
);
CREATE INDEX IF NOT EXISTS idx_res_slot_date ON reservations(slot_id, date, status);
CREATE INDEX IF NOT EXISTS idx_res_emp ON reservations(emp_no, status);

-- 두 번째 안전장치: API 코드를 거치지 않고 들어오는 겹치는 활성 예약도 DB가 거부한다.
CREATE TRIGGER IF NOT EXISTS reservations_no_overlap_insert
BEFORE INSERT ON reservations WHEN NEW.status = 'active'
BEGIN
  SELECT RAISE(ABORT, 'reservation_overlap') WHERE EXISTS (
    SELECT 1 FROM reservations r
    WHERE r.slot_id = NEW.slot_id AND r.date = NEW.date AND r.status = 'active'
      AND r.start_min < NEW.end_min AND NEW.start_min < r.end_min);
END;
CREATE TRIGGER IF NOT EXISTS reservations_no_overlap_update
BEFORE UPDATE OF slot_id, date, start_min, end_min, status ON reservations WHEN NEW.status = 'active'
BEGIN
  SELECT RAISE(ABORT, 'reservation_overlap') WHERE EXISTS (
    SELECT 1 FROM reservations r
    WHERE r.id <> NEW.id AND r.slot_id = NEW.slot_id AND r.date = NEW.date AND r.status = 'active'
      AND r.start_min < NEW.end_min AND NEW.start_min < r.end_min);
END;

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, emp_no TEXT, action TEXT NOT NULL,
  reservation_id TEXT, detail TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);
-- 감사 기록은 덧붙이기만 된다.
CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log_append_only'); END;
CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log_append_only'); END;
`;

export function openDb(dbPath = ':memory:') {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

/** 주차면 CSV를 slots 테이블에 넣는다. 이미 있는 자리는 CSV 값으로 갱신한다. */
export function loadSlots(db, csvPath) {
  const text = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '').trim();
  const rows = text.split(/\r?\n/).slice(1).map((l) => l.split(','));
  const ins = db.prepare(
    `INSERT INTO slots (id, zone, type, distance_m) VALUES (?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET zone = excluded.zone, type = excluded.type, distance_m = excluded.distance_m`,
  );
  tx(db, () => {
    for (const [id, zone, type, dist] of rows) {
      if (id && zone && type && Number.isFinite(+dist)) ins.run(id.trim(), zone.trim(), type.trim(), +dist);
    }
  });
}

/** 쓰기 트랜잭션. BEGIN IMMEDIATE로 시작해 다른 쓰기와 직렬화한다. */
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* 이미 종료됨 */ }
    throw e;
  }
}

export const isOverlapError = (e) => /reservation_overlap/.test(String(e && e.message));
