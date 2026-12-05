import type { ClientMsg, ServerMsg } from '../../shared/protocol.ts';

type Handler = (msg: ServerMsg) => void;

/** 서버 연결. 개발 중에는 Vite가 /ws를 게임 서버로 넘겨준다. */
export class Net {
  private ws: WebSocket;
  private handlers = new Set<Handler>();
  onClose: ((reason: string) => void) | null = null;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (e) => {
      const msg = JSON.parse(e.data) as ServerMsg;
      for (const h of this.handlers) h(msg);
    });
    ws.addEventListener('close', (e) => this.onClose?.(e.reason || '서버와 연결이 끊겼어요'));
  }

  static connect(): Promise<Net> {
    const url = import.meta.env.VITE_SERVER_URL ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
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

  send(msg: ClientMsg) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}
