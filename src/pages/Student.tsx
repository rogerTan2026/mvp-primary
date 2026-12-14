// 學生端（手機優先）：登入 → 上傳／修改自己的 MVP（選賽道、可勾選自薦）→ 每條賽道各投 2 票 → 分賽道即時開票。
// 同學用姓名＋手機後四碼登入；老師也從這裡用姓名＋管理員密碼登入，只投票、不上傳。
import { useEffect, useMemo, useState } from "preact/hooks";
import {
  fmtWhen,
  isBeforeVoting,
  votingStartShort,
  votingStartText,
  votingWindowText,
} from "../../shared/format.ts";
import { charCount, normalizeText, SUMMARY_MAX } from "../../shared/roster.ts";
import { cleanUrl, shortUrl } from "../../shared/url.ts";
import {
  FINALISTS_PER_TRACK,
  groupByTrack,
  isFinalist,
  isTrack,
  trackName,
  TRACKS,
  type TrackValue,
} from "../../shared/tracks.ts";
import type {
  Entry,
  LoginResult,
  MeState,
  PublicState,
  Schedule,
} from "../../shared/types.ts";
import { ApiError, rpc, storageGet, storageSet, useLive } from "../api.ts";
import {
  COURSE,
  Card,
  ConnectionDot,
  Cursor,
  SELF_REC_NOTE,
  SelfRecTag,
  StarInput,
  ErrorDialog,
  nextErrorJoke,
  StatusBar,
  Tabs,
  WinBar,
  pad2,
  shuffledBy,
  useToast,
} from "../ui/common.tsx";
import { Countdown } from "../ui/countdown.tsx";
import { Helper } from "../ui/helper.tsx";
import { Stamp } from "../ui/stamp.tsx";
import { Tally } from "../ui/tally.tsx";

const TOKEN_KEY = "mvp-primary-token";

export function Student() {
  const [token, setToken] = useState<string | null>(() =>
    storageGet(TOKEN_KEY),
  );
  const [notice, setNotice] = useState<string | null>(null);

  function login(t: string) {
    storageSet(TOKEN_KEY, t);
    setNotice(null);
    setToken(t);
  }
  function logout(msg?: string) {
    if (token) void rpc("vote_logout", { token }).catch(() => {});
    storageSet(TOKEN_KEY, null);
    setNotice(msg ?? null);
    setToken(null);
  }

  if (!token) return <Login onLogin={login} notice={notice} />;
  return <Booth token={token} onLogout={logout} />;
}

/** 首頁先分兩條路：老師的自薦點評、同學的初選上傳投票。網址有 #vote 就直接到同學登入（大螢幕的 QR code 用） */
type Stage = "choose" | "login";
const readStage = (): Stage => (location.hash === "#vote" ? "login" : "choose");
/** 自薦點評頁：正式版在 review/；示範版用 #review 切換畫面 */
const REVIEW_HREF = import.meta.env.VITE_DEMO ? "#review" : "./review/";

// ---------------------------------------------------------------------------
// 登入

