// 서버 API 래퍼 (docs/api.md 계약 그대로). 실패 시 {status, error, message}를 가진 Error를 던진다.
import { demoRequest, showDemoBanner } from './demo.js';

// VITE_DEMO=1 로 빌드하면(GitHub Pages 체험판) 서버 대신 브라우저 안의 데모 API를 쓴다.
const DEMO = import.meta.env.VITE_DEMO === '1';
if (DEMO) showDemoBanner();

async function request(method, path, body) {
  if (DEMO) return demoRequest(method, path, body);
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch (e) {
    throw apiError(0, 'network', '네트워크 연결을 확인해 주세요.');
  }
  if (res.status === 204) return null;
  let data = null;
  try {
    data = await res.json();
  } catch (e) {
    data = null;
  }
  if (!res.ok) {
    throw apiError(res.status, (data && data.error) || 'http_error', (data && data.message) || '요청을 처리하지 못했어요.');
  }
  return data;
}

function apiError(status, error, message) {
  const err = new Error(message);
  err.status = status;
  err.error = error;
  err.message = message;
  return err;
}

export const config = () => request('GET', '/api/config');
export const me = () => request('GET', '/api/me');
export const login = (empNo, password) => request('POST', '/api/login', { empNo, password });
export const changePassword = (currentPassword, newPassword) =>
  request('POST', '/api/password', { currentPassword, newPassword });
export const logout = () => request('POST', '/api/logout');
export const slots = () => request('GET', '/api/slots');
export const availability = date => request('GET', '/api/availability?date=' + encodeURIComponent(date));
export const createReservation = body => request('POST', '/api/reservations', body);
export const myReservations = () => request('GET', '/api/reservations/mine');
export const cancelReservation = id => request('DELETE', '/api/reservations/' + encodeURIComponent(id));
export const nl = text => request('POST', '/api/nl', { text });
