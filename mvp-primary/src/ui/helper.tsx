// 小幫手（杯蓋）：平常靜靜躲在右下角螢幕邊探頭（不會動），點它才飄進來，用對話框說明這一頁怎麼用。
// 動畫是三段透明背景的 AVIF（綠幕版去背）：飄進來（播一次）→ 待機眨眼（一直播）→ 飄回去（播一次）。
// AVIF 比 WebP 小很多；不支援 AVIF 的舊瀏覽器改用靜態圖（不播動畫）。
// 每次播放都用新的 blob 網址，動畫才會從第一格開始。
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import arriveAvif from "./helper/arrive.avif";
import idleAvif from "./helper/idle.avif";
import leaveAvif from "./helper/leave.avif";
import peekUrl from "./helper/peek.webp";
import stillUrl from "./helper/still.webp";

/** 飄進來整段的長度（24 fps、1.5 倍速）；停好（約 1.8 秒）就先冒出對話框，播完再換成待機眨眼 */
const ARRIVE_MS = 3273;
const BALLOON_MS = 1830;
const LEAVE_MS = 1170;

/** 小幫手出來時暫停整頁的 CRT 模糊：模糊層蓋在動畫上面，每一格都要重算整個畫面，動畫會卡 */
function setHelperOut(out: boolean) {
  document.documentElement.classList.toggle("helper-out", out);
}

/** 瀏覽器看不看得懂 AVIF（2×2 的小圖試解一次） */
const AVIF_TEST =
  "data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAGGbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAACxpbG9jAAAAAEQAAAIAAQAAAAEAAAG/AAAAKAACAAAAAQAAAa4AAAARAAAAQmlpbmYAAAAAAAIAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAABppbmZlAgAAAAACAABhdjAxQWxwaGEAAAAAGmlyZWYAAAAAAAAADmF1eGwAAgABAAEAAADDaXBycAAAAJ1pcGNvAAAAFGlzcGUAAAAAAAAAAgAAAAIAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAAA5waXhpAAAAAAEIAAAADGF2MUOBABwAAAAAOGF1eEMAAAAAdXJuOm1wZWc6bXBlZ0I6Y2ljcDpzeXN0ZW1zOmF1eGlsaWFyeTphbHBoYQAAAAAeaXBtYQAAAAAAAAACAAEEAQKDBAACBAEFhgcAAABBbWRhdBIACgQYADYVMgcYACihABCgEgAKCBgANogIaDQgMhoZR4eGIYeeeeaAAACQQMkcYUsrTY9RRU6koA==";
let avifOk: Promise<boolean> | null = null;
function canAvif(): Promise<boolean> {
  avifOk ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.width === 2);
    img.onerror = () => resolve(false);
    img.src = AVIF_TEST;
  });
  return avifOk;
}

const blobs = new Map<string, Promise<Blob>>();
function blobOf(url: string): Promise<Blob> {
  let p = blobs.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.blob();
    });
    p.catch(() => blobs.delete(url));
    blobs.set(url, p);
  }
  return p;
}
/** 一個全新的網址（同一張圖），讓只播一次的動畫重新開始 */
async function freshUrl(url: string): Promise<string> {
  try {
    return URL.createObjectURL(await blobOf(url));
  } catch {
    return `${url}#${Date.now()}`;
  }
}

type Phase = "peek" | "arrive" | "idle" | "leave";

/**
 * tips：依序說的話（可以放按鈕）。
 * say：從外面叫小幫手說一句話（id 換了就說；還躲在邊邊的話會先飄進來）。
 * away：數字換了就飄回邊邊（例如打開小遊戲時讓開）。
 */
