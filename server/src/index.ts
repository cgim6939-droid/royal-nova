// 서버 실행 진입점. 환경변수: PORT, DB_FILE

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './server.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

const server = await startServer({
  port: Number(process.env.PORT ?? 2567),
  dbFile: process.env.DB_FILE ?? resolve(here, '../data/casino.db'),
  staticDir: resolve(here, '../../client/dist'),
});
console.log(`🎲 카지노 서버: http://localhost:${server.port}  (WebSocket /ws)`);
