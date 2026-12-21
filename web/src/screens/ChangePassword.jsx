import { useState } from 'react';
import * as api from '../api.js';

// 첫 로그인(임시 비밀번호) 때 반드시 거치는 화면. 다른 화면은 서버가 막고 있다.
export default function ChangePassword({ onDone, onLogout }) {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const mismatch = again && next !== again;

  async function submit(e) {
    e.preventDefault();
    if (next.length < 8) return setErr('새 비밀번호는 8자 이상으로 정해 주세요.');
    if (next !== again) return setErr('새 비밀번호가 서로 달라요.');
    setErr(null);
    setBusy(true);
    try {
      await api.changePassword(cur, next);
      onDone();
    } catch (ex) {
      setErr(ex.message);
      setBusy(false);
    }
  }

  return (
    <form className="login" onSubmit={submit}>
      <p className="hint lead">처음 로그인하셨어요. 받은 임시 비밀번호 대신 쓸 새 비밀번호를 정해 주세요.</p>
      <div className="field">
        <label htmlFor="cur">임시 비밀번호</label>
        <input id="cur" type="password" autoComplete="current-password" value={cur} onChange={e => setCur(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="next">새 비밀번호</label>
        <input id="next" type="password" autoComplete="new-password" placeholder="8자 이상"
          value={next} onChange={e => setNext(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="again">새 비밀번호 확인</label>
        <input id="again" type="password" autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)} />
      </div>
      {(err || mismatch) && <p className="err-t" role="alert">{err || '새 비밀번호가 서로 달라요.'}</p>}
      <button className="btn p" type="submit" disabled={busy || !cur || !next || !again}>비밀번호 바꾸고 시작</button>
      <button type="button" className="linkbtn" onClick={onLogout}>로그아웃</button>
    </form>
  );
}
