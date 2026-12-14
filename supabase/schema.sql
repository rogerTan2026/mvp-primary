-- =====================================================================
-- 數位創意創業思維「MVP 初選」— 資料庫（Supabase Postgres；本機備援版用 PGlite 跑同一份）
--
-- 資料表在不公開的 vote schema，網頁只能呼叫 public.vote_* 這幾個 RPC 函式（SECURITY DEFINER）。
-- 所有規則都在這裡驗證：
--   每人一份 MVP（網址＋作品名稱＋簡述＋賽道＋是否自薦），開放上傳後隨時可以修改；
--   五條賽道（求職品牌、實用產品、創意互動、接案網站、海外與遠端），賽道內自己比，每條賽道前 2 名進決賽。
--   每條賽道每人 2 票（管理員可改），投給不同的 MVP，不能投自己；票數即時公開。
--   同學用姓名＋手機後四碼登入；老師用姓名＋管理員密碼登入投票，老師一票算 3 票（管理員可改），算進總分但不標出來。
--   上傳與投票各有時間表（預設 12/14 17:00～12/21 17:00 上傳、12/21 18:59～12/28 16:00 投票），管理員也可以手動開放或關閉。
--   自薦是課堂點評用的（12/21），只有老師的自薦點評頁看得到，投票頁面不顯示。
-- 這個檔案可以重複執行（會更新函式、保留資料）。
--
-- 第一次設定管理員密碼：select vote.set_admin_password('你的密碼');
-- 自薦點評頁的密碼（老師 12/21 課堂用，和管理員密碼分開）：select vote.set_review_password('點評密碼');
-- =====================================================================

create schema if not exists vote;
revoke all on schema vote from public;

-- ---------- 資料表 ----------

create table if not exists vote.config (
  id int primary key default 1 check (id = 1),
  admin_hash text,
  -- 自薦點評頁的密碼（沒設定時只能用管理員密碼進點評頁）
  review_hash text,
  -- 上傳與投票：auto = 依時間表，open = 手動開放，closed = 手動關閉
  upload_mode text not null default 'auto' check (upload_mode in ('auto', 'open', 'closed')),
  upload_from timestamptz default '2026-12-14 17:00:00+08',
  -- null = 不設截止
  upload_until timestamptz default '2026-12-21 17:00:00+08',
  voting_mode text not null default 'auto' check (voting_mode in ('auto', 'open', 'closed')),
  voting_from timestamptz default '2026-12-21 18:59:00+08',
  voting_until timestamptz default '2026-12-28 16:00:00+08',
  votes_per_person int not null default 3 check (votes_per_person between 1 and 20),
  -- 自薦名額（先勾先得；名額滿了就不能再勾，已自薦的人修改作品不會被擠掉）
  self_rec_limit int not null default 10 check (self_rec_limit between 0 and 200),
  -- 每條賽道每人幾票（舊的 votes_per_person 不再使用）
  votes_per_track int not null default 2 check (votes_per_track between 1 and 10),
  -- 老師一票算幾票
  teacher_weight int not null default 3 check (teacher_weight between 1 and 50),
  -- 自薦點評頁是否開放（12/21 點評完可以關掉：首頁的入口顯示「已關閉」，點評頁也打不開）
  review_open boolean not null default true,
  -- 任何公開狀態變動都會 +1；前端用它判斷要不要重抓
  version bigint not null default 1
);
insert into vote.config (id) values (1) on conflict (id) do nothing;
-- 舊版（手動開關）升級：改成時間表＋手動開放／關閉
alter table vote.config add column if not exists upload_mode text not null default 'auto' check (upload_mode in ('auto', 'open', 'closed'));
alter table vote.config add column if not exists upload_from timestamptz default '2026-12-14 17:00:00+08';
alter table vote.config add column if not exists upload_until timestamptz default '2026-12-21 17:00:00+08';
alter table vote.config add column if not exists voting_mode text not null default 'auto' check (voting_mode in ('auto', 'open', 'closed'));
alter table vote.config add column if not exists voting_from timestamptz default '2026-12-21 18:59:00+08';
alter table vote.config add column if not exists voting_until timestamptz default '2026-12-28 16:00:00+08';
alter table vote.config add column if not exists self_rec_limit int not null default 10 check (self_rec_limit between 0 and 200);
alter table vote.config add column if not exists votes_per_track int not null default 2 check (votes_per_track between 1 and 10);
alter table vote.config add column if not exists teacher_weight int not null default 3 check (teacher_weight between 1 and 50);
alter table vote.config add column if not exists review_open boolean not null default true;
alter table vote.config add column if not exists review_hash text;
alter table vote.config drop column if exists upload_open;
alter table vote.config drop column if exists voting_open;
-- 時間表改版（12/14 17:00～12/21 17:00 上傳、12/21 18:59～12/28 16:00 投票）
alter table vote.config alter column upload_from set default '2026-12-14 17:00:00+08';
alter table vote.config alter column upload_until set default '2026-12-21 17:00:00+08';
alter table vote.config alter column voting_from set default '2026-12-21 18:59:00+08';
alter table vote.config alter column voting_until set default '2026-12-28 16:00:00+08';
-- 已經建好的資料庫：只有還是舊預設值（管理員沒改過）才換成新的時間表，改過的不動
update vote.config
   set upload_from = '2026-12-14 17:00:00+08', upload_until = '2026-12-21 17:00:00+08',
       voting_from = '2026-12-21 18:59:00+08', voting_until = '2026-12-28 16:00:00+08'
 where id = 1
   and upload_from = '2026-12-14 00:00:00+08' and upload_until is null
   and voting_from = '2026-12-21 00:00:00+08' and voting_until = '2026-12-28 23:59:59+08';
-- 上一版預設投票 12/21 18:00 開始，改成 18:59（管理員改過的不動）
update vote.config set voting_from = '2026-12-21 18:59:00+08'
 where id = 1 and voting_from = '2026-12-21 18:00:00+08';

