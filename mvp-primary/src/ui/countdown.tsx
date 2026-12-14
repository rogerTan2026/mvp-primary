// 倒數計時：上傳截止、投票開始、投票截止（只在「依時間表」而且有設定時間時顯示；手動開放沒有截止，不倒數）。
// 時間到了資料庫會自動開放或關閉，畫面下一次查詢就會換成新的狀態。
import { fmtWhen } from '../../shared/format.ts';
import type { PublicState } from '../../shared/types.ts';
import { useNow } from '../api.ts';

export interface CountdownItem {
  key: string;
  label: string;
  at: number;
  /** 顯示在倒數後面的說明，例如「12/28（一）23:59 截止」 */
  note: string;
}

export function countdownItems(pub: PublicState): CountdownItem[] {
  const sc = pub.schedule;
  const items: CountdownItem[] = [];
  if (sc.uploadPhase === 'open' && sc.uploadMode === 'auto' && sc.uploadUntil) {
    items.push({ key: 'upload-end', label: '上傳截止倒數', at: sc.uploadUntil, note: `${fmtWhen(sc.uploadUntil)} 截止上傳` });
  }
  if (sc.votingPhase === 'before' && sc.votingMode === 'auto' && sc.votingFrom) {
    items.push({ key: 'vote-start', label: '投票開始倒數', at: sc.votingFrom, note: `${fmtWhen(sc.votingFrom)} 開始投票` });
  }
  if (sc.votingPhase === 'open' && sc.votingMode === 'auto' && sc.votingUntil) {
    items.push({ key: 'vote-end', label: '投票截止倒數', at: sc.votingUntil, note: `${fmtWhen(sc.votingUntil)} 截止投票` });
  }
  return items;
}

function parts(ms: number) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(t / 86400);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { d, hh: pad(Math.floor((t % 86400) / 3600)), mm: pad(Math.floor((t % 3600) / 60)), ss: pad(t % 60) };
}

/** 一排倒數：標籤＋點陣數字（天、時:分:秒）＋截止時間 */
export function Countdown({ pub, offset, class: cls }: { pub: PublicState; offset: number; class?: string }) {
  const now = useNow(offset, 1000);
  const items = countdownItems(pub);
  if (items.length === 0) return null;
  return (
    <div class={`countdown${cls ? ` ${cls}` : ''}`}>
      {items.map((it) => {
        const left = it.at - now;
        const p = parts(left);
        const urgent = left > 0 && left < 3600_000;
        return (
          <div key={it.key} class={`cd-row${urgent ? ' cd-urgent' : ''}`} role="timer" aria-label={`${it.label}：${it.note}`}>
            <span class="cd-label">{it.label}</span>
            <span class="cd-time" aria-hidden="true">
              {p.d > 0 && (
                <>
                  <b>{p.d}</b>
                  <small>天</small>
                </>
              )}
              <b>{p.hh}</b>
              <i class="cd-sep" />
              <b>{p.mm}</b>
              <i class="cd-sep" />
              <b>{p.ss}</b>
            </span>
            <span class="cd-note">{it.note}</span>
          </div>
        );
      })}
    </div>
  );
}
