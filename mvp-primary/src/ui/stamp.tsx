// 圈選章：台灣選票用的圈選章（圓圈裡一條直線到底，左下一條斜線接到直線中段）。純裝飾，顏色跟著文字顏色。
export function Stamp({ size = 28, class: cls }: { size?: number | string; class?: string }) {
  return (
    <svg class={`stamp${cls ? ` ${cls}` : ''}`} viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <circle cx="16" cy="16" r="14.1" fill="none" stroke="currentColor" stroke-width="2.4" />
      <path d="M16 2.2V29.8" stroke="currentColor" stroke-width="2.5" />
      <path d="M5.6 25.6L16 17.8" stroke="currentColor" stroke-width="2.5" />
    </svg>
  );
}
