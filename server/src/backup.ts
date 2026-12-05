// 계정 DB 백업: Render 무료 서버는 재시작하면 파일이 지워지므로, SQLite 파일을 통째로 Upstash Redis에 보관한다.
// 켜질 때 내려받고, 바뀌면 30초마다 올리고, 꺼질 때(SIGTERM) 마지막으로 한 번 더 올린다.
// 환경변수(KV_REST_API_URL/TOKEN 또는 UPSTASH_REDIS_REST_URL/TOKEN)가 없으면 아무것도 하지 않는다.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';

const KEY = process.env.BACKUP_KEY ?? 'royalnova:casino.db';

function config(env = process.env) {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

async function upstash(cmd: string[], env = process.env): Promise<unknown> {
  const c = config(env);
  if (!c) throw new Error('Upstash 설정 없음');
  const res = await fetch(c.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json()) as { result?: unknown; error?: string };
  if (!res.ok || body.error) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body.result;
}

/** /health 에 보여 줄 백업 상태 (비밀값 없음) */
export const backupStatus = { enabled: false, restored: false, lastSavedAt: 0, lastError: '' };

const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** 서버 시작 전에: 백업이 있으면 DB 파일로 복원한다. 반환값: 복원했으면 true */
export async function restore(file: string, env = process.env): Promise<boolean> {
  if (!config(env)) {
    console.warn('⚠️ Upstash 환경변수가 없어서 계정이 저장되지 않아요 (재시작하면 초기화)');
    return false;
  }
  backupStatus.enabled = true;
  // 실패하면 빈 DB로 켜져서 다음 백업이 기존 데이터를 덮어쓸 수 있으므로, 몇 번 다시 시도하고 그래도 안 되면 멈춘다
  for (let i = 0; ; i++) {
    try {
      const data = await upstash(['GET', KEY], env);
      if (typeof data !== 'string' || !data) {
        console.log('💾 백업 없음: 새 DB로 시작');
        return false;
      }
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(data, 'base64'));
      backupStatus.restored = true;
      console.log(`💾 백업에서 DB 복원 (${Math.round(data.length / 1024)}KB)`);
      return true;
    } catch (e) {
      if (i >= 4) throw new Error(`백업을 불러오지 못했어요: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
}

/** 서버가 켜진 뒤: 주기적으로 바뀐 DB를 올리고, 종료 신호에 마지막으로 올린다 */
export function startBackup(file: string, opts: { everyMs?: number; env?: NodeJS.ProcessEnv; onExit?: () => Promise<void> } = {}) {
  const env = opts.env ?? process.env;
  if (!config(env)) return { flush: async () => false, stop: () => {} };
  let last = existsSync(file) ? hash(readFileSync(file)) : '';
  let busy: Promise<boolean> | null = null;

  const flush = (): Promise<boolean> => {
    if (busy) return busy.then(() => flush());
    // 주의: 바뀐 게 없으면 아래 async 함수는 await 없이 끝나서 finally가 대입보다 먼저 실행된다.
    // 그래서 finally에서 지우지 않고, 끝난 뒤 '지금 것이 나'일 때만 지운다 (아니면 busy가 영원히 남아 무한 대기 → 메모리 폭발)
    const p: Promise<boolean> = (async () => {
      try {
        if (!existsSync(file)) return false;
        const buf = readFileSync(file);
        const h = hash(buf);
        if (h === last) return false;
        await upstash(['SET', KEY, buf.toString('base64')], env);
        last = h;
        backupStatus.lastSavedAt = Date.now();
        backupStatus.lastError = '';
        return true;
      } catch (e) {
        console.error('💾 백업 실패:', (e as Error).message);
        backupStatus.lastError = (e as Error).message.slice(0, 120);
        return false;
      }
    })();
    busy = p;
    void p.finally(() => {
      if (busy === p) busy = null;
    });
    return p;
  };

  const timer = setInterval(() => void flush(), opts.everyMs ?? 15_000);
  let exiting = false;
  const onSignal = async () => {
    if (exiting) return;
    exiting = true;
    clearInterval(timer);
    // 정리가 오래 걸려도 3초 뒤에는 백업하고 끈다 (Render는 종료 신호 후 잠시만 기다려 준다)
    await Promise.race([opts.onExit?.().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
    await flush();
    console.log('💾 종료 전 백업 완료');
    process.exit(0);
  };
  process.once('SIGTERM', onSignal);
  process.once('SIGINT', onSignal);

  return {
    flush,
    stop: () => {
      clearInterval(timer);
      process.off('SIGTERM', onSignal);
      process.off('SIGINT', onSignal);
    },
  };
}