-- 名單＝帳號：姓名＋手機後四碼（只存加鹽雜湊）
create table if not exists vote.account (
  id bigint generated always as identity primary key,
  name_key text not null unique,
  name text not null,
  salt text,
  pw_hash text,
  -- 連續輸錯 5 次鎖 1 分鐘
  fails int not null default 0,
  locked_until timestamptz,
  last_seen timestamptz,
  -- student = 同學（上傳＋投票），teacher = 老師（只投票，一票算 teacher_weight 票）
  role text not null default 'student' check (role in ('student', 'teacher')),
  created_at timestamptz not null default now()
);
alter table vote.account add column if not exists role text not null default 'student' check (role in ('student', 'teacher'));

-- 登入後發給手機的憑證（存在手機的 localStorage）
create table if not exists vote.session (
  token text primary key,
  account_id bigint not null references vote.account (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists session_account on vote.session (account_id);

-- 每人一份 MVP
create table if not exists vote.entry (
  account_id bigint primary key references vote.account (id) on delete cascade,
  title text not null default '',
  -- 作品簡述（必填，最多 100 字）
  summary text not null default '',
  url text not null,
  -- 自薦：12/21 上課由老師點評
  self_rec boolean not null default false,
  -- 老師在自薦點評頁標記「已點評」的時間
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- 舊版資料庫補上「作品簡述」欄位（重跑這份檔案就會加上）
alter table vote.entry add column if not exists summary text not null default '';
-- 賽道：job 求職品牌、product 實用產品、creative 創意互動、freelance 接案網站、remote 海外與遠端
-- （'' ＝舊資料還沒選；與 shared/tracks.ts 相同）
alter table vote.entry add column if not exists track text not null default ''
  check (track in ('', 'job', 'product', 'creative', 'freelance', 'remote'));

-- 選票：每條賽道每人最多 votes_per_track 張，每張投給不同的 MVP（老師的票在算分時乘上 teacher_weight）
create table if not exists vote.ballot (
  voter_id bigint not null references vote.account (id) on delete cascade,
  target_id bigint not null references vote.entry (account_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (voter_id, target_id),
  check (voter_id <> target_id)
);
create index if not exists ballot_target on vote.ballot (target_id);
alter table vote.entry add column if not exists reviewed_at timestamptz;

-- Supabase 會對 public 以外的 schema 也建議開 RLS；網頁本來就碰不到這些表，開了更保險
alter table vote.config enable row level security;
alter table vote.account enable row level security;
alter table vote.session enable row level security;
alter table vote.entry enable row level security;
alter table vote.ballot enable row level security;

-- ---------- 小工具 ----------

create or replace function vote.ms(ts timestamptz) returns bigint
language sql immutable set search_path = '' as $$
  select (extract(epoch from ts) * 1000)::bigint
$$;

-- 去掉前後空白與零寬字元、全形半形統一（與 shared/roster.ts 的 normalizeName 相同）
create or replace function vote.norm_name(s text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(
           regexp_replace(
             regexp_replace(normalize(coalesce(s, ''), NFKC), '[\u200B-\u200D\uFEFF]', '', 'g'),
             '^\s+|\s+$', '', 'g'),
           '\s+', ' ', 'g')
$$;

-- 作品簡述：和 norm_name 一樣去空白，但不做全形半形轉換（中文標點要保留；與 shared/roster.ts 的 normalizeText 相同）
create or replace function vote.norm_text(s text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(
           regexp_replace(regexp_replace(coalesce(s, ''), '[\u200B-\u200D\uFEFF]', '', 'g'), '^\s+|\s+$', '', 'g'),
           '\s+', ' ', 'g')
$$;

create or replace function vote.name_key(s text) returns text
language sql immutable set search_path = '' as $$
  select lower(vote.norm_name(s))
$$;

create or replace function vote.valid_track(t text) returns boolean
language sql immutable set search_path = '' as $$
  select t in ('job', 'product', 'creative', 'freelance', 'remote')
$$;

-- 每份 MVP 的分數：同學一票 1 分，老師一票 teacher_weight 分
create or replace function vote.score(p_target bigint) returns int
language sql stable set search_path = '' as $$
  select coalesce(sum(case when a.role = 'teacher' then c.teacher_weight else 1 end), 0)::int
  from vote.ballot b join vote.account a on a.id = b.voter_id cross join vote.config c
  where b.target_id = p_target and c.id = 1
$$;

create or replace function vote.err(code text, message text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('error', code, 'message', message)
$$;

create or replace function vote.bump() returns void
language sql volatile set search_path = '' as $$
  update vote.config set version = version + 1 where id = 1
$$;

-- 時間表：auto 時看現在是否在 [from, until) 之間；until 是 null 表示不設截止
create or replace function vote.window_open(mode text, t_from timestamptz, t_until timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select case mode
    when 'open' then true
    when 'closed' then false
    else (t_from is null or now() >= t_from) and (t_until is null or now() < t_until)
  end
$$;

-- 狀態：before = 還沒開始（依時間表），open = 開放中，closed = 已結束或手動關閉
create or replace function vote.window_phase(mode text, t_from timestamptz, t_until timestamptz) returns text
language sql stable set search_path = '' as $$
  select case
    when vote.window_open(mode, t_from, t_until) then 'open'
    when mode = 'auto' and t_from is not null and now() < t_from then 'before'
    else 'closed'
  end
$$;

create or replace function vote.upload_open() returns boolean
language sql stable set search_path = '' as $$
  select vote.window_open(c.upload_mode, c.upload_from, c.upload_until) from vote.config c where c.id = 1
$$;

create or replace function vote.voting_open() returns boolean
language sql stable set search_path = '' as $$
  select vote.window_open(c.voting_mode, c.voting_from, c.voting_until) from vote.config c where c.id = 1
$$;

-- 給前端比對的版本號：資料變動（version）或時間表自動開關時都會變
create or replace function vote.public_version() returns bigint
language sql stable set search_path = '' as $$
  select c.version * 4 + (case when vote.upload_open() then 2 else 0 end) + (case when vote.voting_open() then 1 else 0 end)
  from vote.config c where c.id = 1
$$;

create or replace function vote.schedule() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'uploadMode', c.upload_mode, 'uploadFrom', vote.ms(c.upload_from), 'uploadUntil', vote.ms(c.upload_until),
    'votingMode', c.voting_mode, 'votingFrom', vote.ms(c.voting_from), 'votingUntil', vote.ms(c.voting_until),
    'uploadPhase', vote.window_phase(c.upload_mode, c.upload_from, c.upload_until),
    'votingPhase', vote.window_phase(c.voting_mode, c.voting_from, c.voting_until))
  from vote.config c where c.id = 1
$$;

create or replace function vote.check_admin(pw text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(
    (select cfg.admin_hash is not null
        and cfg.admin_hash = encode(sha256(convert_to(vote.norm_name(pw), 'UTF8')), 'hex')
     from vote.config cfg where cfg.id = 1),
    false)
$$;

-- 設定管理員密碼（只能從 SQL Editor／管理工具執行，不對外公開）
create or replace function vote.set_admin_password(pw text) returns void
language sql volatile set search_path = '' as $$
  update vote.config
     set admin_hash = encode(sha256(convert_to(vote.norm_name(pw), 'UTF8')), 'hex')
   where id = 1
$$;

-- 自薦點評頁：點評密碼或管理員密碼都能進
create or replace function vote.check_review(pw text) returns boolean
language sql stable set search_path = '' as $$
  select vote.check_admin(pw) or coalesce(
    (select cfg.review_hash is not null
        and cfg.review_hash = encode(sha256(convert_to(vote.norm_name(pw), 'UTF8')), 'hex')
     from vote.config cfg where cfg.id = 1),
    false)
$$;

-- 設定自薦點評頁密碼（只能從 SQL Editor／管理工具執行，不對外公開）
create or replace function vote.set_review_password(pw text) returns void
language sql volatile set search_path = '' as $$
  update vote.config
     set review_hash = encode(sha256(convert_to(vote.norm_name(pw), 'UTF8')), 'hex')
   where id = 1
$$;

-- 帳號密碼：每個帳號自己的 salt；前後空白、全形半形不影響
create or replace function vote.pw_hash(salt text, pw text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(salt || ':' || upper(vote.norm_name(pw)), 'UTF8')), 'hex')
$$;

create or replace function vote.set_password(p_id bigint, pw text) returns void
language plpgsql volatile set search_path = '' as $$
declare
  v_salt text := replace(gen_random_uuid()::text, '-', '');
begin
  update vote.account
     set salt = v_salt, pw_hash = vote.pw_hash(v_salt, pw), fails = 0, locked_until = null
   where id = p_id;
  -- 密碼改了，舊的登入全部失效
  delete from vote.session s where s.account_id = p_id;
end
$$;

-- 生日四碼：月日 MMDD（0101～1231）
create or replace function vote.valid_mmdd(s text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(s ~ '^[0-9]{4}$'
     and substr(s, 1, 2)::int between 1 and 12
     and substr(s, 3, 2)::int between 1 and 31, false)
$$;

create or replace function vote.session_account(p_token text) returns bigint
language sql stable set search_path = '' as $$
  select s.account_id from vote.session s
  where s.token = p_token and length(coalesce(p_token, '')) between 32 and 100
$$;

-- 網址整理：去掉前後空白；沒寫 http(s):// 就補 https://；只接受 http／https、不能有空白、最長 500 字
-- 不合格回傳 null（前端 shared/url.ts 有同一套規則可以即時提示）
create or replace function vote.clean_url(raw text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  s text := btrim(coalesce(raw, ''));
begin
  if s = '' then return null; end if;
  if s !~* '^[a-z][a-z0-9+.-]*://' then
    -- 「example.com/xxx」這種沒寫協定的網址補 https://；其他協定（javascript: 等）一律不收
    if s ~* '^[a-z][a-z0-9+.-]*:' and s !~* '^[^/:]+:[0-9]+' then return null; end if;
    s := 'https://' || s;
  end if;
  if s !~* '^https?://[^/?#\s.]+(\.[^/?#\s.]+)+(:[0-9]+)?([/?#][^\s]*)?$' and s !~* '^https?://localhost(:[0-9]+)?([/?#][^\s]*)?$' then
    return null;
  end if;
  if length(s) > 500 then return null; end if;
  return s;
end
$$;

-- 各 MVP 的公開資料（票數即時公開＝即時開票）；with_url = 已登入才給網址
-- votes＝總分（同學票＋老師票×權重；不分開公開），rank＝在自己賽道裡的名次
create or replace function vote.public_entries(with_url boolean) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id', z.id, 'name', z.name, 'title', z.title, 'summary', z.summary, 'track', z.track,
             'url', case when with_url then z.url end,
             'votes', z.score, 'rank', z.rnk,
             'createdAt', vote.ms(z.created_at), 'updatedAt', vote.ms(z.updated_at))
           order by array_position(array['job', 'product', 'creative', 'freelance', 'remote'], z.track),
                    z.score desc, z.created_at, z.id), '[]'::jsonb)
  from (
    select y.*, rank() over (partition by y.track order by y.score desc)::int as rnk
    from (
      select e.account_id as id, a.name, e.title, e.summary, e.track, e.url, e.created_at, e.updated_at,
             vote.score(e.account_id) as score
      from vote.entry e join vote.account a on a.id = e.account_id
    ) y
  ) z
$$;

-- 公開狀態（投票頁面用）：不含自薦（自薦只在老師的點評頁）
create or replace function vote.public_state(with_url boolean) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'version', vote.public_version(),
    'now', vote.ms(clock_timestamp()),
    'uploadOpen', vote.upload_open(),
    'votingOpen', vote.voting_open(),
    'votesPerTrack', cfg.votes_per_track,
    -- 自薦只公開名額與已用幾個，不公開是誰
    'selfRecLimit', cfg.self_rec_limit,
    'reviewOpen', cfg.review_open,
    'schedule', vote.schedule(),
    'entries', vote.public_entries(with_url),
    'stats', jsonb_build_object(
      'roster', (select count(*) from vote.account a where a.role = 'student')::int,
      'submitted', (select count(*) from vote.entry)::int,
      'voters', (select count(distinct b.voter_id) from vote.ballot b join vote.account a on a.id = b.voter_id
                 where a.role = 'student')::int,
      -- 總票數＝所有作品分數的總和（老師票已乘權重，和各作品的票數加起來一致）
      'votes', (select coalesce(sum(case when a.role = 'teacher' then c.teacher_weight else 1 end), 0)
                from vote.ballot b join vote.account a on a.id = b.voter_id cross join vote.config c where c.id = 1)::int,
      'selfRec', (select count(*) from vote.entry e where e.self_rec)::int))
  from vote.config cfg where cfg.id = 1
$$;

create or replace function vote.me(p_id bigint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id,
    'name', a.name,
    'role', a.role,
    -- 老師一票算幾票（只給老師自己看）
    'weight', case when a.role = 'teacher' then (select c.teacher_weight from vote.config c where c.id = 1) else 1 end,
    'entry', (select jsonb_build_object('title', e.title, 'summary', e.summary, 'track', e.track, 'url', e.url,
                                        'selfRec', e.self_rec, 'updatedAt', vote.ms(e.updated_at))
              from vote.entry e where e.account_id = a.id),
    'votes', coalesce((select jsonb_agg(b.target_id order by b.created_at) from vote.ballot b where b.voter_id = a.id), '[]'::jsonb))
  from vote.account a where a.id = p_id
$$;

-- 管理員總覽：設定、每位同學的狀態（交了沒、投了幾票、得幾票）
create or replace function vote.admin_overview() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'config', jsonb_build_object('votesPerTrack', cfg.votes_per_track, 'selfRecLimit', cfg.self_rec_limit,
                                 'teacherWeight', cfg.teacher_weight, 'reviewOpen', cfg.review_open) || vote.schedule(),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id,
               'name', a.name,
               'role', a.role,
               'hasPassword', a.pw_hash is not null or a.role = 'teacher',
               'lastSeen', vote.ms(a.last_seen),
               'entry', (select jsonb_build_object('title', e.title, 'summary', e.summary, 'track', e.track, 'url', e.url,
                                                   'selfRec', e.self_rec, 'reviewed', e.reviewed_at is not null,
                                                   'createdAt', vote.ms(e.created_at), 'updatedAt', vote.ms(e.updated_at))
                         from vote.entry e where e.account_id = a.id),
               'votesCast', (select count(*) from vote.ballot b where b.voter_id = a.id)::int,
               -- 同學投的票數、老師投的票數、總分（同學票＋老師票×權重）
               'votesReceived', (select count(*) from vote.ballot b join vote.account v on v.id = b.voter_id
                                 where b.target_id = a.id and v.role = 'student')::int,
               'teacherVotes', (select count(*) from vote.ballot b join vote.account v on v.id = b.voter_id
                                where b.target_id = a.id and v.role = 'teacher')::int,
               'score', vote.score(a.id))
             order by a.id)
      from vote.account a), '[]'::jsonb),
    'state', vote.public_state(true))
  from vote.config cfg where cfg.id = 1
