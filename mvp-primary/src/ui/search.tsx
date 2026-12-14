// 「搜尋 MVP」：開票大螢幕與自薦點評頁右上角的按鈕。搜尋所有同學的 MVP（姓名、作品名稱、簡述、賽道、網址），
// 點一份就用自薦點評的投影介面跳出來（沒有「已點評」）；可以上一位／下一位、Esc 回搜尋。
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { isTrack, trackName } from "../../shared/tracks.ts";
import type { MvpCard } from "../../shared/types.ts";
import { shortUrl } from "../../shared/url.ts";
import { rpc } from "../api.ts";
import { WinBar } from "./common.tsx";
import { Showing } from "./showing.tsx";

export function MvpSearchButton({ class: cls = "" }: { class?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        class={`btn search-btn ${cls}`}
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true">⌕</span> 搜尋 MVP
      </button>
      {open && <MvpSearch onClose={() => setOpen(false)} />}
    </>
  );
}

const norm = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

function MvpSearch({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<MvpCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    rpc<MvpCard[]>("vote_mvp_list", {})
      .then(setList)
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : "讀不到 MVP，請再試一次"),
      );
  }, []);

  const found = useMemo(() => {
    if (!list) return [];
    const k = norm(q);
    if (!k) return list;
    return list.filter((e) =>
      norm(
        [
          e.name,
          e.title,
          e.summary,
          isTrack(e.track) ? trackName(e.track) : "",
          shortUrl(e.url),
        ].join(" "),
      ).includes(k),
    );
  }, [list, q]);

  // 搜尋畫面：Esc 關掉（投影畫面的 Esc 由 Showing 自己處理：回搜尋）
  useEffect(() => {
    if (sel !== null) return;
    input.current?.focus();
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [sel]);

  const current = sel !== null ? found[sel] : undefined;

  return (
    <div
      class="mvp-search-backdrop"
      onClick={(e) =>
        e.target === e.currentTarget && (current ? setSel(null) : onClose())
      }
    >
      {current ? (
        <div class="mvp-search-show">
          <Showing
            e={current}
            index={sel!}
            total={found.length}
            onPrev={() => setSel((i) => Math.max(0, (i ?? 0) - 1))}
            onNext={() =>
              setSel((i) => Math.min(found.length - 1, (i ?? 0) + 1))
            }
            onClose={() => setSel(null)}
            closeLabel="回搜尋"
          />
        </div>
      ) : (
        <div class="card mvp-search" role="dialog" aria-label="搜尋 MVP">
          <WinBar title="SEARCH MVP" onClose={onClose} />
          <input
            ref={input}
            class="text-input mvp-search-input"
            type="search"
            value={q}
            onInput={(e) => setQ((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && found.length > 0) setSel(0);
            }}
            placeholder="輸入姓名、作品名稱、賽道…"
            aria-label="搜尋 MVP"
            autocomplete="off"
          />
          <div class="mvp-search-list" role="list">
            {error ? (
              <p class="form-error">{error}</p>
            ) : list === null ? (
              <p class="muted">讀取中…</p>
            ) : list.length === 0 ? (
              <p class="muted">還沒有人上傳 MVP</p>
            ) : found.length === 0 ? (
              <p class="muted">找不到「{q.trim()}」</p>
            ) : (
              found.map((e, i) => (
                <button
                  key={e.id}
                  type="button"
                  role="listitem"
                  class="mvp-search-item"
                  onClick={() => setSel(i)}
                >
                  <span class="mvp-search-name">
                    {e.name}
                    {isTrack(e.track) && (
                      <span class="track-tag">{trackName(e.track)}</span>
                    )}
                  </span>
                  <span class="mvp-search-title">
                    {e.title || "（沒有填作品名稱）"}
                  </span>
                </button>
              ))
            )}
          </div>
          <div class="mvp-search-foot muted">
            {list ? `共 ${found.length} / ${list.length} 份` : ""}
            ・點一份就投影出來
          </div>
        </div>
      )}
    </div>
  );
}
