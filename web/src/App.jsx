import { useEffect, useMemo, useReducer, useState } from 'react';
import * as api from './api.js';
import { buildDays } from './lib.js';
import Login from './screens/Login.jsx';
import Reserve from './screens/Reserve.jsx';
import Book from './screens/Book.jsx';
import Mine from './screens/Mine.jsx';
import ChangePassword from './screens/ChangePassword.jsx';

const DEFAULT_ST = { date: null, start: 540, end: 1080, zone: 'A', sel: null, tab: 'up', hl: null, jump: 0, cancelId: null };
const TITLE = { reserve: '지하 1층 주차 예약', book: '자리 예약', mine: '내 예약' };

export default function App() {
  const [checked, setChecked] = useState(false);
  const [user, setUser] = useState(null);
  const [config, setConfig] = useState(null);
  const [configErr, setConfigErr] = useState(false);
  const [slots, setSlots] = useState(null);
  const [slotsErr, setSlotsErr] = useState(false);
  const [avail, setAvail] = useState(null); // { date, items }
  const [availErr, setAvailErr] = useState(false);
  const [mine, setMine] = useState(null);
  const [flash, setFlash] = useState(null);
  const [screen, setScreen] = useState('reserve');
  const [st, setSt] = useState(DEFAULT_ST);
  const [tick, bump] = useReducer(n => n + 1, 0); // 예약/취소 직후 즉시 재조회용

  // 임시 비밀번호 상태면 비밀번호부터 바꾼다(그 전에는 서버가 다른 API를 막는다)
  const mustChange = !!(user && user.mustChangePassword);
  const canUse = !!user && !mustChange;
  const upd = patch => setSt(p => ({ ...p, ...patch }));
  const days = useMemo(() => (config ? buildDays(config.today, config.days) : []), [config]);
  const byId = useMemo(() => Object.fromEntries((slots || []).map(s => [s.id, s])), [slots]);
  const date = st.date;
  const ready = !!slots && !!avail && avail.date === date;

  // 설정(공개) 과 내 로그인 상태 확인
  useEffect(() => {
    api.me().then(setUser, () => setUser(null)).finally(() => setChecked(true));
    api.config().then(
      c => { setConfig(c); setSt(p => ({ ...p, date: p.date || c.today })); },
      () => setConfigErr(true),
    );
  }, []);

  useEffect(() => {
    if (!canUse) return;
    api.slots().then(
      list => { setSlots(list); setSlotsErr(false); },
      e => { if (e.status === 401) setUser(null); else setSlotsErr(true); },
    );
  }, [user, canUse]);

  // 선택 날짜의 예약 점유: 날짜 바뀔 때·15초마다·즉시 재조회 때
  useEffect(() => {
    if (!canUse || !date) return;
    let alive = true;
    const load = () => api.availability(date).then(
      items => { if (alive) { setAvail({ date, items }); setAvailErr(false); } },
      e => { if (alive) { if (e.status === 401) setUser(null); else setAvailErr(true); } },
    );
    load();
    const t = setInterval(load, 15000);
    return () => { alive = false; clearInterval(t); };
  }, [user, canUse, date, tick]);

  useEffect(() => {
    if (!canUse) return;
    let alive = true;
    const load = () => api.myReservations().then(
      list => { if (alive) setMine(list); },
      e => { if (alive && e.status === 401) setUser(null); },
    );
    load();
    const t = setInterval(load, 15000);
    return () => { alive = false; clearInterval(t); };
  }, [user, canUse, tick]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 6000);
    return () => clearTimeout(t);
  }, [flash]);

  const showScreen = name => { setScreen(name); window.scrollTo(0, 0); };
  const onAuthError = () => setUser(null);
  const onChanged = () => bump();

  const openBook = id => {
    if (!byId[id]) return;
    upd({ sel: id });
    showScreen('book');
  };
  const onView = r => {
    const s = byId[r.slot];
    if (!s) return;
    upd({ zone: s.zone, hl: r.slot, date: r.date, start: r.start, end: r.end, jump: st.jump + 1 });
    showScreen('reserve');
  };
  const onBooked = slotId => {
    setFlash({ text: slotId + ' 예약이 확정됐어요' });
    upd({ tab: 'up', hl: null });
    bump();
    showScreen('mine');
  };
  const cancelRes = async id => {
    const r = (mine || []).find(x => x.id === id);
    upd({ cancelId: null });
    try {
      await api.cancelReservation(id);
      setFlash({ text: (r ? r.slot : '') + ' 예약을 취소했어요' });
    } catch (e) {
      if (e.status === 401) { setUser(null); return; }
      setFlash({ text: '취소하지 못했어요. 잠시 후 다시 시도해 주세요.' });
    }
    bump();
  };
  const logout = async () => {
    try { await api.logout(); } catch (e) { /* 이미 로그아웃된 상태여도 화면은 로그인으로 보낸다 */ }
    setUser(null);
    setAvail(null);
    setMine(null);
    setFlash(null);
    setScreen('reserve');
    setSt(p => ({ ...DEFAULT_ST, date: p.date }));
  };

  if (!checked) return <div id="app" />;

  let net = null;
  if (configErr) net = '설정을 불러오지 못했어요.';
  else if (slotsErr) net = '주차면 정보를 불러오지 못했어요.';
  else if (availErr) net = '예약 현황을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.';
  else if (canUse && !ready) net = '예약 현황을 불러오는 중이에요…';

  return (
    <div id="app">
      <header>
        <button id="back" type="button" aria-label="뒤로"
          style={{ display: user && screen === 'book' ? 'block' : 'none' }}
          onClick={() => showScreen('reserve')}>‹</button>
        <h1 id="title">{mustChange ? '비밀번호 바꾸기' : user ? TITLE[screen] : TITLE.reserve}</h1>
        {canUse && <button type="button" className="logout" onClick={logout}>로그아웃</button>}
      </header>
      <main>
        {mustChange ? (
          <ChangePassword onDone={() => setUser({ ...user, mustChangePassword: false })} onLogout={logout} />
        ) : user ? (
          <>
            {net && <div className="banner">{net}</div>}
            <Reserve
              screen={screen} st={st} upd={upd} days={days} slots={slots} avail={avail} ready={ready}
              nlEnabled={!!(config && config.nlEnabled)} onPick={openBook} onAuthError={onAuthError}
            />
            <Book
              screen={screen} st={st} days={days} slot={st.sel ? byId[st.sel] : null} slots={slots || []}
              avail={avail} ready={ready} onBack={() => showScreen('reserve')}
              onAuthError={onAuthError} onChanged={onChanged} onBooked={onBooked}
            />
            <Mine
              screen={screen} st={st} upd={upd} days={days} mine={mine} byId={byId}
              flash={flash} onView={onView} onCancel={cancelRes}
            />
          </>
        ) : (
          <Login onLogin={u => { setUser(u); showScreen('reserve'); }} />
        )}
      </main>
      {canUse && (
        <nav id="nav" style={{ display: screen === 'book' ? 'none' : 'flex' }}>
          <button type="button" aria-current={screen === 'reserve' ? 'page' : 'false'} onClick={() => showScreen('reserve')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M10 17V8h3.5a2.5 2.5 0 010 5H10" /></svg>예약하기
          </button>
          <button type="button" aria-current={screen === 'mine' ? 'page' : 'false'} onClick={() => { upd({ cancelId: null }); showScreen('mine'); }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M8 3v4M16 3v4M3 10h18" /></svg>내 예약
          </button>
        </nav>
      )}
    </div>
  );
}
