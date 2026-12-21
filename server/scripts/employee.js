// 직원 관리 명령 (서버 컴퓨터에서 관리자가 실행). 임시 비밀번호는 화면에만 출력하고 어디에도 저장하지 않는다.
//
//   npm run employee -- add <사번> <이름>          한 명 등록, 임시 비밀번호 출력
//   npm run employee -- import <파일.csv>          emp_no,name 형식 CSV로 여러 명 등록
//   npm run employee -- reset <사번>               임시 비밀번호로 초기화(모든 로그인 끊김)
//   npm run employee -- list                       등록된 직원 목록
//
// 등록된 직원은 첫 로그인 때 비밀번호를 새로 정해야 한다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* 없으면 기본값 */ }
process.env.TZ = process.env.TZ || 'Asia/Seoul';

const { openDb, tx } = await import('../src/db.js');
const { createEmployee, tempPassword, hashPassword } = await import('../src/auth.js');
const { record } = await import('../src/audit.js');

const db = openDb(path.resolve(root, process.env.DB_PATH || './data/parking.db'));
const now = () => new Date();
const BY = 'cli';
const [cmd, ...args] = process.argv.slice(2);

function add(empNo, name) {
  const password = tempPassword();
  createEmployee(db, now, { empNo, name, password }, BY);
  return password;
}

try {
  if (cmd === 'add' && args.length >= 2) {
    const [empNo, ...nameParts] = args;
    const pw = add(empNo, nameParts.join(' '));
    console.log(`등록했어요: ${empNo} ${nameParts.join(' ')}`);
    console.log(`임시 비밀번호: ${pw}   (본인에게 직접 전달하세요. 첫 로그인 때 바꾸게 돼요)`);
  } else if (cmd === 'import' && args[0]) {
    const lines = fs.readFileSync(args[0], 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
    if (/emp_no/i.test(lines[0])) lines.shift();
    console.log('사번,이름,임시 비밀번호');
    for (const line of lines) {
      const [empNo, name] = line.split(',').map((s) => s.trim());
      try { console.log(`${empNo},${name},${add(empNo, name)}`); } catch (e) { console.log(`${empNo},${name},등록 못 함: ${e.message}`); }
    }
    console.error('\n위 목록은 저장되지 않아요. 필요하면 안전한 곳에 옮겨 적고, 전달 뒤에는 지우세요.');
  } else if (cmd === 'reset' && args[0]) {
    const pw = tempPassword();
    tx(db, () => {
      const r = db.prepare('UPDATE employees SET pw_hash = ?, must_change_pw = 1 WHERE emp_no = ?').run(hashPassword(pw), args[0]);
      if (!r.changes) throw new Error('없는 사번이에요.');
      db.prepare('DELETE FROM sessions WHERE emp_no = ?').run(args[0]);
      record(db, now(), { empNo: BY, action: 'password_reset', detail: { target: args[0] } });
    });
    console.log(`${args[0]} 임시 비밀번호: ${pw}`);
  } else if (cmd === 'list') {
    for (const e of db.prepare('SELECT emp_no, name, must_change_pw FROM employees ORDER BY emp_no').all())
      console.log(`${e.emp_no}\t${e.name}${e.must_change_pw ? '\t(첫 로그인 전)' : ''}`);
  } else {
    console.log('사용법: npm run employee -- add <사번> <이름> | import <파일.csv> | reset <사번> | list');
    process.exitCode = 1;
  }
} catch (e) {
  console.error(`실패: ${e.message}`);
  process.exitCode = 1;
}
