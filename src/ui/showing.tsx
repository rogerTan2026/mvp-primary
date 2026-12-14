// 投影一份 MVP：大大的姓名、賽道、作品名稱、簡述、網址、QR code。
// 自薦點評頁（有「已點評」）與「搜尋 MVP」（大螢幕、自薦點評頁，沒有已點評）共用。
import { useEffect } from "preact/hooks";
import { fmtShort } from "../../shared/format.ts";
import { isTrack, trackName } from "../../shared/tracks.ts";
import type { MvpCard } from "../../shared/types.ts";
import { shortUrl } from "../../shared/url.ts";
import { QrCode, WinBar, pad2 } from "./common.tsx";
import { Stamp } from "./stamp.tsx";

export function Showing(p: {
  e: MvpCard & { reviewed?: boolean };
  index: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  /** 「← 回清單」或「← 回搜尋」 */
  closeLabel?: string;
  /** 按「打開 MVP」時（自薦點評頁用來自動標記已點評） */
  onOpen?: () => void;
  /** 有給才顯示「已點評」章與「標記已點評」按鈕（自薦點評頁） */
  onMark?: (v: boolean) => void;
}) {
  useEffect(() => {
    const on = (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLInputElement) return;
      if (ev.key === "ArrowRight" || ev.key === "PageDown") p.onNext();
      else if (ev.key === "ArrowLeft" || ev.key === "PageUp") p.onPrev();
      else if (ev.key === "Escape") p.onClose();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });
  const e = p.e;
  const closeLabel = p.closeLabel ?? "回清單";
  return (
    <section class="showing" aria-live="polite">
      <WinBar
        title="NOW SHOWING"
        tone="yellow"
        right={
          <span class="showing-pos">
            {pad2(p.index + 1)} / {pad2(p.total)}
          </span>
        }
      />
      <div class="showing-body" key={e.id}>
        <div class="showing-main">
          <div class="showing-name">
            {e.name}
            {isTrack(e.track) && (
              <span class="track-tag">{trackName(e.track)}</span>
            )}
          </div>
          <div class="showing-title">{e.title || "（沒有填作品名稱）"}</div>
          {e.summary && <p class="showing-summary">{e.summary}</p>}
          <a
            class="showing-url"
            href={e.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={p.onOpen}
            onAuxClick={p.onOpen}
          >
            {shortUrl(e.url)} <span aria-hidden="true">↗</span>
          </a>
          <div class="showing-meta">最後修改 {fmtShort(e.updatedAt)}</div>
          {p.onMark && e.reviewed && (
            <div class="showing-done">
              <Stamp size={30} /> 已點評
            </div>
          )}
        </div>
        <div class="showing-qr">
          <QrCode text={e.url} label={`${e.name} 的 MVP 網址 QR code`} />
          <span>掃描打開 MVP</span>
        </div>
      </div>
      <div class="showing-actions">
        <button class="btn" onClick={p.onClose}>
          ← {closeLabel}
        </button>
        <span class="review-spacer" />
        <button class="btn" disabled={p.index === 0} onClick={p.onPrev}>
          上一位
        </button>
        <button
          class="btn"
          disabled={p.index >= p.total - 1}
          onClick={p.onNext}
        >
          下一位
        </button>
        <a
          class={`btn${p.onMark ? "" : " btn-solid"}`}
          href={e.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={p.onOpen}
          onAuxClick={p.onOpen}
        >
          打開 MVP ↗
        </a>
        {p.onMark && (
          <button
            class={`btn ${e.reviewed ? "" : "btn-solid"}`}
            onClick={() => p.onMark?.(!e.reviewed)}
          >
            {e.reviewed ? "取消已點評" : "標記已點評"}
          </button>
        )}
      </div>
      <p class="showing-keys">鍵盤 ← → 換人、Esc {closeLabel}</p>
    </section>
  );
}
