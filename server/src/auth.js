import crypto from 'node:crypto';
import { tx } from './db.js';
import { record } from './audit.js';
import { HttpError, bad } from './errors.js';

export const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
export const EMP_RE = /^[A-Za-z0-9]{3,20}$/;

/* ---------- 비밀번호(scrypt + 솔트) ---------- */
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, saltHex, keyHex] = String(stored).split('$');
  if (alg !== 'scrypt' || !saltHex || !keyHex) return false;
  const key = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  const want = Buffer.from(keyHex, 'hex');
  return want.length === key.length && crypto.timingSafeEqual(key, want);
}
// 없는 사번에도 같은 시간이 걸리도록 쓰는 가짜 해시
const DUMMY = hashPassword(crypto.randomBytes(12).toString('hex'));

export function checkNewPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 100) throw bad('비밀번호는 8~100자로 정해 주세요.');
}

/** 읽기 쉬운 임시 비밀번호(헷갈리는 글자 0/O, 1/l/I 제외). */
export function tempPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.randomBytes(12), (b) => abc[b % abc.length]).join('');
}

/**
 * 직원 등록(관리자 API와 서버 관리 명령이 쓴다). 첫 로그인 때 비밀번호를 바꾸게 한다.
 * 스스로 가입하는 API는 없다. 남이 내 사번을 먼저 차지할 수 없도록.
 */
export function createEmployee(db, now, { empNo, name, password, mustChange = true }, byEmpNo = null) {
  if (typeof empNo !== 'string' || !EMP_RE.test(empNo)) throw bad('사번은 영문·숫자 3~20자로 입력해 주세요.');
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 30) throw bad('이름을 1~30자로 입력해 주세요.');
  checkNewPassword(password);
  const hash = hashPassword(password);
  return tx(db, () => {
    if (db.prepare('SELECT 1 FROM employees WHERE emp_no = ?').get(empNo))
      throw new HttpError(409, 'already_registered', '이미 등록된 사번이에요.');
    db.prepare('INSERT INTO employees (emp_no, name, pw_hash, must_change_pw, created_at) VALUES (?,?,?,?,?)')
      .run(empNo, name.trim(), hash, mustChange ? 1 : 0, now().toISOString());
    record(db, now(), { empNo: byEmpNo, action: 'employee_add', detail: { target: empNo } });
    return { empNo, name: name.trim() };
  });
}

/* ---------- 세션: 무작위 토큰을 쿠키에, 해시를 DB에 ---------- */
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* 깨진 쿠키 무시 */ }
    }
  }
  return out;
}

