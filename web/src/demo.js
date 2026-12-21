// GitHub Pages 체험용 데모 모드 (VITE_DEMO=1 로 빌드할 때만 쓰인다).
// 서버 없이 브라우저 안에서 API를 흉내 낸다. 데이터는 이 브라우저의 localStorage 에만 저장된다.
// 실제 서비스의 규칙(7일·30분 단위·겹침 차단·본인 예약만 취소)을 같은 방식으로 따른다.
// '말로 예약'은 Claude 대신 간단한 규칙으로 문장을 읽는다.
import slotsCsv from '../../data/주차면.csv?raw';

const KEY = 'parking-demo-v1';
const DAYS = 7, STEP = 30, MIN_START = 360, MAX_END = 1440;
const TYPES = ['일반', '경차', '전기차', '장애인'];
export const DEMO_ACCOUNTS = [
  { empNo: 'D1001', name: '김하늘', password: 'demo1234' },
  { empNo: 'D1002', name: '이바다', password: 'demo1234' },
];

const SLOTS = slotsCsv.trim().split(/\r?\n/).slice(1).map((l) => {
  const [id, zone, type, distance] = l.split(',').map((s) => s.trim());
  return { id, zone, type, distance: Number(distance) };
});

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const validDays = () => { const t = new Date(); return Array.from({ length: DAYS }, (_, i) => ymd(new Date(t.getFullYear(), t.getMonth(), t.getDate() + i))); };
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.seededFor === validDays()[0]) return s;
  } catch { /* 새로 만든다 */ }
  // 날마다 처음 열 때 다른 사람 예약 몇 건을 새로 깔아 둔다
  const [d0, d1, d2] = validDays();
  const other = (slot, date, start, end) => ({ id: uid(), slot, date, start, end, empNo: 'D2001', name: '박서준', plate: '56다 7890', status: 'active' });
  const s = {
    seededFor: d0, session: null,
    reservations: [
      other('A01', d1, 540, 1080), other('A03', d1, 480, 1140), other('A07', d1, 540, 1080), other('A12', d1, 540, 1200),
      other('B02', d1, 540, 1080), other('B05', d1, 600, 1020), other('B11', d1, 540, 900),
      other('A04', d2, 540, 1080), other('B15', d2, 600, 960), other('A10', d0, 1020, 1440),
    ],
    audit: [],
  };
  save(s);
  return s;
}
const save = (s) => localStorage.setItem(KEY, JSON.stringify(s));

class DemoError extends Error {
  constructor(status, error, message) { super(message); this.status = status; this.error = error; }
}
const bad = (m) => new DemoError(400, 'invalid_input', m);

function checkRange(date, start, end) {
  if (!validDays().includes(date)) throw bad(`예약은 오늘부터 ${DAYS}일 안의 날짜만 할 수 있어요.`);
  if (start % STEP || end % STEP) throw bad('시간은 30분 단위로 정해 주세요.');
  if (start < MIN_START || end > MAX_END || start >= end) throw bad('시간 범위가 올바르지 않아요.');
  const [y, m, d] = date.split('-').map(Number);
  if (new Date(y, m - 1, d, 0, end).getTime() <= Date.now()) throw bad('이미 지난 시간은 예약할 수 없어요.');
}
const active = (s) => s.reservations.filter((r) => r.status === 'active');
const clash = (s, slot, date, start, end) => active(s).some((r) => r.slot === slot && r.date === date && r.start < end && start < r.end);

