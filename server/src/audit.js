/** 감사 기록. 예약/취소는 호출한 트랜잭션 안에서 함께 저장된다. */
export function record(db, now, { empNo = null, action, reservationId = null, detail = {} }) {
  db.prepare('INSERT INTO audit_log (at, emp_no, action, reservation_id, detail) VALUES (?,?,?,?,?)')
    .run(now.toISOString(), empNo, action, reservationId, JSON.stringify(detail));
}

export function queryAudit(db, { from, to, empNo, action, limit }) {
  const where = [];
  const args = [];
  if (from) { where.push('at >= ?'); args.push(from); }
  if (to) { where.push('at <= ?'); args.push(to); }
  if (empNo) { where.push('emp_no = ?'); args.push(empNo); }
  if (action) { where.push('action = ?'); args.push(action); }
  const lim = Math.min(Math.max(parseInt(limit, 10) || 200, 1), 1000);
  const sql = `SELECT id, at, emp_no, action, reservation_id, detail FROM audit_log
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ${lim}`;
  return db.prepare(sql).all(...args).map((r) => ({
    id: r.id, at: r.at, empNo: r.emp_no, action: r.action, reservationId: r.reservation_id,
    detail: JSON.parse(r.detail || '{}'),
  }));
}
