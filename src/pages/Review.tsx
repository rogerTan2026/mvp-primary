// 老師的自薦點評頁（12/21 課堂用）：列出所有自薦的 MVP，一位一位投影出來點評，標記「已點評」。
// 和投票分開：這裡不顯示票數；要用自薦點評密碼（或管理員密碼）登入。點評密碼不能進管理員頁。
import { useEffect, useRef, useState } from "preact/hooks";
import gameUrl from "../games/kuai-shuai-minesweeper.html?url";
import { isTrack, trackName } from "../../shared/tracks.ts";
import { fmtShort } from "../../shared/format.ts";
import type { SelfRecEntry } from "../../shared/types.ts";
import { shortUrl } from "../../shared/url.ts";
import { ApiError, rpc } from "../api.ts";
import { COURSE, QrCode, WinBar, pad2, useToast } from "../ui/common.tsx";
import { Helper } from "../ui/helper.tsx";
import { Stamp } from "../ui/stamp.tsx";
import { AdminLogin, sessionGet, sessionSet } from "./Admin.tsx";

/** 點評頁的登入另外存（和管理員頁分開） */
const REVIEW_PW_KEY = "mvp-primary-review";

export function Review() {
  const [pw, setPw] = useState<string | null>(() => sessionGet(REVIEW_PW_KEY));
  if (!pw) {
    return (
      <AdminLogin
        title="自薦點評・老師"
        check="vote_review_check"
        label="自薦點評密碼"
        bar="SELF PICK"
        onLogin={(p) => {
          sessionSet(REVIEW_PW_KEY, p);
          setPw(p);
        }}
      />
    );
  }
  return (
    <ReviewBoard
      pw={pw}
      onLogout={() => {
        sessionSet(REVIEW_PW_KEY, null);
        setPw(null);
      }}
    />
  );
}

/** 首頁：正式版在上一層；示範版回到 # */
const HOME_HREF = import.meta.env.VITE_DEMO ? "#" : "../";