function Login({
  onLogin,
  notice,
}: {
  onLogin: (token: string) => void;
  notice: string | null;
}) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(notice);
  // 姓名或密碼打錯：跳出 Windows 錯誤視窗（只有惡搞訊息）；關掉後游標回到打錯的那一欄
  const [loginError, setLoginError] = useState<{
    joke: string;
    field: "name" | "password";
  } | null>(null);
  const [sched, setSched] = useState<Schedule | null>(null);
  const [stage, setStage] = useState<Stage>(readStage);
  useEffect(() => {
    const on = () => setStage(readStage());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  // 投票開始前（上傳階段）大標題寫「初選上傳」，投票開始後寫「初選開票」
  const [uploading, setUploading] = useState<boolean | null>(null);
  const [selfRecLimit, setSelfRecLimit] = useState<number | null>(null);
  // 自薦點評頁開放嗎（關掉後首頁的入口顯示「已關閉」、不能點）；null＝還沒讀到
  const [reviewOpen, setReviewOpen] = useState<boolean | null>(null);
  // 每條賽道幾票（讀到之前先用預設 2）
  const [perTrack, setPerTrack] = useState(2);

  useEffect(() => {
    rpc<PublicState>("vote_state", {})
      .then((s) => {
        setSched(s.schedule);
        setUploading(isBeforeVoting(s.schedule, s.stats.votes));
        setSelfRecLimit(s.selfRecLimit);
        setPerTrack(s.votesPerTrack);
        setReviewOpen(s.reviewOpen !== false);
      })
      .catch(() => {
        setUploading(false);
        setReviewOpen(true);
      });
  }, []);

  async function submit(e: Event) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await rpc<LoginResult>("vote_login", { name, password });
      onLogin(r.token);
    } catch (err) {
      if (err instanceof ApiError && err.code === "bad_password") {
        setPassword("");
        setLoginError({ joke: nextErrorJoke(), field: "password" });
      } else if (err instanceof ApiError && err.code === "not_in_roster") {
        setPassword("");
        setLoginError({ joke: nextErrorJoke(), field: "name" });
      } else {
        setError(
          err instanceof ApiError ? err.message : "登入失敗，請再試一次",
        );
      }
      setBusy(false);
    }
  }
  function closeLoginError() {
    const field = loginError?.field ?? "password";
    setLoginError(null);
    const el = document.getElementById(field) as HTMLInputElement | null;
    el?.focus();
    if (field === "name") el?.select();
  }

  return (
    <div class="login-page">
      {loginError && (
        <ErrorDialog joke={loginError.joke} onClose={closeLoginError} />
      )}
      <div
        class={`login-inner${stage === "choose" ? " login-inner-wide" : ""}`}
      >
        <header class="login-head">
          <div class="login-badge">
            <span class="login-badge-small">{COURSE}</span>
            <span class="login-badge-big">MVP 初選</span>
          </div>
          <p class="eyebrow">
            <span class="eyebrow-rule" aria-hidden="true" />
            上傳 · 投票 · 即時開票
          </p>
          <h1 class="login-title">
            <span class="display">MVP Primary</span>
            {/* 讀到時間表之前先佔位（不顯示），避免字先出現再換掉 */}
            <span
              class="login-title-zh"
              style={uploading === null ? { visibility: "hidden" } : undefined}
            >
              {uploading ? "初選上傳" : "初選開票"}
              <Cursor />
            </span>
          </h1>
          <p class="login-lead">交出你的 MVP，每條賽道投出你的 {perTrack} 票</p>
        </header>

        {stage === "choose" ? (
          <nav class="choices" aria-label="選擇入口">
            {reviewOpen === false ? (
              // 管理員關掉了：入口留著，但顯示已關閉、不能點
              <div class="card choice choice-closed" aria-disabled="true">
                <WinBar title="SELF PICK" tone="yellow" />
                <span class="choice-who">老師・12/21 課堂</span>
                <span class="choice-title">自薦點評</span>
                <span class="choice-desc">12/21 的自薦點評已經結束。</span>
                <span class="btn btn-block choice-go choice-go-closed">
                  已關閉
                </span>
              </div>
            ) : (
              <a class="card choice" href={REVIEW_HREF}>
                <WinBar title="SELF PICK" tone="yellow" />
                <span class="choice-who">老師・12/21 課堂</span>
                <span class="choice-title">自薦點評</span>
                <span class="choice-desc">
                  投影自薦的 MVP，一位一位點評。需要自薦點評密碼。
                </span>
                <span class="btn btn-block choice-go">
                  進入自薦點評 <span aria-hidden="true">▸</span>
                </span>
              </a>
            )}
            <a class="card choice" href="#vote">
              <WinBar title="PRIMARY" />
              <span class="choice-who">同學・老師</span>
              <span class="choice-title">初選上傳・投票</span>
              <span class="choice-desc">
                同學用姓名＋手機後四碼登入，上傳
                MVP、選賽道；老師與同學每條賽道各投 {perTrack} 票、看即時開票。
              </span>
              <span class="btn btn-solid btn-block choice-go">
                進入初選 <span aria-hidden="true">▸</span>
              </span>
            </a>
          </nav>
        ) : (
          <>
            <a class="back-link" href="#">
              <span aria-hidden="true">◂</span> 回首頁
            </a>
            <form class="card login-card" onSubmit={submit}>
              <WinBar title="LOGIN" />
              <label for="name" class="field-label">
                你的姓名
              </label>
              <input
                id="name"
                class="text-input"
                value={name}
                onInput={(e) => setName((e.target as HTMLInputElement).value)}
                placeholder="王小明"
                autocomplete="name"
                maxLength={40}
              />
              <label for="password" class="field-label">
                密碼
              </label>
              <StarInput
                id="password"
                value={password}
                onValue={setPassword}
                placeholder="手機號碼後四碼"
              />
              <p class="login-hint">
                同學的密碼是手機號碼後四碼（0912-345-678 → 5678）；老師用管理員密碼
              </p>
              {error && (
                <p class="form-error" role="alert">
                  {error}
                </p>
              )}
              <button
                class="btn btn-solid btn-block btn-lg"
                type="submit"
                disabled={busy || !name.trim() || !password.trim()}
              >
                {busy ? "登入中…" : "進入"}
              </button>
            </form>

            <ol class="rules">
              {[
                sched
                  ? uploadRule(sched)
                  : "每人上傳一份 MVP 網址，截止前隨時可以修改",
                sched
                  ? `投票時間：${votingWindowText(sched)}`
                  : "投票時間由老師公布",
                `五條賽道各自比，每條賽道各 ${perTrack} 票，投給不同的 MVP，不能投自己`,
                `每條賽道前 ${FINALISTS_PER_TRACK} 名進決賽`,
                "票數即時開票，大家都看得到",
              ].map((r, i) => (
                <li key={r}>
                  <span class="rule-num">{pad2(i + 1)}</span>
                  <span>{r}</span>
                </li>
              ))}
            </ol>
            <div class="self-rec-callout">
              <SelfRecTag />
              <p>
                上傳時可以勾選<strong>自薦</strong>：{SELF_REC_NOTE}
                {selfRecLimit !== null && `，限 ${selfRecLimit} 位，先勾先得`}
                。自薦和投票分開，只有老師看得到。
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** 登入頁的規則第一條：上傳時間（依時間表才寫時間） */
function uploadRule(sc: Schedule): string {
  if (sc.uploadMode === "auto" && sc.uploadFrom && sc.uploadUntil)
    return `上傳時間：${fmtWhen(sc.uploadFrom)}～${fmtWhen(sc.uploadUntil)}，每人一份 MVP 網址，截止前隨時可以修改`;
  if (sc.uploadMode === "auto" && sc.uploadFrom)
    return `${fmtWhen(sc.uploadFrom)} 起，每人上傳一份 MVP 網址，隨時可以修改`;
  return "每人上傳一份 MVP 網址，截止前隨時可以修改";
}

// ---------------------------------------------------------------------------
// 登入後

function Booth({
  token,
  onLogout,
}: {
  token: string;
  onLogout: (msg?: string) => void;
}) {
  const live = useLive({ token, intervalMs: 2000 });
  const { pub, me } = live;
  const toast = useToast();
  const [pending, setPending] = useState<number | null>(null);
  const [listTab, setListTab] = useState<ListTab | null>(null);
  // 打開過哪些 MVP（存在這台裝置）：打開過才能投
  const [opened, markOpened] = useOpened(live.me?.id ?? null);

  useEffect(() => {
    if (live.meError) onLogout(live.meError.message);
  }, [live.meError]);

  if (!pub || !me) {
    return (
      <div class="student">
        <div class="loading">連線中…</div>
      </div>
    );
  }

  const teacher = me.role === "teacher";
  const perTrack = pub.votesPerTrack;
  // 每條賽道各自算票
  const trackOf = new Map(pub.entries.map((e) => [e.id, e.track]));
  const usedIn = (t: string) =>
    me.votes.filter((id) => trackOf.get(id) === t).length;
  const leftFor = (t: string) => Math.max(0, perTrack - usedIn(t));
  const tracksWithEntries = TRACKS.filter((t) =>
    pub.entries.some((e) => e.track === t.id),
  );
  const tab: ListTab =
    listTab === "mine" || tracksWithEntries.some((t) => t.id === listTab)
      ? (listTab as ListTab)
      : (tracksWithEntries[0]?.id ?? "mine");
  const shownTrack = tab === "mine" ? null : tab;
  const shownCount =
    shownTrack === null
      ? me.votes.length
      : pub.entries.filter((e) => e.track === shownTrack).length;
  // 上傳階段（投票開始前）：不顯示所有 MVP
  const uploadStage = isBeforeVoting(pub.schedule, pub.stats.votes);

  async function cast(target: number, add: boolean) {
    if (pending !== null) return;
    setPending(target);
    try {
      const next = await rpc<MeState>("vote_cast", { token, target, add });
      live.setMe(next);
      live.refresh();
      const t = trackOf.get(target) ?? "";
      const leftNow = Math.max(
        0,
        perTrack - next.votes.filter((id) => trackOf.get(id) === t).length,
      );
      if (add)
        toast.show(
          leftNow === 0
            ? `「${trackName(t)}」的票投完了，截止前還能收回改投`
            : `已投出，「${trackName(t)}」還有 ${leftNow} 票`,
        );
      else toast.show("已收回這一票");
    } catch (err) {
      if (err instanceof ApiError && err.code === "bad_session")
        onLogout(err.message);
      else toast.show(err instanceof Error ? err.message : "投票失敗", "error");
      live.refresh();
    } finally {
      setPending(null);
    }
  }

  return (
    <div class={`student${uploadStage ? " student-upload" : ""}`}>
      <header class="topbar">
        <div class="topbar-row">
          <div>
            <div class="topbar-title">MVP Primary</div>
            <div class="topbar-sub">{COURSE} · 初選</div>
          </div>
          <PhaseBadge pub={pub} />
        </div>
      </header>

      <div class="identity">
        <span>
          <span class="identity-label">登入身分</span> {me.name}
          {teacher && <span class="teacher-tag">老師</span>}
        </span>
        <span class="identity-right">
          <ConnectionDot connected={live.connected} />
          <button class="link-btn" onClick={() => onLogout()}>
            登出
          </button>
        </span>
      </div>

      <Countdown pub={pub} offset={live.offset} class="student-countdown" />

      {/* 手機一欄；平板兩欄；電腦三欄：左＝即時開票、中＝所有 MVP（投票）、右＝我的 MVP＋我的選票。
          上傳階段（投票開始前）不顯示所有 MVP，只剩兩欄：已上傳人數＋我的 MVP */}
      <main class={`student-main${uploadStage ? " student-main-upload" : ""}`}>
        <div class="col-me">
          {teacher ? (
            <TeacherCard pub={pub} me={me} />
          ) : (
            <MyMvp
              token={token}
              me={me}
              pub={pub}
              onSaved={(m) => {
                live.setMe(m);
                live.refresh();
                toast.show("已儲存你的 MVP");
              }}
              onSessionLost={onLogout}
            />
          )}
          <BallotCard pub={pub} me={me} usedIn={usedIn} />
        </div>

        <div class="col-live">
          <LiveCount pub={pub} me={me} />
        </div>

        {!uploadStage && (
          <section class="col-list section">
            <h2 class="sr-only">所有 MVP（依賽道分頁，順序隨機，不是名次）</h2>
            <div class="card list-win">
              <WinBar
                title="ALL MVP"
                help={
                  <>
                    依賽道分頁，每條賽道各 {perTrack} 票，前{" "}
                    {FINALISTS_PER_TRACK}{" "}
                    名進決賽。順序每個人看到的都不一樣（隨機），
                    <strong>不是名次</strong>。先按「打開
                    MVP」看過作品，才能投那一份；
                    不能投自己，截止前可以收回改投。
                  </>
                }
              />
              <Tabs<ListTab>
                label="所有 MVP"
                value={tab}
                onChange={setListTab}
                items={[
                  ...tracksWithEntries.map((t) => ({
                    id: t.id as ListTab,
                    label: (
                      <>
                        {t.name}
                        <span class="tab-votes">
                          {usedIn(t.id)}/{perTrack}
                        </span>
                      </>
                    ),
                  })),
                  { id: "mine", label: `我投的（${me.votes.length}）` },
                ]}
              />
              <div class="tab-panel" role="tabpanel">
                <EntryList
                  pub={pub}
                  me={me}
                  leftFor={leftFor}
                  pending={pending}
                  onCast={cast}
                  only={tab}
                  opened={opened}
                  onOpen={markOpened}
                />
              </div>
              <StatusBar
                fields={[
                  shownTrack === null
                    ? `我投了 ${me.votes.length} 份`
                    : `${trackName(shownTrack)} ${shownCount} 份・隨機排序`,
                  pub.votingOpen
                    ? shownTrack === null
                      ? `每條賽道各 ${perTrack} 票`
                      : leftFor(shownTrack) > 0
                        ? `這條賽道還有 ${leftFor(shownTrack)} 票`
                        : "這條賽道的票投完了"
                    : isBeforeVoting(pub.schedule, pub.stats.votes)
                      ? votingStartShort(pub.schedule)
                        ? `${votingStartShort(pub.schedule)} 開始投票`
                        : "還沒開始投票"
                      : "投票已截止",
                ]}
              />
            </div>
          </section>
        )}
      </main>
      <Helper
        key={uploadStage ? "upload" : "vote"}
        tips={studentTips(pub, uploadStage, teacher)}
      />
      {toast.node}
    </div>
  );
}

/** 小幫手在學生頁說的話：上傳階段教上傳、投票階段教投票 */
function studentTips(pub: PublicState, uploadStage: boolean, teacher = false) {
  const sc = pub.schedule;
  if (teacher)
    return [
      <>老師好！老師帳號不用上傳 MVP，只要投票。</>,
      <>
        每條賽道各 <strong>{pub.votesPerTrack} 票</strong>
        ，要先按「<strong>打開 MVP</strong>」看過作品才能投。
        {uploadStage && votingStartText(sc)
          ? `${votingStartText(sc)} 開始投票。`
          : ""}
      </>,
    ];
  if (uploadStage)
    return [
      <>
        嗨，我是小幫手！上傳 MVP 只要四步：貼上<strong>完整網址</strong>
        （https://…）、選<strong>賽道</strong>、寫一段 {SUMMARY_MAX} 字內的
        <strong>簡述</strong>、按「上傳」。
      </>,
      <>
        五條賽道各自比，每條賽道前 {FINALISTS_PER_TRACK} 名進 1/4
        決賽。人數太少的賽道會併入相近的賽道。
      </>,
      <>
        想在 12/21 上課讓老師點評，就勾「<strong>我要自薦</strong>」。限{" "}
        {pub.selfRecLimit} 位、先勾先得，只有老師看得到。
      </>,
      <>
        {sc.uploadMode === "auto" && sc.uploadUntil
          ? `${fmtWhen(sc.uploadUntil)} 前`
          : "截止前"}
        都可以按「修改」換網址或簡述。
        {votingStartText(sc)
          ? `${votingStartText(sc)} 開始投票，到時候就能看到大家的作品。`
          : ""}
      </>,
    ];
  if (pub.votingOpen)
    return [
      <>
        每條賽道各 <strong>{pub.votesPerTrack} 票</strong>
        ，投給不同的人，不能投自己。每條賽道前 {FINALISTS_PER_TRACK} 名進決賽。
      </>,
      <>
        要先按「<strong>打開 MVP</strong>
        」看過作品，才能投那一份；截止前可以收回改投。
      </>,
    ];
  return [<>投票已經截止，看看左邊的開票結果吧！</>];
}

function PhaseBadge({ pub }: { pub: PublicState }) {
  const sc = pub.schedule;
  if (sc.votingPhase === "open") {
    return (
      <span class="phase phase-open">
        <span class="phase-dot" aria-hidden="true" />
        投票中
      </span>
    );
  }
  if (sc.votingPhase === "closed")
    return <span class="phase phase-closed">投票已截止</span>;
  if (sc.uploadPhase === "open")
    return (
      <span class="phase phase-open">
        <span class="phase-dot" aria-hidden="true" />
        上傳中
      </span>
    );
  if (sc.uploadPhase === "before" && sc.uploadFrom)
    return (
      <span class="phase phase-pending">{fmtWhen(sc.uploadFrom)} 開放上傳</span>
    );
  return <span class="phase phase-pending">尚未開始投票</span>;
}

// ---------------------------------------------------------------------------
// 我的 MVP

function MyMvp(p: {
  token: string;
  me: MeState;
  pub: PublicState;
  onSaved: (m: MeState) => void;
  onSessionLost: (msg: string) => void;
}) {
  const entry = p.me.entry;
  const [editing, setEditing] = useState(!entry);
  const [url, setUrl] = useState(entry?.url ?? "");
  const [title, setTitle] = useState(entry?.title ?? "");
  const [summary, setSummary] = useState(entry?.summary ?? "");
  const [track, setTrack] = useState<TrackValue>(entry?.track ?? "");
  const [selfRec, setSelfRec] = useState(entry?.selfRec ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const myVotes = p.pub.entries.find((e) => e.id === p.me.id)?.votes ?? 0;
  // 自薦名額：已經自薦的人保有名額；其他人名額滿了就不能勾
  const selfRecLimit = p.pub.selfRecLimit;
  const selfRecLeft = Math.max(0, selfRecLimit - p.pub.stats.selfRec);
  const hasSlot = entry?.selfRec ?? false;
  const selfRecFull = !hasSlot && selfRecLeft === 0;
  const cleaned = cleanUrl(url);
  const summaryClean = normalizeText(summary);
  const summaryLen = charCount(summaryClean);
  const closed = !p.pub.uploadOpen;
  const sc = p.pub.schedule;
  const closedText =
    sc.uploadPhase === "before" && sc.uploadFrom
      ? `${fmtWhen(sc.uploadFrom)} 開放上傳`
      : "上傳已關閉，不能再修改";

  function startEdit() {
    setUrl(entry?.url ?? "");
    setTitle(entry?.title ?? "");
    setSummary(entry?.summary ?? "");
    setTrack(entry?.track ?? "");
    setSelfRec(entry?.selfRec ?? false);
    setError(null);
    setEditing(true);
  }

  async function save(e: Event) {
    e.preventDefault();
    if (busy) return;
    if (!url.trim()) {
      setError("請貼上 MVP 的網址");
      return;
    }
    if (!cleaned) {
      setError("網址格式不對，請貼上完整網址（例如 https://…）");
      return;
    }
    if (!isTrack(track)) {
      setError("請選擇賽道");
      return;
    }
    if (!summaryClean) {
      setError("請簡述你的作品");
      return;
    }
    if (summaryLen > SUMMARY_MAX) {
      setError(`作品簡述最多 ${SUMMARY_MAX} 個字`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const m = await rpc<MeState>("vote_submit", {
        token: p.token,
        url,
        title,
        summary,
        track,
        self_rec: selfRec,
      });
      setEditing(false);
      p.onSaved(m);
    } catch (err) {
      if (err instanceof ApiError && err.code === "bad_session")
        p.onSessionLost(err.message);
      else
        setError(err instanceof Error ? err.message : "儲存失敗，請再試一次");
    } finally {
      setBusy(false);
    }
  }

  if (entry && (!editing || closed)) {
    return (
      <Card class="mvp-card">
        <WinBar
          title="MY MVP"
          tone="yellow"
          help={
            <>
              大家看到的是你的姓名、作品名稱、簡述和網址。
              {closed ? "" : "開放上傳期間隨時可以修改。"}
            </>
          }
        />
        <div class="mvp-head">
          <div>
            <div class="mvp-label">
              我的 MVP
              {isTrack(entry.track) && (
                <span class="track-tag">{trackName(entry.track)}</span>
              )}
            </div>
            <div class="mvp-title">{entry.title || "（沒有填作品名稱）"}</div>
          </div>
          {!isBeforeVoting(p.pub.schedule, p.pub.stats.votes) && (
            <div class="mvp-votes">
              <span class="mvp-votes-num">{myVotes}</span>
              <span class="mvp-votes-unit">票</span>
            </div>
          )}
        </div>
        {!isTrack(entry.track) &&
          (closed ? (
            <p class="banner banner-warn">還沒選賽道，請洽助教</p>
          ) : (
            <p class="banner banner-warn">還沒選賽道，按「修改」補上</p>
          ))}
        {entry.summary ? (
          <p class="mvp-summary">{entry.summary}</p>
        ) : (
          !closed && (
            <p class="banner banner-warn">還沒寫作品簡述，按「修改」補上</p>
          )
        )}
        <a
          class="mvp-url"
          href={entry.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {shortUrl(entry.url)} <span aria-hidden="true">↗</span>
        </a>
        <div class={`mvp-self${entry.selfRec ? " mvp-self-on" : ""}`}>
          {entry.selfRec ? (
            <>
              <SelfRecTag /> 已自薦：{SELF_REC_NOTE}
            </>
          ) : (
            "沒有自薦"
          )}
        </div>
        {closed ? (
          <p class="banner banner-info">{closedText}</p>
        ) : (
          <button class="btn btn-block" onClick={startEdit}>
            修改
          </button>
        )}
        <StatusBar
          fields={[
            `最後修改 ${fmtWhen(entry.updatedAt)}`,
            entry.selfRec ? "已自薦" : "沒有自薦",
          ]}
        />
      </Card>
    );
  }

  if (closed) {
    return (
      <Card class="mvp-card">
        <WinBar title="MY MVP" tone="yellow" />
        {sc.uploadPhase === "before" ? (
          <div class="upload-soon">
            <div class="upload-soon-when">
              {sc.uploadFrom ? fmtWhen(sc.uploadFrom) : "近期"}
            </div>
            <p>
              開放上傳 MVP
              {sc.uploadMode === "auto" && sc.uploadUntil
                ? `（到 ${fmtWhen(sc.uploadUntil)}）`
                : ""}
              ，截止前隨時可以修改。
            </p>
          </div>
        ) : (
          <p class="banner banner-info">上傳已關閉，你沒有上傳 MVP</p>
        )}
      </Card>
    );
  }

  return (
    <Card class="mvp-card">
      <WinBar
        title="UPLOAD"
        tone="yellow"
        help={
          <>
            貼上 MVP 的完整網址，選一條賽道，寫一段簡述（最多 {SUMMARY_MAX}{" "}
            字）讓同學知道它在做什麼。每條賽道前 {FINALISTS_PER_TRACK}{" "}
            名進決賽，人數太少的賽道會併入相近的賽道。勾選自薦：{SELF_REC_NOTE}
            ，限 {p.pub.selfRecLimit} 位、先勾先得，只有老師看得到。
          </>
        }
      />
      <form onSubmit={save}>
        <h2 class="card-title">{entry ? "修改我的 MVP" : "上傳我的 MVP"}</h2>
        <label for="mvp-url" class="field-label">
          MVP 網址
        </label>
        <input
          id="mvp-url"
          class="text-input"
          // 用 text 而不是 url：瀏覽器的 url 檢查會擋掉沒寫 https:// 的網址（還跳英文提示），
          // 這裡自己檢查、自動補 https://（inputMode 仍是 url，手機會跳網址鍵盤）
          type="text"
          inputMode="url"
          value={url}
          onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
          placeholder="https://"
          autocomplete="off"
          autocapitalize="off"
          spellcheck={false}
          maxLength={500}
        />
        {url.trim() && cleaned && cleaned !== url.trim() && (
          <p class="field-hint">會存成 {cleaned}</p>
        )}
        {url.trim() && !cleaned && (
          <p class="field-hint field-hint-bad">網址看起來不完整</p>
        )}
        <label for="mvp-title" class="field-label">
          作品名稱 <span class="optional">選填</span>
        </label>
        <input
          id="mvp-title"
          class="text-input"
          value={title}
          onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
          placeholder="例如：宿舍二手物交換"
          maxLength={40}
        />
        <fieldset class="track-pick">
          <legend class="field-label">
            賽道 <span class="required">必填</span>
          </legend>
          {TRACKS.map((t) => (
            <label
              key={t.id}
              class={`track-opt${track === t.id ? " track-opt-on" : ""}`}
            >
              <input
                type="radio"
                name="mvp-track"
                value={t.id}
                checked={track === t.id}
                onChange={() => setTrack(t.id)}
              />
              <span class="track-opt-name">{t.name}</span>
              <span class="track-opt-hint">{t.hint}</span>
            </label>
          ))}
        </fieldset>
        <label for="mvp-summary" class="field-label field-label-row">
          <span>
            作品簡述 <span class="required">必填</span>
          </span>
          <span
            class={`char-count${summaryLen > SUMMARY_MAX ? " char-count-over" : ""}`}
          >
            {summaryLen} / {SUMMARY_MAX}
          </span>
        </label>
        <textarea
          id="mvp-summary"
          class="text-input text-area"
          rows={3}
          value={summary}
          onInput={(e) => setSummary((e.target as HTMLTextAreaElement).value)}
          placeholder="它解決什麼問題？給誰用？同學會先看這段再決定要不要點開。"
        />
        <label
          class={`check-row${selfRec ? " check-on" : ""}${selfRecFull && !selfRec ? " check-disabled" : ""}`}
        >
          <input
            type="checkbox"
            checked={selfRec}
            disabled={selfRecFull && !selfRec}
            onChange={(e) => setSelfRec((e.target as HTMLInputElement).checked)}
          />
          <span class="check-box" aria-hidden="true">
            {selfRec && <Stamp size={22} />}
          </span>
          <span class="check-text">
            <strong>我要自薦</strong>
            <span>{SELF_REC_NOTE}。只有老師看得到，不會顯示在投票頁。</span>
            <span class="self-quota">
              {hasSlot
                ? `你已經有自薦名額（共 ${selfRecLimit} 位）；取消勾選就會讓出名額`
                : selfRecLimit === 0
                  ? "這次不開放自薦"
                  : selfRecFull
                    ? `自薦名額已滿（${selfRecLimit} 位）`
                    : `自薦名額剩 ${selfRecLeft} 位（共 ${selfRecLimit} 位，先勾先得）`}
            </span>
          </span>
        </label>
        {error && (
          <p class="form-error" role="alert">
            {error}
          </p>
        )}
        <div class="form-actions">
          {entry && (
            <button type="button" class="btn" onClick={() => setEditing(false)}>
              取消
            </button>
          )}
          <button class="btn btn-solid btn-grow" type="submit" disabled={busy}>
            {busy ? "儲存中…" : entry ? "儲存修改" : "上傳"}
          </button>
        </div>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 我的選票

function BallotCard({
  pub,
  me,
  usedIn,
}: {
  pub: PublicState;
  me: MeState;
  usedIn: (track: string) => number;
}) {
  const byId = useMemo(
    () => new Map(pub.entries.map((e) => [e.id, e])),
    [pub.entries],
  );
  const per = pub.votesPerTrack;
  // 投票開始後只列有作品的賽道（沒作品的賽道投不了）
  const before = pub.schedule.votingPhase === "before";
  const tracks = TRACKS.filter(
    (t) => before || pub.entries.some((e) => e.track === t.id),
  );
  const total = per * tracks.length;
  const sc = pub.schedule;
  let status: string;
  if (pub.votingOpen) {
    status =
      me.votes.length >= total
        ? "票都投完了，截止前可以收回改投"
        : `已投 ${me.votes.length} / ${total} 票`;
  } else if (sc.votingPhase === "before")
    status = `${votingWindowText(sc)} 投票`;
  else status = "投票已截止";
  return (
    <Card class="ballot-card">
      <WinBar
        title="BALLOT"
        help={
          <>
            每條賽道各 {per} 票，投給不同的人，不能投自己。在「所有
            MVP」選賽道分頁，先按「打開
            MVP」看過作品，再按「投一票」；截止前可以收回改投。
          </>
        }
      />
      <div class="ballot-head">
        <h2 class="card-title">我的選票</h2>
        <span class="ballot-status">{status}</span>
      </div>
      <ul class="ballot-tracks">
        {tracks.map((t) => {
          const mine = me.votes.filter((id) => byId.get(id)?.track === t.id);
          const slots = Array.from({ length: per }, (_, i) => mine[i] ?? null);
          return (
            <li key={t.id} class="ballot-track">
              <span class="ballot-track-name">
                {t.name}
                <span class="ballot-track-n">
                  {usedIn(t.id)}/{per}
                </span>
              </span>
              <ol class="slots">
                {slots.map((id, i) => {
                  const e = id !== null ? byId.get(id) : undefined;
                  return (
                    <li key={i} class={`slot${id !== null ? " slot-on" : ""}`}>
                      {id !== null ? (
                        <>
                          <Stamp size={18} class="slot-stamp" />
                          <span class="slot-name">
                            {e?.name ?? "（已刪除）"}
                          </span>
                        </>
                      ) : (
                        <span class="slot-empty">第 {i + 1} 票</span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** 老師帳號：不用上傳 MVP，只投票 */
function TeacherCard({ pub, me }: { pub: PublicState; me: MeState }) {
  const sc = pub.schedule;
  return (
    <Card class="mvp-card teacher-card">
      <WinBar
        title="TEACHER"
        tone="yellow"
        help={
          <>
            老師帳號不用上傳
            MVP。老師的票會算進總分，但開票畫面不會標出哪幾票是老師投的。
          </>
        }
      />
      <div class="mvp-label">老師帳號</div>
      <div class="mvp-title">{me.name}</div>
      <p class="mvp-summary">
        不用上傳 MVP，只要投票：每條賽道各 {pub.votesPerTrack} 票，每條賽道前{" "}
        {FINALISTS_PER_TRACK} 名進決賽。
        {sc.votingPhase === "before" && votingStartText(sc)
          ? `${votingStartText(sc)} 開始投票。`
          : ""}
      </p>
      <p class="teacher-weight">
        老師一票算 <strong>{me.weight}</strong>{" "}
        票（只有你看得到，開票時不會標出來）
      </p>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 即時開票（手機前 5 名、電腦全部）

function LiveCount({ pub, me }: { pub: PublicState; me: MeState }) {
  if (isBeforeVoting(pub.schedule, pub.stats.votes))
    return <PreVoteCount pub={pub} />;
  // 手機、平板只顯示前 5 名（CSS 隱藏其餘）；電腦的左欄顯示全部、可以捲動
  return (
    <Card class="count-card">
      <WinBar
        title="LIVE COUNT"
        tone="purple"
        right={<span class="live-tag">● LIVE</span>}
        help={
          <>
            依賽道分組開票，每條賽道前 {FINALISTS_PER_TRACK}{" "}
            名進決賽。台灣開票的正字記票：一筆代表一票，五票一個「正」。票數相同時名次相同。
          </>
        }
      />
      {/* 黑色的開票看板，嵌在視窗裡 */}
      <div class="led">
        <h2 class="count-title">即時開票</h2>
        <dl class="count-stats">
          <div>
            <dt>已開出</dt>
            <dd>
              <strong>{pub.stats.votes}</strong> 票
            </dd>
          </div>
          <div>
            <dt>已投票</dt>
            <dd>
              <strong>{pub.stats.voters}</strong> / {pub.stats.roster} 人
            </dd>
          </div>
        </dl>
        {pub.entries.length === 0 ? (
          <p class="muted">還沒有人上傳 MVP</p>
        ) : (
          <>
            <div class="count-head" aria-hidden="true">
              <span>名次</span>
              <span>姓名・正字</span>
              <span>票數</span>
            </div>
            <div class="count-groups">
              {groupByTrack(pub.entries).map((g) => (
                <section key={g.id} class="count-group">
                  <h3 class="count-track">
                    {g.name}
                    <span>{g.items.length} 份</span>
                  </h3>
                  <ol class="count-list">
                    {g.items.map((e) => (
                      <CountRow key={e.id} e={e} me={me} pub={pub} />
                    ))}
                  </ol>
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

function CountRow({ e, me, pub }: { e: Entry; me: MeState; pub: PublicState }) {
  const final = isFinalist(e);
  const done = pub.schedule.votingPhase === "closed";
  return (
    <li
      class={`${e.id === me.id ? "count-me" : ""}${final ? " count-final" : ""}`}
    >
      <span class="count-rank">{pad2(e.rank)}</span>
      <span class="count-name">
        <span class="count-name-text">{e.name}</span>
        {final && <span class="final-tag">{done ? "進決賽" : "暫列決賽"}</span>}
      </span>
      <span class="count-num">{e.votes}</span>
      <Tally count={e.votes} class="count-tally" label={false} />
    </li>
  );
}

/** 投票開始前的開票看板：只顯示已上傳幾人（點陣大數字） */
function PreVoteCount({ pub }: { pub: PublicState }) {
  const { submitted } = pub.stats;
  const start = votingStartText(pub.schedule);
  return (
    <Card class="count-card">
      <WinBar
        title="LIVE COUNT"
        tone="purple"
        right={<span class="live-tag">● LIVE</span>}
        help={
          <>
            投票開始前，這裡顯示已經上傳 MVP 的人數。{start ?? "老師開放投票"}
            後開始開票，這裡會換成正字記票的即時排行。
          </>
        }
      />
      <div class="led prevote">
        <h2 class="count-title">開票前</h2>
        <div class="prevote-label">已上傳 MVP</div>
        <div class="prevote-num">
          <strong>{submitted}</strong>
          <span>人</span>
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 所有 MVP（投票）

/** 依賽道分頁，或「我投的」 */
type ListTab = (typeof TRACKS)[number]["id"] | "mine";

/** 這台裝置上打開過哪些 MVP（依登入的人分開記；重新整理也還在） */
function useOpened(meId: number | null): [Set<number>, (id: number) => void] {
  const key = meId === null ? null : `mvp-primary-opened-${meId}`;
  const [set, setSet] = useState<Set<number>>(() => new Set());
  useEffect(() => {
    if (!key) return;
    try {
      const raw = JSON.parse(storageGet(key) ?? "[]");
      setSet(
        new Set(
          Array.isArray(raw) ? raw.filter((x) => typeof x === "number") : [],
        ),
      );
    } catch {
      setSet(new Set());
    }
  }, [key]);
  const mark = (id: number) =>
    setSet((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev).add(id);
      if (key) storageSet(key, JSON.stringify([...next]));
      return next;
    });
  return [set, mark];
}

function EntryList({
  only,
  ...p
}: {
  pub: PublicState;
  me: MeState;
  leftFor: (track: string) => number;
  pending: number | null;
  onCast: (target: number, add: boolean) => void;
  only: ListTab;
  opened: Set<number>;
  onOpen: (id: number) => void;
}) {
  const list = useMemo(
    () => shuffledBy(p.pub.entries, p.me.id),
    [p.pub.entries, p.me.id],
  );
  if (p.pub.entries.length === 0)
    return <p class="empty">還沒有人上傳 MVP，你可以當第一個！</p>;
  const shown =
    only === "mine"
      ? list.filter((e) => p.me.votes.includes(e.id))
      : list.filter((e) => e.track === only);
  if (shown.length === 0)
    return (
      <p class="empty">
        還沒有投票。到各賽道的分頁看看大家的作品，打開 MVP 看完再投。
      </p>
    );
  return (
    <ul class="entries">
      {shown.map((e) => (
        <EntryRow key={e.id} e={e} showTrack={only === "mine"} {...p} />
      ))}
    </ul>
  );
}

function EntryRow({
  e,
  pub,
  me,
  leftFor,
  pending,
  onCast,
  opened,
  onOpen,
  showTrack,
}: {
  e: Entry;
  pub: PublicState;
  me: MeState;
  leftFor: (track: string) => number;
  showTrack: boolean;
  pending: number | null;
  onCast: (target: number, add: boolean) => void;
  opened: Set<number>;
  onOpen: (id: number) => void;
}) {
  const mine = e.id === me.id;
  const voted = me.votes.includes(e.id);
  const left = leftFor(e.track);
  // 要先打開這份 MVP 才能投（投過的就不用）
  const seen = !e.url || opened.has(e.id) || voted;
  // 投票還沒開始：不顯示票數，投票鈕的位置放「12/21 開放投票」
  const before = isBeforeVoting(pub.schedule, pub.stats.votes);
  const start = votingStartShort(pub.schedule);
  let action;
  if (mine) action = <span class="own-tag">自己的</span>;
  else if (before)
    action = (
      <span class="soon-tag">
        {start ? `${start} 開放投票` : "尚未開放投票"}
      </span>
    );
  else if (!pub.votingOpen)
    action = voted ? <span class="voted-tag">已投</span> : null;
  else if (voted)
    action = (
      <button
        class="vote-btn vote-btn-on"
        disabled={pending !== null}
        onClick={() => onCast(e.id, false)}
        aria-label={`收回投給${e.name}的票`}
      >
        <Stamp size={20} /> 已投 · 收回
      </button>
    );
  else if (!seen)
    action = (
      <button
        class="vote-btn vote-btn-locked"
        disabled
        title="先按「打開 MVP」看過作品，才能投這一份"
        aria-label={`先打開 ${e.name} 的 MVP 才能投票`}
      >
        先打開 MVP
      </button>
    );
  else
    action = (
      <button
        class="vote-btn"
        disabled={pending !== null || left === 0}
        onClick={() => onCast(e.id, true)}
        aria-label={`投給${e.name}`}
      >
        {pending === e.id
          ? "投票中…"
          : left === 0
            ? "這條賽道票用完了"
            : "投一票"}
      </button>
    );
  return (
    <li
      class={`entry${mine ? " entry-mine" : ""}${voted ? " entry-voted" : ""}`}
    >
      <div class="entry-top">
        <div class="entry-who">
          <div class="entry-name">
            {e.name}
            {showTrack && <span class="track-tag">{trackName(e.track)}</span>}
          </div>
          {e.title && <div class="entry-title">{e.title}</div>}
        </div>
        {!before && (
          <div class="entry-count" aria-label={`${e.votes} 票`}>
            <span key={e.votes} class="entry-num bump">
              {e.votes}
            </span>
            <span class="entry-unit">票</span>
          </div>
        )}
      </div>
      {e.summary && <p class="entry-summary">{e.summary}</p>}
      <div class={`entry-bottom${before && !mine ? " entry-bottom-soon" : ""}`}>
        {e.url ? (
          <a
            class="btn entry-open"
            href={e.url}
            target="_blank"
            rel="noopener noreferrer"
            title={e.url}
            aria-label={`打開 ${e.name} 的 MVP（新分頁）`}
            onClick={() => onOpen(e.id)}
            onAuxClick={() => onOpen(e.id)}
          >
            打開 MVP <span aria-hidden="true">↗</span>
          </a>
        ) : (
          <span />
        )}
        {action}
      </div>
    </li>
  );
}
