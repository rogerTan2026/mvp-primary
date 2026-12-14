import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * 進網頁前的「網頁下載中……」畫面：寫死在每一頁的 HTML 最前面（不等 JS 下載），
 * 一個 Windows 2000 小視窗，中間是放大的 loading.gif（保持像素清楚），下面一條分段進度條。
 * 顯示 5 秒（進度條剛好跑滿），網頁還沒載入完就等到載入完；點一下或按任意鍵可以跳過；最多 10 秒。
 */
function bootSplash(): Plugin {
  const gif = resolve(__dirname, 'src/ui/loading.gif');
  const css = `
#boot{position:fixed;inset:0;z-index:9998;display:grid;place-items:center;padding:16px;background:#6b2bff;transition:opacity .25s ease;cursor:progress}
#boot.boot-out{opacity:0;pointer-events:none}
.boot-win{width:min(100%,492px);padding:3px;background:#d4d0c8;color:#111;font:13px/1.4 Tahoma,Verdana,'Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif;box-shadow:inset -1px -1px 0 #404040,inset 1px 1px 0 #d4d0c8,inset -2px -2px 0 #808080,inset 2px 2px 0 #fff}
.boot-bar{display:flex;align-items:center;justify-content:space-between;min-height:26px;padding:3px 3px 3px 9px;background:linear-gradient(90deg,#22078a 0%,#5a1ff0 42%,#b8a2ff 100%);color:#fff;font-weight:700;font-size:14px;letter-spacing:.03em}
.boot-btns{display:inline-flex;gap:2px}
.boot-btns i{position:relative;display:inline-grid;place-items:center;width:22px;height:20px;background:#d4d0c8;color:#808080;text-shadow:1px 1px 0 #fff;font:700 14px/1 Tahoma,Verdana,sans-serif;font-style:normal;box-shadow:inset -1px -1px 0 #404040,inset 1px 1px 0 #fff,inset -2px -2px 0 #808080,inset 2px 2px 0 #d4d0c8}
.boot-btns .boot-x::before,.boot-btns .boot-x::after{content:'';position:absolute;left:50%;top:50%;width:11px;height:2px;margin:-2px 0 0 -6px;background:#808080;box-shadow:1px 1px 0 #fff;transform:rotate(45deg)}
.boot-btns .boot-x::after{transform:rotate(-45deg)}
.boot-body{padding:18px 16px 14px;text-align:center}
.boot-gif{display:block;width:300px;max-width:100%;height:auto;margin:0 auto;image-rendering:pixelated;image-rendering:crisp-edges}
@media (min-width:600px){.boot-gif{width:450px}}
.boot-progress{height:22px;margin:16px 0 8px;padding:3px;background:#fff;box-shadow:inset 1px 1px 0 #808080,inset -1px -1px 0 #fff,inset 2px 2px 0 #404040,inset -2px -2px 0 #d4d0c8}
.boot-progress i{display:block;height:100%;width:0;background:repeating-linear-gradient(90deg,#5a1ff0 0 9px,transparent 9px 11px);animation:boot-fill 5s steps(40,end) forwards}
@keyframes boot-fill{to{width:100%}}
.boot-note{display:flex;justify-content:space-between;gap:8px;color:#404040;font-size:12px}
@media (prefers-reduced-motion:reduce){.boot-progress i{animation:none;width:100%}#boot{transition:none}}`;
  // 結束後不刪掉，只是藏起來；window.__bootReplay() 可以重播（示範版的「重看 loading」用）
  const js = `(function(){var el=document.getElementById('boot');if(!el)return;var t0=0,timer=0,cap=0,armed=false;
function done(){if(!armed)return;armed=false;clearTimeout(timer);clearTimeout(cap);el.className='boot-out';setTimeout(function(){if(!armed)el.style.display='none'},300)}
function start(){t0=Date.now();armed=true;el.style.display='';el.className='';
var bar=el.querySelector('.boot-progress i');if(bar){bar.parentNode.replaceChild(bar.cloneNode(),bar)}
var g=el.querySelector('.boot-gif');if(g){var s=g.src;g.src='';g.src=s}cap=setTimeout(done,10000)}
function ready(){clearTimeout(timer);timer=setTimeout(done,Math.max(0,5000-(Date.now()-t0)))}
start();if(document.readyState==='complete')ready();else window.addEventListener('load',ready);
el.addEventListener('click',done);window.addEventListener('keydown',done);
window.__bootReplay=function(){start();ready()}})();`;
  return {
    name: 'boot-splash',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        let src = relative(dirname(ctx.filename), gif).split('\\').join('/');
        if (!src.startsWith('.')) src = `./${src}`;
        const markup =
          `<div id="boot" role="status" aria-label="網頁下載中">` +
          `<div class="boot-win" aria-hidden="true">` +
          `<div class="boot-bar"><span>MVP PRIMARY</span><span class="boot-btns"><i>?</i><i class="boot-x"></i></span></div>` +
          `<div class="boot-body"><img class="boot-gif" src="${src}" width="150" height="50" alt="" />` +
          `<div class="boot-progress"><i></i></div>` +
          `<div class="boot-note"><span>數位創意創業思維・初選</span><span>點一下略過</span></div></div>` +
          `</div></div>`;
        return html
          .replace('</head>', `<style>${css}</style>\n  </head>`)
          .replace(/<body([^>]*)>/, `<body$1>\n    ${markup}\n    <script>${js}</script>`);
      },
    },
  };
}

