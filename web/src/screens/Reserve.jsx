import { useEffect, useRef, useState } from 'react';
import * as api from '../api.js';
import { dlabel, dur, fm, TYPE_CLS } from '../lib.js';

const START_OPTS = [];
for (let m = 360; m < 1440; m += 30) START_OPTS.push(m);
const END_OPTS = [];
for (let m = 390; m <= 1440; m += 30) END_OPTS.push(m);
const NL_ERR = {
  out_of_range: '예약은 오늘부터 7일 안의 날짜만 할 수 있어요.',
  nl_disabled: '이 기능을 사용할 수 없어요.',
};
const NL_FALLBACK = '조건을 읽지 못했어요. 다시 말해 주시거나 아래에서 직접 골라 주세요.';

function Slot({ s, t, hl, disabled, onPick }) {
  const cls = ['slot', TYPE_CLS[s.type], t && 'taken', t && t.mine && 'mine', hl && 'hl'].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} data-id={s.id} disabled={disabled} onClick={() => onPick(s.id)}>
      <b>{s.id}</b>
      <span>{t ? (t.mine ? '내 예약' : '예약됨') : s.type}</span>
      <i>{s.distance}m</i>
    </button>
  );
}

export default function Reserve({ screen, st, upd, days, slots, avail, ready, nlEnabled, onPick, onAuthError }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [nlOut, setNlOut] = useState(null); // {loading} | {err} | {date,start,end,type,zone,recs}
  const sectionRef = useRef(null);

  const S = st.start, E = st.end;
  const items = avail && avail.date === st.date ? avail.items : [];
  const takenBy = id => items.find(r => r.slot === id && r.start < E && S < r.end);
  const list = slots || [];
  const zs = list.filter(s => s.zone === st.zone);
  const freeCount = z => list.filter(s => s.zone === z && !takenBy(s.id)).length;

  // 배치도에서 보기: 해당 자리로 스크롤
  useEffect(() => {
    if (!st.jump || !sectionRef.current) return;
    const el = sectionRef.current.querySelector(`.slot[data-id="${st.hl}"]`);
    if (el) el.scrollIntoView({ block: 'center' });
  }, [st.jump]); // eslint-disable-line react-hooks/exhaustive-deps

  async function askNL() {
    const text = q.trim();
    if (!text || busy) return;
    if (!ready) {
      setNlOut({ err: '예약 현황을 아직 불러오는 중이에요. 잠시 후 다시 눌러 주세요.' });
      return;
    }
    setBusy(true);
    setNlOut({ loading: true });
    try {
      const res = await api.nl(text);
      const c = res.criteria;
      const recs = res.recommendations || [];
      const zone = c.zone || (recs[0] ? recs[0].zone : st.zone);
      upd({ date: c.date, start: c.start, end: c.end, zone });
      setNlOut({ date: c.date, start: c.start, end: c.end, type: c.type || '일반', zone: c.zone, recs });
    } catch (e) {
      if (e.status === 401) { onAuthError(); return; }
      setNlOut({ err: NL_ERR[e.error] || NL_FALLBACK });
    } finally {
      setBusy(false);
    }
  }

  // 시작·종료 select: mvp와 같은 보정
  function onStart(v) {
    let s = v, e = st.end;
    if (e <= s) e = Math.min(1440, s + 60);
    if (e <= s) s = e - 30;
    upd({ start: s, end: e, hl: null });
  }
  function onEnd(v) {
    let e = v, s = st.start;
    if (e <= s) s = Math.max(360, e - 60);
    upd({ start: s, end: e, hl: null });
  }

  const row = (a, b) => (
    <div className="grid5">
      {zs.slice(a, b).map(s => {
        const t = takenBy(s.id);
        return <Slot key={s.id} s={s} t={t} hl={st.hl === s.id} disabled={!!t || !ready} onPick={onPick} />;
      })}
    </div>
  );

  const best = zs.filter(s => !takenBy(s.id) && s.type === '일반').sort((a, b) => a.distance - b.distance)[0];

  let nlView = null;
  if (nlOut && nlOut.loading) nlView = <p className="msg">조건을 읽고 있어요…</p>;
  else if (nlOut && nlOut.err) nlView = <p className="msg err">{nlOut.err}</p>;
  else if (nlOut) {
    nlView = (
      <>
        <div className="chips">
          <span className="chip">{dlabel(nlOut.date, days)}</span>
          <span className="chip">{fm(nlOut.start)} ~ {fm(nlOut.end)} · {dur(nlOut.start, nlOut.end)}</span>
          <span className="chip">{nlOut.type}</span>
          {nlOut.zone && <span className="chip">{nlOut.zone} 구역</span>}
        </div>
        {nlOut.recs.length ? (
          <>
            <p className="msg">출구에서 가까운 순으로 추천해요. 누르면 예약 화면으로 가요.</p>
            <div className="recs">
              {nlOut.recs.map(r => (
                <button type="button" key={r.id} className={'slot ' + TYPE_CLS[r.type]} data-id={r.id} onClick={() => onPick(r.id)}>
                  <b>{r.id}</b><span>{r.type}</span><i>{r.distance}m</i>
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="msg err">조건에 맞는 빈 자리가 없어요. 시간이나 종류를 바꿔 보세요.</p>
        )}
      </>
    );
  }

  return (
    <section id="s-reserve" className="screen" ref={sectionRef} hidden={screen !== 'reserve'}>
      {nlEnabled && (
        <div className="nl">
          <label htmlFor="nlq">말로 입력하면 빈 자리를 찾아 드려요</label>
          <div className="row">
            <input id="nlq" type="text" autoComplete="off" placeholder="예: 내일 오후 2시부터 3시간, 전기차"
              value={q} onChange={e => setQ(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); askNL(); } }} />
            <button id="nlgo" type="button" disabled={busy} onClick={askNL}>{busy ? '읽는 중…' : '추천'}</button>
          </div>
          <p className="hint">조건을 말하면 Claude가 날짜·시간·차량 종류를 읽고, 출구에서 가까운 빈 자리를 골라요.</p>
          <div className="nlout" aria-live="polite">{nlView}</div>
        </div>
      )}

      <h2>날짜</h2>
      <div className="dates">
        {days.map(d => (
          <button type="button" key={d.key} aria-pressed={d.key === st.date}
            onClick={() => upd({ date: d.key, hl: null })}>
            {d.w}<small>{d.d}</small>
          </button>
        ))}
      </div>

      <h2>시간</h2>
      <div className="times">
        <select aria-label="시작 시간" value={S} onChange={e => onStart(+e.target.value)}>
          {START_OPTS.map(m => <option key={m} value={m}>{fm(m)}</option>)}
        </select>
        <span>~</span>
        <select aria-label="종료 시간" value={E} onChange={e => onEnd(+e.target.value)}>
          {END_OPTS.map(m => <option key={m} value={m}>{(m === 1440 ? '종료 ' : '') + fm(m)}</option>)}
        </select>
      </div>

      <div className="legend">
        <span><i className="sw"></i>일반</span><span><i className="sw k"></i>경차</span><span><i className="sw e"></i>전기차</span><span><i className="sw d"></i>장애인</span><span><i className="sw t"></i>예약됨</span>
      </div>
      <div className="exitnote"><span className="pill">출구</span> <b>12m</b> = 출구까지 거리</div>

      <div className="zones" role="tablist">
        {['A', 'B'].map(z => (
          <button type="button" key={z} role="tab" aria-selected={z === st.zone} onClick={() => upd({ zone: z })}>
            {z} 구역 · 빈 자리 {freeCount(z)}
          </button>
        ))}
      </div>

      <div className="lot">
        {zs.length ? (
          <>
            {row(0, 5)}
            {row(5, 10)}
            <div className="road"><span>차로 →</span><span className="pill">출구·엘리베이터</span></div>
            {row(10, 15)}
            {row(15, 20)}
          </>
        ) : (
          <>
            <div className="sk"></div>
            <div className="sk" style={{ marginTop: 8 }}></div>
          </>
        )}
      </div>
      <div className="nearest">
        {best && ready ? (
          <>
            출구에서 가장 가까운 빈 자리{' '}
            <button type="button" onClick={() => onPick(best.id)}>{best.id} ({best.distance}m)</button>
            {' '}· 누르면 예약해요
          </>
        ) : ready ? `이 시간대에는 ${st.zone} 구역에 빈 일반 자리가 없어요` : ''}
      </div>
    </section>
  );
}
