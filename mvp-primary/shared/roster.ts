// 名單：姓名正規化、手機號碼 → 後四碼密碼、CSV 解析。
// 名單 CSV 每行「姓名, 手機」；手機可以貼整支號碼（0912-345-678）或只寫後四碼。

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

/**
 * 手機號碼 → 後四碼（同學的密碼）。可以貼整支號碼：0912-345-678、0912345678、+886 912 345 678，
 * 或 Excel 吃掉開頭 0 的 912345678，也可以只寫四碼 5678。
 * 少於 4 個數字或有其他文字回傳 null；空白回傳 ''（沒有手機，之後在管理員頁設定密碼）。
 */
export function phoneCode(input: string): string | null {
  const s = input.normalize('NFKC').trim();
  if (s === '') return '';
  if (!/^[+\d\s\-().]+$/.test(s)) return null;
  const digits = s.replace(/\D/g, '');
  if (digits.length < 4) return null;
  return digits.slice(-4);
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
  /** 密碼四碼（手機後四碼）；欄位名沿用 birthday，和資料庫的參數一致 */
  birthday: string;
}

export interface RosterParse {
  rows: RosterRow[];
  errors: string[];
}

const HEADER_NAME = /^(姓名|名字|name|學生|學生姓名)$/i;
const HEADER_BIRTHDAY = /^(手機|手機號碼|手機後四碼|電話|行動電話|聯絡電話|密碼|phone|mobile|cell)$/i;

/**
 * 解析名單：可以是 CSV（逗號）或從 Google 試算表複製貼上（Tab）。
 * 有標題列時依標題找「姓名」「手機」兩欄；沒有標題時第 1 欄是姓名、第 2 欄是手機。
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
    if (hb < 0) errors.push('標題列找不到「手機」欄，所有人都沒有密碼（之後要在管理員頁一個一個設定）');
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
    const birthday = phoneCode(rawBd);
    if (birthday === null) {
      errors.push(`第 ${i + 1} 行：「${name}」的手機「${rawBd}」看不懂（例如 0912-345-678 或後四碼 5678）`);
      continue;
    }
    rows.push({ name, birthday });
  }
  return { rows, errors };
}
