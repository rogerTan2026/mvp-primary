// MVP 網址整理：和 schema.sql 的 vote.clean_url 同一套規則，讓前端可以先提示。
// 沒寫 http(s):// 就補 https://；只接受 http／https；不能有空白；最長 500 字。

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const OTHER_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const HOST_PORT = /^[^/:]+:[0-9]+/;
const VALID = /^https?:\/\/[^/?#\s.]+(\.[^/?#\s.]+)+(:[0-9]+)?([/?#]\S*)?$/i;
const LOCAL = /^https?:\/\/localhost(:[0-9]+)?([/?#]\S*)?$/i;

export function cleanUrl(raw: string): string | null {
  let s = raw.trim();
  if (s === '') return null;
  if (!SCHEME.test(s)) {
    if (OTHER_SCHEME.test(s) && !HOST_PORT.test(s)) return null;
    s = `https://${s}`;
  }
  if (!VALID.test(s) && !LOCAL.test(s)) return null;
  if (s.length > 500) return null;
  return s;
}

/** 顯示用：去掉 https:// 與結尾斜線 */
export function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
}
