// 管理員：開放／關閉上傳與投票、每條賽道票數、老師票權重、自薦名額、賽道（合併）、老師帳號、匯入名單、
// 看誰交了沒、下載結果。
import { useEffect, useMemo, useState } from "preact/hooks";
import {
  fmtShort,
  fmtWhen,
  fromLocalInput,
  toLocalInput,
} from "../../shared/format.ts";
import { parseRoster, type RosterRow } from "../../shared/roster.ts";
import { shortUrl } from "../../shared/url.ts";
import { isFinalist, isTrack, trackName, TRACKS } from "../../shared/tracks.ts";
import type {
  AdminOverview,
  AdminPerson,
  BallotRow,
  RosterPreview,
  Schedule,
  WindowMode,
} from "../../shared/types.ts";
import { ApiError, rpc } from "../api.ts";
import {
  COURSE,
  Card,
  ErrorDialog,
  SelfRecTag,
  StarInput,
  nextErrorJoke,
  StatusBar,
  Tabs,
  WinBar,
  useToast,
} from "../ui/common.tsx";

export const PW_KEY = "mvp-primary-admin";

export function sessionGet(k: string): string | null {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
}
export function sessionSet(k: string, v: string | null) {
  try {
    if (v === null) sessionStorage.removeItem(k);
    else sessionStorage.setItem(k, v);
  } catch {
    // 忽略
  }
}

export function Admin() {
  const [pw, setPw] = useState<string | null>(() => sessionGet(PW_KEY));
  if (!pw) {
    return (
      <AdminLogin
        onLogin={(p) => {
          sessionSet(PW_KEY, p);
          setPw(p);
        }}
      />
    );
  }
  return (
    <Dashboard
      pw={pw}
      onLogout={() => {
        sessionSet(PW_KEY, null);
        setPw(null);
      }}
    />
  );
}

export function AdminLogin({
  onLogin,
  title = "MVP 初選・管理員",
  check = "vote_admin_check",
  label = "管理員密碼",
  bar = "ADMIN",
}: {
  onLogin: (pw: string) => void;
  title?: string;
  /** 驗證密碼的函式（自薦點評頁用 vote_review_check） */
  check?: string;
  label?: string;
  bar?: string;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pwError, setPwError] = useState<{ joke: string } | null>(null);
  async function submit(e: Event) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await rpc(check, { pw: value });
      onLogin(value);
    } catch (err) {
      if (err instanceof ApiError && err.code === "unauthorized") {
        setValue("");
        setPwError({ joke: nextErrorJoke() });
      } else {
        setError(err instanceof Error ? err.message : "登入失敗");
      }
    } finally {
      setBusy(false);
    }
  }
  function closePwError() {
    setPwError(null);
    document.getElementById("pw")?.focus();
  }
  return (
    <div class="login-page">
      {pwError && <ErrorDialog joke={pwError.joke} onClose={closePwError} />}
      <div class="login-inner">
        <div class="login-badge">
          <span class="login-badge-small">{COURSE}</span>
          <span class="login-badge-big">{title}</span>
        </div>
        <form class="card login-card" onSubmit={submit}>
          <WinBar title={bar} />
          <label class="field-label" for="pw">
            {label}
          </label>
          <StarInput
            id="pw"
            value={value}
            onValue={setValue}
            autoComplete="current-password"
          />
          {error && (
            <p class="form-error" role="alert">
              {error}
            </p>
          )}
          <button
            class="btn btn-solid btn-block btn-lg"
            disabled={busy || !value}
          >
            登入
          </button>
        </form>
      </div>
    </div>
  );
}

type PeopleFilter =
  "all" | "submitted" | "missing" | "self" | "notVoted" | "noTrack";