function ReviewBoard({ pw, onLogout }: { pw: string; onLogout: () => void }) {
  const [list, setList] = useState<SelfRecEntry[] | null>(null);
  // 管理員關掉了自薦點評頁
  const [closed, setClosed] = useState(false);
  const [hideDone, setHideDone] = useState(false);
  const [showing, setShowing] = useState<number | null>(null);
  // 小幫手的踩地雷：遊戲視窗開著嗎、要小幫手說的話、叫小幫手讓開
  const [game, setGame] = useState(false);
  const [say, setSay] = useState<{ id: number; text: string } | null>(null);
  const [away, setAway] = useState(0);
  const toast = useToast();

  async function load() {
    try {
      setList(await rpc<SelfRecEntry[]>("vote_admin_selfrec", { pw }));
      setClosed(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === "unauthorized") onLogout();
      else if (err instanceof ApiError && err.code === "review_closed")
        setClosed(true);
    }
  }
  useEffect(() => {
    void load();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 5000);
    return () => clearInterval(id);
  }, []);

  // 依上傳先後（資料庫已排好）
  const ordered = list ?? [];

  async function mark(id: number, reviewed: boolean) {
    try {
      setList(
        await rpc<SelfRecEntry[]>("vote_admin_review", { pw, id, reviewed }),
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === "review_closed")
        setClosed(true);
      else toast.show(err instanceof Error ? err.message : "儲存失敗", "error");
    }
  }

  /** 打開 MVP 就算點評過了（自動標記；要取消可以按「取消已點評」） */
  function opened(e: SelfRecEntry) {
    if (!e.reviewed) void mark(e.id, true);
  }

  if (closed)
    return (
      <div class="review">
        <div class="card review-closed">
          <WinBar title="SELF PICK" tone="yellow" />
          <h1 class="card-title">自薦點評已關閉</h1>
          <p>
            12/21
            的自薦點評已經結束。要再打開，請到管理員頁把「自薦點評頁」改成開放。
          </p>
          <a class="btn btn-block" href={HOME_HREF}>
            <span aria-hidden="true">◂</span> 回首頁
          </a>
        </div>
      </div>
    );

  if (!list)
    return (
      <div class="review">
        <div class="loading">載入中…</div>
      </div>
    );

  const done = list.filter((e) => e.reviewed).length;
  const current =
    showing !== null ? ordered.find((e) => e.id === showing) : undefined;

  return (
    <div class="review">
      <header class="review-head">
        <div>
          <p class="eyebrow">
            <span class="eyebrow-rule" aria-hidden="true" />
            {COURSE} · 12/21 課堂
          </p>
          <h1 class="review-title">
            <span class="display">Self Pick</span>
            <span class="review-title-zh">自薦點評</span>
          </h1>
        </div>
        <div class="review-count">
          <span>
            <strong>{list.length}</strong> 份自薦
          </span>
          <span>
            已點評 <strong>{done}</strong>
          </span>
          <span>
            未點評 <strong>{list.length - done}</strong>
          </span>
        </div>
      </header>

      {current ? (
        <Showing
          e={current}
          index={ordered.indexOf(current)}
          total={ordered.length}
          onPrev={() =>
            setShowing(ordered[Math.max(0, ordered.indexOf(current) - 1)].id)
          }
          onNext={() =>
            setShowing(
              ordered[
                Math.min(ordered.length - 1, ordered.indexOf(current) + 1)
              ].id,
            )
          }
          onMark={(v) => void mark(current.id, v)}
          onOpen={() => opened(current)}
          onClose={() => setShowing(null)}
        />
      ) : (
        <>
          <div class="review-tools">
            <label class="review-hide">
              <input
                type="checkbox"
                checked={hideDone}
                onChange={(e) =>
                  setHideDone((e.target as HTMLInputElement).checked)
                }
              />
              隱藏已點評
            </label>
            <span class="review-spacer" />
            {ordered.length > 0 && (
              <button
                class="btn btn-solid"
                onClick={() =>
                  setShowing(
                    (ordered.find((x) => !x.reviewed) ?? ordered[0]).id,
                  )
                }
              >
                開始點評 ▶
              </button>
            )}
            <button class="link-btn link-btn-light" onClick={onLogout}>
              登出
            </button>
          </div>
          {list.length === 0 ? (
            <p class="empty review-empty">
              還沒有同學自薦。同學在上傳 MVP 時勾選「自薦」就會出現在這裡。
            </p>
          ) : (
            <ol class="review-grid">
              {ordered
                .filter((e) => !(hideDone && e.reviewed))
                .map((e) => (
                  <li
                    key={e.id}
                    class={`review-card${e.reviewed ? " review-card-done" : ""}`}
                  >
                    <div class="review-card-top">
                      <span class="review-num">
                        {pad2(ordered.indexOf(e) + 1)}
                      </span>
                      {e.reviewed && (
                        <span class="review-done">
                          <Stamp size={18} /> 已點評
                        </span>
                      )}
                    </div>
                    <div class="review-name">
                      {e.name}
                      {isTrack(e.track) && (
                        <span class="track-tag">{trackName(e.track)}</span>
                      )}
                    </div>
                    <div class="review-ptitle">
                      {e.title || "（沒有填作品名稱）"}
                    </div>
                    {e.summary && <p class="review-summary">{e.summary}</p>}
                    <a
                      class="review-url"
                      href={e.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => opened(e)}
                      onAuxClick={() => opened(e)}
                    >
                      {shortUrl(e.url)} ↗
                    </a>
                    <div class="review-card-actions">
                      <button
                        class="btn btn-sm btn-solid"
                        onClick={() => setShowing(e.id)}
                      >
                        上台
                      </button>
                      <button
                        class="btn btn-sm"
                        onClick={() => void mark(e.id, !e.reviewed)}
                      >
                        {e.reviewed ? "取消已點評" : "標記已點評"}
                      </button>
                    </div>
                  </li>
                ))}
            </ol>
          )}
        </>
      )}
      {/* 小幫手：只在清單出現，投影同學作品時不出現 */}
      {!current && (
        <Helper
          tips={reviewTips(() => {
            // 開遊戲：小幫手先飄回邊邊讓開，過關再出來說八卦
            setGame(true);
            setAway((n) => n + 1);
          })}
          say={say}
          away={away}
        />
      )}
      {game && (
        <GameWindow
          onClose={() => setGame(false)}
          onWin={() => {
            // 等遊戲的過關畫面出來（1.2 秒）再說
            window.setTimeout(
              () => setSay((p) => ({ id: (p?.id ?? 0) + 1, text: GOSSIP })),
              1400,
            );
          }}
        />
      )}
      {toast.node}
    </div>
  );
}