export function Helper({
  tips,
  say,
  away,
}: {
  tips: ComponentChildren[];
  say?: { id: number; text: ComponentChildren } | null;
  away?: number;
}) {
  const [phase, setPhase] = useState<Phase>("peek");
  const [src, setSrc] = useState(peekUrl);
  const [tip, setTip] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  const timer2 = useRef<number | undefined>(undefined);
  const lastBlob = useRef<string | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const [override, setOverride] = useState<ComponentChildren | null>(null);

  function show(url: string) {
    if (lastBlob.current) URL.revokeObjectURL(lastBlob.current);
    lastBlob.current = url.startsWith("blob:") ? url : null;
    setSrc(url);
  }

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      window.clearTimeout(timer2.current);
      if (lastBlob.current) URL.revokeObjectURL(lastBlob.current);
      setHelperOut(false);
    },
    [],
  );

  // 探頭以外（飄進來、待機、飄回去）都暫停模糊
  useEffect(() => setHelperOut(phase !== "peek"), [phase]);

  // 頁面閒下來後先在背景下載「飄進來」，第一次點就不用等（省流量模式、2G 不下載）
  useEffect(() => {
    const c = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    if (c?.saveData || /2g/.test(c?.effectiveType ?? "")) return;
    const t = window.setTimeout(prefetch, 4000);
    return () => window.clearTimeout(t);
  }, []);

  /** 滑鼠移上去、手指碰到時先下載「飄進來」（不在一進頁面就下載，省手機流量） */
  function prefetch() {
    void canAvif().then((ok) => {
      if (ok) void blobOf(arriveAvif).catch(() => {});
    });
  }

  const reduced =
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;

  async function open(keepOverride = false) {
    if (phase !== "peek") return;
    setTip(0);
    if (!keepOverride) setOverride(null);
    const anim = !reduced && (await canAvif());
    if (!anim) {
      show(stillUrl);
      setPhase("idle");
      return;
    }
    void blobOf(idleAvif).catch(() => {});
    void blobOf(leaveAvif).catch(() => {});
    setPhase("arrive");
    show(await freshUrl(arriveAvif));
    window.clearTimeout(timer.current);
    window.clearTimeout(timer2.current);
    timer.current = window.setTimeout(() => setPhase("idle"), BALLOON_MS);
    timer2.current = window.setTimeout(async () => {
      show(await freshUrl(idleAvif));
    }, ARRIVE_MS - 40);
  }

  async function close() {
    if (phase !== "idle" && phase !== "arrive") return;
    setOverride(null);
    window.clearTimeout(timer.current);
    window.clearTimeout(timer2.current);
    const anim = !reduced && (await canAvif());
    if (!anim) {
      show(peekUrl);
      setPhase("peek");
      return;
    }
    setPhase("leave");
    show(await freshUrl(leaveAvif));
    timer.current = window.setTimeout(() => {
      show(peekUrl);
      setPhase("peek");
    }, LEAVE_MS - 40);
  }

  // 外面叫它說話：躲著就先飄進來；正在飄走就等它回到邊邊再出來
  useEffect(() => {
    if (!say) return;
    setOverride(say.text);
    if (phase === "peek") void open(true);
  }, [say?.id]);
  // 正在飄走時收到要說的話：回到邊邊後馬上再飄進來
  useEffect(() => {
    if (phase === "peek" && override !== null && say) void open(true);
  }, [phase]);

  useEffect(() => {
    if (away) void close();
  }, [away]);

  // 對話框出現時把焦點放到「關閉」；Esc 也可以關
  useEffect(() => {
    if (phase !== "idle") return;
    closeBtn.current?.focus({ preventScroll: true });
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") void close();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });

  return (
    <div class={`helper helper-${phase}`}>
      {phase === "idle" && (
        <div class="helper-balloon" role="dialog" aria-label="小幫手">
          <div class="helper-tip">{override ?? tips[tip]}</div>
          <div class="helper-actions">
            {tips.length > 1 && (
              <button
                type="button"
                class="btn helper-btn"
                onClick={() => {
                  if (override !== null) setOverride(null);
                  else setTip((t) => (t + 1) % tips.length);
                }}
              >
                {override !== null
                  ? "下一則"
                  : `下一則（${tip + 1}/${tips.length}）`}
              </button>
            )}
            <button
              ref={closeBtn}
              type="button"
              class="btn helper-btn"
              onClick={() => void close()}
            >
              關閉
            </button>
          </div>
        </div>
      )}
      <div class="helper-stage">
        <img
          class="helper-img"
          src={src}
          width={480}
          height={270}
          alt=""
          draggable={false}
        />
        {phase === "peek" && (
          <button
            type="button"
            class="helper-hit helper-hit-peek"
            aria-label="打開小幫手"
            onPointerEnter={prefetch}
            onTouchStart={prefetch}
            onFocus={prefetch}
            onClick={() => void open()}
          />
        )}
        {phase === "idle" && (
          <button
            type="button"
            class="helper-hit helper-hit-body"
            aria-label="收起小幫手"
            tabIndex={-1}
            onClick={() => void close()}
          />
        )}
      </div>
    </div>
  );
}
