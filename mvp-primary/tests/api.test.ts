// 端對端：用 PGlite 跑真正的 supabase/schema.sql，透過和 Supabase 相同的 RPC 網址（/rest/v1/rpc/…）驗證所有規則。
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.ts';
import { openDb, SCHEMA_SQL, type Db } from '../server/db.ts';
import type { AdminOverview, BallotRow, LoginResult, MeState, PublicState, RosterPreview, SelfRecEntry } from '../shared/types.ts';

const PW = '測試老師';
const REVIEW_PW = '點評用';
const PEOPLE = ['甲', '乙', '丙', '丁', '戊', '己'];

let db: Db;
let server: Server;
let base = '';

beforeAll(async () => {
  db = await openDb({ dataDir: null, adminPassword: PW, reviewPassword: REVIEW_PW });
  server = createApp(db, { staticDir: null });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await db.close();
});

async function call<T = Record<string, unknown>>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${base}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  return (await res.json()) as T;
}

async function ok<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await call<T & { error?: string; message?: string }>(fn, args);
  if (r && typeof r === 'object' && 'error' in r && r.error) throw new Error(`${fn}: ${r.message}`);
  return r;
}

const tokens = new Map<string, string>();
async function login(name: string, password = '0101'): Promise<string> {
  const r = await ok<LoginResult>('vote_login', { name, password });
  tokens.set(name, r.token);
  return r.token;
}
const tk = (name: string) => tokens.get(name)!;

async function setVoting(open: boolean) {
  await ok('vote_admin_settings', { pw: PW, voting_mode: open ? 'open' : 'closed' });
}

beforeEach(async () => {
  await db.pg.exec(`
    delete from vote.account;
    update vote.config set upload_mode = 'open', voting_mode = 'closed', votes_per_track = 2, teacher_weight = 3, self_rec_limit = 10, review_open = true,
      upload_from = '2026-12-14 17:00:00+08', upload_until = '2026-12-21 17:00:00+08',
      voting_from = '2026-12-21 18:59:00+08', voting_until = '2026-12-28 16:00:00+08' where id = 1;
  `);
  tokens.clear();
  const r = await ok<RosterPreview>('vote_admin_roster', {
    pw: PW,
    entries: PEOPLE.map((name) => ({ name, birthday: '0101' })),
    apply: true,
  });
  expect(r.applied).toBe(true);
  for (const p of PEOPLE) await login(p);
});

describe('登入', () => {
  it('姓名＋手機後四碼；全形數字、前後空白也可以', async () => {
    expect((await call('vote_login', { name: ' 甲 ', password: '０１０１' })).token).toBeTruthy();
  });
  it('名單上沒有的人、密碼錯誤都擋下；連續錯 5 次鎖 1 分鐘', async () => {
    expect((await call('vote_login', { name: '路人', password: '0101' })).error).toBe('not_in_roster');
    for (let i = 0; i < 4; i++) expect((await call('vote_login', { name: '乙', password: '9999' })).error).toBe('bad_password');
    expect((await call('vote_login', { name: '乙', password: '9999' })).error).toBe('bad_password');
    expect((await call('vote_login', { name: '乙', password: '0101' })).error).toBe('locked');
  });
  it('登出後憑證失效', async () => {
    await ok('vote_logout', { token: tk('甲') });
    expect((await call('vote_me', { token: tk('甲') })).error).toBe('bad_session');
  });
});

