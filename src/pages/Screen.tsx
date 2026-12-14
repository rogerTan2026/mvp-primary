// 開票大螢幕（投影／電視，橫式）：每條賽道一欄、賽道內依票數排行（前 2 名進決賽），票數跳動、名次換位滑動；
// 角落 QR code 給同學掃描登入。
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { fmtWhen, isBeforeVoting } from '../../shared/format.ts';
import { MvpSearchButton } from '../ui/search.tsx';
import { FINALISTS_PER_TRACK, groupByTrack, isFinalist } from '../../shared/tracks.ts';
import type { Entry, PublicState } from '../../shared/types.ts';
import { useLive } from '../api.ts';
import { COURSE, ConnectionDot, QrCode, WinBar, pad2 } from '../ui/common.tsx';
import { reducedMotion, useTween } from '../ui/motion.ts';
import { Countdown } from '../ui/countdown.tsx';
import { Stamp } from '../ui/stamp.tsx';
import { Tally } from '../ui/tally.tsx';

/** 學生頁網址：大螢幕在 …/screen/，學生頁在它的上一層 */
function studentUrl(): string {
  // 示範版只有一頁：QR code 指向示範版本身
  // #vote：掃描後直接到同學登入，不用先選入口
  if (import.meta.env.VITE_DEMO) return `${location.href.replace(/#.*$/, '')}#vote`;
  const u = new URL('../', location.href);
  u.search = '';
  u.hash = 'vote';
  return u.toString();
}

export function Screen() {
  const live = useLive({ intervalMs: 1000 });
  const pub = live.pub;
  const url = useMemo(studentUrl, []);
  if (!pub) {
    return (
      <div class="screen">
        <div class="loading">連線中…</div>
      </div>
    );
  }
  return (
    <div class="screen">
      <header class="screen-head">
        <div class="screen-titles">
          <p class="eyebrow">
            <span class="eyebrow-rule" aria-hidden="true" />
            {COURSE} · MVP 初選
          </p>
          <h1 class="screen-title">
            <span class="display">Live Count</span>
            <span class="screen-title-zh">即時開票</span>
          </h1>
        </div>
        <Stats pub={pub} />
        <div class="screen-qr">
          <QrCode text={url} label="學生投票頁 QR code" />
          <span>掃描登入投票</span>
        </div>
      </header>
      <Board pub={pub} />
      <footer class="screen-foot">
        <Phase pub={pub} />
        <Countdown pub={pub} offset={live.offset} class="screen-countdown" />
        <span class="screen-rules">
          每條賽道各 {pub.votesPerTrack} 票 · 前 {FINALISTS_PER_TRACK} 名進決賽
        </span>
        <MvpSearchButton class="screen-search" />
        <ConnectionDot connected={live.connected} />
      </footer>
    </div>
  );
}

function Phase({ pub }: { pub: PublicState }) {
  const sc = pub.schedule;
  if (sc.votingPhase === 'open')
    return (
      <span class="phase phase-open phase-lg">
        <span class="phase-dot" aria-hidden="true" />
        投票中
      </span>
    );
  if (sc.votingPhase === 'closed') return <span class="phase phase-closed phase-lg">投票已截止</span>;
  if (sc.uploadPhase === 'open')
    return (
      <span class="phase phase-open phase-lg">
        <span class="phase-dot" aria-hidden="true" />
        上傳中
      </span>
    );
  return (
    <span class="phase phase-pending phase-lg">{sc.votingFrom && sc.votingMode === 'auto' ? `${fmtWhen(sc.votingFrom)} 開始投票` : '尚未開始投票'}</span>
  );
}

function Num({ value }: { value: number }) {
  const v = useTween(value, 500, 1);
  return <>{Math.round(v)}</>;
}

function Stats({ pub }: { pub: PublicState }) {
  const s = pub.stats;
  return (
    <dl class="screen-stats">
      <div>
        <dt>已開出</dt>
        <dd>
          <Num value={s.votes} />
          <small>票</small>
        </dd>
      </div>
      <div>
        <dt>已投票</dt>
        <dd>
          <Num value={s.voters} />
          <small>/{s.roster} 人</small>
        </dd>
      </div>
      <div>
        <dt>MVP</dt>
        <dd>
          <Num value={s.submitted} />
          <small>份</small>
        </dd>
      </div>
    </dl>
  );
}

