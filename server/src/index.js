import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* .env가 없으면 환경변수만 사용 */ }
// '오늘', '지난 시간' 판단은 서버 시각 기준이다. 서버가 어느 지역에서 돌든 한국 시간으로 맞춘다.
process.env.TZ = process.env.TZ || 'Asia/Seoul';

const { createApp } = await import('./app.js');
const dbPath = path.resolve(root, process.env.DB_PATH || './data/parking.db');
const { app, db } = createApp({ dbPath });
// API_PORT를 먼저 본다(개발 도구가 화면 서버용으로 PORT를 넣는 경우가 있어서)
const port = Number(process.env.API_PORT || process.env.PORT || 3001);
app.listen(port, () => {
  console.log(`주차 예약 서버: http://localhost:${port}`);
  console.log(process.env.ANTHROPIC_API_KEY?.trim() ? '말로 예약: 켜짐' : '말로 예약: 꺼짐 (ANTHROPIC_API_KEY 없음)');
  const n = db.prepare('SELECT COUNT(*) AS n FROM employees').get().n;
  if (!n) console.log('등록된 직원이 없어요. 먼저 `npm run employee -- add <사번> <이름>` 으로 관리자를 등록하세요.');
});
