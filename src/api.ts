// 前端與資料庫溝通：呼叫 Supabase（或本機版）的 RPC 函式，並用定時查詢保持同步（即時開票）。
// 不用 WebSocket：網路不穩時每次查詢都是獨立請求，恢復後下一次就補上最新狀態。
import { useEffect, useRef, useState } from 'preact/hooks';
import type { MeState, PublicState, Unchanged } from '../shared/types.ts';

/** 建置時決定：有設定就連 Supabase；空字串表示同一台主機（本機版） */
const BASE = (import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  // 示範版（npm run build:demo）：不連資料庫，用瀏覽器裡的假資料；正式版建置時整段會被移除
  if (import.meta.env.VITE_DEMO) {
    const { demoRpc } = await import('./demo/mock.ts');
    const d = (await demoRpc(fn, args)) as Record<string, unknown> | null;
    if (d && typeof d === 'object' && typeof d.error === 'string' && typeof d.message === 'string') {
      throw new ApiError(400, d.error, d.message);
    }
    return d as T;
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        // 新版 publishable key（sb_publishable_…）只放 apikey；舊版 anon key 是 JWT，另外放 Authorization
        ...(KEY ? { apikey: KEY } : {}),
        ...(KEY.startsWith('eyJ') ? { authorization: `Bearer ${KEY}` } : {}),
      },
      body: JSON.stringify(args),
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'network', '連線失敗，請再試一次');
  }
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    throw new ApiError(res.status, 'server', typeof data?.message === 'string' ? data.message : `伺服器錯誤（${res.status}）`);
  }
  if (data && typeof data === 'object' && typeof data.error === 'string' && typeof data.message === 'string') {
    throw new ApiError(400, data.error, data.message);
  }
  return data as T;
}

export interface Live {
  pub: PublicState | null;
  me: MeState | null;
  /** 登入失效（密碼被重設、名單更新）→ 回到登入頁 */
  meError: ApiError | null;
  connected: boolean;
  /** 伺服器時間 − 本機時間（倒數計時用） */
  offset: number;
  setMe: (me: MeState) => void;
  /** 動作之後立刻重抓（不用等下一次查詢） */
  refresh: () => void;
}

/**
 * 定時查詢公開狀態（票數）。token：學生端，另外取得自己的 MVP 與選票，並拿得到各 MVP 的網址。
 * intervalMs：大螢幕 1 秒、學生 2 秒、管理員 3 秒。
 */
export function useLive(opts: { token?: string | null; intervalMs?: number }): Live {
  const [pub, setPub] = useState<PublicState | null>(null);
  const [me, setMe] = useState<MeState | null>(null);
  const [meError, setMeError] = useState<ApiError | null>(null);
  const [connected, setConnected] = useState(true);
  const [offset, setOffset] = useState(0);
  const failures = useRef(0);
  const kick = useRef<() => void>(() => {});
  const interval = opts.intervalMs ?? 2000;

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let version: number | null = null;
    let polling = false;
    let again = false;

    async function refreshMe() {
      if (!opts.token) return;
      try {
        setMe(await rpc<MeState>('vote_me', { token: opts.token }));
        setMeError(null);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'bad_session') setMeError(err);
      }
    }

    async function poll() {
      if (stopped) return;
      if (polling) {
        again = true;
        return;
      }
      polling = true;
      if (timer) clearTimeout(timer);
      try {
        const s = await rpc<PublicState | Unchanged>('vote_state', { since: version, token: opts.token ?? null });
        failures.current = 0;
        setConnected(true);
        const next = s.now - Date.now();
        setOffset((prev) => (Math.abs(prev - next) > 1000 ? next : prev));
        if (!('unchanged' in s)) {
          version = s.version;
          setPub(s);
        }
      } catch {
        failures.current++;
        if (failures.current >= 2) setConnected(false);
      } finally {
        polling = false;
        if (again) {
          again = false;
          void poll();
        } else if (!stopped) {
          timer = setTimeout(poll, document.visibilityState === 'hidden' ? 5000 : interval);
        }
      }
    }

    kick.current = () => void poll();
    void poll();
    void refreshMe();
    // 每 20 秒確認一次登入還有效（密碼被重設、被移出名單時回到登入頁）
    const heartbeat = opts.token ? setInterval(() => void refreshMe(), 20_000) : null;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void poll();
        void refreshMe();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (heartbeat) clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [opts.token, interval]);

  return { pub, me, meError, connected, offset, setMe, refresh: () => kick.current() };
}

export function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // 私密瀏覽等情況無法存，忽略
  }
}

/** 以伺服器時間為準、每 intervalMs 更新一次的「現在」。 */
export function useNow(offset: number, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    setNow(Date.now() + offset);
    const id = setInterval(() => setNow(Date.now() + offset), intervalMs);
    return () => clearInterval(id);
  }, [offset, intervalMs]);
  return now;
}
