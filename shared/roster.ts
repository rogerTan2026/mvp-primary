// 名單：姓名正規化、生日 → 四碼密碼、CSV 解析。
// 名單 CSV 每行「姓名, 生日」；生日可以寫 0403、4/3、2005/04/03、2005-4-3、94.4.3、20050403。

/** 去掉前後空白與零寬字元、全形半形統一（與 schema.sql 的 vote.norm_name 相同）。 */
export function normalizeName(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[​-‍﻿]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

/** 作品簡述：去掉零寬字元、前後空白，空白與換行併成一格。不做全形轉半形（中文的「，。」要保留） */
export function normalizeText(input: string): string {
  return input.replace(/[\u200B-\u200D\uFEFF]/g, '').trim().replace(/\s+/g, ' ');
}

/** 字數（和資料庫的 length() 一樣算字元，emoji 算 1 個） */
export const charCount = (s: string) => [...s].length;

export const SUMMARY_MAX = 100;

export function nameKey(input: string): string {
  return normalizeName(input).toLowerCase();
}

/** 生日 → 月日四碼（MMDD）。看不懂回傳 null；空白回傳 ''（沒有生日，之後在管理員頁設定密碼）。 */
export function birthdayCode(input: string): string | null {
  const s = input.normalize('NFKC').trim();
  if (s === '') return '';
  let month: number;
  let day: number;
  if (/^\d{3,4}$/.test(s)) {
    const p = s.padStart(4, '0');
    month = Number(p.slice(0, 2));
    day = Number(p.slice(2));
  } else if (/^\d{8}$/.test(s)) {
    month = Number(s.slice(4, 6));
    day = Number(s.slice(6));
  } else {
    // 2005/04/03、94.4.3、4/3、4月3日
    const parts = s.split(/[/\-.年月日\s]+/).filter(Boolean);
    if (parts.length < 2 || parts.length > 3 || !parts.every((x) => /^\d+$/.test(x))) return null;
    month = Number(parts[parts.length - 2]);
    day = Number(parts[parts.length - 1]);
  }
  if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31)) return null;
  return String(month).padStart(2, '0') + String(day).padStart(2, '0');
}

/** 解析一行 CSV（支援雙引號欄位）。 */
function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"' && cur.trim() === '') {
      quoted = true;
      cur = '';
    } else if (ch === delimiter) {
      cells.push(cur);
      cur = '';
    } else cur += ch;
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

export interface RosterRow {
  name: string;
  birthday: string;
}

export interface RosterParse {
  rows: RosterRow[];
  errors: string[];
}

const HEADER_NAME = /^(姓名|名字|name|學生|學生姓名)$/i;
const HEADER_BIRTHDAY = /^(生日|出生日期|生日四碼|密碼|birthday|birth|dob)$/i;

/**
 * 解析名單：可以是 CSV（逗號）或從 Google 試算表複製貼上（Tab）。
 * 有標題列時依標題找「姓名」「生日」兩欄；沒有標題時第 1 欄是姓名、第 2 欄是生日。
 */
export function parseRoster(text: string): RosterParse {
  const lines = text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');
  const errors: string[] = [];
  const rows: RosterRow[] = [];
  if (lines.length === 0) return { rows, errors: ['名單是空的'] };
  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  let nameCol = 0;
  let bdCol = 1;
  let start = 0;
  const head = splitCsvLine(lines[0], delimiter);
  const hn = head.findIndex((h) => HEADER_NAME.test(h.normalize('NFKC')));
  if (hn >= 0) {
    nameCol = hn;
    const hb = head.findIndex((h) => HEADER_BIRTHDAY.test(h.normalize('NFKC')));
    bdCol = hb;
    start = 1;
    if (hb < 0) errors.push('標題列找不到「生日」欄，所有人都沒有密碼（之後要在管理員頁一個一個設定）');
  }
  const seen = new Set<string>();
  for (let i = start; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delimiter);
    const name = normalizeName(cells[nameCol] ?? '');
    const rawBd = bdCol >= 0 ? (cells[bdCol] ?? '') : '';
    if (!name) {
      errors.push(`第 ${i + 1} 行：沒有姓名`);
      continue;
    }
    const key = nameKey(name);
    if (seen.has(key)) {
      errors.push(`第 ${i + 1} 行：「${name}」重複了`);
      continue;
    }
    seen.add(key);
    const birthday = birthdayCode(rawBd);
    if (birthday === null) {
      errors.push(`第 ${i + 1} 行：「${name}」的生日「${rawBd}」看不懂（例如 0403、2005/04/03）`);
      continue;
    }
    rows.push({ name, birthday });
  }
  return { rows, errors };
}