// 아주 단순한 문장 읽기 (데모용). 실제 서비스는 서버가 Claude 에게 묻는다.
function parseText(text) {
  const days = validDays();
  const t = text.replace(/\s+/g, ' ');
  let date = days[0];
  if (/모레/.test(t)) date = days[2];
  else if (/내일/.test(t)) date = days[1];
  else {
    const wd = t.match(/([월화수목금토일])요일/);
    if (wd) {
      const idx = '일월화수목금토'.indexOf(wd[1]);
      date = days.find((d) => new Date(d + 'T00:00:00').getDay() === idx) || date;
    }
    const md = t.match(/(\d{1,2})월\s*(\d{1,2})일/) || t.match(/(?:^|\D)(\d{1,2})일/);
    if (md) {
      const day = Number(md[2] || md[1]);
      date = days.find((d) => Number(d.slice(8)) === day) || date;
    }
  }
  const hour = (m) => {
    let h = Number(m[2]);
    const min = m[3] ? (m[3] === '반' ? 30 : Number(m[3])) : 0;
    if (m[1] === '오후' && h < 12) h += 12;
    else if (!m[1] && h >= 1 && h <= 6) h += 12; // "3시" 처럼 오전/오후가 없으면 낮 시간으로
    return h * 60 + min;
  };
  const re = /(오전|오후)?\s*(\d{1,2})시(?!간)\s*(반|\d{1,2}분)?/g;
  const times = [...t.matchAll(re)].map((m) => hour([m[0], m[1], m[2], m[3] && m[3].replace('분', '')]));
  const dur = t.match(/(\d+(?:\.\d+)?)\s*시간/);
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  let start = times[0] ?? Math.ceil(nowMin / STEP) * STEP;
  let end = times[1] ?? (dur ? start + Math.round(Number(dur[1]) * 2) * STEP : start + 120);
  if (/종일|하루/.test(t)) { start = times[0] ?? 540; end = 1080; }
  start = Math.max(MIN_START, Math.min(1410, Math.round(start / STEP) * STEP));
  end = Math.max(start + STEP, Math.min(MAX_END, Math.round(end / STEP) * STEP));
  const type = TYPES.find((ty) => t.includes(ty)) || '일반';
  const zone = (t.match(/([AaBb])\s*구역/) || [])[1]?.toUpperCase() || null;
  return { date, start, end, type, zone };
}

function audit(s, empNo, action, reservationId, detail) {
  s.audit.push({ id: s.audit.length + 1, at: new Date().toISOString(), empNo, action, reservationId: reservationId || null, detail: detail || {} });
}