export function makeAuth({ db, adminSet, now, secureCookie }) {
  // 로그인 실패 횟수는 '사번 + 접속 IP' 단위로 센다.
  // 다른 사람이 내 사번으로 비밀번호를 틀려도 내 자리(IP)에서는 잠기지 않는다.
  const fails = new Map();
  const failKey = (empNo, ip) => `${empNo}\u0000${ip}`;

  const q = {
    emp: db.prepare('SELECT * FROM employees WHERE emp_no = ?'),
    addSession: db.prepare('INSERT INTO sessions (token_hash, emp_no, expires_at) VALUES (?,?,?)'),
    findSession: db.prepare(
      `SELECT e.emp_no, e.name, e.must_change_pw FROM sessions s JOIN employees e ON e.emp_no = s.emp_no
       WHERE s.token_hash = ? AND s.expires_at > ?`),
    delSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    delSessionsOf: db.prepare('DELETE FROM sessions WHERE emp_no = ?'),
    delOtherSessions: db.prepare('DELETE FROM sessions WHERE emp_no = ? AND token_hash <> ?'),
    purge: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    setPw: db.prepare('UPDATE employees SET pw_hash = ?, must_change_pw = ? WHERE emp_no = ?'),
  };

  const cookieAttrs = (maxAge) => `HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secureCookie ? '; Secure' : ''}`;

  /** 새 세션을 만들고 쿠키를 심는다. */
  function startSession(res, empNo) {
    const token = crypto.randomBytes(32).toString('base64url');
    const t = now().getTime();
    q.purge.run(t);
    q.addSession.run(sha(token), empNo, t + SESSION_MS);
    res.setHeader('Set-Cookie', `sid=${token}; ${cookieAttrs(SESSION_MS / 1000)}`);
  }
  const clearCookie = (res) => res.setHeader('Set-Cookie', `sid=; ${cookieAttrs(0)}`);

  /** 쿠키에서 로그인 사용자를 읽어 req.user에 넣는다(없으면 null). */
  function attach(req, _res, next) {
    const token = parseCookies(req.headers.cookie).sid;
    const row = token ? q.findSession.get(sha(token), now().getTime()) : null;
    req.sessionHash = row ? sha(token) : null;
    req.user = row
      ? { empNo: row.emp_no, name: row.name, isAdmin: adminSet.has(row.emp_no), mustChangePassword: !!row.must_change_pw }
      : null;
    next();
  }
  /** 로그인 필수. 임시 비밀번호 상태면 비밀번호부터 바꾸게 한다. */
  function requireAuth(req, _res, next) {
    if (!req.user) return next(new HttpError(401, 'unauthorized', '로그인이 필요해요.'));
    if (req.user.mustChangePassword)
      return next(new HttpError(403, 'password_change_required', '처음 로그인했어요. 비밀번호를 먼저 바꿔 주세요.'));
    next();
  }
  /** 로그인만 확인(비밀번호 변경·내 정보·로그아웃용). */
  function requireLogin(req, _res, next) {
    if (!req.user) return next(new HttpError(401, 'unauthorized', '로그인이 필요해요.'));
    next();
  }
  function requireAdmin(req, res, next) {
    requireAuth(req, res, (err) => {
      if (err) return next(err);
      if (!req.user.isAdmin) return next(new HttpError(403, 'forbidden', '관리자만 사용할 수 있어요.'));
      next();
    });
  }

  function login({ empNo, password }, ip) {
    const t = now().getTime();
    const id = typeof empNo === 'string' ? empNo.slice(0, 20) : '';
    const key = failKey(id, ip);
    const f = fails.get(key);
    if (f && f.lockedUntil > t) {
      record(db, now(), { empNo: id || null, action: 'login_failed', detail: { reason: 'locked', ip } });
      throw new HttpError(423, 'locked', '로그인 시도가 너무 많아 잠겼어요. 15분 뒤에 다시 해 주세요.');
    }
    const emp = id ? q.emp.get(id) : null;
    const pw = typeof password === 'string' ? password : '';
    const ok = verifyPassword(pw, emp ? emp.pw_hash : DUMMY) && !!emp;
    if (!ok) {
      const n = (f && f.lockedUntil <= t && f.lockedUntil ? 0 : f?.n ?? 0) + 1;
      fails.set(key, n >= MAX_FAILS ? { n: 0, lockedUntil: t + LOCK_MS } : { n, lockedUntil: 0 });
      if (fails.size > 10000) fails.clear(); // 메모리 보호
      record(db, now(), { empNo: id || null, action: 'login_failed', detail: { reason: emp ? 'bad_password' : 'unknown_emp', ip } });
      throw new HttpError(401, 'invalid_credentials', '사번 또는 비밀번호가 맞지 않아요.');
    }
    fails.delete(key);
    record(db, now(), { empNo: id, action: 'login', detail: { ip } });
    return { empNo: id, name: emp.name, mustChangePassword: !!emp.must_change_pw };
  }

  function logout(req) {
    if (req.sessionHash) q.delSession.run(req.sessionHash);
    if (req.user) record(db, now(), { empNo: req.user.empNo, action: 'logout' });
  }

  /** 본인 비밀번호 변경. 다른 기기의 로그인은 모두 끊는다. */
  function changePassword(req, { currentPassword, newPassword }) {
    const emp = q.emp.get(req.user.empNo);
    if (typeof currentPassword !== 'string' || !verifyPassword(currentPassword, emp.pw_hash)) {
      record(db, now(), { empNo: req.user.empNo, action: 'password_change_failed' });
      throw new HttpError(400, 'invalid_credentials', '지금 비밀번호가 맞지 않아요.');
    }
    checkNewPassword(newPassword);
    if (newPassword === currentPassword) throw bad('지금과 다른 비밀번호로 정해 주세요.');
    const hash = hashPassword(newPassword);
    tx(db, () => {
      q.setPw.run(hash, 0, req.user.empNo);
      q.delOtherSessions.run(req.user.empNo, req.sessionHash);
      record(db, now(), { empNo: req.user.empNo, action: 'password_change' });
    });
  }

  /** 관리자의 비밀번호 초기화. 그 직원의 모든 로그인을 끊고, 다음 로그인 때 바꾸게 한다. */
  function resetPassword(adminEmpNo, { empNo, newPassword }) {
    checkNewPassword(newPassword);
    if (typeof empNo !== 'string') throw bad('사번을 입력해 주세요.');
    const hash = hashPassword(newPassword);
    tx(db, () => {
      const r = q.setPw.run(hash, 1, empNo);
      if (!r.changes) throw new HttpError(404, 'not_found', '없는 사번이에요.');
      q.delSessionsOf.run(empNo);
      record(db, now(), { empNo: adminEmpNo, action: 'password_reset', detail: { target: empNo } });
    });
    for (const k of fails.keys()) if (k.startsWith(`${empNo}\u0000`)) fails.delete(k);
  }

  return { attach, requireAuth, requireLogin, requireAdmin, login, logout, changePassword, resetPassword, startSession, clearCookie };
}