/** 酷帥踩地雷過關後，小幫手說的八卦 */
const GOSSIP = "老師工作上應該也有踩過雷，酷吧？";

function reviewTips(onStart: () => void) {
  return [
    <>這裡列出所有自薦的 MVP，依上傳先後排列。</>,
    <>
      按「<strong>開始點評</strong>」一次投影一位。
    </>,
    <>By the way跟你們講個八卦，不要傳出去喔。</>,
    <>踩地雷過了就告訴你。</>,
    <>
      酷 1 分、帥 2 分，數字是周圍 8
      格的總分。按右鍵標記：按一下是酷、再按一下是帥。翻完所有安全格就過關。
    </>,
    <span class="helper-play">
      <button type="button" class="btn btn-solid" onClick={onStart}>
        開始遊戲
      </button>
    </span>,
  ];
}

/**
 * 酷帥踩地雷：Windows 2000 小視窗裡放 iframe（遊戲過關時對 window.parent 送 postMessage）。
 * 按 ✕、Esc 或點視窗外面關掉。
 */
function GameWindow({
  onClose,
  onWin,
}: {
  onClose: () => void;
  onWin: (seconds: number) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const won = useRef(false);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const d = e.data as { type?: string; seconds?: number } | null;
      if (d?.type !== "kuai-shuai-win" || won.current) return;
      won.current = true;
      onWin(Number(d.seconds) || 0);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("message", onMsg);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("message", onMsg);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose, onWin]);
  return (
    <div
      class="game-backdrop"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div class="game-win" role="dialog" aria-label="酷帥踩地雷">
        <div class="win-bar win-bar-purple">
          <span class="win-title">酷帥踩地雷</span>
          <span class="win-btns">
            <button
              type="button"
              class="win-btn game-x"
              aria-label="關閉遊戲"
              onClick={onClose}
            />
          </span>
        </div>
        <iframe
          ref={frame}
          class="game-frame"
          src={gameUrl}
          title="酷帥踩地雷"
          onLoad={() => {
            const f = frame.current;
            if (!f) return;
            // 同一個網站，可以量遊戲實際大小，讓視窗剛好包住棋盤
            try {
              const d = f.contentDocument?.querySelector(
                ".ms",
              ) as HTMLElement | null;
              if (d) {
                f.style.width = `${d.offsetWidth + 32}px`;
                f.style.height = `${d.offsetHeight + 32}px`;
              }
            } catch {
              // 量不到就用預設大小
            }
            f.focus();
          }}
        />
      </div>
    </div>
  );
}

function Showing(p: {
  e: SelfRecEntry;
  index: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  onMark: (v: boolean) => void;
  onOpen: () => void;
  onClose: () => void;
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
          {e.reviewed && (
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
          ← 回清單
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
          class="btn"
          href={e.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={p.onOpen}
          onAuxClick={p.onOpen}
        >
          打開 MVP ↗
        </a>
        <button
          class={`btn ${e.reviewed ? "" : "btn-solid"}`}
          onClick={() => p.onMark(!e.reviewed)}
        >
          {e.reviewed ? "取消已點評" : "標記已點評"}
        </button>
      </div>
      <p class="showing-keys">鍵盤 ← → 換人、Esc 回清單</p>
    </section>
  );
}
