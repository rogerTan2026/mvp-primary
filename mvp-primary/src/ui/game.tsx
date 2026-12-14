// 酷帥踩地雷彩蛋（12/21 老師點評的彩蛋）：小幫手講八卦 → 遊戲說明 → 開始遊戲 → 過關後小幫手說八卦。
// 自薦點評頁、學生頁（投票開始後）共用。
import { useEffect, useRef, useState } from "preact/hooks";
import gameUrl from "../games/kuai-shuai-minesweeper.html?url";

/** 酷帥踩地雷過關後，小幫手說的八卦 */
export const GOSSIP = "八卦？上課不是講過了嗎？";

/** 手機、平板（沒有右鍵）：遊戲用長按標記 */
function isTouch() {
  return (
    typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches
  );
}

/** 小幫手的彩蛋對話（接在各頁自己的說明後面）：八卦 → 遊戲說明 → 開始遊戲 */
export function gameTips(onStart: () => void) {
  return [
    <>By the way跟你們講個八卦，不要傳出去喔。</>,
    <>踩地雷過了就告訴你。</>,
    isTouch() ? (
      <>
        酷 1 分、帥 2 分，數字是周圍 8
        格的總分。長按格子標記：長按一下是酷、再長按一下是帥。翻完所有安全格就過關。
      </>
    ) : (
      <>
        酷 1 分、帥 2 分，數字是周圍 8
        格的總分。按右鍵標記：按一下是酷、再按一下是帥。翻完所有安全格就過關。
      </>
    ),
    <span class="helper-play">
      <button type="button" class="btn btn-solid" onClick={onStart}>
        開始遊戲
      </button>
    </span>,
  ];
}

/**
 * 彩蛋的狀態：start() 開遊戲（小幫手先飄回邊邊讓開），過關 1.4 秒後小幫手出來說八卦。
 * 回傳的 say、away 交給 <Helper>，window 放在頁面上。
 */
export function useGame() {
  const [game, setGame] = useState(false);
  const [say, setSay] = useState<{ id: number; text: string } | null>(null);
  const [away, setAway] = useState(0);
  const start = () => {
    setGame(true);
    setAway((n) => n + 1);
  };
  const window_ = game ? (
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
  ) : null;
  return { say, away, start, window: window_ };
}

/**
 * 酷帥踩地雷：Windows 2000 小視窗裡放 iframe（遊戲過關時對 window.parent 送 postMessage）。
 * 按 ✕、Esc 或點視窗外面關掉。
 */
export function GameWindow({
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
            // 焦點在遊戲裡時，Esc 是送到遊戲的頁面：也要能關掉
            try {
              f.contentWindow?.addEventListener("keydown", (e) => {
                if (e.key === "Escape") onClose();
              });
            } catch {
              // 加不上就只能按 ✕ 或點視窗外面
            }
            f.focus();
          }}
        />
      </div>
    </div>
  );
}