// 正式版（npm run build）：連 deploy.config.json 裡的 Supabase，放到 GitHub Pages（任何子路徑都可以）。
// 本機版（npm run build:local，mode = standalone）：連同一台主機的 server/main.ts（開發、測試、現場備援）。
// 環境變數 VITE_SUPABASE_URL／VITE_SUPABASE_ANON_KEY 可以覆蓋 deploy.config.json。
export default defineConfig(({ mode, command }) => {
  const local = mode === 'standalone' || mode === 'development';
  // 示範版（npm run build:demo）：不連資料庫，假資料在瀏覽器裡；只有一頁 demo.html，可以切換三個畫面
  const demo = mode === 'demo';
  const deploy = JSON.parse(readFileSync(resolve(__dirname, 'deploy.config.json'), 'utf8')) as {
    supabaseUrl: string;
    supabaseAnonKey: string;
  };
  const url = local ? '' : (process.env.VITE_SUPABASE_URL ?? deploy.supabaseUrl);
  const key = local ? '' : (process.env.VITE_SUPABASE_ANON_KEY ?? deploy.supabaseAnonKey);
  if (command === 'build' && mode === 'production' && (!url || !key)) {
    throw new Error('deploy.config.json 還沒填 Supabase 的 Project URL 與 publishable key（見 README「上線步驟」）');
  }
  return {
    base: './',
    plugins: [bootSplash()],
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(key),
      'import.meta.env.VITE_DEMO': JSON.stringify(demo ? '1' : ''),
    },
    build: {
      outDir: demo ? 'dist-demo' : 'dist',
      // 舊一點的手機也能跑：iOS Safari 14、Android Chrome 87（含 LINE 等 App 內建瀏覽器）
      target: ['es2020', 'safari14', 'chrome87', 'firefox78', 'edge88'],
      sourcemap: false,
      rollupOptions: {
        input: demo
          ? ({ demo: resolve(__dirname, 'demo.html') } as Record<string, string>)
          : {
              student: resolve(__dirname, 'index.html'),
              screen: resolve(__dirname, 'screen/index.html'),
              admin: resolve(__dirname, 'admin/index.html'),
              review: resolve(__dirname, 'review/index.html'),
            },
      },
    },
    server: {
      host: true,
      proxy: {
        '/rest': { target: 'http://localhost:8788' },
      },
    },
    test: {
      include: ['tests/**/*.test.ts'],
      environment: 'node',
      testTimeout: 20_000,
      hookTimeout: 30_000,
    },
  };
});
