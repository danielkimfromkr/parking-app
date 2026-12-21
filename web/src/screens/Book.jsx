import { useEffect, useState } from 'react';
import * as api from '../api.js';
import { dlabel, dur, fm, TYPE_CLS } from '../lib.js';

const PROFILE_KEY = 'parking.profile';
const CLASH_MSG = '방금 다른 분이 이 자리를 예약했어요. 다른 자리를 골라 주세요.';

function readProfile() {
  try { return JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null'); } catch (e) { return null; }
}
function saveProfile(remember, name, plate) {
  try {
    if (remember) localStorage.setItem(PROFILE_KEY, JSON.stringify({ name, plate }));
    else localStorage.removeItem(PROFILE_KEY);
  } catch (e) { /* 저장소를 못 쓰는 환경이면 건너뜀 */ }
}

function Cells({ idx, from }) {
  const out = [];
  for (let i = from; i < from + 10; i++) out.push(<div key={i} className={i === idx ? 'on' : undefined}></div>);
  return out;
}

export default function Book({ screen, st, days, slot: s, slots, avail, ready, onBack, onAuthError, onChanged, onBooked }) {
  const [name, setName] = useState('');
  const [plate, setPlate] = useState('');
  const [remember, setRemember] = useState(true);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  // 자리를 새로 열 때: 저장된 정보 채우기(비어 있을 때만)
  useEffect(() => {
    if (screen !== 'book') return;
    setErr(null);
    const sv = readProfile();
    if (sv && !name && !plate) {
      setName(sv.name || '');
      setPlate(sv.plate || '');
      setRemember(true);
    }
  }, [screen, st.sel]); // eslint-disable-line react-hooks/exhaustive-deps

  const S = st.start, E = st.end;
  const zoneSlots = s ? slots.filter(x => x.zone === s.zone) : [];
  const idx = s ? zoneSlots.findIndex(x => x.id === s.id) : -1;
  const taken = !!s && !!avail && avail.date === st.date
    && avail.items.some(r => r.slot === s.id && r.start < E && S < r.end);
  const shown = taken ? CLASH_MSG : !ready ? '예약 저장소에 연결하는 중이에요.' : err;
  const disabled = !s || taken || !ready || busy;

  async function confirm() {
    const n = name.trim(), p = plate.trim();
    if (!n || !p) { setErr('이름과 차량번호를 입력해 주세요.'); return; }
    const now = new Date();
    if (st.date === (days[0] && days[0].key) && S < now.getHours() * 60 + now.getMinutes() - 30) {
      setErr('이미 지난 시간이에요. 시작 시간을 바꿔 주세요.');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.createReservation({ slot: s.id, date: st.date, start: S, end: E, name: n, plate: p });
      saveProfile(remember, n, p);
      onBooked(s.id);
    } catch (e) {
      if (e.status === 401) { onAuthError(); return; }
      if (e.status === 409) { setErr(CLASH_MSG); onChanged(); }
      else if (e.status === 400) setErr(e.message);
      else setErr('예약을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="s-book" className="screen" hidden={screen !== 'book'}>
      {s && (
        <>
          <div className="card sel">
            <div className={'badge ' + TYPE_CLS[s.type]}><b>{s.id}</b><span>{s.type}</span></div>
            <div>
              <h3>{s.zone} 구역 {+s.id.slice(1)}번 자리</h3>
              <p>{dlabel(st.date, days)}</p>
              <p>{fm(S)} ~ {fm(E)} · {dur(S, E)}</p>
              <p className="dist">출구까지 {s.distance}m</p>
            </div>
          </div>
          <div className="card">
            <div className="msg" style={{ margin: '0 0 8px' }}>배치도 위치 · {s.zone} 구역</div>
            <div className="mini"><Cells idx={idx} from={0} /></div>
            <div className="road"><span>{s.zone === 'B' ? 'A 구역 지나서 →' : '차로 →'}</span><span className="pill">출구</span></div>
            <div className="mini"><Cells idx={idx} from={10} /></div>
          </div>
        </>
      )}

      <div className="field"><label htmlFor="name">이름</label>
        <input id="name" type="text" placeholder="홍길동" autoComplete="name" value={name} onChange={e => setName(e.target.value)} />
      </div>
      <div className="field"><label htmlFor="plate">차량번호</label>
        <input id="plate" type="text" placeholder="예: 12가 3456" autoComplete="off" value={plate} onChange={e => setPlate(e.target.value)} />
      </div>
      <label className="check">
        <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} /> 다음 예약에도 이 정보 쓰기
      </label>
      {shown && <div className="err-t" role="alert">{shown}</div>}
      <button className="btn p" type="button" style={{ marginTop: 14 }} disabled={disabled} onClick={confirm}>
        {busy ? '예약하는 중…' : '예약 확정'}
      </button>
      <button className="btn s" type="button" onClick={onBack}>다른 자리 고르기</button>
    </section>
  );
}
