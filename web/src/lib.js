export const DOW = ['일', '월', '화', '수', '목', '금', '토'];
export const TYPE_CLS = { 일반: '', 경차: 'k', 전기차: 'e', 장애인: 'd' };

// 'HH:MM' <-> 분(정수). 화면 표시·라벨용
export function mn(t) {
  const p = String(t).split(':');
  return (+p[0]) * 60 + (+p[1]);
}
export function fm(m) {
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}

// 'YYYY-MM-DD' <-> Date (로컬)
export function parseKey(k) {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function dateKey(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
export function buildDays(today, n) {
  const base = parseKey(today);
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
    out.push({ key: dateKey(d), m: d.getMonth() + 1, d: d.getDate(), w: DOW[d.getDay()] });
  }
  return out;
}
export function dlabel(k, days = []) {
  const x = days.find(d => d.key === k);
  if (x) return x.m + '월 ' + x.d + '일 (' + x.w + ')';
  const p = k.split('-');
  return (+p[1]) + '월 ' + (+p[2]) + '일';
}
export function dur(s, e) {
  const m = e - s, h = Math.floor(m / 60), r = m % 60;
  return (h ? h + '시간' : '') + (h && r ? ' ' : '') + (r ? r + '분' : '');
}
// 예약 종료 시각(밀리초). 지난 예약 판정에 쓴다.
export function endTs(r) {
  const [y, m, d] = r.date.split('-').map(Number);
  return new Date(y, m - 1, d, 0, r.end).getTime();
}