describe('上傳 MVP', () => {
  it('每人一份：再上傳就是修改；沒寫 https:// 自動補上；自薦可以勾、可以取消', async () => {
    let me = await ok<MeState>('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url: 'my-mvp.vercel.app/demo', title: ' 宿舍二手物 ', self_rec: true });
    expect(me.entry).toMatchObject({ url: 'https://my-mvp.vercel.app/demo', title: '宿舍二手物', selfRec: true });
    me = await ok<MeState>('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url: 'https://example.com/v2', title: '改名', self_rec: false });
    expect(me.entry).toMatchObject({ url: 'https://example.com/v2', title: '改名', selfRec: false });
    const s = await ok<PublicState>('vote_state', { token: tk('乙') });
    expect(s.entries).toHaveLength(1);
    expect(s.stats).toMatchObject({ submitted: 1, roster: 6 });
    // 投票頁面看不到誰自薦
    expect(s.entries[0]).not.toHaveProperty('selfRec');
  });
  it('不合格的網址擋下（javascript:、空白、沒有網域）', async () => {
    for (const url of ['', 'javascript:alert(1)', 'mailto:a@b.c', 'hello world', 'https://nodot', 'ftp://example.com']) {
      expect((await call('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url })).error).toBe('bad_url');
    }
    expect((await call('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url: 'https://ok.com', title: '字'.repeat(41) })).error).toBe('bad_title');
  });
  it('作品簡述必填、最多 100 字；中文標點保留，換行併成空白', async () => {
    for (const summary of [undefined, '', '   ', '\n\u200B']) {
      const r = await call('vote_submit', { track: 'job', token: tk('甲'), url: 'https://ok.com', ...(summary === undefined ? {} : { summary }) });
      expect(r.error).toBe('bad_summary');
    }
    expect((await call('vote_submit', { track: 'job', token: tk('甲'), url: 'https://ok.com', summary: '字'.repeat(101) })).error).toBe('bad_summary');
    const me = await ok<MeState>('vote_submit', { track: 'job',
      token: tk('甲'),
      url: 'https://ok.com',
      summary: '  幫宿舍的人，交換二手物。\n 不用再丟！😀' + '字'.repeat(80),
    });
    expect(me.entry?.summary).toBe('幫宿舍的人，交換二手物。 不用再丟！😀' + '字'.repeat(80));
    const s = await ok<PublicState>('vote_state', {});
    expect(s.entries[0].summary).toBe(me.entry?.summary);
    // 只改簡述也算修改
    const before = me.entry!.updatedAt;
    await new Promise((r) => setTimeout(r, 15));
    const me2 = await ok<MeState>('vote_submit', { track: 'job', token: tk('甲'), url: 'https://ok.com', summary: '改過的簡述' });
    expect(me2.entry!.updatedAt).toBeGreaterThan(before);
  });
  it('管理員關閉上傳後不能再改', async () => {
    await ok('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url: 'https://example.com' });
    await ok('vote_admin_settings', { pw: PW, upload_mode: 'closed' });
    expect((await call('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url: 'https://example.com/2' })).error).toBe('upload_closed');
    expect((await call('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('乙'), url: 'https://example.com/2' })).error).toBe('upload_closed');
  });
  it('沒登入（大螢幕）看得到姓名、票數，看不到網址', async () => {
    await ok('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url: 'https://example.com/secret' });
    const anon = await ok<PublicState>('vote_state', {});
    expect(anon.entries[0]).toMatchObject({ name: '甲', url: null });
    const logged = await ok<PublicState>('vote_state', { token: tk('乙') });
    expect(logged.entries[0].url).toBe('https://example.com/secret');
  });
});

describe('投票（分賽道）', () => {
  let ids: Record<string, number>;
  // 甲乙丙 → 求職品牌；丁戊 → 實用產品；己沒上傳
  const TRACK: Record<string, string> = { 甲: 'job', 乙: 'job', 丙: 'job', 丁: 'product', 戊: 'product' };
  beforeEach(async () => {
    for (const p of Object.keys(TRACK))
      await ok('vote_submit', { summary: '一句話簡述', token: tk(p), url: `https://example.com/${p}`, track: TRACK[p] });
    const s = await ok<PublicState>('vote_state', { token: tk('甲') });
    ids = Object.fromEntries(s.entries.map((e) => [e.name, e.id]));
  });

  it('投票開始前不能投', async () => {
    expect((await call('vote_cast', { token: tk('己'), target: ids['甲'], add: true })).error).toBe('voting_closed');
  });

  it('每條賽道各 2 票、投給不同的 MVP、不能投自己；收回後可以改投', async () => {
    await setVoting(true);
    expect((await call('vote_cast', { token: tk('甲'), target: ids['甲'], add: true })).error).toBe('self_vote');
    for (const p of ['甲', '乙']) await ok('vote_cast', { token: tk('己'), target: ids[p], add: true });
    // 同一份再投一次不會多算
    const again = await ok<MeState>('vote_cast', { token: tk('己'), target: ids['乙'], add: true });
    expect(again.votes).toHaveLength(2);
    const full = await call('vote_cast', { token: tk('己'), target: ids['丙'], add: true });
    expect(full.error).toBe('no_votes_left');
    expect(full.message).toContain('這條賽道的 2 票');
    // 另一條賽道還有自己的 2 票
    for (const p of ['丁', '戊']) await ok('vote_cast', { token: tk('己'), target: ids[p], add: true });
    await ok('vote_cast', { token: tk('己'), target: ids['乙'], add: false });
    const me = await ok<MeState>('vote_cast', { token: tk('己'), target: ids['丙'], add: true });
    expect([...me.votes].sort()).toEqual([ids['甲'], ids['丙'], ids['丁'], ids['戊']].sort());
  });

  it('沒上傳 MVP 的人也能投；不能投給沒有 MVP 的人', async () => {
    await setVoting(true);
    await ok('vote_cast', { token: tk('己'), target: ids['甲'], add: true });
    const me = await ok<MeState>('vote_me', { token: tk('甲') });
    expect((await call('vote_cast', { token: tk('甲'), target: me.id + 999, add: true })).error).toBe('no_entry');
  });

  it('即時開票：依賽道分組、賽道內名次（同票同名次）、投票人數', async () => {
    await setVoting(true);
    await ok('vote_cast', { token: tk('甲'), target: ids['乙'], add: true });
    await ok('vote_cast', { token: tk('丙'), target: ids['乙'], add: true });
    await ok('vote_cast', { token: tk('丙'), target: ids['丁'], add: true });
    await ok('vote_cast', { token: tk('己'), target: ids['丁'], add: true });
    await ok('vote_cast', { token: tk('己'), target: ids['戊'], add: true });
    const s = await ok<PublicState>('vote_state', {});
    expect(s.entries.map((e) => [e.track, e.name, e.votes, e.rank])).toEqual([
      ['job', '乙', 2, 1],
      ['job', '甲', 0, 2],
      ['job', '丙', 0, 2],
      ['product', '丁', 2, 1],
      ['product', '戊', 1, 2],
    ]);
    expect(s.stats).toMatchObject({ votes: 5, voters: 3 });
    expect(s.votesPerTrack).toBe(2);
  });

  it('同一個人同時連按也不會超過每條賽道的票數', async () => {
    await setVoting(true);
    const targets = ['甲', '乙', '丙', '丁', '戊'].map((p) => ids[p]);
    await Promise.all(targets.map((t) => call('vote_cast', { token: tk('己'), target: t, add: true })));
    const me = await ok<MeState>('vote_me', { token: tk('己') });
    expect(me.votes).toHaveLength(4);
  });

  it('上傳時一定要選賽道', async () => {
    for (const track of [undefined, '', 'other']) {
      const r = await call('vote_submit', { token: tk('己'), url: 'https://ok.com', summary: '簡述', ...(track === undefined ? {} : { track }) });
      expect(r.error).toBe('bad_track');
    }
  });

  it('版本號：沒變動只回 unchanged；投票後版本會變', async () => {
    const s1 = await ok<PublicState>('vote_state', {});
    expect((await call('vote_state', { since: s1.version })).unchanged).toBe(true);
    await setVoting(true);
    await ok('vote_cast', { token: tk('己'), target: ids['甲'], add: true });
    expect((await call('vote_state', { since: s1.version })).unchanged).toBeUndefined();
  });

  it('管理員刪除某份 MVP：投給它的票退回', async () => {
    await setVoting(true);
    await ok('vote_cast', { token: tk('己'), target: ids['甲'], add: true });
    await ok('vote_admin_remove_entry', { pw: PW, id: ids['甲'] });
    expect((await ok<MeState>('vote_me', { token: tk('己') })).votes).toEqual([]);
    expect((await ok<MeState>('vote_me', { token: tk('甲') })).entry).toBeNull();
  });

  it('每條賽道票數可以改，但不能改得比已投的還少；清空投票', async () => {
    await setVoting(true);
    for (const p of ['甲', '乙']) await ok('vote_cast', { token: tk('己'), target: ids[p], add: true });
    expect((await call('vote_admin_settings', { pw: PW, votes_per_track: 1 })).error).toBe('bad_votes');
    const o = await ok<AdminOverview>('vote_admin_settings', { pw: PW, votes_per_track: 3 });
    expect(o.config.votesPerTrack).toBe(3);
    await ok('vote_cast', { token: tk('己'), target: ids['丙'], add: true });
    const ballots = await ok<BallotRow[]>('vote_admin_ballots', { pw: PW });
    expect(ballots.map((b) => [b.target, b.track])).toEqual([
      ['甲', 'job'],
      ['乙', 'job'],
      ['丙', 'job'],
    ]);
    await ok('vote_admin_reset_votes', { pw: PW });
    expect((await ok<PublicState>('vote_state', {})).stats.votes).toBe(0);
  });

  it('管理員改賽道（併入相近賽道）：票保留、名次跟著重排', async () => {
    await setVoting(true);
    await ok('vote_cast', { token: tk('己'), target: ids['戊'], add: true });
    const o = await ok<AdminOverview>('vote_admin_track', { pw: PW, id: ids['戊'], track: 'job' });
    expect(o.people.find((p) => p.name === '戊')!.entry!.track).toBe('job');
    const s = await ok<PublicState>('vote_state', {});
    expect(s.entries.filter((e) => e.track === 'job').map((e) => [e.name, e.votes, e.rank])[0]).toEqual(['戊', 1, 1]);
    expect((await call('vote_admin_track', { pw: PW, id: ids['戊'], track: 'nope' })).error).toBe('bad_track');
    expect((await call('vote_admin_track', { pw: PW, id: 99999, track: 'job' })).error).toBe('not_found');
  });
});

describe('清空上傳的 MVP', () => {
  it('作品、自薦、選票全部清掉；名單、密碼、老師帳號、設定保留，同學不用重新登入', async () => {
    await ok('vote_admin_teacher', { pw: PW, name: '王老師' });
    await ok('vote_admin_settings', { pw: PW, self_rec_limit: 5 });
    for (const p of ['甲', '乙']) await ok('vote_submit', { summary: '測試', token: tk(p), url: `https://example.com/${p}`, track: 'job', self_rec: true });
    await setVoting(true);
    const s0 = await ok<PublicState>('vote_state', {});
    await ok('vote_cast', { token: tk('丙'), target: s0.entries[0].id, add: true });
    const o = await ok<AdminOverview>('vote_admin_reset_entries', { pw: PW });
    expect(o.people.filter((x) => x.entry)).toEqual([]);
    expect(o.people.find((x) => x.name === '王老師')?.role).toBe('teacher');
    expect(o.config.selfRecLimit).toBe(5);
    const s = await ok<PublicState>('vote_state', {});
    expect(s.entries).toEqual([]);
    expect(s.stats).toMatchObject({ roster: 6, submitted: 0, votes: 0, voters: 0, selfRec: 0 });
    expect((await ok<SelfRecEntry[]>('vote_admin_selfrec', { pw: PW }))).toEqual([]);
    // 登入還有效，可以重新上傳
    const me = await ok<MeState>('vote_me', { token: tk('甲') });
    expect(me).toMatchObject({ entry: null, votes: [] });
    await ok('vote_submit', { summary: '正式', token: tk('甲'), url: 'https://example.com/real', track: 'job' });
  });
});

describe('老師帳號', () => {
  beforeEach(async () => {
    for (const p of ['甲', '乙']) await ok('vote_submit', { summary: '簡述', token: tk(p), url: `https://example.com/${p}`, track: 'job' });
    await ok('vote_admin_teacher', { pw: PW, name: '王老師' });
  });

  it('老師用姓名＋生日登入；一票算 3 票，算進總分但公開資料看不出是老師投的', async () => {
    await setVoting(true);
    const t = await ok<LoginResult>('vote_login', { name: '王老師', password: PW });
    const s0 = await ok<PublicState>('vote_state', {});
    const id = (n: string) => s0.entries.find((e) => e.name === n)!.id;
    const me = await ok<MeState>('vote_cast', { token: t.token, target: id('甲'), add: true });
    expect(me).toMatchObject({ role: 'teacher', weight: 3 });
    await ok('vote_cast', { token: tk('丙'), target: id('乙'), add: true });
    await ok('vote_cast', { token: tk('丁'), target: id('乙'), add: true });
    const s = await ok<PublicState>('vote_state', {});
    expect(s.entries.map((e) => [e.name, e.votes, e.rank])).toEqual([
      ['甲', 3, 1],
      ['乙', 2, 2],
    ]);
    // 名單人數、投票人數只算同學；公開資料沒有老師的痕跡
    expect(s.stats).toMatchObject({ roster: 6, voters: 2, votes: 5 });
    expect(JSON.stringify(s)).not.toContain('王老師');
    expect(JSON.stringify(s)).not.toContain('teacher');
    // 管理員看得到拆開的票數
    const o = await ok<AdminOverview>('vote_admin_overview', { pw: PW });
    expect(o.people.find((p) => p.name === '甲')).toMatchObject({ votesReceived: 0, teacherVotes: 1, score: 3 });
    expect(o.people.find((p) => p.name === '王老師')).toMatchObject({ role: 'teacher', votesCast: 1 });
    // 權重可以改，分數立刻重算
    await ok('vote_admin_settings', { pw: PW, teacher_weight: 1 });
    const s2 = await ok<PublicState>('vote_state', {});
    expect(s2.entries.map((e) => [e.name, e.votes])).toEqual([
      ['乙', 2],
      ['甲', 1],
    ]);
    expect((await call('vote_admin_settings', { pw: PW, teacher_weight: 0 })).error).toBe('bad_weight');
  });

  it('老師不能上傳 MVP；同學每條賽道 2 票的規則老師也一樣', async () => {
    await setVoting(true);
    const t = (await ok<LoginResult>('vote_login', { name: '王老師', password: PW })).token;
    expect((await call('vote_submit', { token: t, url: 'https://x.com', summary: '簡述', track: 'job' })).error).toBe('teacher');
    await ok('vote_submit', { summary: '簡述', token: tk('丙'), url: 'https://example.com/丙', track: 'job' });
    const s = await ok<PublicState>('vote_state', {});
    for (const e of s.entries.slice(0, 2)) await ok('vote_cast', { token: t, target: e.id, add: true });
    expect((await call('vote_cast', { token: t, target: s.entries[2].id, add: true })).error).toBe('no_votes_left');
  });

  it('老師用管理員密碼登入；重新匯入學生名單不會刪掉老師；可以刪除老師帳號；同學改成老師會刪掉他的 MVP', async () => {
    await ok('vote_admin_roster', { pw: PW, entries: PEOPLE.map((name) => ({ name, birthday: '0101' })), apply: true });
    let o = await ok<AdminOverview>('vote_admin_overview', { pw: PW });
    expect(o.people.filter((p) => p.role === 'teacher').map((p) => p.name)).toEqual(['王老師']);
    // 名單裡剛好有老師的名字：不會改老師的密碼、也不會變回同學
    const r2 = await ok<{ passwordChanged: string[] }>('vote_admin_roster', {
      pw: PW,
      entries: [...PEOPLE.map((name) => ({ name, birthday: '0101' })), { name: '王老師', birthday: '0909' }],
      apply: true,
    });
    expect(r2.passwordChanged).toEqual([]);
    expect((await call('vote_login', { name: '王老師', password: '0909' })).error).toBe('bad_password');
    expect((await ok<LoginResult>('vote_login', { name: '王老師', password: PW })).me.role).toBe('teacher');
    // 老師密碼一律是管理員密碼：生日、點評密碼都不行
    expect((await call('vote_login', { name: '王老師', password: '0303' })).error).toBe('bad_password');
    expect((await call('vote_login', { name: '王老師', password: REVIEW_PW })).message).toContain('管理員密碼');
    // 同學改成老師：原本的生日密碼失效、改用管理員密碼
    const old = tk('甲');
    o = await ok<AdminOverview>('vote_admin_teacher', { pw: PW, name: '甲' });
    expect((await call('vote_me', { token: old })).error).toBe('bad_session');
    expect((await call('vote_login', { name: '甲', password: '0101' })).error).toBe('bad_password');
    expect((await ok<LoginResult>('vote_login', { name: '甲', password: PW })).me.role).toBe('teacher');
    expect(o.people.find((p) => p.name === '甲')).toMatchObject({ role: 'teacher', entry: null });
    o = await ok<AdminOverview>('vote_admin_teacher', { pw: PW, name: '王老師', remove: true });
    expect(o.people.find((p) => p.name === '王老師')).toBeUndefined();
    expect((await call('vote_login', { name: '王老師', password: PW })).error).toBe('not_in_roster');
  });
});

describe('時間表與手動開關', () => {
  const H = 3600_000;
  it('依時間表：開始前不能上傳、不能投；時間到自動開放；過了截止自動關閉', async () => {
    const now = Date.now();
    await ok('vote_admin_settings', {
      pw: PW,
      upload_mode: 'auto',
      voting_mode: 'auto',
      schedule: { uploadFrom: now + H, uploadUntil: null, votingFrom: now + 2 * H, votingUntil: now + 3 * H },
    });
    let s = await ok<PublicState>('vote_state', {});
    expect(s.schedule).toMatchObject({ uploadPhase: 'before', votingPhase: 'before', uploadMode: 'auto' });
    expect(s.uploadOpen).toBe(false);
    const r = await call('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url: 'https://example.com' });
    expect(r).toMatchObject({ error: 'upload_closed' });
    expect(String(r.message)).toMatch(/才開放上傳/);

    // 上傳時間到了（版本號跟著變，前端會重抓）
    const v1 = s.version;
    await ok('vote_admin_settings', { pw: PW, schedule: { uploadFrom: now - H, votingFrom: now - H, votingUntil: now + H } });
    s = await ok<PublicState>('vote_state', { since: v1 });
    expect(s.schedule).toMatchObject({ uploadPhase: 'open', votingPhase: 'open' });
    await ok('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url: 'https://example.com' });
    const idA = (await ok<MeState>('vote_me', { token: tk('甲') })).id;
    await ok('vote_cast', { token: tk('乙'), target: idA, add: true });

    // 投票截止
    await ok('vote_admin_settings', { pw: PW, schedule: { votingFrom: now - 2 * H, votingUntil: now - H } });
    s = await ok<PublicState>('vote_state', {});
    expect(s.schedule.votingPhase).toBe('closed');
    expect((await call('vote_cast', { token: tk('丙'), target: idA, add: true })).message).toBe('投票已截止');
  });

  it('手動開放可以提早開始、手動關閉可以隨時停；改回「依時間表」恢復', async () => {
    const now = Date.now();
    await ok('vote_admin_settings', { pw: PW, voting_mode: 'auto', schedule: { votingFrom: now + H, votingUntil: now + 2 * H } });
    await ok('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url: 'https://example.com' });
    const id = (await ok<MeState>('vote_me', { token: tk('甲') })).id;
    expect((await call('vote_cast', { token: tk('乙'), target: id, add: true })).error).toBe('voting_closed');
    await ok('vote_admin_settings', { pw: PW, voting_mode: 'open' });
    await ok('vote_cast', { token: tk('乙'), target: id, add: true });
    await ok('vote_admin_settings', { pw: PW, voting_mode: 'closed' });
    expect((await ok<PublicState>('vote_state', {})).schedule.votingPhase).toBe('closed');
    await ok('vote_admin_settings', { pw: PW, voting_mode: 'auto' });
    expect((await ok<PublicState>('vote_state', {})).schedule.votingPhase).toBe('before');
  });

  it('預設時間表：12/14 17:00～12/21 17:00 上傳、12/21 18:59～12/28 16:00 投票；截止要晚於開始', async () => {
    await db.pg.exec(`update vote.config set upload_mode = 'auto', voting_mode = 'auto',
      upload_from = default, upload_until = default, voting_from = default, voting_until = default where id = 1`);
    const o = await ok<AdminOverview>('vote_admin_overview', { pw: PW });
    expect(o.config.uploadFrom).toBe(Date.parse('2026-12-14T17:00:00+08:00'));
    expect(o.config.uploadUntil).toBe(Date.parse('2026-12-21T17:00:00+08:00'));
    expect(o.config.votingFrom).toBe(Date.parse('2026-12-21T18:59:00+08:00'));
    expect(o.config.votingUntil).toBe(Date.parse('2026-12-28T16:00:00+08:00'));
    const now = Date.now();
    expect((await call('vote_admin_settings', { pw: PW, schedule: { votingFrom: now, votingUntil: now - 1000 } })).error).toBe('bad_schedule');
  });
  it('重跑 schema.sql：上一版預設的投票開始 12/21 18:00 會換成 18:59', async () => {
    await db.pg.exec(`update vote.config set voting_from = '2026-12-21 18:00:00+08' where id = 1`);
    await db.pg.exec(SCHEMA_SQL);
    const o = await ok<AdminOverview>('vote_admin_overview', { pw: PW });
    expect(o.config.votingFrom).toBe(Date.parse('2026-12-21T18:59:00+08:00'));
  });

  it('重跑 schema.sql：還是舊預設時間表的換成新的，管理員改過的不動', async () => {
    const old = `upload_from = '2026-12-14 00:00:00+08', upload_until = null,
      voting_from = '2026-12-21 00:00:00+08', voting_until = '2026-12-28 23:59:59+08'`;
    await db.pg.exec(`update vote.config set ${old} where id = 1`);
    await db.pg.exec(SCHEMA_SQL);
    let o = await ok<AdminOverview>('vote_admin_overview', { pw: PW });
    expect(o.config.uploadUntil).toBe(Date.parse('2026-12-21T17:00:00+08:00'));
    expect(o.config.votingFrom).toBe(Date.parse('2026-12-21T18:59:00+08:00'));
    expect(o.config.votingUntil).toBe(Date.parse('2026-12-28T16:00:00+08:00'));
    // 管理員改過其中一個時間：重跑不會蓋掉
    await db.pg.exec(`update vote.config set ${old.replace("'2026-12-28 23:59:59+08'", "'2026-12-30 12:00:00+08'")} where id = 1`);
    await db.pg.exec(SCHEMA_SQL);
    o = await ok<AdminOverview>('vote_admin_overview', { pw: PW });
    expect(o.config.votingUntil).toBe(Date.parse('2026-12-30T12:00:00+08:00'));
    expect(o.config.uploadUntil).toBeNull();
  });
});

describe('自薦名額', () => {
  const submit = (name: string, self_rec: boolean, url = `https://${encodeURIComponent(name)}.example.com`) =>
    call('vote_submit', { track: 'job', token: tk(name), url, summary: '簡述', self_rec });

  it('預設 10 個；先勾先得，滿了就不能再勾；公開狀態只有名額和已用幾個', async () => {
    let s = await ok<PublicState>('vote_state', {});
    expect(s.selfRecLimit).toBe(10);
    expect(s.stats.selfRec).toBe(0);
    await ok('vote_admin_settings', { pw: PW, self_rec_limit: 2 });
    expect((await submit('甲', true)).error).toBeUndefined();
    expect((await submit('乙', true)).error).toBeUndefined();
    const full = await call<{ error?: string; message?: string }>('vote_submit', { track: 'job', token: tk('丙'), url: 'https://c.com', summary: '簡述', self_rec: true });
    expect(full.error).toBe('self_rec_full');
    expect(full.message).toContain('2 位');
    // 不勾自薦還是可以上傳
    expect((await submit('丙', false)).error).toBeUndefined();
    s = await ok<PublicState>('vote_state', {});
    expect(s.selfRecLimit).toBe(2);
    expect(s.stats.selfRec).toBe(2);
    expect(JSON.stringify(s)).not.toContain('selfRec":true');
  });

  it('已自薦的人修改作品，名額保留；取消自薦就空出一位', async () => {
    await ok('vote_admin_settings', { pw: PW, self_rec_limit: 1 });
    await submit('甲', true);
    expect((await submit('甲', true, 'https://new.example.com')).error).toBeUndefined();
    expect((await submit('乙', true)).error).toBe('self_rec_full');
    await submit('甲', false);
    expect((await submit('乙', true)).error).toBeUndefined();
  });

  it('管理員調低名額：已自薦的人不會被取消，新的人要等有空位；名額 0～200', async () => {
    await submit('甲', true);
    await submit('乙', true);
    const o = await ok<AdminOverview>('vote_admin_settings', { pw: PW, self_rec_limit: 1 });
    expect(o.config.selfRecLimit).toBe(1);
    expect(o.people.filter((x) => x.entry?.selfRec).length).toBe(2);
    expect((await submit('丙', true)).error).toBe('self_rec_full');
    expect((await call('vote_admin_settings', { pw: PW, self_rec_limit: -1 })).error).toBe('bad_limit');
    expect((await call('vote_admin_settings', { pw: PW, self_rec_limit: 201 })).error).toBe('bad_limit');
  });

  it('同時有很多人勾自薦，也不會超過名額', async () => {
    await ok('vote_admin_settings', { pw: PW, self_rec_limit: 2 });
    const rs = await Promise.all(PEOPLE.map((n) => submit(n, true)));
    expect(rs.filter((r) => !r.error).length).toBe(2);
    const s = await ok<PublicState>('vote_state', {});
    expect(s.stats.selfRec).toBe(2);
  });
});

describe('自薦點評頁', () => {
  it('只列出自薦的 MVP（依上傳先後）；可以標記與取消已點評；需要管理員密碼', async () => {
    await ok('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url: 'https://example.com/a', title: 'A', self_rec: true });
    await ok('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('乙'), url: 'https://example.com/b', title: 'B', self_rec: false });
    await ok('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('丙'), url: 'https://example.com/c', title: 'C', self_rec: true });
    let list = await ok<SelfRecEntry[]>('vote_admin_selfrec', { pw: PW });
    expect(list.map((e) => [e.name, e.url, e.reviewed])).toEqual([
      ['甲', 'https://example.com/a', false],
      ['丙', 'https://example.com/c', false],
    ]);
    list = await ok<SelfRecEntry[]>('vote_admin_review', { pw: PW, id: list[1].id, reviewed: true });
    expect(list[1]).toMatchObject({ name: '丙', reviewed: true });
    expect(list[1].reviewedAt).toBeGreaterThan(0);
    // 同學改內容不會清掉已點評；取消自薦就不在清單上
    await ok('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('丙'), url: 'https://example.com/c2', title: 'C', self_rec: true });
    list = await ok<SelfRecEntry[]>('vote_admin_selfrec', { pw: PW });
    expect(list[1]).toMatchObject({ url: 'https://example.com/c2', reviewed: true });
    await ok('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url: 'https://example.com/a', title: 'A', self_rec: false });
    expect((await ok<SelfRecEntry[]>('vote_admin_selfrec', { pw: PW })).map((e) => e.name)).toEqual(['丙']);
    list = await ok<SelfRecEntry[]>('vote_admin_review', { pw: PW, id: list[1].id, reviewed: false });
    expect(list[0].reviewed).toBe(false);
    expect((await call('vote_admin_selfrec', { pw: '猜猜看' })).error).toBe('unauthorized');
  });
});

describe('搜尋 MVP（大螢幕、自薦點評頁）', () => {
  it('不用登入就拿得到所有 MVP（含網址），依上傳順序；沒上傳的人不會出現', async () => {
    await ok('vote_submit', { track: 'product', summary: '乙的簡述', token: tk('乙'), url: 'b.example.com', self_rec: false });
    await ok('vote_submit', { track: 'job', summary: '甲的簡述', token: tk('甲'), url: 'https://a.example.com', title: '甲的作品', self_rec: true });
    const list = await ok<{ name: string; url: string; track: string; title: string; summary: string }[]>('vote_mvp_list', {});
    expect(list.map((e) => [e.name, e.url, e.track])).toEqual([
      ['乙', 'https://b.example.com', 'product'],
      ['甲', 'https://a.example.com', 'job'],
    ]);
    expect(list[1]).toMatchObject({ title: '甲的作品', summary: '甲的簡述' });
    // 不會帶出自薦、票數、老師等資料
    expect(JSON.stringify(list)).not.toMatch(/selfRec|self_rec|votes|teacher/);
  });
});

describe('自薦點評密碼', () => {
  it('點評密碼只能進點評頁（清單、標記已點評），不能進管理員頁；管理員密碼兩邊都能進', async () => {
    await ok('vote_submit', { track: 'job', summary: '簡述', token: tk('甲'), url: 'https://example.com/a', self_rec: true });
    expect(await ok('vote_review_check', { pw: REVIEW_PW })).toEqual({ ok: true });
    expect(await ok('vote_review_check', { pw: PW })).toEqual({ ok: true });
    expect((await call('vote_review_check', { pw: '猜猜看' })).error).toBe('unauthorized');
    const list = await ok<SelfRecEntry[]>('vote_admin_selfrec', { pw: REVIEW_PW });
    expect(list.map((e) => e.name)).toEqual(['甲']);
    expect((await ok<SelfRecEntry[]>('vote_admin_review', { pw: REVIEW_PW, id: list[0].id, reviewed: true }))[0].reviewed).toBe(true);
    // 點評密碼不能當管理員
    for (const fn of ['vote_admin_check', 'vote_admin_overview', 'vote_admin_reset_entries', 'vote_admin_ballots']) {
      expect((await call(fn, { pw: REVIEW_PW })).error).toBe('unauthorized');
    }
    expect((await call('vote_admin_settings', { pw: REVIEW_PW, review_open: false })).error).toBe('unauthorized');
  });
});

describe('關閉自薦點評頁', () => {
  it('關掉後公開狀態 reviewOpen=false、點評頁的清單與標記都拿不到；重新開放就恢復，已點評保留', async () => {
    await ok('vote_submit', { track: 'job', summary: '簡述', token: tk('甲'), url: 'https://example.com/a', self_rec: true });
    let list = await ok<SelfRecEntry[]>('vote_admin_review', { pw: PW, id: (await ok<MeState>('vote_me', { token: tk('甲') })).id, reviewed: true });
    expect((await ok<PublicState>('vote_state', {})).reviewOpen).toBe(true);
    const o = await ok<AdminOverview>('vote_admin_settings', { pw: PW, review_open: false });
    expect(o.config.reviewOpen).toBe(false);
    expect((await ok<PublicState>('vote_state', {})).reviewOpen).toBe(false);
    expect((await call('vote_admin_selfrec', { pw: PW })).error).toBe('review_closed');
    expect((await call('vote_admin_review', { pw: PW, id: list[0].id, reviewed: false })).error).toBe('review_closed');
    // 密碼錯還是先回 unauthorized
    expect((await call('vote_admin_selfrec', { pw: '猜猜看' })).error).toBe('unauthorized');
    await ok('vote_admin_settings', { pw: PW, review_open: true });
    list = await ok<SelfRecEntry[]>('vote_admin_selfrec', { pw: PW });
    expect(list[0].reviewed).toBe(true);
  });
});

describe('名單與管理員', () => {
  it('重新匯入：同名的人保留 MVP 與票、生日沒變就不會被登出；不在名單上的人連同 MVP 與票刪除', async () => {
    await ok('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('甲'), url: 'https://example.com/a' });
    await ok('vote_submit', { track: 'job', summary: '一句話簡述', token: tk('乙'), url: 'https://example.com/b' });
    await setVoting(true);
    const s = await ok<PublicState>('vote_state', {});
    const id = (n: string) => s.entries.find((e) => e.name === n)!.id;
    await ok('vote_cast', { token: tk('丙'), target: id('甲'), add: true });
    await ok('vote_cast', { token: tk('甲'), target: id('乙'), add: true });

    const next = [
      { name: '甲', birthday: '0101' },
      { name: '丙', birthday: '1231' },
      { name: '庚', birthday: '0505' },
    ];
    const preview = await ok<RosterPreview>('vote_admin_roster', { pw: PW, entries: next });
    expect(preview).toMatchObject({ ok: true, applied: false, added: ['庚'], passwordChanged: ['丙'], removedEntries: 1, removedBallots: 1 });
    expect(preview.removed).toEqual(['乙', '丁', '戊', '己']);
    await ok('vote_admin_roster', { pw: PW, entries: next, apply: true });

    const me = await ok<MeState>('vote_me', { token: tk('甲') });
    expect(me.entry?.url).toBe('https://example.com/a');
    expect(me.votes).toEqual([]);
    expect((await call('vote_me', { token: tk('丙') })).error).toBe('bad_session');
    expect((await call('vote_login', { name: '丙', password: '1231' })).token).toBeTruthy();
    expect((await call('vote_login', { name: '庚', password: '0505' })).token).toBeTruthy();
    const after = await ok<PublicState>('vote_state', {});
    expect(after.entries.map((e) => [e.name, e.votes])).toEqual([['甲', 1]]);
  });

  it('名單錯誤：重複姓名、手機後四碼格式錯 → 不匯入；任何 4 個數字都可以（不限月日）', async () => {
    const good = await ok<RosterPreview>('vote_admin_roster', {
      pw: PW,
      entries: [
        { name: '甲', birthday: '9876' },
        { name: '乙', birthday: '0000' },
      ],
    });
    expect(good.ok).toBe(true);
    const r = await ok<RosterPreview>('vote_admin_roster', {
      pw: PW,
      entries: [
        { name: '甲', birthday: '0101' },
        { name: '甲', birthday: '0101' },
        { name: '乙', birthday: '12a4' },
      ],
      apply: true,
    });
    expect(r.ok).toBe(false);
    expect(r.applied).toBe(false);
    expect(r.errors).toHaveLength(2);
  });

  it('名單上沒有手機的人不能登入，管理員設定密碼後就可以', async () => {
    await ok('vote_admin_roster', { pw: PW, entries: [...PEOPLE.map((name) => ({ name, birthday: '0101' })), { name: '辛', birthday: '' }], apply: true });
    expect((await call('vote_login', { name: '辛', password: '' })).error).toBe('no_password');
    const o = await ok<AdminOverview>('vote_admin_overview', { pw: PW });
    const p = o.people.find((x) => x.name === '辛')!;
    expect(p.hasPassword).toBe(false);
    await ok('vote_admin_password', { pw: PW, id: p.id, password: '0707' });
    expect((await call('vote_login', { name: '辛', password: '0707' })).token).toBeTruthy();
  });

  it('管理員密碼錯誤時所有管理功能都拒絕', async () => {
    for (const fn of ['vote_admin_overview', 'vote_admin_settings', 'vote_admin_reset_votes', 'vote_admin_reset_entries', 'vote_admin_ballots']) {
      expect((await call(fn, { pw: '猜猜看' })).error).toBe('unauthorized');
    }
    expect((await call('vote_admin_roster', { pw: '猜猜看', entries: [] })).error).toBe('unauthorized');
  });
});
