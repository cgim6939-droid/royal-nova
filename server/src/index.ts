// 서버 실행 진입점. 환경변수: PORT, DB_FILE, KV_REST_API_URL/TOKEN(계정 DB 백업용 Upstash)

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './server.ts';
import { restore, startBackup } from './backup.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

const dbFile = process.env.DB_FILE ?? resolve(here, '../data/casino.db');
await restore(dbFile);

const server = await startServer({
  port: Number(process.env.PORT ?? 2567),
  dbFile,
  staticDir: resolve(here, '../../client/dist'),
});
console.log(`🎲 카지노 서버: http://localhost:${server.port}  (WebSocket /ws)`);
// 꺼질 때: 방을 닫아 진행 중인 판을 환불한 뒤 마지막 백업
startBackup(dbFile, { onExit: () => server.close() });
