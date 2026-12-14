import type { Schedule } from './types.ts';

// 時間顯示：一律用台灣時間（Asia/Taipei，UTC+8，沒有日光節約），和管理員設定的時間表一致。

const TZ_OFFSET = 8 * 3600_000;
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

function parts(ms: number) {
  const d = new Date(ms + TZ_OFFSET);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    w: WEEK[d.getUTCDay()],
    hh: String(d.getUTCHours()).padStart(2, '0'),
    mm: String(d.getUTCMinutes()).padStart(2, '0'),
  };
}

/** 12/14（一） */
export function fmtDay(ms: number): string {
  const p = parts(ms);
  return `${p.m}/${p.d}（${p.w}）`;
}

/** 12/14（一）09:00；整點 00:00 只寫日期，23:59 寫「12/28（一）23:59」 */
export function fmtWhen(ms: number): string {
  const p = parts(ms);
  return p.hh === '00' && p.mm === '00' ? fmtDay(ms) : `${fmtDay(ms)} ${p.hh}:${p.mm}`;
}

/** 毫秒 → <input type="datetime-local"> 的值（台灣時間） */
export function toLocalInput(ms: number | null): string {
  if (ms === null) return '';
  const p = parts(ms);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}T${p.hh}:${p.mm}`;
}

/** <input type="datetime-local"> 的值（台灣時間）→ 毫秒；空白 → null */
export function fromLocalInput(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - TZ_OFFSET;
}

/** 管理員表格用：12/9 14:05 */
export function fmtShort(ms: number | null | undefined): string {
  if (!ms) return '';
  const p = parts(ms);
  return `${p.m}/${p.d} ${p.hh}:${p.mm}`;
}

/** 投票期間的文字：12/21（一）～12/28（一）23:59 */
export function votingWindowText(sc: Schedule): string {
  if (sc.votingMode === 'open') return '開放中';
  if (sc.votingMode === 'closed') return '已關閉';
  const from = sc.votingFrom ? fmtWhen(sc.votingFrom) : '';
  const until = sc.votingUntil ? fmtWhen(sc.votingUntil) : '';
  return from && until ? `${from}～${until}` : from ? `${from} 起` : until ? `到 ${until}` : '開放中';
}

/**
 * 投票還沒開始：依時間表還沒到，或老師手動關著而且一票都還沒投。
 * 這段時間開票看板改顯示「已上傳幾人、哪天開票」，MVP 卡片不顯示票數。
 */
export function isBeforeVoting(sc: Schedule, votes: number): boolean {
  return sc.votingPhase === 'before' || (sc.votingMode === 'closed' && votes === 0);
}

/** 投票開始的日子（依時間表）：「12/21（一）」，有指定時刻就加上時刻；手動模式或沒設時間 → null */
export function votingStartText(sc: Schedule): string | null {
  return sc.votingMode === 'auto' && sc.votingFrom ? fmtWhen(sc.votingFrom) : null;
}

/** 卡片上的小標籤用：「12/21」；手動模式或沒設時間 → null */
export function votingStartShort(sc: Schedule): string | null {
  if (sc.votingMode !== 'auto' || !sc.votingFrom) return null;
  const p = parts(sc.votingFrom);
  return `${p.m}/${p.d}`;
}
