import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, loadSlots } from './db.js';
import { makeAuth, createEmployee } from './auth.js';
import { queryAudit } from './audit.js';
import { HttpError, bad } from './errors.js';
import { makeClaudeParser, DEFAULT_MODEL } from './nlp.js';
import {
  DAYS, dateKey, validDays, createReservation, cancelReservation, listMine, availability,
  listSlots, recommend, normalizeCriteria,
} from './reservations.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DOW = ['일', '월', '화', '수', '목', '금', '토'];

export function createApp(opts = {}) {
  const env = opts.env || process.env;
  const now = opts.now || (() => new Date());
  const db = openDb(opts.dbPath || ':memory:');
  loadSlots(db, opts.slotsCsv || path.resolve(here, '../../data/주차면.csv'));

  const adminSet = new Set(String(env.ADMIN_EMP_NOS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const auth = makeAuth({ db, adminSet, now, secureCookie: env.COOKIE_SECURE === 'true' });

  // 말로 예약: 주입된 함수가 있거나 API 키가 있을 때만 켜진다
  const apiKey = String(env.ANTHROPIC_API_KEY || '').trim();
  const parseNl = opts.parseNl
    || (apiKey ? makeClaudeParser({ apiKey, model: env.CLAUDE_MODEL || DEFAULT_MODEL }) : null);

  const app = express();
  app.locals.db = db;
  app.locals.now = now;
  app.disable('x-powered-by');
  // 같은 서버의 리버스 프록시가 붙인 X-Forwarded-For만 믿는다(로그인 잠금을 IP별로 세기 위해)
  app.set('trust proxy', env.TRUST_PROXY || 'loopback');
  app.use(express.json({ limit: '10kb' }));
  // 쿠키 기반 인증이므로 본문이 있는 요청은 JSON만 받는다(폼 전송 방식의 CSRF 차단)
  app.use((req, _res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && Number(req.headers['content-length'] || 0) > 0 && !req.is('application/json'))
      return next(new HttpError(415, 'unsupported_media_type', 'JSON만 받아요.'));
    next();
  });
  app.use(auth.attach);
  const api = express.Router();
  app.use('/api', api);
  const wrap = (fn) => (req, res, next) => { try { Promise.resolve(fn(req, res, next)).catch(next); } catch (e) { next(e); } };

  /* 인증 (스스로 가입하는 API는 없다. 직원은 관리자가 등록한다) */
  api.post('/login', wrap((req, res) => {
    const u = auth.login(req.body || {}, req.ip);
    auth.startSession(res, u.empNo);
    res.json(u);
  }));
  api.post('/logout', wrap((req, res) => {
    auth.logout(req);
    auth.clearCookie(res);
    res.status(204).end();
  }));
  api.get('/me', auth.requireLogin, (req, res) => res.json(req.user));
  api.post('/password', auth.requireLogin, wrap((req, res) => {
    auth.changePassword(req, req.body || {});
    res.status(204).end();
  }));

  /* 설정·자리 */
  api.get('/config', (_req, res) => res.json({ nlEnabled: !!parseNl, days: DAYS, today: dateKey(now()) }));
  api.get('/slots', auth.requireAuth, (_req, res) => res.json(listSlots(db)));
  api.get('/availability', auth.requireAuth, wrap((req, res) => res.json(availability(db, req.user, req.query.date))));

  /* 예약 */
  api.post('/reservations', auth.requireAuth, wrap((req, res) => {
    const r = createReservation(db, now, req.user, req.body);
    if (r.conflict) throw new HttpError(409, 'overlap', '방금 다른 분이 이 자리를 예약했어요. 다른 자리를 골라 주세요.');
    res.status(201).json(r.reservation);
  }));
  api.get('/reservations/mine', auth.requireAuth, (req, res) => res.json(listMine(db, req.user)));
  api.delete('/reservations/:id', auth.requireAuth, wrap((req, res) => {
    const r = cancelReservation(db, now, req.user, req.params.id);
    if (r === 'not_found') throw new HttpError(404, 'not_found', '없는 예약이에요.');
    if (r === 'forbidden') throw new HttpError(403, 'forbidden', '본인의 예약만 취소할 수 있어요.');
    res.status(204).end();
  }));

  /* 말로 예약 */
  const nlCalls = new Map();
  api.post('/nl', auth.requireAuth, wrap(async (req, res) => {
    if (!parseNl) throw new HttpError(404, 'nl_disabled', '말로 예약 기능이 꺼져 있어요.');
    const text = req.body && req.body.text;
    if (typeof text !== 'string' || !text.trim() || text.length > 200) throw bad('문장을 1~200자로 입력해 주세요.');
    const n = now();
    // 한 사람이 1분에 10번까지만 (Claude 호출 비용 보호)
    const recent = (nlCalls.get(req.user.empNo) || []).filter((t) => t > n.getTime() - 60_000);
    if (recent.length >= 10) throw new HttpError(429, 'rate_limited', '요청이 많아요. 잠시 후 다시 해 주세요.');
    nlCalls.set(req.user.empNo, [...recent, n.getTime()]);
    let raw;
    try {
      raw = await parseNl(text.trim(), {
        today: dateKey(n), weekday: DOW[n.getDay()],
        nowHHMM: `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`,
      });
    } catch (e) {
      if (e && (e.code === 'parse' || e.code === 'refused'))
        throw new HttpError(400, 'nl_parse_failed', '조건을 읽지 못했어요. 다시 말해 주시거나 직접 골라 주세요.');
      console.error('[nl] Claude 호출 실패:', e && e.status ? `status ${e.status}` : (e && e.message) || e);
      throw new HttpError(502, 'nl_upstream', '지금은 말로 예약을 쓸 수 없어요. 직접 골라 주세요.');
    }
    const criteria = normalizeCriteria(raw, now);
    res.json({ criteria, recommendations: recommend(db, criteria) });
  }));

  /* 관리자 */
  api.get('/audit', auth.requireAdmin, (req, res) => {
    const { from, to, empNo, action, limit } = req.query;
    res.json(queryAudit(db, { from, to, empNo, action, limit }));
  });
  // 직원 등록: 관리자가 사번·이름·임시 비밀번호를 정한다. 직원은 첫 로그인 때 비밀번호를 바꾼다.
  api.post('/admin/employees', auth.requireAdmin, wrap((req, res) => {
    const b = req.body || {};
    res.status(201).json(createEmployee(db, now, { empNo: b.empNo, name: b.name, password: b.password }, req.user.empNo));
  }));
  api.post('/admin/reset-password', auth.requireAdmin, wrap((req, res) => {
    auth.resetPassword(req.user.empNo, req.body || {});
    res.status(204).end();
  }));

  api.use((_req, _res, next) => next(new HttpError(404, 'not_found', '없는 주소예요.')));

  /* 빌드된 프런트 서비스(있을 때만) */
  const dist = path.resolve(here, '../../web/dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.error, message: err.message });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_input', message: 'JSON 형식이 올바르지 않아요.' });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'too_large', message: '요청이 너무 커요.' });
    console.error(err);
    res.status(500).json({ error: 'internal', message: '서버에서 문제가 생겼어요.' });
  });

  return { app, db };
}