$$;

-- =====================================================================
-- 對外 RPC
-- =====================================================================

-- 公開狀態。since = 前端手上的版本；沒變就只回 {unchanged: true}。帶有效 token 才給網址
create or replace function public.vote_state(since bigint default null, token text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_version bigint;
begin
  v_version := vote.public_version();
  if since is not null and since = v_version then
    return jsonb_build_object('unchanged', true, 'version', v_version, 'now', vote.ms(clock_timestamp()));
  end if;
  return vote.public_state(vote.session_account(token) is not null);
end
$$;

-- 搜尋 MVP（開票大螢幕、自薦點評頁）：所有同學的 MVP 連網址，不用登入（網址等於公開）
create or replace function public.vote_mvp_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', e.account_id, 'name', a.name, 'title', e.title, 'summary', e.summary, 'track', e.track,
           'url', e.url, 'updatedAt', vote.ms(e.updated_at))
         order by e.created_at, e.account_id), '[]'::jsonb)
  from vote.entry e join vote.account a on a.id = e.account_id
$$;

-- 登入：同學用姓名＋手機後四碼；老師用姓名＋管理員密碼 → 發給手機一個憑證 token
create or replace function public.vote_login(name text, password text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_input text := name;
  v_key text := vote.name_key(name);
  v_pw text := password;
  acc vote.account;
  v_token text;
begin
  if length(coalesce(v_input, '')) > 100 or length(coalesce(v_pw, '')) > 100 then
    return vote.err('bad_login', '姓名或密碼太長');
  end if;
  select * into acc from vote.account a where a.name_key = v_key for update;
  if not found then
    return vote.err('not_in_roster', format('名單上查無「%s」，請確認姓名', left(vote.norm_name(v_input), 40)));
  end if;
  if acc.role <> 'teacher' and acc.pw_hash is null then
    return vote.err('no_password', '尚未設定密碼，請洽助教');
  end if;
  if acc.locked_until is not null and acc.locked_until > now() then
    return vote.err('locked', '錯太多次，1 分鐘後再試');
  end if;
  -- 老師帳號的密碼一律是管理員密碼（換管理員密碼，老師的也跟著換）
  if (case when acc.role = 'teacher' then not vote.check_admin(v_pw)
           else vote.pw_hash(acc.salt, coalesce(v_pw, '')) <> acc.pw_hash end) then
    update vote.account
       set fails = case when acc.fails + 1 >= 5 then 0 else acc.fails + 1 end,
           locked_until = case when acc.fails + 1 >= 5 then now() + interval '1 minute' end
     where id = acc.id;
    return vote.err('bad_password', case when acc.role = 'teacher' then '密碼錯誤（老師帳號用管理員密碼）'
                                         else '密碼錯誤（手機號碼後四碼）' end);
  end if;
  update vote.account set fails = 0, locked_until = null, last_seen = now() where id = acc.id;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into vote.session (token, account_id) values (v_token, acc.id);
  return jsonb_build_object('token', v_token, 'me', vote.me(acc.id));
end
$$;

create or replace function public.vote_me(token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id bigint := vote.session_account(token);
begin
  if v_id is null then return vote.err('bad_session', '請重新登入'); end if;
  update vote.account set last_seen = now() where id = v_id;
  return vote.me(v_id);
end
$$;

create or replace function public.vote_logout(token text) returns jsonb
language sql volatile security definer set search_path = '' as $$
  delete from vote.session s where s.token = vote_logout.token;
  select jsonb_build_object('ok', true);
$$;

-- 上傳／修改自己的 MVP（summary＝作品簡述、track＝賽道，都必填）
drop function if exists public.vote_submit(text, text, text, boolean);
drop function if exists public.vote_submit(text, text, text, boolean, text);
create or replace function public.vote_submit(token text, url text, title text default '', self_rec boolean default false,
                                              summary text default '', track text default '') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id bigint := vote.session_account(token);
  v_url text := vote.clean_url(url);
  v_title text := vote.norm_name(title);
  v_summary text := vote.norm_text(summary);
  v_track text := btrim(coalesce(track, ''));
  v_phase text;
  v_limit int;
  v_used int;
begin
  if v_id is null then return vote.err('bad_session', '請重新登入'); end if;
  if exists (select 1 from vote.account a where a.id = v_id and a.role = 'teacher') then
    return vote.err('teacher', '老師帳號不用上傳 MVP');
  end if;
  select vote.window_phase(c.upload_mode, c.upload_from, c.upload_until) into v_phase from vote.config c where c.id = 1;
  if v_phase = 'before' then
    return vote.err('upload_closed', (select format('%s 才開放上傳', to_char(c.upload_from at time zone 'Asia/Taipei', 'FMMM/FMDD HH24:MI'))
                                      from vote.config c where c.id = 1));
  end if;
  if v_phase <> 'open' then return vote.err('upload_closed', '上傳已關閉，不能再修改'); end if;
  if btrim(coalesce(url, '')) = '' then return vote.err('bad_url', '請貼上 MVP 的網址'); end if;
  if v_url is null then return vote.err('bad_url', '網址格式不對，請貼上完整網址（例如 https://…）'); end if;
  if length(v_title) > 40 then return vote.err('bad_title', '作品名稱最多 40 個字'); end if;
  if v_summary = '' then return vote.err('bad_summary', '請簡述你的作品'); end if;
  if length(v_summary) > 100 then return vote.err('bad_summary', '作品簡述最多 100 個字'); end if;
  if not vote.valid_track(v_track) then return vote.err('bad_track', '請選擇賽道'); end if;
  -- 自薦名額：新勾自薦才檢查（已經自薦的人修改作品，名額保留）。鎖住設定那一列，同時勾的人一個一個來，不會超過名額
  if coalesce(vote_submit.self_rec, false)
     and not exists (select 1 from vote.entry e where e.account_id = v_id and e.self_rec) then
    select c.self_rec_limit into v_limit from vote.config c where c.id = 1 for update;
    select count(*) into v_used from vote.entry e where e.self_rec and e.account_id <> v_id;
    if v_used >= v_limit then
      return vote.err('self_rec_full', format('自薦名額已滿（%s 位），這次先不勾自薦再上傳', v_limit));
    end if;
  end if;
  insert into vote.entry as e (account_id, title, summary, track, url, self_rec)
  values (v_id, v_title, v_summary, v_track, v_url, coalesce(vote_submit.self_rec, false))
  on conflict (account_id) do update
     set title = excluded.title, summary = excluded.summary, track = excluded.track, url = excluded.url,
         self_rec = excluded.self_rec,
         updated_at = case when (e.title, e.summary, e.track, e.url, e.self_rec)
                                is distinct from (excluded.title, excluded.summary, excluded.track, excluded.url, excluded.self_rec)
                           then now() else e.updated_at end;
  update vote.account set last_seen = now() where id = v_id;
  perform vote.bump();
  return vote.me(v_id);
end
$$;

-- 投票／收回：add = true 投給 target，false 收回
create or replace function public.vote_cast(token text, target bigint, add boolean default true) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id bigint := vote.session_account(token);
  v_target bigint := target;
  v_on boolean := coalesce(add, true);
  cfg vote.config;
  v_used int;
  v_track text;
begin
  if v_id is null then return vote.err('bad_session', '請重新登入'); end if;
  -- 同一個人的票逐筆處理：連按也不會超過票數
  perform 1 from vote.account a where a.id = v_id for update;
  select * into cfg from vote.config c where c.id = 1;
  if not vote.voting_open() then
    return vote.err('voting_closed',
      case when vote.window_phase(cfg.voting_mode, cfg.voting_from, cfg.voting_until) = 'before'
           then format('%s 才開始投票', to_char(cfg.voting_from at time zone 'Asia/Taipei', 'FMMM/FMDD HH24:MI'))
           else '投票已截止' end);
  end if;
  if v_on then
    if v_target = v_id then return vote.err('self_vote', '不能投給自己'); end if;
    select e.track into v_track from vote.entry e where e.account_id = v_target;
    if not found then
      return vote.err('no_entry', '找不到這份 MVP');
    end if;
    if exists (select 1 from vote.ballot b where b.voter_id = v_id and b.target_id = v_target) then
      return vote.me(v_id);
    end if;
    -- 每條賽道各自算票數
    select count(*) into v_used
    from vote.ballot b join vote.entry e on e.account_id = b.target_id
    where b.voter_id = v_id and e.track = v_track;
    if v_used >= cfg.votes_per_track then
      return vote.err('no_votes_left', format('這條賽道的 %s 票都投完了，先收回一票才能改投', cfg.votes_per_track));
    end if;
    insert into vote.ballot (voter_id, target_id) values (v_id, v_target);
  else
    delete from vote.ballot b where b.voter_id = v_id and b.target_id = v_target;
  end if;
  update vote.account set last_seen = now() where id = v_id;
  perform vote.bump();
  return vote.me(v_id);
end
$$;

-- ---------- 管理員（每次都驗證密碼） ----------

create or replace function public.vote_admin_check(pw text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when vote.check_admin(pw) then jsonb_build_object('ok', true)
              else vote.err('unauthorized', '管理員密碼錯誤') end
$$;

-- 自薦點評頁登入（點評密碼或管理員密碼）
create or replace function public.vote_review_check(pw text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when vote.check_review(pw) then jsonb_build_object('ok', true)
              else vote.err('unauthorized', '自薦點評密碼錯誤') end
$$;

create or replace function public.vote_admin_overview(pw text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not vote.check_admin(pw) then return vote.err('unauthorized', '管理員密碼錯誤'); end if;
  return vote.admin_overview();
end
$$;

-- 設定：null = 不改。
-- upload_mode／voting_mode：auto（依時間表）、open（手動開放）、closed（手動關閉）。
-- schedule：{uploadFrom, uploadUntil, votingFrom, votingUntil}（毫秒），有給的鍵才改；值是 null 表示清除（不設開始或截止）
drop function if exists public.vote_admin_settings(text, boolean, boolean, integer);
drop function if exists public.vote_admin_settings(text, text, text, integer, jsonb);
drop function if exists public.vote_admin_settings(text, text, text, integer, jsonb, integer);
drop function if exists public.vote_admin_settings(text, text, text, integer, jsonb, integer, integer);
-- self_rec_limit：自薦名額（0～200）；調低時已自薦的人不會被取消，只是新的人要等有空位
-- votes_per_track：每條賽道每人幾票（1～10）；teacher_weight：老師一票算幾票（1～50）
create or replace function public.vote_admin_settings(pw text, upload_mode text default null,
  voting_mode text default null, votes_per_track int default null, schedule jsonb default null,
  self_rec_limit int default null, teacher_weight int default null, review_open boolean default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_max int;
  c vote.config;
  v_sched jsonb := schedule;
begin
  if not vote.check_admin(pw) then return vote.err('unauthorized', '管理員密碼錯誤'); end if;
  if upload_mode is not null and upload_mode not in ('auto', 'open', 'closed') then return vote.err('bad_mode', '上傳設定錯誤'); end if;
  if voting_mode is not null and voting_mode not in ('auto', 'open', 'closed') then return vote.err('bad_mode', '投票設定錯誤'); end if;
  if votes_per_track is not null then
    if votes_per_track not between 1 and 10 then return vote.err('bad_votes', '每條賽道票數要在 1～10 之間'); end if;
    select coalesce(max(n), 0) into v_max
    from (select count(*) n from vote.ballot b join vote.entry e on e.account_id = b.target_id
          group by b.voter_id, e.track) t;
    if v_max > votes_per_track then
      return vote.err('bad_votes', format('已經有人在同一條賽道投了 %s 票，不能改成每條賽道 %s 票（可以先清空投票）',
                                          v_max, votes_per_track));
    end if;
  end if;
  if teacher_weight is not null and teacher_weight not between 1 and 50 then
    return vote.err('bad_weight', '老師一票要算 1～50 票');
  end if;
  if self_rec_limit is not null and self_rec_limit not between 0 and 200 then
    return vote.err('bad_limit', '自薦名額要在 0～200 之間');
  end if;
  if v_sched is not null and jsonb_typeof(v_sched) <> 'object' then return vote.err('bad_schedule', '時間表格式錯誤'); end if;

  select * into c from vote.config cc where cc.id = 1 for update;
  c.upload_mode := coalesce(vote_admin_settings.upload_mode, c.upload_mode);
  c.voting_mode := coalesce(vote_admin_settings.voting_mode, c.voting_mode);
  c.votes_per_track := coalesce(vote_admin_settings.votes_per_track, c.votes_per_track);
  c.teacher_weight := coalesce(vote_admin_settings.teacher_weight, c.teacher_weight);
  c.review_open := coalesce(vote_admin_settings.review_open, c.review_open);
  c.self_rec_limit := coalesce(vote_admin_settings.self_rec_limit, c.self_rec_limit);
  if v_sched ? 'uploadFrom' then c.upload_from := to_timestamp((v_sched ->> 'uploadFrom')::numeric / 1000); end if;
  if v_sched ? 'uploadUntil' then c.upload_until := to_timestamp((v_sched ->> 'uploadUntil')::numeric / 1000); end if;
  if v_sched ? 'votingFrom' then c.voting_from := to_timestamp((v_sched ->> 'votingFrom')::numeric / 1000); end if;
  if v_sched ? 'votingUntil' then c.voting_until := to_timestamp((v_sched ->> 'votingUntil')::numeric / 1000); end if;
  if c.upload_from is not null and c.upload_until is not null and c.upload_until <= c.upload_from then
    return vote.err('bad_schedule', '上傳的截止時間要晚於開始時間');
  end if;
  if c.voting_from is not null and c.voting_until is not null and c.voting_until <= c.voting_from then
    return vote.err('bad_schedule', '投票的截止時間要晚於開始時間');
  end if;
  update vote.config cc
     set upload_mode = c.upload_mode, voting_mode = c.voting_mode, votes_per_track = c.votes_per_track,
         teacher_weight = c.teacher_weight, self_rec_limit = c.self_rec_limit, review_open = c.review_open,
         upload_from = c.upload_from, upload_until = c.upload_until,
         voting_from = c.voting_from, voting_until = c.voting_until
   where cc.id = 1;
  perform vote.bump();
  return vote.admin_overview();
end
$$;

-- 匯入名單：entries = [{name, birthday: 'MMDD'}]，取代整份名單。
-- apply = false 只預覽（新增、改密碼、移除的人，以及會一起刪掉的 MVP 與票）。
-- 姓名相同的人保留他的 MVP 和票；手機後四碼一樣就不重設密碼（已登入的手機不會被登出）。
create or replace function public.vote_admin_roster(pw text, entries jsonb, apply boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_apply boolean := coalesce(apply, false);
  v_errors text[] := '{}';
  e jsonb;
  i int := 0;
  v_name text;
  v_key text;
  v_bd text;
  v_seen text[] := '{}';
  acc vote.account;
  v_added text[] := '{}';
  v_changed text[] := '{}';
  v_removed text[] := '{}';
  v_removed_entries int := 0;
  v_removed_ballots int := 0;
  v_keys text[] := '{}';
  v_id bigint;
begin
  if not vote.check_admin(pw) then return vote.err('unauthorized', '管理員密碼錯誤'); end if;
  if entries is null or jsonb_typeof(entries) <> 'array' then return vote.err('bad_roster', '名單格式錯誤'); end if;
  if jsonb_array_length(entries) = 0 then return vote.err('bad_roster', '名單是空的'); end if;
  if jsonb_array_length(entries) > 500 then return vote.err('bad_roster', '名單最多 500 人'); end if;

  for e in select x from jsonb_array_elements(entries) x loop
    i := i + 1;
    v_name := vote.norm_name(e ->> 'name');
    v_key := vote.name_key(v_name);
    v_bd := vote.norm_name(e ->> 'birthday');
    if v_name = '' or length(v_name) > 40 then v_errors := v_errors || format('第 %s 筆：姓名是空的或太長', i); continue; end if;
    if v_key = any (v_seen) then v_errors := v_errors || format('第 %s 筆：「%s」重複了', i, v_name); continue; end if;
    v_seen := v_seen || v_key;
    -- 密碼四碼（手機後四碼；欄位名沿用 birthday）
    if v_bd <> '' and v_bd !~ '^[0-9]{4}$' then
      v_errors := v_errors || format('第 %s 筆：「%s」的手機後四碼「%s」看不懂（要 4 個數字，如 5678）', i, v_name, v_bd); continue;
    end if;
    select * into acc from vote.account a where a.name_key = v_key;
    if not found then
      v_added := v_added || v_name;
    elsif acc.role = 'student' and v_bd <> '' and (acc.pw_hash is null or vote.pw_hash(acc.salt, v_bd) <> acc.pw_hash) then
      v_changed := v_changed || v_name;
    end if;
    v_keys := v_keys || v_key;
  end loop;

  -- 老師帳號不在學生名單裡，不會被移除
  select coalesce(array_agg(a.name order by a.id), '{}') into v_removed
  from vote.account a where a.role = 'student' and not (a.name_key = any (v_keys));
  select count(*) into v_removed_entries
  from vote.entry en join vote.account a on a.id = en.account_id
  where a.role = 'student' and not (a.name_key = any (v_keys));
  select count(*) into v_removed_ballots
  from vote.ballot b
  where exists (select 1 from vote.account a
                where a.id in (b.voter_id, b.target_id) and a.role = 'student' and not (a.name_key = any (v_keys)));

  if v_apply and coalesce(array_length(v_errors, 1), 0) = 0 then
    delete from vote.account a where a.role = 'student' and not (a.name_key = any (v_keys));
    for e in select x from jsonb_array_elements(entries) x loop
      v_name := vote.norm_name(e ->> 'name');
      v_key := vote.name_key(v_name);
      v_bd := vote.norm_name(e ->> 'birthday');
      insert into vote.account (name_key, name) values (v_key, v_name)
      on conflict (name_key) do update set name = excluded.name
      returning id into v_id;
      select * into acc from vote.account a where a.id = v_id;
      -- 老師帳號用管理員密碼，名單上的手機後四碼不套用
      if acc.role = 'student' and v_bd <> '' and (acc.pw_hash is null or vote.pw_hash(acc.salt, v_bd) <> acc.pw_hash) then
        perform vote.set_password(v_id, v_bd);
      end if;
    end loop;
    perform vote.bump();
  end if;

  return jsonb_build_object(
    'ok', coalesce(array_length(v_errors, 1), 0) = 0,
    'applied', v_apply and coalesce(array_length(v_errors, 1), 0) = 0,
    'errors', to_jsonb(v_errors[1:30]),
    'total', i,
    'added', to_jsonb(v_added),
    'passwordChanged', to_jsonb(v_changed),
    'removed', to_jsonb(v_removed),
    'removedEntries', v_removed_entries,
    'removedBallots', v_removed_ballots);
end
$$;

-- 改某位同學的密碼（例如名單上沒有手機的人、換了手機號碼的人）
create or replace function public.vote_admin_password(pw text, id bigint, password text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pw text := vote.norm_name(password);
begin
  if not vote.check_admin(pw) then return vote.err('unauthorized', '管理員密碼錯誤'); end if;
  if not exists (select 1 from vote.account a where a.id = vote_admin_password.id) then
    return vote.err('not_found', '找不到這位同學');
  end if;
  if v_pw = '' or length(v_pw) > 40 then return vote.err('bad_password', '密碼是空的或太長'); end if;
  perform vote.set_password(vote_admin_password.id, v_pw);
  return vote.admin_overview();
end
$$;

-- 改某份 MVP 的賽道（人數太少的賽道併入相近賽道）；已經投的票保留
create or replace function public.vote_admin_track(pw text, id bigint, track text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not vote.check_admin(pw) then return vote.err('unauthorized', '管理員密碼錯誤'); end if;
  if not vote.valid_track(vote_admin_track.track) then return vote.err('bad_track', '沒有這條賽道'); end if;
  update vote.entry e set track = vote_admin_track.track where e.account_id = vote_admin_track.id;
  if not found then return vote.err('not_found', '這位同學還沒上傳 MVP'); end if;
  perform vote.bump();
  return vote.admin_overview();
end
$$;

-- 老師帳號：新增（或把名單上的人設成老師）；remove = true 刪除這個老師帳號。
-- 老師的密碼一律是管理員密碼（birthday 參數保留給舊版網頁，已不使用）
create or replace function public.vote_admin_teacher(pw text, name text, birthday text default '', remove boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_name text := vote.norm_name(name);
  v_key text := vote.name_key(name);
  v_id bigint;
begin
  if not vote.check_admin(pw) then return vote.err('unauthorized', '管理員密碼錯誤'); end if;
  if v_name = '' or length(v_name) > 40 then return vote.err('bad_name', '請輸入老師的姓名'); end if;
  if coalesce(remove, false) then
    delete from vote.account a where a.name_key = v_key and a.role = 'teacher';
    perform vote.bump();
    return vote.admin_overview();
  end if;
  insert into vote.account (name_key, name, role) values (v_key, v_name, 'teacher')
  on conflict (name_key) do update set name = excluded.name, role = 'teacher'
  returning id into v_id;
  -- 老師不上傳 MVP；如果原本是同學且交過，一起刪掉（投給它的票退回）
  delete from vote.entry e where e.account_id = v_id;
  -- 原本用同學密碼登入的手機一律登出；同學密碼清掉（老師用管理員密碼）
  update vote.account set salt = null, pw_hash = null, fails = 0, locked_until = null where id = v_id;
  delete from vote.session s where s.account_id = v_id;
  perform vote.bump();
  return vote.admin_overview();
end
$$;

-- 刪除某份 MVP（例如貼錯、不當內容）；投給它的票一起退回
create or replace function public.vote_admin_remove_entry(pw text, id bigint) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not vote.check_admin(pw) then return vote.err('unauthorized', '管理員密碼錯誤'); end if;
  delete from vote.entry e where e.account_id = vote_admin_remove_entry.id;
  perform vote.bump();
  return vote.admin_overview();
end
$$;

-- 清空所有投票（彩排後用）；MVP 保留
create or replace function public.vote_admin_reset_votes(pw text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not vote.check_admin(pw) then return vote.err('unauthorized', '管理員密碼錯誤'); end if;
  delete from vote.ballot;
  perform vote.bump();
  return vote.admin_overview();
end
$$;

-- 清空所有上傳的 MVP（上線前測試用）：作品、自薦、已點評、所有選票一起清掉；名單、密碼、老師帳號、設定保留
create or replace function public.vote_admin_reset_entries(pw text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not vote.check_admin(pw) then return vote.err('unauthorized', '管理員密碼錯誤'); end if;
  delete from vote.ballot;
  delete from vote.entry;
  perform vote.bump();
  return vote.admin_overview();
end
$$;

-- 投票明細（誰投給誰），只給管理員下載
create or replace function public.vote_admin_ballots(pw text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not vote.check_admin(pw) then return vote.err('unauthorized', '管理員密碼錯誤'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('voter', v.name, 'teacher', v.role = 'teacher', 'target', t.name,
                                        'track', e.track, 'at', vote.ms(b.created_at))
                     order by b.created_at)
    from vote.ballot b join vote.account v on v.id = b.voter_id join vote.account t on t.id = b.target_id
    join vote.entry e on e.account_id = b.target_id), '[]'::jsonb);
end
$$;

-- ---------- 老師的自薦點評頁（12/21 課堂用） ----------

-- 所有自薦的 MVP（依上傳先後）
create or replace function public.vote_admin_selfrec(pw text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not vote.check_review(pw) then return vote.err('unauthorized', '自薦點評密碼錯誤'); end if;
  if not (select c.review_open from vote.config c where c.id = 1) then
    return vote.err('review_closed', '自薦點評已關閉，要再用請到管理員頁重新開放');
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', e.account_id, 'name', a.name, 'title', e.title, 'summary', e.summary, 'track', e.track, 'url', e.url,
             'reviewed', e.reviewed_at is not null, 'reviewedAt', vote.ms(e.reviewed_at),
             'createdAt', vote.ms(e.created_at), 'updatedAt', vote.ms(e.updated_at))
           order by e.created_at, e.account_id)
    from vote.entry e join vote.account a on a.id = e.account_id
    where e.self_rec), '[]'::jsonb);
end
$$;

-- 標記／取消「已點評」
create or replace function public.vote_admin_review(pw text, id bigint, reviewed boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not vote.check_review(pw) then return vote.err('unauthorized', '自薦點評密碼錯誤'); end if;
  if not (select c.review_open from vote.config c where c.id = 1) then
    return vote.err('review_closed', '自薦點評已關閉，要再用請到管理員頁重新開放');
  end if;
  update vote.entry e
     set reviewed_at = case when vote_admin_review.reviewed then coalesce(e.reviewed_at, now()) end
   where e.account_id = vote_admin_review.id;
  return public.vote_admin_selfrec(pw);
end
$$;

-- ---------- 權限：網頁（anon）只能呼叫上面的 RPC ----------

revoke all on all tables in schema vote from public;
revoke all on all functions in schema vote from public;
do $$
declare
  fn text;
  has_role boolean;
begin
  select exists (select 1 from pg_roles where rolname = 'anon') into has_role;
  foreach fn in array array[
    'vote_state(bigint, text)', 'vote_mvp_list()', 'vote_login(text, text)', 'vote_me(text)', 'vote_logout(text)',
    'vote_submit(text, text, text, boolean, text, text)', 'vote_cast(text, bigint, boolean)',
    'vote_admin_check(text)', 'vote_review_check(text)', 'vote_admin_overview(text)',
    'vote_admin_settings(text, text, text, integer, jsonb, integer, integer, boolean)',
    'vote_admin_track(text, bigint, text)', 'vote_admin_teacher(text, text, text, boolean)',
    'vote_admin_selfrec(text)', 'vote_admin_review(text, bigint, boolean)',
    'vote_admin_roster(text, jsonb, boolean)', 'vote_admin_password(text, bigint, text)',
    'vote_admin_remove_entry(text, bigint)', 'vote_admin_reset_votes(text)', 'vote_admin_reset_entries(text)', 'vote_admin_ballots(text)'
  ] loop
    execute format('revoke all on function public.%s from public', fn);
    if has_role then
      execute format('grant execute on function public.%s to anon, authenticated', fn);
    end if;
  end loop;
end
$$;

-- 讓 Supabase 的 API 立即看到新函式
notify pgrst, 'reload schema';