/** 名次換位：每一列從舊位置滑到新位置（兩欄時也能左右移動）。 */
function useFlip2D(ref: { current: HTMLElement | null }) {
  const prev = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const next = new Map<string, DOMRect>();
    const skip = reducedMotion();
    for (const child of Array.from(el.children) as HTMLElement[]) {
      const key = child.dataset.key;
      if (!key) continue;
      const r = child.getBoundingClientRect();
      next.set(key, r);
      const old = prev.current.get(key);
      if (!skip && old && (old.top !== r.top || old.left !== r.left) && typeof child.animate === 'function') {
        child.animate(
          [{ transform: `translate(${old.left - r.left}px, ${old.top - r.top}px)` }, { transform: 'translate(0, 0)' }],
          { duration: 700, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        );
      }
    }
    prev.current = next;
  });
}

function useWidth(): number {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

function Board({ pub }: { pub: PublicState }) {
  const wide = useWidth() >= 900;
  const groups = groupByTrack(pub.entries);
  // 每條賽道一欄；列高以人最多的賽道為準（人多時字自動縮小）
  const rows = Math.max(5, ...groups.map((g) => g.items.length));
  if (isBeforeVoting(pub.schedule, pub.stats.votes)) return <PreVoteBoard pub={pub} />;
  const done = pub.schedule.votingPhase === 'closed';
  return (
    <section class="board">
      <WinBar title="RESULT" right={<span class="live-tag">● LIVE</span>} />
      {groups.length === 0 ? (
        <p class="board-empty">等待同學上傳 MVP…</p>
      ) : (
        <div
          class={`board-tracks${wide ? '' : ' board-tracks-narrow'}`}
          style={{ gridTemplateColumns: wide ? `repeat(${groups.length}, minmax(0, 1fr))` : undefined }}
        >
          {groups.map((g) => (
            <TrackColumn key={g.id} name={g.name} items={g.items} rows={rows} done={done} />
          ))}
        </div>
      )}
    </section>
  );
}

function TrackColumn({ name, items, rows, done }: { name: string; items: Entry[]; rows: number; done: boolean }) {
  const ref = useRef<HTMLOListElement>(null);
  useFlip2D(ref);
  return (
    <div class="board-track">
      <h2 class="board-track-name">
        {name}
        <span>{items.length} 份</span>
      </h2>
      <ol
        ref={ref}
        class="board-list board-list-track"
        style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`, '--rows': rows } as Record<string, string | number>}
      >
        {items.map((e) => {
          const lead = e.rank === 1 && e.votes > 0;
          const final = isFinalist(e);
          return (
            <li
              key={e.id}
              data-key={String(e.id)}
              class={`board-row board-row-t${lead ? ' board-lead' : ''}${final ? ' board-final' : ''}`}
            >
              <span class="board-rank">{pad2(e.rank)}</span>
              <span class="board-who">
                <span class="board-name">
                  <span class="board-name-text">{e.name}</span>
                  {final && <span class="board-final-tag">{done ? '進決賽' : '暫列決賽'}</span>}
                </span>
                <Tally count={e.votes} class="board-tally" label={false} />
              </span>
              <span class="board-votes">
                {lead && <Stamp size="0.8em" class="board-stamp" />}
                <span key={e.votes} class="bump">
                  {e.votes}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** 投票開始前：只顯示大大的「已上傳 X 人」 */
function PreVoteBoard({ pub }: { pub: PublicState }) {
  const { submitted } = pub.stats;
  return (
    <section class="board">
      <WinBar title="UPLOADS" right={<span class="live-tag">● LIVE</span>} />
      <div class="board-prevote">
        <div class="prevote-label">已上傳 MVP</div>
        <div class="prevote-num">
          <strong>
            <Num value={submitted} />
          </strong>
          <span>人</span>
        </div>
      </div>
    </section>
  );
}
