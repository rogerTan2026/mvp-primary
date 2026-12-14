// 共用的小元件：卡片標題列、QR code、提示、連線狀態。
// 版型：Windows 2000 桌面視窗（灰色立體邊框、漸層標題列、分頁、狀態列），配色電光紫＋螢光黃，票數是黑色點陣看板。
import type { ComponentChildren } from "preact";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";
import { encode } from "uqr";

export const COURSE = "數位創意創業思維";
/** 12/21 上課由老師點評自薦的 MVP */
export const SELF_REC_NOTE = "12/21 上課由老師點評";

/**
 * 視窗的標題列（Windows 2000 風）：左深右淺的漸層、白色粗體標題，右邊可以放狀態（例如 LIVE），
 * 最右邊是「？」和「✕」兩個小方塊鈕。有 help 時「？」可以按，打開黃色的說明框；✕ 只是裝飾。
 */
export function WinBar({
  title,
  tone = "black",
  right,
  help,
  onClose,
}: {
  title: string;
  tone?: "black" | "yellow" | "purple";
  right?: ComponentChildren;
  help?: ComponentChildren;
  /** 有給才讓 ✕ 真的能按（例如搜尋視窗） */
  onClose?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div class={`win-bar win-bar-${tone}`}>
        <span class="win-title" aria-hidden="true">
          {title}
        </span>
        <span class="win-right">
          {right}
          <span class="win-btns">
            {help ? (
              <button
                type="button"
                class={`win-btn win-btn-help${open ? " win-btn-down" : ""}`}
                aria-expanded={open}
                aria-label={open ? "收起說明" : "說明"}
                onClick={() => setOpen((v) => !v)}
              >
                ?
              </button>
            ) : (
              <span class="win-btn win-btn-help" aria-hidden="true">
                ?
              </span>
            )}
            {onClose ? (
              <button
                type="button"
                class="win-btn win-btn-x win-btn-live"
                aria-label="關閉"
                onClick={onClose}
              />
            ) : (
              <span class="win-btn win-btn-x" aria-hidden="true" />
            )}
          </span>
        </span>
      </div>
      {help && open && (
        <div class="win-help" role="note">
          {help}
        </div>
      )}
    </>
  );
}

/** 分頁標籤（Windows 2000 的屬性頁）。內容放在後面的 .tab-panel。 */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: { id: T; label: ComponentChildren }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div class="tabs" role="tablist" aria-label={label}>
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="tab"
          aria-selected={value === it.id}
          class={`tab${value === it.id ? " tab-on" : ""}`}
          onClick={() => onChange(it.id)}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** 視窗底部的狀態列：每一格是一個淺淺凹下去的欄位，最後一格靠右。 */
export function StatusBar({ fields }: { fields: ComponentChildren[] }) {
  return (
    <div class="status-bar">
      {fields.map((f, i) => (
        <span key={i} class="status-field">
          {f}
        </span>
      ))}
    </div>
  );
}

export function Card({
  children,
  class: cls,
}: {
  children: ComponentChildren;
  class?: string;
}) {
  return <section class={`card${cls ? ` ${cls}` : ""}`}>{children}</section>;
}

export function Cursor() {
  return (
    <span class="cursor" aria-hidden="true">
      _
    </span>
  );
}

/** 「自薦」章 */
export function SelfRecTag({ big }: { big?: boolean }) {
  return <span class={`self-tag${big ? " self-tag-big" : ""}`}>自薦</span>;
}

export function QrCode({ text, label }: { text: string; label?: string }) {
  const path = useMemo(() => {
    const qr = encode(text, { ecc: "M", border: 2 });
    let d = "";
    qr.data.forEach((row, y) => {
      row.forEach((on, x) => {
        if (on) d += `M${x} ${y}h1v1h-1z`;
      });
    });
    return { d, size: qr.size };
  }, [text]);
  return (
    <svg
      class="qr"
      viewBox={`0 0 ${path.size} ${path.size}`}
      role="img"
      aria-label={label ?? text}
      shape-rendering="crispEdges"
    >
      <rect width={path.size} height={path.size} fill="#fff" />
      <path d={path.d} fill="#111" />
    </svg>
  );
}

/**
 * 密碼欄：像 Windows 2000 一樣用 * 顯示。
 * 真正的輸入框是 type="password"（密碼管理員、自動填入照常），字設成透明；
 * 上面疊一層「*」和閃爍的游標（游標固定在最後，密碼很短，用倒退鍵改就好）。
 */
