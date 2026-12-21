import { useState } from 'react';
import * as api from '../api.js';

// 로그인만 한다. 직원 등록은 관리자가 하고, 처음 받은 임시 비밀번호로 들어오면 비밀번호 변경 화면으로 간다.
export default function Login({ onLogin }) {
  const [empNo, setEmpNo] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      onLogin(await api.login(empNo.trim(), pw));
    } catch (ex) {
      setErr(ex.message);
      setBusy(false);
    }
  }

  return (
    <form className="login" onSubmit={submit}>
      <div className="field">
        <label htmlFor="empNo">사번</label>
        <input id="empNo" type="text" autoComplete="username" placeholder="사번"
          value={empNo} onChange={e => setEmpNo(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="pw">비밀번호</label>
        <input id="pw" type="password" autoComplete="current-password"
          value={pw} onChange={e => setPw(e.target.value)} />
      </div>
      {err && <p className="err-t" role="alert">{err}</p>}
      <button className="btn p" type="submit" disabled={busy || !empNo || !pw}>로그인</button>
      <p className="hint">계정이 없거나 비밀번호를 잊었으면 관리자에게 요청해 주세요.</p>
    </form>
  );
}
