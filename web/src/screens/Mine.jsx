import { dlabel, endTs, fm, TYPE_CLS } from '../lib.js';

const byStart = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.start - b.start);
const byStartDesc = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.start - a.start);

export default function Mine({ screen, st, upd, days, mine, byId, flash, onView, onCancel }) {
  const t = Date.now();
  const list = (mine || []).filter(r => byId[r.slot]);
  const up = list.filter(r => endTs(r) > t).sort(byStart);
  const past = list.filter(r => endTs(r) <= t).sort(byStartDesc);
  const isUp = st.tab === 'up';
  const shown = isUp ? up : past;

  let body;
  if (mine === null && !shown.length) body = <div className="empty">예약을 불러오는 중이에요…</div>;
  else if (!shown.length) body = <div className="empty">{isUp ? '예정된 예약이 없어요.' : '지난 예약이 없어요.'}</div>;
  else body = shown.map(r => {
    const s = byId[r.slot];
    return (
      <div className="card rc" key={r.id}>
        <div className="top">
          <div className={'badge ' + TYPE_CLS[s.type]}><b>{s.id}</b><span>{s.type}</span></div>
          <div className="when"><h3>{dlabel(r.date, days)}</h3><p>{fm(r.start)} ~ {fm(r.end)}</p></div>
          <span className={'tag' + (isUp ? '' : ' past')}>{isUp ? '예약 확정' : '이용 완료'}</span>
        </div>
        <dl>
          <dt>이름</dt><dd>{r.name || '-'}</dd>
          <dt>차량번호</dt><dd>{r.plate || '-'}</dd>
        </dl>
        {isUp && (st.cancelId === r.id ? (
          <div className="acts">
            <button className="btn sm g" type="button" onClick={() => upd({ cancelId: null })}>유지하기</button>
            <button className="btn sm p" type="button" style={{ background: '#b42318', borderColor: '#b42318' }} onClick={() => onCancel(r.id)}>취소하기</button>
          </div>
        ) : (
          <div className="acts">
            <button className="btn sm s" type="button" style={{ margin: 0 }} onClick={() => onView(r)}>배치도에서 보기</button>
            <button className="btn sm g" type="button" onClick={() => upd({ cancelId: r.id })}>예약 취소</button>
          </div>
        ))}
      </div>
    );
  });

  return (
    <section id="s-mine" className="screen" hidden={screen !== 'mine'}>
      {flash && (
        <div className="banner ok">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M7.5 12.5l3 3 6-6.5" /></svg>
          <span>{flash.text}</span>
        </div>
      )}
      <div className="seg" role="tablist">
        <button id="t-up" type="button" role="tab" aria-selected={isUp}
          onClick={() => upd({ tab: 'up', cancelId: null })}>예정 ({up.length})</button>
        <button id="t-past" type="button" role="tab" aria-selected={!isUp}
          onClick={() => upd({ tab: 'past', cancelId: null })}>지난 예약</button>
      </div>
      <div id="mine-list">{body}</div>
    </section>
  );
}
