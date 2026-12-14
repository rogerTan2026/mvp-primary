// 示範版的假後端：在瀏覽器記憶體裡模擬 supabase/schema.sql 的 vote_* 函式（同一套規則），
// 讓網頁不連資料庫也能完整試用。重新整理就回到初始資料。只在 npm run build:demo 時打包。
import { charCount, nameKey, normalizeName, normalizeText, SUMMARY_MAX } from '../../shared/roster.ts';
import { cleanUrl } from '../../shared/url.ts';
import { isTrack, TRACKS } from '../../shared/tracks.ts';

export const DEMO_ADMIN_PASSWORD = 'demo';
/** 示範版的自薦點評密碼（管理員密碼也能進點評頁） */
export const DEMO_REVIEW_PASSWORD = 'review';
export const DEMO_PASSWORD = '0101';
/** 示範版的老師帳號（密碼一樣是 DEMO_PASSWORD） */
export const DEMO_TEACHER = '陳老師';

interface Account {
  id: number;
  name: string;
  pw: string | null;
  fails: number;
  lockedUntil: number;
  lastSeen: number | null;
  role: 'student' | 'teacher';
}
interface EntryRow {
  title: string;
  summary: string;
  track: string;
  url: string;
  selfRec: boolean;
  reviewedAt: number | null;
  createdAt: number;
  updatedAt: number;
}
interface Ballot {
  voter: number;
  target: number;
  at: number;
}

const NAMES = [
  '王小明', '李大華', '陳怡君', '林志豪', '張雅婷', '黃柏翰', '吳佳穎', '劉冠宇', '蔡欣妤', '楊子軒',
  '許書瑋', '鄭詠晴', '謝承恩', '郭品妍', '洪宇翔', '曾子涵', '邱俊傑', '廖心怡',
];
// [上傳者 id, 作品名稱, 網址, 自薦, 簡述, 賽道]
const MVPS: [number, string, string, boolean, string, string][] = [
  [1, '宿舍二手物交換', 'https://example.com/swap', true, '畢業生的電風扇、檯燈不用丟，拍照上架，學弟妹直接到宿舍樓下面交。', 'product'],
  [2, '讀書會配對', 'https://example.com/study-buddy', false, '填好想讀的科目和空堂時間，系統幫你配對同一門課的讀書夥伴。', 'product'],
  [3, '設計系作品集網站', 'https://example.com/portfolio', true, '把四年的作品整理成一個網站，每件附上過程和反思，投實習用。', 'job'],
  [4, '課表衝堂小幫手', 'https://example.com/timetable', false, '貼上想修的課，馬上看出哪些衝堂，還會推薦可以替換的時段。', 'product'],
  [5, '巷口早餐店線上點餐', 'https://example.com/breakfast', true, '幫家裡附近的早餐店做的點餐頁，上課前先點，到了直接拿。', 'freelance'],
  [6, '校園聲音地圖', 'https://example.com/sound-map', false, '在地圖上收集校園各角落的聲音，點一下就聽得到那裡的早晨。', 'creative'],
  [7, '一頁式互動履歷', 'https://example.com/resume', false, '用捲動動畫講自己的經歷，面試官一分鐘就看完。', 'job'],
  [8, '社團招生看板', 'https://example.com/clubs', false, '幫熱舞社和攝影社做的招生頁，社課時間和社費放在同一頁。', 'freelance'],
  [9, '英文作品集給海外雇主', 'https://example.com/en-portfolio', false, '用英文寫的作品集，附上時區和可以遠端合作的時段。', 'remote'],
  [14, '', 'https://example.com/plant', true, '把宿舍盆栽變成養成遊戲，澆水就升級，出遠門可以請室友代澆。', 'creative'],
  [16, '跨時區開會小幫手', 'https://example.com/timezone', true, '輸入各地隊友的城市，自動找出大家都醒著的開會時間。', 'remote'],
  [17, '共乘回家', 'https://example.com/ride', false, '連假前找同方向的同學一起叫車回家，分攤車資。', 'product'],
];

