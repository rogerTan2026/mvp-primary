// 前端、測試與資料庫回傳的資料形狀（和 supabase/schema.sql 的 jsonb 對應）
import type { TrackValue } from './tracks.ts';

export interface Entry {
  /** 上傳者的帳號 id */
  id: number;
  name: string;
  title: string;
  /** 作品簡述（必填，最多 100 字） */
  summary: string;
  track: TrackValue;
  /** 只有登入後才拿得到（大螢幕與未登入的人看不到網址） */
  url: string | null;
  /** 總分：同學一票 1 分、老師一票 teacherWeight 分（不分開公開） */
  votes: number;
  /** 在自己賽道裡的名次，同分同名次 */
  rank: number;
  createdAt: number;
  updatedAt: number;
}

export interface Stats {
  /** 同學人數（不含老師） */
  roster: number;
  submitted: number;
  /** 至少投了一票的同學人數（不含老師） */
  voters: number;
  votes: number;
  /** 已自薦幾位（不公開是誰） */
  selfRec: number;
}

/** auto = 依時間表，open = 手動開放，closed = 手動關閉 */
export type WindowMode = 'auto' | 'open' | 'closed';
/** before = 還沒開始，open = 開放中，closed = 已結束或手動關閉 */
export type WindowPhase = 'before' | 'open' | 'closed';

export interface Schedule {
  uploadMode: WindowMode;
  uploadFrom: number | null;
  uploadUntil: number | null;
  uploadPhase: WindowPhase;
  votingMode: WindowMode;
  votingFrom: number | null;
  votingUntil: number | null;
  votingPhase: WindowPhase;
}

export interface PublicState {
  version: number;
  now: number;
  uploadOpen: boolean;
  votingOpen: boolean;
  /** 每條賽道每人幾票 */
  votesPerTrack: number;
  /** 自薦名額（先勾先得） */
  selfRecLimit: number;
  /** 自薦點評頁是否開放（關掉後首頁不顯示入口） */
  reviewOpen: boolean;
  schedule: Schedule;
  /** 依賽道（TRACKS 順序），賽道內依分數高到低 */
  entries: Entry[];
  stats: Stats;
}

export interface Unchanged {
  unchanged: true;
  version: number;
  now: number;
}

export interface MyEntry {
  title: string;
  summary: string;
  track: TrackValue;
  url: string;
  selfRec: boolean;
  updatedAt: number;
}

export type Role = 'student' | 'teacher';

export interface MeState {
  id: number;
  name: string;
  role: Role;
  /** 我一票算幾票（老師才會大於 1） */
  weight: number;
  entry: MyEntry | null;
  /** 我投給誰（entry id），依投票先後 */
  votes: number[];
}

export interface LoginResult {
  token: string;
  me: MeState;
}

export interface AdminPerson {
  id: number;
  name: string;
  role: Role;
  hasPassword: boolean;
  lastSeen: number | null;
  entry: (MyEntry & { createdAt: number; reviewed: boolean }) | null;
  votesCast: number;
  /** 同學投的票數 */
  votesReceived: number;
  /** 老師投的票數 */
  teacherVotes: number;
  /** 總分＝同學票＋老師票×權重 */
  score: number;
}

export interface AdminOverview {
  config: Schedule & { votesPerTrack: number; selfRecLimit: number; teacherWeight: number; reviewOpen: boolean };
  people: AdminPerson[];
  state: PublicState;
}

export interface RosterPreview {
  ok: boolean;
  applied: boolean;
  errors: string[];
  total: number;
  added: string[];
  passwordChanged: string[];
  removed: string[];
  removedEntries: number;
  removedBallots: number;
}

export interface BallotRow {
  voter: string;
  teacher: boolean;
  target: string;
  track: TrackValue;
  at: number;
}

/** 老師的自薦點評頁 */
/** 搜尋 MVP（大螢幕、自薦點評頁）：所有同學的 MVP，不用登入 */
export interface MvpCard {
  id: number;
  name: string;
  title: string;
  summary: string;
  track: TrackValue;
  url: string;
  updatedAt: number;
}

export interface SelfRecEntry {
  id: number;
  name: string;
  title: string;
  summary: string;
  track: TrackValue;
  url: string;
  reviewed: boolean;
  reviewedAt: number | null;
  createdAt: number;
  updatedAt: number;
}
