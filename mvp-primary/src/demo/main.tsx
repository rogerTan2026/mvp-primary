// 示範版入口：同一頁切換「學生手機／開票大螢幕／管理員」（自薦點評從首頁的入口進去），共用瀏覽器裡的假資料，
// 並模擬其他同學陸續投票。正式版不會打包這個檔案。
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Admin } from '../pages/Admin.tsx';
import { Review } from '../pages/Review.tsx';
import { Screen } from '../pages/Screen.tsx';
import { Student } from '../pages/Student.tsx';
import '../styles.css';
import './demo.css';
import { DEMO_ADMIN_PASSWORD, DEMO_PASSWORD, DEMO_REVIEW_PASSWORD, DEMO_TEACHER, type DemoPhase, demoPhase, setDemoPhase, simulateVote } from './mock.ts';

type View = 'student' | 'screen' | 'admin' | 'review';
const VIEWS: { id: View; label: string }[] = [
  { id: 'student', label: '首頁' },
  { id: 'screen', label: '開票大螢幕' },
  { id: 'admin', label: '管理員' },
];
const HINT: Record<View, string> = {
  student: `試用：王小明（已上傳）或 鄭詠晴（還沒上傳），密碼 ${DEMO_PASSWORD}；老師帳號 ${DEMO_TEACHER}，密碼同管理員 ${DEMO_ADMIN_PASSWORD}（一票算 3 票）。日期模擬成投票期間 12/23；要試上傳，階段切到「上傳中」（12/16）`,
  screen: '其他同學會陸續投票，看票數跳動與名次換位',
  admin: `管理員密碼：${DEMO_ADMIN_PASSWORD}。時間表和正式版一樣，日期模擬成 12/23（投票中）或 12/16（上傳中）；下載 CSV 在預覽裡不能用`,
  review: `老師 12/21 課堂用，自薦點評密碼：${DEMO_REVIEW_PASSWORD}（管理員密碼也能進）。回首頁按「首頁」`,
};

function readView(): View {
  const h = location.hash.replace('#', '');
  return h === 'screen' || h === 'admin' || h === 'review' ? h : 'student';
}

function Demo() {
  const [view, setView] = useState<View>(readView);
  const [sim, setSim] = useState(true);
  const [phase, setPhase] = useState<DemoPhase>(demoPhase);
  // 小幫手站在 DEMO 面板上面（面板打開、收起高度不同）
  const barRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = barRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() =>
      document.documentElement.style.setProperty('--helper-bottom', `${el.offsetHeight + 18}px`),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // 手機等窄螢幕先收起來，不擋住畫面
  const [open, setOpen] = useState(() => window.innerWidth >= 700);

  useEffect(() => {
    const on = () => setView(readView());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  useEffect(() => {
    if (!sim) return;
    // 投票沒開放或大家都投完時，這一輪什麼都不做
    const id = setInterval(() => void simulateVote(null), 2600);
    return () => clearInterval(id);
  }, [sim]);

  function go(v: View) {
    setView(v);
    try {
      history.replaceState(null, '', v === 'student' ? location.pathname : `#${v}`);
    } catch {
      location.hash = v;
    }
  }

  return (
    <>
      <div key={`${view}-${phase}`}>{view === 'screen' ? <Screen /> : view === 'admin' ? <Admin /> : view === 'review' ? <Review /> : <Student />}</div>
      <aside ref={barRef} class={`demo-bar${open ? '' : ' demo-bar-min'}`} aria-label="示範版切換">
        <button class="demo-tag" onClick={() => setOpen(!open)} aria-expanded={open}>
          DEMO {open ? '▾' : '▸'}
        </button>
        {open && (
          <>
            <div class="demo-views" role="group" aria-label="切換頁面">
              {VIEWS.map((v) => (
                <button key={v.id} class={view === v.id ? 'on' : ''} aria-pressed={view === v.id} onClick={() => go(v.id)}>
                  {v.label}
                </button>
              ))}
            </div>
            <div class="demo-phase" role="group" aria-label="模擬階段">
              <span>階段</span>
              {(
                [
                  ['upload', '上傳中 12/16'],
                  ['voting', '投票中 12/23'],
                ] as [DemoPhase, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  class={phase === id ? 'on' : ''}
                  aria-pressed={phase === id}
                  onClick={() => {
                    setDemoPhase(id);
                    setPhase(id);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <p class="demo-hint">{HINT[view]}</p>
            <div class="demo-row">
              <label class="demo-sim">
                <input type="checkbox" checked={sim} onChange={(e) => setSim((e.target as HTMLInputElement).checked)} />
                模擬同學投票
              </label>
              <button class="demo-replay" onClick={() => (window as { __bootReplay?: () => void }).__bootReplay?.()}>
                重看 loading
              </button>
            </div>
          </>
        )}
      </aside>
    </>
  );
}

render(<Demo />, document.getElementById('app')!);