function Dashboard({ pw, onLogout }: { pw: string; onLogout: () => void }) {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function call<T>(
    fn: string,
    args: Record<string, unknown> = {},
  ): Promise<T | null> {
    try {
      return await rpc<T>(fn, { pw, ...args });
    } catch (err) {
      if (err instanceof ApiError && err.code === "unauthorized") onLogout();
      else toast.show(err instanceof Error ? err.message : "操作失敗", "error");
      return null;
    }
  }

  async function load() {
    const d = await call<AdminOverview>("vote_admin_overview");
    if (d) setData(d);
  }

  useEffect(() => {
    void load();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 3000);
    return () => clearInterval(id);
  }, []);

  async function act(fn: string, args: Record<string, unknown>, msg: string) {
    setBusy(true);
    const d = await call<AdminOverview>(fn, args);
    setBusy(false);
    if (d) {
      setData(d);
      toast.show(msg);
    }
  }

  if (!data) return <div class="loading">載入中…</div>;
  const s = data.state.stats;
  const cfg = data.config;
  const base = new URL(import.meta.env.VITE_DEMO ? "./" : "../", location.href)
    .toString()
    .replace(/[?#].*$/, "");

  return (
    <div class="admin">
      <header class="topbar">
        <div class="topbar-row">
          <div>
            <div class="topbar-title">MVP Primary · Admin</div>
            <div class="topbar-sub">{COURSE} · 初選管理</div>
          </div>
          <button class="link-btn link-btn-light" onClick={onLogout}>
            登出
          </button>
        </div>
      </header>
      <main class="admin-main">
        <Card>
          <WinBar title="CONTROL" />
          <div class="admin-stats">
            <Stat label="名單" value={s.roster} unit="人" />
            <Stat label="已上傳 MVP" value={s.submitted} unit="份" />
            <Stat
              label="自薦"
              value={data.people.filter((x) => x.entry?.selfRec).length}
              unit={`/ ${cfg.selfRecLimit} 位`}
            />
            <Stat label="已投票" value={s.voters} unit="人" />
            <Stat label="已開出" value={s.votes} unit="票" />
          </div>
          <div class="toggles">
            <WindowControl
              kind="upload"
              cfg={cfg}
              busy={busy}
              onSave={(args, msg) => act("vote_admin_settings", args, msg)}
            />
            <WindowControl
              kind="voting"
              cfg={cfg}
              busy={busy}
              onSave={(args, msg) => act("vote_admin_settings", args, msg)}
            />
            <NumberSetting
              label="每條賽道票數"
              note="每人在每條賽道各有幾票；不能投自己，每票投給不同的 MVP"
              min={1}
              max={10}
              value={cfg.votesPerTrack}
              busy={busy}
              onSave={(n) =>
                act(
                  "vote_admin_settings",
                  { votes_per_track: n },
                  `每條賽道改成 ${n} 票`,
                )
              }
            />
            <NumberSetting
              label="老師一票算幾票"
              note="算進總分，開票畫面不會標出哪幾票是老師投的"
              min={1}
              max={50}
              value={cfg.teacherWeight}
              busy={busy}
              onSave={(n) =>
                act(
                  "vote_admin_settings",
                  { teacher_weight: n },
                  `老師一票改成算 ${n} 票`,
                )
              }
            />
            <div class="toggle-row">
              <div>
                <div class="toggle-label">自薦點評頁</div>
                <div
                  class={`toggle-state${cfg.reviewOpen ? " toggle-state-on" : ""}`}
                >
                  {cfg.reviewOpen
                    ? "開放中：首頁顯示「自薦點評」入口"
                    : "已關閉：首頁入口顯示「已關閉」、不能點，點評頁也打不開（已點評紀錄保留）"}
                </div>
              </div>
              <div class="seg3" role="group" aria-label="自薦點評頁">
                {[
                  [true, "開放"],
                  [false, "關閉"],
                ].map(([v, label]) => (
                  <button
                    key={label as string}
                    class={cfg.reviewOpen === v ? "on" : ""}
                    aria-pressed={cfg.reviewOpen === v}
                    disabled={busy || cfg.reviewOpen === v}
                    onClick={() =>
                      act(
                        "vote_admin_settings",
                        { review_open: v },
                        v ? "已開放自薦點評頁" : "已關閉自薦點評頁",
                      )
                    }
                  >
                    {label as string}
                  </button>
                ))}
              </div>
            </div>
            <NumberSetting
              label="自薦名額"
              note="先勾先得，滿了就不能再勾；調低不會取消已經自薦的人"
              min={0}
              max={200}
              value={cfg.selfRecLimit}
              busy={busy}
              onSave={(n) =>
                act(
                  "vote_admin_settings",
                  { self_rec_limit: n },
                  `自薦名額改成 ${n} 位`,
                )
              }
            />
          </div>
          <p class="admin-links">
            學生頁{" "}
            <a href={base} target="_blank" rel="noopener noreferrer">
              {base}
            </a>
            <br />
            開票大螢幕{" "}
            <a
              href={`${base}screen/`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {base}screen/
            </a>
            <br />
            自薦點評（12/21 課堂用{cfg.reviewOpen ? "" : "・已關閉"}）{" "}
            <a
              href={`${base}review/`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {base}review/
            </a>
          </p>
        </Card>

        <Tracks
          data={data}
          busy={busy}
          onCall={call}
          onDone={(d, msg) => {
            setData(d);
            toast.show(msg);
          }}
        />

        <People data={data} busy={busy} pw={pw} onAct={act} onCall={call} />

        <Teachers data={data} busy={busy} onAct={act} />

        <RosterImport
          pw={pw}
          onDone={(d) => setData(d)}
          onCall={call}
          count={s.roster}
        />

        <Card class="danger">
          <WinBar title="DANGER ZONE" tone="purple" />
          <h2 class="card-title">清空上傳的 MVP</h2>
          <p class="muted">
            上線前測試後使用：所有
            MVP、自薦、已點評和所有選票一起清掉。名單、密碼、老師帳號和設定保留，同學不用重新登入。
          </p>
          <ConfirmButton
            label="清空上傳的 MVP"
            confirmLabel={`確定清空 ${s.submitted} 份 MVP？`}
            disabled={busy || s.submitted === 0}
            onConfirm={() =>
              act("vote_admin_reset_entries", {}, "已清空上傳的 MVP")
            }
          />
          <hr class="danger-sep" />
          <h2 class="card-title">清空所有投票</h2>
          <p class="muted">彩排後使用：所有人的票退回，MVP 保留。</p>
          <ConfirmButton
            label="清空投票"
            confirmLabel="確定清空所有投票？"
            disabled={busy || s.votes === 0}
            onConfirm={() => act("vote_admin_reset_votes", {}, "已清空投票")}
          />
        </Card>
      </main>
      {toast.node}
    </div>
  );
}

function Stat({
  label,
  value,
  unit,
}: {
  label: string;
  value: number;
  unit: string;
}) {
  return (
    <div class="stat">
      <span class="stat-label">{label}</span>
      <span class="stat-value">
        {value}
        <small>{unit}</small>
      </span>
    </div>
  );
}

const MODE_LABEL: Record<WindowMode, string> = {
  auto: "依時間表",
  open: "立即開放",
  closed: "關閉",
};

function windowStatus(
  cfg: Schedule,
  kind: "upload" | "voting",
): { text: string; on: boolean } {
  const mode = cfg[`${kind}Mode`];
  const phase = cfg[`${kind}Phase`];
  const from = cfg[`${kind}From`];
  const until = cfg[`${kind}Until`];
  if (mode === "open") return { text: "手動開放中（不看時間表）", on: true };
  if (mode === "closed") return { text: "手動關閉中", on: false };
  if (phase === "before")
    return {
      text: `還沒開始，${from ? fmtWhen(from) : ""} 自動開放`,
      on: false,
    };
  if (phase === "open")
    return {
      text: `開放中，${until ? `${fmtWhen(until)} 自動截止` : "不設截止"}`,
      on: true,
    };
  return { text: "已截止（依時間表）", on: false };
}

function WindowControl(p: {
  kind: "upload" | "voting";
  cfg: Schedule;
  busy: boolean;
  onSave: (args: Record<string, unknown>, msg: string) => void;
}) {
  const label = p.kind === "upload" ? "上傳 MVP" : "投票";
  const mode = p.cfg[`${p.kind}Mode`];
  const fromMs = p.cfg[`${p.kind}From`];
  const untilMs = p.cfg[`${p.kind}Until`];
  const [from, setFrom] = useState(toLocalInput(fromMs));
  const [until, setUntil] = useState(toLocalInput(untilMs));
  useEffect(() => setFrom(toLocalInput(fromMs)), [fromMs]);
  useEffect(() => setUntil(toLocalInput(untilMs)), [untilMs]);
  const dirty =
    from !== toLocalInput(fromMs) || until !== toLocalInput(untilMs);
  const status = windowStatus(p.cfg, p.kind);
  const Key = p.kind === "upload" ? "upload" : "voting";

  return (
    <div class="window-ctl">
      <div class="window-head">
        <div>
          <div class="toggle-label">{label}</div>
          <div class={`toggle-state${status.on ? " toggle-state-on" : ""}`}>
            {status.text}
          </div>
        </div>
        <div class="seg3" role="group" aria-label={`${label}的開放方式`}>
          {(["auto", "open", "closed"] as WindowMode[]).map((m) => (
            <button
              key={m}
              class={mode === m ? "on" : ""}
              aria-pressed={mode === m}
              disabled={p.busy || mode === m}
              onClick={() =>
                p.onSave({ [`${Key}_mode`]: m }, `${label}：${MODE_LABEL[m]}`)
              }
            >
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
      </div>
      <div class={`window-times${mode === "auto" ? "" : " window-times-off"}`}>
        <label>
          <span>開始</span>
          <input
            class="text-input text-input-sm"
            type="datetime-local"
            value={from}
            onInput={(e) => setFrom((e.target as HTMLInputElement).value)}
          />
        </label>
        <label>
          <span>截止</span>
          <input
            class="text-input text-input-sm"
            type="datetime-local"
            value={until}
            onInput={(e) => setUntil((e.target as HTMLInputElement).value)}
          />
        </label>
        <button
          class="btn btn-sm"
          disabled={p.busy || !dirty}
          onClick={() =>
            p.onSave(
              {
                schedule: {
                  [`${Key}From`]: fromLocalInput(from),
                  [`${Key}Until`]: fromLocalInput(until),
                },
              },
              `已更新${label}時間表`,
            )
          }
        >
          儲存時間
        </button>
      </div>
      <p class="window-note">
        時間為台灣時間；截止留空＝不設截止。
        {mode === "auto"
          ? ""
          : "目前是手動模式，時間表暫不生效，按「依時間表」恢復。"}
      </p>
    </div>
  );
}

/** 一個數字設定：每人票數、自薦名額 */
function NumberSetting({
  label,
  note,
  min,
  max,
  value,
  busy,
  onSave,
}: {
  label: string;
  note: string;
  min: number;
  max: number;
  value: number;
  busy: boolean;
  onSave: (n: number) => void;
}) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const n = Number(v);
  const valid = v.trim() !== "" && Number.isInteger(n) && n >= min && n <= max;
  return (
    <div class="toggle-row">
      <div>
        <div class="toggle-label">{label}</div>
        <div class="toggle-state">{note}</div>
      </div>
      <span class="inline-form">
        <input
          class="text-input text-input-sm"
          type="number"
          min={min}
          max={max}
          value={v}
          aria-label={label}
          onInput={(e) => setV((e.target as HTMLInputElement).value)}
        />
        <button
          class="btn"
          disabled={busy || !valid || n === value}
          onClick={() => onSave(n)}
        >
          儲存
        </button>
      </span>
    </div>
  );
}

function ConfirmButton(p: {
  label: string;
  confirmLabel: string;
  disabled?: boolean;
  small?: boolean;
  onConfirm: () => void;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(id);
  }, [armed]);
  return (
    <button
      class={`btn ${armed ? "btn-danger" : ""}${p.small ? " btn-sm" : ""}`}
      disabled={p.disabled}
      onClick={() => {
        if (armed) {
          setArmed(false);
          p.onConfirm();
        } else setArmed(true);
      }}
    >
      {armed ? p.confirmLabel : p.label}
    </button>
  );
}

// ---------------------------------------------------------------------------

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function download(name: string, rows: (string | number)[][]) {
  const text =
    "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: "text/csv;charset=utf-8" }),
  );
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const fmtTime = fmtShort;

function People(p: {
  data: AdminOverview;
  busy: boolean;
  pw: string;
  onAct: (
    fn: string,
    args: Record<string, unknown>,
    msg: string,
  ) => Promise<void>;
  onCall: <T>(fn: string, args?: Record<string, unknown>) => Promise<T | null>;
}) {
  const [filter, setFilter] = useState<PeopleFilter>("all");
  const [pwFor, setPwFor] = useState<number | null>(null);
  const [newPw, setNewPw] = useState("");
  const perTrack = p.data.config.votesPerTrack;
  // 每人總票數＝每條賽道票數 × 有作品的賽道數
  const openTracks = TRACKS.filter((t) =>
    p.data.state.entries.some((e) => e.track === t.id),
  ).length;
  const vpp = perTrack * openTracks;
  const byEntry = useMemo(
    () => new Map(p.data.state.entries.map((e) => [e.id, e])),
    [p.data.state.entries],
  );
  const trackIdx = (x: AdminPerson) => {
    const i = TRACKS.findIndex((t) => t.id === x.entry?.track);
    return x.entry ? (i < 0 ? 98 : i) : 99;
  };
  const byResult = (a: AdminPerson, b: AdminPerson) =>
    trackIdx(a) - trackIdx(b) || b.score - a.score || a.id - b.id;
  // 同學一覽不含老師（老師在下面的「老師帳號」）
  const people = p.data.people.filter((x) => x.role !== "teacher");
  const counts: Record<PeopleFilter, number> = {
    all: people.length,
    submitted: people.filter((x) => x.entry).length,
    missing: people.filter((x) => !x.entry).length,
    self: people.filter((x) => x.entry?.selfRec).length,
    notVoted: people.filter((x) => x.votesCast < vpp).length,
    noTrack: people.filter((x) => x.entry && !isTrack(x.entry.track)).length,
  };
  const shown = people
    .filter((x) =>
      filter === "submitted"
        ? x.entry
        : filter === "missing"
          ? !x.entry
          : filter === "self"
            ? x.entry?.selfRec
            : filter === "notVoted"
              ? x.votesCast < vpp
              : filter === "noTrack"
                ? x.entry && !isTrack(x.entry.track)
                : true,
    )
    .sort(byResult);

  function exportResults() {
    const rows: (string | number)[][] = [
      [
        "賽道",
        "賽道名次",
        "進決賽",
        "姓名",
        "作品名稱",
        "作品簡述",
        "MVP 網址",
        "自薦",
        "總分",
        "同學票",
        "老師票",
        "已投票數",
        "上傳時間",
        "最後修改",
      ],
      ...[...people].sort(byResult).map((x) => {
        const e = byEntry.get(x.id);
        return [
          x.entry ? trackName(x.entry.track) : "",
          e?.rank ?? "",
          e && isFinalist(e) ? "進決賽" : "",
          x.name,
          x.entry?.title ?? "",
          x.entry?.summary ?? "",
          x.entry?.url ?? "（未上傳）",
          x.entry?.selfRec ? "自薦" : "",
          x.entry ? x.score : "",
          x.entry ? x.votesReceived : "",
          x.entry ? x.teacherVotes : "",
          x.votesCast,
          fmtTime(x.entry?.createdAt),
          fmtTime(x.entry?.updatedAt),
        ];
      }),
    ];
    download("MVP初選_結果.csv", rows);
  }
  async function exportBallots() {
    const b = await p.onCall<BallotRow[]>("vote_admin_ballots");
    if (!b) return;
    download("MVP初選_投票明細.csv", [
      ["投票者", "身分", "投給", "賽道", "時間"],
      ...b.map((r) => [
        r.voter,
        r.teacher ? "老師" : "同學",
        r.target,
        trackName(r.track),
        fmtTime(r.at),
      ]),
    ]);
  }

  async function savePw(x: AdminPerson) {
    await p.onAct(
      "vote_admin_password",
      { id: x.id, password: newPw },
      `已重設 ${x.name} 的密碼`,
    );
    setPwFor(null);
    setNewPw("");
  }

  const labels: Record<PeopleFilter, string> = {
    all: "全部",
    submitted: "已上傳",
    missing: "未上傳",
    self: "自薦",
    notVoted: "還沒投完",
    noTrack: "沒選賽道",
  };

  return (
    <Card class="people-card">
      <WinBar title="ROSTER" />
      <div class="section-head">
        <h2 class="card-title">同學一覽</h2>
        <span class="admin-dl">
          <button class="btn btn-sm" onClick={exportResults}>
            下載結果 CSV
          </button>
          <button class="btn btn-sm" onClick={() => void exportBallots()}>
            投票明細 CSV
          </button>
        </span>
      </div>
      <Tabs<PeopleFilter>
        label="篩選"
        value={filter}
        onChange={setFilter}
        items={(Object.keys(labels) as PeopleFilter[]).map((k) => ({
          id: k,
          label: `${labels[k]}（${counts[k]}）`,
        }))}
      />
      <div class="tab-panel" role="tabpanel">
        {people.length === 0 ? (
          <p class="empty">還沒有名單，請在下面匯入</p>
        ) : shown.length === 0 ? (
          <p class="empty">這一頁沒有人</p>
        ) : (
          <div class="table-wrap">
            <table class="people">
              <thead>
                <tr>
                  <th>姓名</th>
                  <th>賽道</th>
                  <th>MVP</th>
                  <th class="num">得票</th>
                  <th class="num">已投</th>
                  <th>最後上線</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map((x) => (
                  <tr key={x.id}>
                    <td class="people-name">
                      {x.name}
                      {!x.hasPassword && <span class="warn-tag">沒有密碼</span>}
                    </td>
                    <td class="people-track">
                      {x.entry ? (
                        <TrackSelect
                          value={x.entry.track}
                          disabled={p.busy}
                          label={`${x.name} 的賽道`}
                          onChange={(t) =>
                            void p.onAct(
                              "vote_admin_track",
                              { id: x.id, track: t },
                              `${x.name} 改到「${trackName(t)}」`,
                            )
                          }
                        />
                      ) : (
                        <span class="muted">—</span>
                      )}
                      {byEntry.get(x.id) && isFinalist(byEntry.get(x.id)!) && (
                        <span class="final-badge">
                          第 {byEntry.get(x.id)!.rank} 名
                        </span>
                      )}
                    </td>
                    <td class="people-mvp">
                      {x.entry ? (
                        <>
                          {x.entry.selfRec && <SelfRecTag />}
                          {x.entry.selfRec && x.entry.reviewed && (
                            <span class="reviewed-tag">已點評</span>
                          )}
                          {x.entry.title && (
                            <span class="people-title">{x.entry.title}</span>
                          )}
                          <a
                            href={x.entry.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {shortUrl(x.entry.url)}
                          </a>
                          {x.entry.summary ? (
                            <span class="people-summary">
                              {x.entry.summary}
                            </span>
                          ) : (
                            <span class="people-summary muted">
                              （沒有簡述）
                            </span>
                          )}
                        </>
                      ) : (
                        <span class="muted">未上傳</span>
                      )}
                    </td>
                    <td
                      class="num"
                      title={`同學 ${x.votesReceived} 票＋老師 ${x.teacherVotes} 票 × ${p.data.config.teacherWeight}`}
                    >
                      {x.entry ? x.score : "—"}
                      {x.teacherVotes > 0 && (
                        <span class="score-split">
                          同學 {x.votesReceived}・老師 {x.teacherVotes}
                        </span>
                      )}
                    </td>
                    <td class="num">
                      {x.votesCast}/{vpp}
                    </td>
                    <td class="muted">{fmtTime(x.lastSeen)}</td>
                    <td class="people-actions">
                      {pwFor === x.id ? (
                        <span class="inline-form">
                          <input
                            class="text-input text-input-sm"
                            value={newPw}
                            placeholder="新密碼"
                            onInput={(e) =>
                              setNewPw((e.target as HTMLInputElement).value)
                            }
                          />
                          <button
                            class="btn btn-sm btn-solid"
                            disabled={p.busy || !newPw.trim()}
                            onClick={() => void savePw(x)}
                          >
                            儲存
                          </button>
                          <button
                            class="btn btn-sm"
                            onClick={() => setPwFor(null)}
                          >
                            取消
                          </button>
                        </span>
                      ) : (
                        <>
                          <button
                            class="btn btn-sm"
                            onClick={() => {
                              setPwFor(x.id);
                              setNewPw("");
                            }}
                          >
                            改密碼
                          </button>
                          {x.entry && (
                            <ConfirmButton
                              small
                              label="刪除 MVP"
                              confirmLabel={`確定刪除？${x.votesReceived + x.teacherVotes ? `（${x.votesReceived + x.teacherVotes} 票退回）` : ""}`}
                              disabled={p.busy}
                              onConfirm={() =>
                                void p.onAct(
                                  "vote_admin_remove_entry",
                                  { id: x.id },
                                  `已刪除 ${x.name} 的 MVP`,
                                )
                              }
                            />
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <StatusBar
        fields={[
          `顯示 ${shown.length} / ${people.length} 人`,
          `已上傳 ${counts.submitted}・自薦 ${counts.self}`,
        ]}
      />
    </Card>
  );
}

// ---------------------------------------------------------------------------

function TrackSelect(p: {
  value: string;
  disabled: boolean;
  label: string;
  onChange: (t: string) => void;
}) {
  return (
    <select
      class="track-select"
      value={isTrack(p.value) ? p.value : ""}
      disabled={p.disabled}
      aria-label={p.label}
      onChange={(e) => {
        const v = (e.target as HTMLSelectElement).value;
        if (v && v !== p.value) p.onChange(v);
      }}
    >
      {!isTrack(p.value) && (
        <option value="" disabled>
          未選賽道
        </option>
      )}
      {TRACKS.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </select>
  );
}

/** 賽道一覽：每條賽道幾份；人數太少的賽道可以整條併入相近賽道 */
function Tracks(p: {
  data: AdminOverview;
  busy: boolean;
  onCall: <T>(fn: string, args?: Record<string, unknown>) => Promise<T | null>;
  onDone: (d: AdminOverview, msg: string) => void;
}) {
  const [merging, setMerging] = useState(false);
  const [target, setTarget] = useState<Record<string, string>>({});
  const entries = p.data.people.filter((x) => x.entry);
  const count = (t: string) =>
    entries.filter((x) => x.entry!.track === t).length;
  const noTrack = entries.filter((x) => !isTrack(x.entry!.track)).length;

  async function merge(from: string) {
    const to = target[from];
    if (!to || to === from) return;
    const ids = entries.filter((x) => x.entry!.track === from).map((x) => x.id);
    setMerging(true);
    let last: AdminOverview | null = null;
    for (const id of ids) {
      const d = await p.onCall<AdminOverview>("vote_admin_track", {
        id,
        track: to,
      });
      if (!d) break;
      last = d;
    }
    setMerging(false);
    if (last)
      p.onDone(
        last,
        `「${trackName(from)}」${ids.length} 份併入「${trackName(to)}」`,
      );
  }

  return (
    <Card>
      <WinBar
        title="TRACKS"
        help={
          <>
            同學上傳時自己選賽道。人數太少的賽道，可以整條併入相近的賽道；也可以在下面的同學一覽單獨改某一份。已經投的票會保留，名次跟著重排。
          </>
        }
      />
      <h2 class="card-title">賽道</h2>
      <table class="people tracks-table">
        <thead>
          <tr>
            <th>賽道</th>
            <th class="num">份數</th>
            <th>整條併入</th>
          </tr>
        </thead>
        <tbody>
          {TRACKS.map((t) => (
            <tr key={t.id}>
              <td>
                <strong>{t.name}</strong>
                <span class="people-summary">{t.hint}</span>
              </td>
              <td class="num">{count(t.id)}</td>
              <td>
                {count(t.id) > 0 && (
                  <span class="inline-form">
                    <select
                      class="track-select"
                      aria-label={`把${t.name}併入哪一條賽道`}
                      value={target[t.id] ?? ""}
                      onChange={(e) =>
                        setTarget({
                          ...target,
                          [t.id]: (e.target as HTMLSelectElement).value,
                        })
                      }
                    >
                      <option value="">選賽道…</option>
                      {TRACKS.filter((o) => o.id !== t.id).map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                    <ConfirmButton
                      small
                      label="併入"
                      confirmLabel={`確定把 ${count(t.id)} 份併入？`}
                      disabled={p.busy || merging || !target[t.id]}
                      onConfirm={() => void merge(t.id)}
                    />
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {noTrack > 0 && (
        <p class="banner banner-warn">
          有 {noTrack}{" "}
          份還沒選賽道（舊資料），請在同學一覽的「沒選賽道」分頁幫他們選。
        </p>
      )}
    </Card>
  );
}

/** 老師帳號：老師用姓名＋生日四碼登入學生頁，只投票；一票算 teacherWeight 票 */
function Teachers(p: {
  data: AdminOverview;
  busy: boolean;
  onAct: (
    fn: string,
    args: Record<string, unknown>,
    msg: string,
  ) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [bd, setBd] = useState("");
  const teachers = p.data.people.filter((x) => x.role === "teacher");
  const w = p.data.config.teacherWeight;

  async function add(e: Event) {
    e.preventDefault();
    await p.onAct(
      "vote_admin_teacher",
      { name, birthday: bd },
      `已設定老師帳號：${name.trim()}`,
    );
    setName("");
    setBd("");
  }

  return (
    <Card>
      <WinBar
        title="TEACHERS"
        help={
          <>
            老師也在學生頁用「姓名＋生日四碼」登入，只投票、不上傳。老師一票算{" "}
            {w}{" "}
            票，算進總分，但開票畫面不會標出來。重新匯入學生名單不會刪掉老師帳號。
          </>
        }
      />
      <h2 class="card-title">老師帳號</h2>
      {teachers.length === 0 ? (
        <p class="muted">還沒有老師帳號</p>
      ) : (
        <div class="table-wrap">
          <table class="people">
            <thead>
              <tr>
                <th>姓名</th>
                <th class="num">已投</th>
                <th>最後上線</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {teachers.map((x) => (
                <tr key={x.id}>
                  <td class="people-name">{x.name}</td>
                  <td class="num">{x.votesCast}</td>
                  <td class="muted">{fmtTime(x.lastSeen)}</td>
                  <td class="people-actions">
                    <ConfirmButton
                      small
                      label="刪除"
                      confirmLabel={`確定刪除？${x.votesCast ? `（${x.votesCast} 票一起刪）` : ""}`}
                      disabled={p.busy}
                      onConfirm={() =>
                        void p.onAct(
                          "vote_admin_teacher",
                          { name: x.name, remove: true },
                          `已刪除老師帳號：${x.name}`,
                        )
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form class="teacher-form" onSubmit={add}>
        <input
          class="text-input text-input-sm"
          value={name}
          placeholder="老師姓名"
          aria-label="老師姓名"
          maxLength={40}
          onInput={(e) => setName((e.target as HTMLInputElement).value)}
        />
        <input
          class="text-input text-input-sm"
          value={bd}
          placeholder="生日四碼 0403"
          aria-label="老師生日四碼"
          inputMode="numeric"
          maxLength={4}
          onInput={(e) => setBd((e.target as HTMLInputElement).value)}
        />
        <button
          class="btn btn-sm btn-solid"
          type="submit"
          disabled={p.busy || !name.trim() || bd.trim().length !== 4}
        >
          新增／重設
        </button>
      </form>
      <p class="muted teacher-note">
        名單上的同學名字也可以設成老師（他的 MVP
        會被刪除）。同名再按一次就是重設生日密碼。
      </p>
    </Card>
  );
}

function RosterImport(p: {
  pw: string;
  count: number;
  onDone: (d: AdminOverview) => void;
  onCall: <T>(fn: string, args?: Record<string, unknown>) => Promise<T | null>;
}) {
  const [text, setText] = useState("");
  const [rows, setRows] = useState<RosterRow[] | null>(null);
  const [localErrors, setLocalErrors] = useState<string[]>([]);
  const [preview, setPreview] = useState<RosterPreview | null>(null);
  const [busy, setBusy] = useState(false);

  async function check() {
    const parsed = parseRoster(text);
    setLocalErrors(parsed.errors);
    setRows(parsed.rows);
    setPreview(null);
    if (parsed.rows.length === 0) return;
    setBusy(true);
    const r = await p.onCall<RosterPreview>("vote_admin_roster", {
      entries: parsed.rows,
      apply: false,
    });
    setBusy(false);
    if (r) setPreview(r);
  }

  async function apply() {
    if (!rows) return;
    setBusy(true);
    const r = await p.onCall<RosterPreview>("vote_admin_roster", {
      entries: rows,
      apply: true,
    });
    if (r?.applied) {
      const d = await p.onCall<AdminOverview>("vote_admin_overview");
      if (d) p.onDone(d);
      setText("");
      setRows(null);
      setPreview(null);
      setLocalErrors([]);
    } else if (r) setPreview(r);
    setBusy(false);
  }

  async function onFile(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) setText(await f.text());
  }

  const noBirthday = rows?.filter((r) => !r.birthday).length ?? 0;

  return (
    <Card>
      <WinBar title="IMPORT" />
      <h2 class="card-title">
        匯入名單
        {p.count > 0 && (
          <span class="muted card-sub">
            目前 {p.count} 人；匯入會取代整份名單
          </span>
        )}
      </h2>
      <p class="muted">
        每行「姓名, 生日」，第一行標題可有可無。生日可以寫
        0403、2005/04/03、94/4/3；密碼就是生日的月日四碼。可以上傳 CSV，或從
        Google 試算表直接複製貼上。
      </p>
      <textarea
        class="text-input roster-text"
        rows={6}
        value={text}
        placeholder={"姓名,生日\n王小明,2005/04/03\n李大華,0921"}
        onInput={(e) => {
          setText((e.target as HTMLTextAreaElement).value);
          setPreview(null);
        }}
      />
      <div class="form-actions">
        <label class="btn btn-sm file-btn">
          選擇 CSV 檔
          <input
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            onChange={(e) => void onFile(e)}
          />
        </label>
        <button
          class="btn btn-solid"
          disabled={busy || !text.trim()}
          onClick={() => void check()}
        >
          預覽
        </button>
      </div>
      {localErrors.length > 0 && (
        <ul class="error-list">
          {localErrors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {preview && (
        <div class="preview">
          <p>
            共 <strong>{preview.total}</strong> 人：新增 {preview.added.length}
            、密碼更新 {preview.passwordChanged.length}、移除{" "}
            {preview.removed.length}
            {noBirthday > 0 &&
              `；${noBirthday} 人沒有生日（匯入後要另外設定密碼）`}
          </p>
          {preview.removed.length > 0 && (
            <p class="form-error">
              會移除：{preview.removed.join("、")}
              {(preview.removedEntries > 0 || preview.removedBallots > 0) &&
                `（連同 ${preview.removedEntries} 份 MVP、${preview.removedBallots} 張票）`}
            </p>
          )}
          {preview.errors.length > 0 && (
            <ul class="error-list">
              {preview.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          <button
            class="btn btn-solid"
            disabled={busy || !preview.ok || localErrors.length > 0}
            onClick={() => void apply()}
          >
            確認匯入 {rows?.length ?? 0} 人
          </button>
          {localErrors.length > 0 && (
            <p class="muted">先修正上面的問題再匯入</p>
          )}
        </div>
      )}
    </Card>
  );
}
