// 正字記票：台灣開票的計票方式，一筆代表一票，五票寫成一個「正」。
// 筆順：上橫 → 中豎 → 中間右短橫 → 左下短豎 → 下橫。新增的筆畫會「寫」出來（減少動態效果時直接顯示）。
import { useRef } from 'preact/hooks';

/** 「正」的五筆（20×20 格） */
const STROKES = ['M3 3.5H17', 'M10 3.5V16.5', 'M10 10H15.5', 'M5 10V16.5', 'M2.5 16.5H17.5'];

export function Tally({ count, class: cls, label = true }: { count: number; class?: string; label?: boolean }) {
  const prev = useRef(count);
  const from = Math.min(prev.current, count);
  prev.current = count;
  const groups = Math.ceil(count / 5);
  return (
    <span class={`tally${cls ? ` ${cls}` : ''}`} role={label ? 'img' : undefined} aria-label={label ? `${count} 票` : undefined} aria-hidden={label ? undefined : 'true'}>
      {Array.from({ length: groups }, (_, g) => {
        const n = Math.min(5, count - g * 5);
        return (
          <svg key={g} class="tally-glyph" viewBox="1.5 2 17 16" aria-hidden="true">
            {STROKES.slice(0, n).map((d, i) => {
              const k = g * 5 + i;
              const fresh = k >= from;
              return (
                <path
                  key={i}
                  d={d}
                  pathLength={1}
                  class={fresh ? 'tally-new' : undefined}
                  style={fresh ? { animationDelay: `${(k - from) * 180}ms` } : undefined}
                />
              );
            })}
          </svg>
        );
      })}
    </span>
  );
}