export async function demoRequest(method, path, body) {
  await new Promise((r) => setTimeout(r, 120)); // 네트워크처럼 아주 잠깐 기다린다
  const s = load();
  const user = s.session && DEMO_ACCOUNTS.find((a) => a.empNo === s.session);
  const needUser = () => { if (!user) throw new DemoError(401, 'unauthorized', '로그인이 필요해요.'); return user; };
  const url = new URL(path, 'http://demo');
  const p = url.pathname;

  if (method === 'GET' && p === '/api/config') return { nlEnabled: true, days: DAYS, today: validDays()[0], demo: true };
  if (method === 'POST' && p === '/api/login') {
    const a = DEMO_ACCOUNTS.find((x) => x.empNo === String(body.empNo || '').trim().toUpperCase() && x.password === body.password);
    if (!a) throw new DemoError(401, 'invalid_credentials', '사번 또는 비밀번호가 맞지 않아요.');
    s.session = a.empNo; audit(s, a.empNo, 'login'); save(s);
    return { empNo: a.empNo, name: a.name, mustChangePassword: false };
  }
  if (method === 'POST' && p === '/api/logout') { if (user) audit(s, user.empNo, 'logout'); s.session = null; save(s); return null; }
  if (method === 'GET' && p === '/api/me') { const u = needUser(); return { empNo: u.empNo, name: u.name, isAdmin: false, mustChangePassword: false }; }
  if (method === 'POST' && p === '/api/password') { needUser(); return null; }
  if (method === 'GET' && p === '/api/slots') { needUser(); return SLOTS; }
  if (method === 'GET' && p === '/api/availability') {
    const u = needUser(); const date = url.searchParams.get('date');
    return active(s).filter((r) => r.date === date).map((r) => ({ slot: r.slot, date: r.date, start: r.start, end: r.end, mine: r.empNo === u.empNo, ...(r.empNo === u.empNo ? { reservationId: r.id } : {}) }));
  }
  if (method === 'POST' && p === '/api/reservations') {
    const u = needUser();
    const { slot, date, start, end } = body;
    const name = String(body.name || '').trim(), plate = String(body.plate || '').trim();
    if (!SLOTS.some((x) => x.id === slot)) throw bad('없는 자리예요.');
    if (!name) throw bad('이름을 입력해 주세요.');
    if (!plate) throw bad('차량번호를 입력해 주세요.');
    checkRange(date, start, end);
    if (clash(s, slot, date, start, end)) {
      audit(s, u.empNo, 'reserve_rejected', null, { slot, date, start, end }); save(s);
      throw new DemoError(409, 'overlap', '그 시간에 이미 예약된 자리예요.');
    }
    const r = { id: uid(), slot, date, start, end, empNo: u.empNo, name, plate, status: 'active' };
    s.reservations.push(r); audit(s, u.empNo, 'reserve', r.id, { slot, date, start, end }); save(s);
    return { id: r.id, slot, date, start, end, name, plate };
  }
  if (method === 'GET' && p === '/api/reservations/mine') {
    const u = needUser();
    return active(s).filter((r) => r.empNo === u.empNo).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
      .map(({ id, slot, date, start, end, name, plate }) => ({ id, slot, date, start, end, name, plate }));
  }
  if (method === 'DELETE' && p.startsWith('/api/reservations/')) {
    const u = needUser(); const id = decodeURIComponent(p.split('/').pop());
    const r = s.reservations.find((x) => x.id === id);
    if (!r) throw new DemoError(404, 'not_found', '예약을 찾을 수 없어요.');
    if (r.empNo !== u.empNo) { audit(s, u.empNo, 'cancel_denied', id); save(s); throw new DemoError(403, 'forbidden', '본인 예약만 취소할 수 있어요.'); }
    if (r.status === 'active') { r.status = 'cancelled'; audit(s, u.empNo, 'cancel', id); save(s); }
    return null;
  }
  if (method === 'POST' && p === '/api/nl') {
    needUser();
    const text = String(body.text || '').trim();
    if (!text) throw bad('조건을 입력해 주세요.');
    const criteria = parseText(text);
    const busy = active(s).filter((r) => r.date === criteria.date && r.start < criteria.end && criteria.start < r.end).map((r) => r.slot);
    const recommendations = SLOTS.filter((x) => x.type === criteria.type && (!criteria.zone || x.zone === criteria.zone) && !busy.includes(x.id))
      .sort((a, b) => a.distance - b.distance || (a.id < b.id ? -1 : 1)).slice(0, 3);
    return { criteria, recommendations };
  }
  throw new DemoError(404, 'not_found', '데모에서 지원하지 않는 기능이에요.');
}

// 화면 위에 '체험판' 띠를 붙인다
export function showDemoBanner() {
  if (typeof document === 'undefined' || document.getElementById('demo-banner')) return;
  const b = document.createElement('div');
  b.id = 'demo-banner';
  b.style.cssText = 'position:fixed;left:0;right:0;bottom:64px;z-index:50;background:#fff7e0;color:#7a5200;border-top:1px solid #f0d9a0;font:12.5px/1.5 sans-serif;padding:6px 12px;text-align:center';
  b.innerHTML = '체험판 · 데이터는 이 브라우저에만 저장돼요 · 데모 계정 <b>D1001</b> / <b>demo1234</b> · 말로 예약은 간단한 규칙으로 읽어요 '
    + '<button type="button" style="margin-left:6px;font-size:12px">데이터 초기화</button>';
  b.querySelector('button').onclick = () => { localStorage.removeItem(KEY); location.reload(); };
  document.body.appendChild(b);
}