// 示範版的模擬時鐘：把日期放進正式的時程裡（投票中＝12/23 下午、上傳中＝12/16 下午），
// 畫面上的時間表、倒數都和正式版一樣。時鐘照常往前走；前端用 vote_state 回傳的 now 對時。
const P = (iso: string) => Date.parse(iso);
const REAL = {
  uploadFrom: P('2026-12-14T17:00:00+08:00'),
  uploadUntil: P('2026-12-21T17:00:00+08:00'),
  votingFrom: P('2026-12-21T18:59:00+08:00'),
  votingUntil: P('2026-12-28T16:00:00+08:00'),
};
const FAKE_NOW = { voting: P('2026-12-23T14:00:00+08:00'), upload: P('2026-12-16T14:00:00+08:00') };
let skew = FAKE_NOW.voting - Date.now();
const now = () => Date.now() + skew;

const t0 = now() - 3 * 86400_000;
type Mode = 'auto' | 'open' | 'closed';
const cfg = {
  uploadMode: 'auto' as Mode,
  uploadFrom: REAL.uploadFrom as number | null,
  uploadUntil: REAL.uploadUntil as number | null,
  votingMode: 'auto' as Mode,
  votingFrom: REAL.votingFrom as number | null,
  votingUntil: REAL.votingUntil as number | null,
  votesPerTrack: 2,
  teacherWeight: 3,
  selfRecLimit: 10,
  reviewOpen: true,
};
function windowOpen(mode: Mode, from: number | null, until: number | null) {
  if (mode !== 'auto') return mode === 'open';
  const t = now();
  return (from === null || t >= from) && (until === null || t < until);
}
function windowPhase(mode: Mode, from: number | null, until: number | null) {
  if (windowOpen(mode, from, until)) return 'open';
  return mode === 'auto' && from !== null && now() < from ? 'before' : 'closed';
}
const uploadOpen = () => windowOpen(cfg.uploadMode, cfg.uploadFrom, cfg.uploadUntil);
const votingOpen = () => windowOpen(cfg.votingMode, cfg.votingFrom, cfg.votingUntil);
const publicVersion = () => version * 4 + (uploadOpen() ? 2 : 0) + (votingOpen() ? 1 : 0);
function schedule() {
  return {
    uploadMode: cfg.uploadMode,
    uploadFrom: cfg.uploadFrom,
    uploadUntil: cfg.uploadUntil,
    uploadPhase: windowPhase(cfg.uploadMode, cfg.uploadFrom, cfg.uploadUntil),
    votingMode: cfg.votingMode,
    votingFrom: cfg.votingFrom,
    votingUntil: cfg.votingUntil,
    votingPhase: windowPhase(cfg.votingMode, cfg.votingFrom, cfg.votingUntil),
  };
}
const fmtMD = (ms: number) => {
  const d = new Date(ms + 8 * 3600_000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};
let version = 1;
let nextId = 1;
const accounts: Account[] = [];
const entries = new Map<number, EntryRow>();
let ballots: Ballot[] = [];
const sessions = new Map<string, number>();

function seed() {
  for (const name of NAMES) accounts.push({ id: nextId++, name, pw: DEMO_PASSWORD, fails: 0, lockedUntil: 0, lastSeen: null, role: 'student' });
  // 王小明＝1 有 MVP；鄭詠晴（12）還沒上傳，可以試上傳流程
  MVPS.forEach(([id, title, url, selfRec, summary, track], i) => {
    const at = t0 + i * 3600_000;
    entries.set(id, { title, summary, track, url, selfRec, reviewedAt: null, createdAt: at, updatedAt: at });
  });
  const teacher = { id: nextId++, name: DEMO_TEACHER, pw: null, fails: 0, lockedUntil: 0, lastSeen: null, role: 'teacher' as const };
  accounts.push(teacher);
  // 先投一些票（不合規則的自動略過）
  const plan: [number, number[]][] = [
    [2, [3, 1, 5, 6]], [3, [1, 4, 9]], [4, [3, 7, 1, 8]], [5, [1, 16, 3]], [7, [3, 4, 14]], [8, [1, 2, 5]],
    [10, [3, 4, 6, 16]], [11, [5, 8, 1]], [13, [1, 17, 9, 6]], [15, [7, 3, 16]], [teacher.id, [5, 3]],
  ];
  for (const [voter, targets] of plan) for (const t of targets) castFor(voter, t, true, t0 + 86400_000 + voter * 60_000);
}

const bump = () => void version++;
const err = (error: string, message: string) => ({ error, message });
const byKey = (name: string) => accounts.find((a) => nameKey(a.name) === nameKey(name));
const sessionId = (token: unknown) => (typeof token === 'string' ? sessions.get(token) : undefined);
const roleOf = (id: number) => accounts.find((a) => a.id === id)?.role ?? 'student';
const isTeacher = (id: number) => roleOf(id) === 'teacher';
/** 總分：同學一票 1 分、老師一票 teacherWeight 分 */
const votesOf = (id: number) =>
  ballots.filter((b) => b.target === id).reduce((s, b) => s + (isTeacher(b.voter) ? cfg.teacherWeight : 1), 0);
const trackOrder = (t: string) => {
  const i = TRACKS.findIndex((x) => x.id === t);
  return i < 0 ? 99 : i;
};

function publicEntries(withUrl: boolean) {
  const rows = [...entries.entries()].map(([id, e]) => ({ id, e, votes: votesOf(id) }));
  rows.sort((a, b) => trackOrder(a.e.track) - trackOrder(b.e.track) || b.votes - a.votes || a.e.createdAt - b.e.createdAt || a.id - b.id);
  return rows.map((r) => ({
    id: r.id,
    name: accounts.find((a) => a.id === r.id)!.name,
    title: r.e.title,
    summary: r.e.summary,
    track: r.e.track,
    url: withUrl ? r.e.url : null,
    votes: r.votes,
    rank: 1 + rows.filter((x) => x.e.track === r.e.track && x.votes > r.votes).length,
    createdAt: r.e.createdAt,
    updatedAt: r.e.updatedAt,
  }));
}

function publicState(withUrl: boolean) {
  return {
    version: publicVersion(),
    now: now(),
    uploadOpen: uploadOpen(),
    votingOpen: votingOpen(),
    votesPerTrack: cfg.votesPerTrack,
    selfRecLimit: cfg.selfRecLimit,
    reviewOpen: cfg.reviewOpen,
    schedule: schedule(),
    entries: publicEntries(withUrl),
    stats: {
      roster: accounts.filter((a) => a.role === 'student').length,
      submitted: entries.size,
      voters: new Set(ballots.filter((b) => !isTeacher(b.voter)).map((b) => b.voter)).size,
      votes: ballots.reduce((n, b) => n + (isTeacher(b.voter) ? cfg.teacherWeight : 1), 0),
      selfRec: [...entries.values()].filter((e) => e.selfRec).length,
    },
  };
}

function me(id: number) {
  const a = accounts.find((x) => x.id === id)!;
  const e = entries.get(id);
  return {
    id,
    name: a.name,
    role: a.role,
    weight: a.role === 'teacher' ? cfg.teacherWeight : 1,
    entry: e ? { title: e.title, summary: e.summary, track: e.track, url: e.url, selfRec: e.selfRec, updatedAt: e.updatedAt } : null,
    votes: ballots.filter((b) => b.voter === id).map((b) => b.target),
  };
}

function overview() {
  return {
    config: { votesPerTrack: cfg.votesPerTrack, selfRecLimit: cfg.selfRecLimit, teacherWeight: cfg.teacherWeight, reviewOpen: cfg.reviewOpen, ...schedule() },
    people: accounts.map((a) => {
      const e = entries.get(a.id);
      return {
        id: a.id,
        name: a.name,
        role: a.role,
        hasPassword: a.pw !== null,
        lastSeen: a.lastSeen,
        entry: e
          ? { title: e.title, summary: e.summary, track: e.track, url: e.url, selfRec: e.selfRec, reviewed: e.reviewedAt !== null, createdAt: e.createdAt, updatedAt: e.updatedAt }
          : null,
        votesCast: ballots.filter((b) => b.voter === a.id).length,
        votesReceived: ballots.filter((b) => b.target === a.id && !isTeacher(b.voter)).length,
        teacherVotes: ballots.filter((b) => b.target === a.id && isTeacher(b.voter)).length,
        score: votesOf(a.id),
      };
    }),
    state: publicState(true),
  };
}

function removeAccount(id: number) {
  const i = accounts.findIndex((a) => a.id === id);
  if (i >= 0) accounts.splice(i, 1);
  entries.delete(id);
  ballots = ballots.filter((b) => b.voter !== id && b.target !== id);
  for (const [t, v] of sessions) if (v === id) sessions.delete(t);
}

type Args = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

const handlers: Record<string, (a: Args) => unknown> = {
  vote_state(a) {
    if (a.since != null && Number(a.since) === publicVersion()) return { unchanged: true, version: publicVersion(), now: now() };
    return publicState(sessionId(a.token) !== undefined);
  },
  vote_login(a) {
    const acc = byKey(str(a.name));
    if (!acc) return err('not_in_roster', `名單上查無「${normalizeName(str(a.name)).slice(0, 40)}」，請確認姓名`);
    if (acc.role !== 'teacher' && acc.pw === null) return err('no_password', '尚未設定密碼，請洽助教');
    if (acc.lockedUntil > now()) return err('locked', '錯太多次，1 分鐘後再試');
    // 老師帳號的密碼一律是管理員密碼
    const pwOk =
      acc.role === 'teacher'
        ? normalizeName(str(a.password)) === DEMO_ADMIN_PASSWORD
        : normalizeName(str(a.password)).toUpperCase() === (acc.pw ?? '').toUpperCase();
    if (!pwOk) {
      acc.fails++;
      if (acc.fails >= 5) {
        acc.fails = 0;
        acc.lockedUntil = now() + 60_000;
      }
      return err('bad_password', acc.role === 'teacher' ? `密碼錯誤（老師帳號用管理員密碼：${DEMO_ADMIN_PASSWORD}）` : '密碼錯誤（手機號碼後四碼）');
    }
    acc.fails = 0;
    acc.lastSeen = now();
    const token = crypto.getRandomValues(new Uint32Array(8)).join('').padEnd(40, '0');
    sessions.set(token, acc.id);
    return { token, me: me(acc.id) };
  },
  vote_me(a) {
    const id = sessionId(a.token);
    if (id === undefined) return err('bad_session', '請重新登入');
    return me(id);
  },
  vote_logout(a) {
    sessions.delete(str(a.token));
    return { ok: true };
  },
  vote_submit(a) {
    const id = sessionId(a.token);
    if (id === undefined) return err('bad_session', '請重新登入');
    if (isTeacher(id)) return err('teacher', '老師帳號不用上傳 MVP');
    const ph = windowPhase(cfg.uploadMode, cfg.uploadFrom, cfg.uploadUntil);
    if (ph === 'before') return err('upload_closed', `${fmtMD(cfg.uploadFrom!)} 才開放上傳`);
    if (ph !== 'open') return err('upload_closed', '上傳已關閉，不能再修改');
    if (!str(a.url).trim()) return err('bad_url', '請貼上 MVP 的網址');
    const url = cleanUrl(str(a.url));
    if (!url) return err('bad_url', '網址格式不對，請貼上完整網址（例如 https://…）');
    const title = normalizeName(str(a.title));
    if (title.length > 40) return err('bad_title', '作品名稱最多 40 個字');
    const summary = normalizeText(str(a.summary));
    if (!summary) return err('bad_summary', '請簡述你的作品');
    if (charCount(summary) > SUMMARY_MAX) return err('bad_summary', `作品簡述最多 ${SUMMARY_MAX} 個字`);
    const track = str(a.track).trim();
    if (!isTrack(track)) return err('bad_track', '請選擇賽道');
    const old = entries.get(id);
    const selfRec = a.self_rec === true || a.self_rec === 'true';
    if (selfRec && !old?.selfRec) {
      const used = [...entries.entries()].filter(([k, e]) => k !== id && e.selfRec).length;
      if (used >= cfg.selfRecLimit) return err('self_rec_full', `自薦名額已滿（${cfg.selfRecLimit} 位），這次先不勾自薦再上傳`);
    }
    const changed =
      !old || old.title !== title || old.summary !== summary || old.track !== track || old.url !== url || old.selfRec !== selfRec;
    entries.set(id, {
      title,
      summary,
      track,
      url,
      selfRec,
      reviewedAt: old?.reviewedAt ?? null,
      createdAt: old?.createdAt ?? now(),
      updatedAt: changed ? now() : old!.updatedAt,
    });
    bump();
    return me(id);
  },
  vote_cast(a) {
    const id = sessionId(a.token);
    if (id === undefined) return err('bad_session', '請重新登入');
    return castFor(id, Number(a.target), a.add !== false && a.add !== 'false');
  },
  vote_admin_check: (a) => (str(a.pw) === DEMO_ADMIN_PASSWORD ? { ok: true } : err('unauthorized', `管理員密碼錯誤（示範版密碼：${DEMO_ADMIN_PASSWORD}）`)),
  vote_admin_overview: () => overview(),
  vote_admin_settings(a) {
    if (a.votes_per_track != null) {
      const n = Number(a.votes_per_track);
      if (!(Number.isInteger(n) && n >= 1 && n <= 10)) return err('bad_votes', '每條賽道票數要在 1～10 之間');
      const counts = new Map<string, number>();
      for (const b of ballots) {
        const k = `${b.voter}/${entries.get(b.target)?.track}`;
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      const max = Math.max(0, ...counts.values());
      if (max > n) return err('bad_votes', `已經有人在同一條賽道投了 ${max} 票，不能改成每條賽道 ${n} 票（可以先清空投票）`);
      cfg.votesPerTrack = n;
    }
    if (a.review_open != null) cfg.reviewOpen = a.review_open === true || a.review_open === 'true';
    if (a.teacher_weight != null) {
      const n = Number(a.teacher_weight);
      if (!(Number.isInteger(n) && n >= 1 && n <= 50)) return err('bad_weight', '老師一票要算 1～50 票');
      cfg.teacherWeight = n;
    }
    if (a.self_rec_limit != null) {
      const n = Number(a.self_rec_limit);
      if (!(Number.isInteger(n) && n >= 0 && n <= 200)) return err('bad_limit', '自薦名額要在 0～200 之間');
      cfg.selfRecLimit = n;
    }
    const modes = ['auto', 'open', 'closed'];
    if (a.upload_mode != null) {
      if (!modes.includes(str(a.upload_mode))) return err('bad_mode', '上傳設定錯誤');
      cfg.uploadMode = str(a.upload_mode) as Mode;
    }
    if (a.voting_mode != null) {
      if (!modes.includes(str(a.voting_mode))) return err('bad_mode', '投票設定錯誤');
      cfg.votingMode = str(a.voting_mode) as Mode;
    }
    const sc = (a.schedule ?? null) as Record<string, number | null> | null;
    if (sc) {
      const next = { ...cfg };
      if ('uploadFrom' in sc) next.uploadFrom = sc.uploadFrom;
      if ('uploadUntil' in sc) next.uploadUntil = sc.uploadUntil;
      if ('votingFrom' in sc) next.votingFrom = sc.votingFrom;
      if ('votingUntil' in sc) next.votingUntil = sc.votingUntil;
      if (next.uploadFrom !== null && next.uploadUntil !== null && next.uploadUntil <= next.uploadFrom) {
        return err('bad_schedule', '上傳的截止時間要晚於開始時間');
      }
      if (next.votingFrom !== null && next.votingUntil !== null && next.votingUntil <= next.votingFrom) {
        return err('bad_schedule', '投票的截止時間要晚於開始時間');
      }
      Object.assign(cfg, next);
    }
    bump();
    return overview();
  },
  vote_admin_roster(a) {
    const list = Array.isArray(a.entries) ? (a.entries as { name?: string; birthday?: string }[]) : [];
    if (list.length === 0) return err('bad_roster', '名單是空的');
    const errors: string[] = [];
    const seen = new Set<string>();
    const added: string[] = [];
    const changed: string[] = [];
    list.forEach((r, i) => {
      const name = normalizeName(r.name ?? '');
      const bd = normalizeName(r.birthday ?? '');
      if (!name || name.length > 40) return void errors.push(`第 ${i + 1} 筆：姓名是空的或太長`);
      if (seen.has(nameKey(name))) return void errors.push(`第 ${i + 1} 筆：「${name}」重複了`);
      seen.add(nameKey(name));
      if (bd && !/^\d{4}$/.test(bd)) return void errors.push(`第 ${i + 1} 筆：「${name}」的手機後四碼「${bd}」看不懂（要 4 個數字，如 5678）`);
      const acc = byKey(name);
      if (!acc) added.push(name);
      else if (acc.role === 'student' && bd && acc.pw !== bd) changed.push(name);
    });
    // 老師帳號不在學生名單裡，不會被移除
    const removedAcc = accounts.filter((x) => x.role === 'student' && !seen.has(nameKey(x.name)));
    const removedIds = new Set(removedAcc.map((x) => x.id));
    const result = {
      ok: errors.length === 0,
      applied: false,
      errors: errors.slice(0, 30),
      total: list.length,
      added,
      passwordChanged: changed,
      removed: removedAcc.map((x) => x.name),
      removedEntries: [...entries.keys()].filter((id) => removedIds.has(id)).length,
      removedBallots: ballots.filter((b) => removedIds.has(b.voter) || removedIds.has(b.target)).length,
    };
    if (a.apply && errors.length === 0) {
      for (const x of removedAcc) removeAccount(x.id);
      for (const r of list) {
        const name = normalizeName(r.name ?? '');
        const bd = normalizeName(r.birthday ?? '');
        let acc = byKey(name);
        if (!acc) {
          acc = { id: nextId++, name, pw: null, fails: 0, lockedUntil: 0, lastSeen: null, role: 'student' };
          accounts.push(acc);
        }
        acc.name = name;
        if (acc.role === 'student' && bd && acc.pw !== bd) {
          acc.pw = bd;
          for (const [t, v] of sessions) if (v === acc.id) sessions.delete(t);
        }
      }
      result.applied = true;
      bump();
    }
    return result;
  },
  vote_admin_password(a) {
    const acc = accounts.find((x) => x.id === Number(a.id));
    if (!acc) return err('not_found', '找不到這位同學');
    const pw = normalizeName(str(a.password));
    if (!pw || pw.length > 40) return err('bad_password', '密碼是空的或太長');
    acc.pw = pw;
    for (const [t, v] of sessions) if (v === acc.id) sessions.delete(t);
    return overview();
  },
  vote_admin_track(a) {
    const e = entries.get(Number(a.id));
    if (!isTrack(str(a.track))) return err('bad_track', '沒有這條賽道');
    if (!e) return err('not_found', '這位同學還沒上傳 MVP');
    e.track = str(a.track);
    bump();
    return overview();
  },
  vote_admin_teacher(a) {
    const name = normalizeName(str(a.name));
    if (!name || name.length > 40) return err('bad_name', '請輸入老師的姓名');
    if (a.remove === true || a.remove === 'true') {
      const acc = byKey(name);
      if (acc?.role === 'teacher') removeAccount(acc.id);
      bump();
      return overview();
    }
    let acc = byKey(name);
    if (!acc) {
      acc = { id: nextId++, name, pw: null, fails: 0, lockedUntil: 0, lastSeen: null, role: 'teacher' };
      accounts.push(acc);
    }
    acc.name = name;
    acc.role = 'teacher';
    if (entries.delete(acc.id)) ballots = ballots.filter((b) => b.target !== acc!.id);
    acc.pw = null;
    for (const [t, v] of sessions) if (v === acc.id) sessions.delete(t);
    bump();
    return overview();
  },
  vote_admin_remove_entry(a) {
    const id = Number(a.id);
    entries.delete(id);
    ballots = ballots.filter((b) => b.target !== id);
    bump();
    return overview();
  },
  vote_admin_reset_entries() {
    entries.clear();
    ballots = [];
    bump();
    return overview();
  },
  vote_admin_reset_votes() {
    ballots = [];
    bump();
    return overview();
  },
  vote_review_check: (a) =>
    str(a.pw) === DEMO_ADMIN_PASSWORD || str(a.pw) === DEMO_REVIEW_PASSWORD
      ? { ok: true }
      : err('unauthorized', `自薦點評密碼錯誤（示範版密碼：${DEMO_REVIEW_PASSWORD}）`),
  vote_mvp_list() {
    return [...entries.entries()]
      .sort((x, y) => x[1].createdAt - y[1].createdAt || x[0] - y[0])
      .map(([id, e]) => ({
        id,
        name: accounts.find((a) => a.id === id)?.name ?? '',
        title: e.title,
        summary: e.summary,
        track: e.track,
        url: e.url,
        updatedAt: e.updatedAt,
      }));
  },
  vote_admin_selfrec() {
    if (!cfg.reviewOpen) return err('review_closed', '自薦點評已關閉，要再用請到管理員頁重新開放');
    return [...entries.entries()]
      .filter(([, e]) => e.selfRec)
      .sort((x, y) => x[1].createdAt - y[1].createdAt || x[0] - y[0])
      .map(([id, e]) => ({
        id,
        name: accounts.find((a) => a.id === id)?.name ?? '',
        title: e.title,
        summary: e.summary,
        track: e.track,
        url: e.url,
        reviewed: e.reviewedAt !== null,
        reviewedAt: e.reviewedAt,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
      }));
  },
  vote_admin_review(a) {
    if (!cfg.reviewOpen) return err('review_closed', '自薦點評已關閉，要再用請到管理員頁重新開放');
    const e = entries.get(Number(a.id));
    if (e) e.reviewedAt = a.reviewed === true || a.reviewed === 'true' ? (e.reviewedAt ?? now()) : null;
    return handlers.vote_admin_selfrec(a);
  },
  vote_admin_ballots() {
    const name = (id: number) => accounts.find((x) => x.id === id)?.name ?? '';
    return ballots.map((b) => ({
      voter: name(b.voter),
      teacher: isTeacher(b.voter),
      target: name(b.target),
      track: entries.get(b.target)?.track ?? '',
      at: b.at,
    }));
  },
};

const usedInTrack = (voter: number, track: string) =>
  ballots.filter((b) => b.voter === voter && entries.get(b.target)?.track === track).length;

function castFor(id: number, target: number, add: boolean, at = now()) {
  if (!votingOpen()) {
    return err(
      'voting_closed',
      windowPhase(cfg.votingMode, cfg.votingFrom, cfg.votingUntil) === 'before' ? `${fmtMD(cfg.votingFrom!)} 才開始投票` : '投票已截止',
    );
  }
  const acc = accounts.find((x) => x.id === id);
  if (acc) acc.lastSeen = now();
  if (add) {
    if (target === id) return err('self_vote', '不能投給自己');
    const e = entries.get(target);
    if (!e) return err('no_entry', '找不到這份 MVP');
    if (ballots.some((b) => b.voter === id && b.target === target)) return me(id);
    if (usedInTrack(id, e.track) >= cfg.votesPerTrack) {
      return err('no_votes_left', `這條賽道的 ${cfg.votesPerTrack} 票都投完了，先收回一票才能改投`);
    }
    ballots.push({ voter: id, target, at });
  } else {
    ballots = ballots.filter((b) => !(b.voter === id && b.target === target));
  }
  bump();
  return me(id);
}

// 初始資料（要等上面的函式都定義好）
seed();

export async function demoRpc(fn: string, args: Args): Promise<unknown> {
  // 模擬一點網路延遲
  await new Promise((r) => setTimeout(r, fn === 'vote_state' ? 30 : 150));
  const h = handlers[fn];
  if (!h) return err('not_found', `找不到函式 ${fn}`);
  return JSON.parse(JSON.stringify(h(args)));
}

/** 模擬其他同學陸續投票（讓即時開票動起來）。回傳 false 表示大家都投完了。 */
export function simulateVote(skip: number | null): boolean {
  if (!votingOpen() || entries.size === 0) return false;
  const loggedIn = new Set(sessions.values());
  const canVote = (voter: number, id: number) =>
    id !== voter && !ballots.some((b) => b.voter === voter && b.target === id) && usedInTrack(voter, entries.get(id)!.track) < cfg.votesPerTrack;
  const voters = accounts.filter(
    (a) => a.id !== skip && a.role === 'student' && !loggedIn.has(a.id) && [...entries.keys()].some((id) => canVote(a.id, id)),
  );
  if (voters.length === 0) return false;
  const v = voters[Math.floor(Math.random() * voters.length)];
  const options = [...entries.keys()].filter((id) => canVote(v.id, id));
  if (options.length === 0) return false;
  // 熱門的比較容易再被投（開票比較有起伏）
  const weights = options.map((id) => 1 + votesOf(id));
  let r = Math.random() * weights.reduce((s, w) => s + w, 0);
  const target = options.find((_, i) => (r -= weights[i]) < 0) ?? options[0];
  castFor(v.id, target, true);
  return true;
}

/** 示範版切換階段：把模擬時鐘跳到上傳期間（12/16，清空選票）或投票期間（12/23），時間表一律是正式的 */
export type DemoPhase = 'upload' | 'voting';
export function demoPhase(): DemoPhase {
  return windowPhase(cfg.votingMode, cfg.votingFrom, cfg.votingUntil) === 'before' ? 'upload' : 'voting';
}
export function setDemoPhase(phase: DemoPhase): void {
  skew = FAKE_NOW[phase] - Date.now();
  Object.assign(cfg, { uploadMode: 'auto', votingMode: 'auto', ...REAL });
  if (phase === 'upload') ballots = [];
  bump();
}
