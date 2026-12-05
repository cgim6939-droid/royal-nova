import type { ClientMsg, ServerMsg } from '../../shared/protocol.ts';

type Handler = (msg: ServerMsg) => void;

/** 서버 연결. 개발 중에는 Vite가 /ws를 게임 서버로 넘겨준다. */
export class Net {
  private ws: WebSocket;
  private handlers = new Set<Handler>();
  onClose: ((reason: string, code: number) => void) | null = null;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (e) => {
      const msg = JSON.parse(e.data) as ServerMsg;
      for (const h of this.handlers) h(msg);
    });
    ws.addEventListener('close', (e) => this.onClose?.(e.reason || '서버와 연결이 끊겼어요', e.code));
  }

  static url() {
    return import.meta.env.VITE_SERVER_URL ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  }

  /** 연결될 때까지 계속 다시 시도한다 (서버가 잠에서 깨거나 재시작하는 동안) */
  static async connectRetry(onWait: (tries: number) => void): Promise<Net> {
    for (let tries = 0; ; tries++) {
      try {
        return await Net.connect();
      } catch {
        onWait(tries + 1);
        await new Promise((r) => setTimeout(r, Math.min(2000 + tries * 500, 5000)));
      }
    }
  }

  static connect(): Promise<Net> {
    const url = Net.url();
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.addEventListener('open', () => resolve(new Net(ws)), { once: true });
      ws.addEventListener('error', () => reject(new Error('서버에 연결할 수 없어요')), { once: true });
    });
  }

  on(h: Handler): () => void {
    this.handlers.add(h);
    return () => this.handlers.delete(h);
  }

  close() {
    this.ws.close();
  }

  send(msg: ClientMsg) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}