export function StarInput({
  id,
  value,
  onValue,
  placeholder,
  numeric,
  autoComplete = "off",
  maxLength = 40,
}: {
  id: string;
  value: string;
  onValue: (v: string) => void;
  placeholder?: string;
  numeric?: boolean;
  autoComplete?: string;
  maxLength?: number;
}) {
  return (
    <span class="star-field">
      <input
        id={id}
        class="text-input star-input"
        type="password"
        value={value}
        onInput={(e) => onValue((e.target as HTMLInputElement).value)}
        placeholder={placeholder}
        inputMode={numeric ? "numeric" : undefined}
        pattern={numeric ? "[0-9]*" : undefined}
        autocomplete={autoComplete}
        maxLength={maxLength}
        spellcheck={false}
      />
      <span class="star-mask" aria-hidden="true">
        <span class="star-dots">{"*".repeat([...value].length)}</span>
        <i class="star-caret" />
      </span>
    </span>
  );
}

/**
 * 姓名或密碼打錯時跳出的 Windows 錯誤視窗：每次換一句惡搞錯誤訊息。
 * 按 OK、✕、Enter 或 Esc 關掉，焦點回到打錯的那一欄。
 */
const ERROR_JOKES = [
  "Press any key to continue or any other key to quit.",
  "Smash forehead on keyboard to continue.",
  "User error - Replace user.",
  "Enter any 11 digit prime number to continue.",
  "Close your eyes and press escape three times.",
  "Press Ctrl + Alt + Del for IQ test.",
  "Press any key except... no, No, NO, NOT THAT ONE!",
  "This will end your windows session - Do you want to play another game?",
  "Your hard drive has been scanned and all stolen software titles have been deleted. The police are on the way",
  "Bad command or file name - Go stand in the corner.",
];
let jokeAt = Math.floor(Math.random() * ERROR_JOKES.length);
/** 下一句惡搞訊息（依序輪流，每次打錯都不一樣） */
export function nextErrorJoke(): string {
  jokeAt = (jokeAt + 1) % ERROR_JOKES.length;
  return ERROR_JOKES[jokeAt];
}

export function ErrorDialog({
  joke,
  onClose,
}: {
  joke: string;
  onClose: () => void;
}) {
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ok.current?.focus();
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  return (
    <div
      class="err-backdrop"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        class="err-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="err-title"
        aria-describedby="err-msg"
      >
        <div class="win-bar err-bar">
          <span class="win-title" id="err-title">
            ERROR
          </span>
          <button
            type="button"
            class="win-btn err-x"
            aria-label="關閉"
            onClick={onClose}
          />
        </div>
        <div class="err-body">
          <svg class="err-icon" viewBox="0 0 32 32" aria-hidden="true">
            <circle
              cx="16"
              cy="16"
              r="14.5"
              fill="#e3001b"
              stroke="#600"
              stroke-width="1.5"
            />
            <path
              d="M10.5 10.5l11 11M21.5 10.5l-11 11"
              stroke="#fff"
              stroke-width="3.6"
              stroke-linecap="square"
            />
          </svg>
          <div class="err-text" id="err-msg">
            <p class="err-joke" lang="en">
              {joke}
            </p>
          </div>
        </div>
        <div class="err-actions">
          <button ref={ok} type="button" class="btn err-ok" onClick={onClose}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}

export function useToast() {
  const [toast, setToast] = useState<{
    id: number;
    text: string;
    tone: "info" | "error";
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string, tone: "info" | "error" = "info") => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ id: Date.now(), text, tone });
    timer.current = setTimeout(() => setToast(null), 2800);
  }, []);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const node = toast ? (
    <div
      key={toast.id}
      class={`toast toast-${toast.tone}`}
      role="status"
      aria-live="polite"
    >
      {toast.text}
    </div>
  ) : null;
  return { show, node };
}

export function ConnectionDot({ connected }: { connected: boolean }) {
  return (
    <span class={`conn ${connected ? "conn-on" : "conn-off"}`}>
      <span class="conn-mark" aria-hidden="true" />
      {connected ? "已連線" : "重新連線中…"}
    </span>
  );
}

/** 每位投票者看到的 MVP 順序都不一樣（用自己的 id 打亂、固定不變），避免排在前面的占便宜。 */
export function shuffledBy<T extends { id: number }>(
  items: T[],
  seed: number,
): T[] {
  const h = (n: number) => {
    let x = (n * 2654435761 + seed * 40503) >>> 0;
    x ^= x >>> 15;
    x = Math.imul(x, 2246822519) >>> 0;
    x ^= x >>> 13;
    return x >>> 0;
  };
  return items
    .map((it) => ({ it, k: h(it.id) }))
    .sort((a, b) => a.k - b.k || a.it.id - b.it.id)
    .map((x) => x.it);
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}
