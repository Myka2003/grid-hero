// Builds docs/scene-lab.html: a single-file bench that renders several scenes
// side by side using the repository's real renderer.
//
// The renderer, schema and mount code are read from src/ at build time rather
// than pasted by hand, so the bench cannot drift behind the project again.
// Run `node scripts/build-scene-lab.mjs` after changing anything in src/.
import {readFile, writeFile} from 'node:fs/promises';
import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const root = fileURLToPath(new URL('..', import.meta.url));
const src = name => readFile(join(root, 'src', name), 'utf8');

// Strip module syntax: the bench runs everything as one classic script inside
// a srcdoc iframe, where import maps and bare module resolution are avoidable
// complexity for no gain.
function flatten(code) {
  const exports = new Set();
  let out = code
    .replace(/^import\s+\{[^}]*\}\s+from\s+'[^']*';?$/gm, '')
    .replace(/^export\s+default\s+/gm, '')
    .replace(/^export\s+\{([^}]*)\};?$/gm, (_, names) => {
      for (const n of names.split(',')) exports.add(n.trim().split(/\s+as\s+/).pop());
      return '';
    })
    .replace(/^export\s+(?=(?:async\s+)?function|const|let|var|class)/gm, (m, offset, whole) => {
      const rest = whole.slice(offset + m.length);
      const name = rest.match(/^(?:async\s+)?(?:function\s+)?([A-Za-z_$][\w$]*)/);
      if (name) exports.add(name[1]);
      return '';
    });
  return {code: out, exports};
}

const [renderer, config] = await Promise.all([src('renderer.mjs'), src('config.mjs')]);
const hero = await src('hero.mjs');

// hero.mjs owns the browser plumbing. Keep only loadImage + mount, and drop the
// auto-start tail that reads scene.json from the network.
const heroBody = hero
  .replace(/^import[^;]*;\s*$/gm, '')
  // mount() closes over canvas, button and preference; srcdoc has the same
  // element ids, so all three declarations must survive the flattening.
  .replace(/^\/\/ \?preset[\s\S]*$/m, '')
  .replace(/^try \{[\s\S]*?\n\}\s*$/m, '')
  // The bench runs as a classic script inside srcdoc, where import.meta is a
  // syntax error that kills the whole file. Images are never available there.
  .replace(/^async function loadImage[\s\S]*?\n\}\n/m, '')
  .replace(/\bimport\.meta\.url\b/g, 'location.href');

const flatRenderer = flatten(renderer);
const flatConfig = flatten(config);

// The bench page itself must validate pasted JSON before handing it to a
// frame, so the renderer and schema also run in this document. Only the pure
// functions do; mount() needs the hero DOM and stays inside the frames.
const runtime = [
  flatRenderer.code,
  flatConfig.code,
  heroBody,
].join('\n');

const validator = [flatRenderer.code, flatConfig.code].join('\n');

// Presets are inlined so the bench works from file:// with no server.
const presetDir = join(root, 'presets');
const index = JSON.parse(await readFile(join(presetDir, 'index.json'), 'utf8'));
const presets = await Promise.all(index.map(async meta => ({
  slug: meta.slug,
  title: meta.title,
  name: meta.name,
  size: meta.size,
  scene: JSON.parse(await readFile(join(presetDir, `${meta.slug}.json`), 'utf8')),
})));
const defaultScene = JSON.parse(await readFile(join(root, 'scene.json'), 'utf8'));
const css = await src('hero.css');
const markup = await readFile(join(root, 'index.html'), 'utf8');
const heroMarkup = markup.slice(markup.indexOf('<main'), markup.indexOf('</main>') + 7);

const payload = JSON.stringify({presets, defaultScene, runtime, validator, css, heroMarkup})
  .replace(/</g, '\\u003c')
  .replace(/\u2028/g, '\\u2028')
  .replace(/\u2029/g, '\\u2029');

// Inline the pure functions so the page can validate JSON itself; the closing
// tag inside the source would otherwise end this script element early.
const validatorSource = validator.replace(/<\/script/gi, '<\\/script');

// Fingerprint of everything the bench is built from. tests/grid-lab.test.mjs
// recomputes it, so editing src/ without rebuilding fails instead of leaving
// the bench rendering stale code.
const fingerprint = createHash('sha256')
  .update(renderer).update(config).update(hero).update(css).update(markup)
  .update(JSON.stringify(presets)).update(JSON.stringify(defaultScene))
  .digest('hex').slice(0, 16);

const html = `<!doctype html>
<!-- grid-hero-lab:${fingerprint} -->
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<title>日相 · Grid Hero 试片台</title>
<style>
:root{color-scheme:dark;--paper:#171b17;--pane:#20251e;--line:#454d3f;--ink:#edebdb;--quiet:#bcbfab;--accent:#dce3a6;--warn:#e0a95f;--bad:#e07a6a}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(ellipse at 65% 0%,#282f23,transparent 57%),var(--paper);color:var(--ink);font:14px/1.6 'PingFang SC','Microsoft YaHei',system-ui,sans-serif}
main{width:min(1560px,100%);margin:auto;padding:clamp(16px,3.4vw,44px) clamp(16px,3.4vw,44px) 80px}
h1,p,h2{margin:0}
header{padding:0 0 20px;border-bottom:1px solid var(--line)}
h1{font:400 clamp(30px,5vw,50px)/1.25 Georgia,'Songti SC',serif;letter-spacing:.07em}
header p{color:var(--quiet)}
.index,summary,.caption,.meta{font:12px/1.5 Menlo,monospace;letter-spacing:.09em}
.index{color:var(--accent)}
.bar,.actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.bar{justify-content:space-between;margin:18px 0 12px}
.caption{min-width:0;overflow-wrap:anywhere;color:var(--quiet)}
label{color:var(--quiet);font-size:13px}
select,button,input[type=number]{font:inherit;color:var(--ink);background:var(--pane);border:1px solid var(--line);border-radius:4px;padding:5px 9px}
button{cursor:pointer}
button:hover:not(:disabled){border-color:var(--accent);color:var(--accent)}
button:disabled{opacity:.4;cursor:default}
button.primary{background:var(--accent);color:#20251e;border-color:var(--accent);font-weight:600}
button.primary:hover{background:#eaf0bb;color:#20251e}

/* ---- the bench itself ---- */
.grid{display:grid;gap:16px;margin:0 0 26px}
.cell{border:1px solid var(--line);background:var(--pane);border-radius:6px;overflow:hidden;display:flex;flex-direction:column;min-width:0}
.cell.ok{border-color:var(--line)}
.cell.err{border-color:var(--bad)}
.cell-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:8px 11px;border-bottom:1px solid var(--line)}
.cell-head b{font-weight:600;font-size:13px}
.cell-head .meta{color:var(--quiet);font-size:11px;white-space:nowrap}
.frame{position:relative;background:#10130f;overflow:hidden;flex:1}
.frame iframe{display:block;width:100%;border:0;aspect-ratio:var(--ratio,10/3)}
.cell.native .frame iframe{aspect-ratio:var(--native-ratio,4/3);max-width:100%}
.cell-foot{display:flex;align-items:center;gap:8px;padding:7px 11px;border-top:1px solid var(--line);font-size:12px;color:var(--quiet);min-height:34px}
.cell.err .cell-foot{color:var(--bad);word-break:break-word}
.cell-foot .spacer{flex:1}
.mini{font-size:11px;padding:3px 8px}

/* ---- editor ---- */
section+section{margin-top:26px}
.editor-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 10px}
h2{font-size:15px;font-weight:600;letter-spacing:.02em}
textarea{width:100%;min-height:230px;resize:vertical;background:#12160f;color:#e8e6d8;border:1px solid var(--line);border-radius:6px;padding:13px 15px;font:12.5px/1.65 Menlo,Consolas,monospace;tab-size:2}
textarea:focus{outline:1px solid var(--accent);outline-offset:-1px}
#status{margin:8px 0 0;font-size:13px;min-height:1.5em}
#status[data-kind=ok]{color:var(--accent)}
#status[data-kind=warn]{color:var(--warn)}
#status[data-kind=bad]{color:var(--bad)}
.hint{color:var(--quiet);font-size:12.5px}
.chips{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.chip{border:1px solid var(--line);background:transparent;color:var(--quiet);border-radius:999px;padding:4px 11px;font-size:12px}
.chip[aria-pressed=true]{border-color:var(--accent);color:var(--accent)}
@media(max-width:640px){.cell-head{flex-direction:column;align-items:flex-start;gap:2px}}
</style>
</head>
<body>
<main>
<header>
  <div class="index">GRID HERO / SCENE LAB</div>
  <h1>日相试片台</h1>
  <p>用仓库真实渲染器把多份场景并排挂起来。不联网、不调用模型、不改原文件。</p>
</header>

<section aria-label="并排对比">
  <div class="bar">
    <span id="caption" class="caption"></span>
    <div class="actions">
      <label for="layout">画幅</label>
      <select id="layout">
        <option value="hero">横幅 10:3（Glance 实际显示）</option>
        <option value="native">按场景原比例</option>
      </select>
      <label for="cols">每行</label>
      <select id="cols">
        <option value="1">1 个</option>
        <option value="2" selected>2 个</option>
        <option value="3">3 个</option>
        <option value="4">4 个</option>
      </select>
      <button id="add" type="button">+ 加一格</button>
      <button id="fillAll" type="button">填满全部预设</button>
      <button id="clearAll" type="button" class="mini">清空</button>
    </div>
  </div>
  <div id="grid" class="grid"></div>
  <div class="chips" id="chips"></div>
</section>

<section aria-label="JSON 编辑器">
  <div class="editor-head">
    <h2><label for="input">粘贴 JSON 并发送到选中格</label></h2>
    <div class="actions">
      <button id="apply" class="primary" type="button">校验并预览</button>
      <button id="format" type="button">格式化</button>
      <button id="save" type="button" disabled>下载当前场景</button>
    </div>
  </div>
  <textarea id="input" spellcheck="false" autocomplete="off" placeholder="粘贴 LLM 输出的 scene.json（接受 JSON 代码围栏）"></textarea>
  <p id="status" role="status" aria-live="polite"></p>
  <p class="hint">点某一格的“编辑”把它载入编辑区，改完按 <kbd>Ctrl / ⌘ + Enter</kbd> 只刷新那一格，其余保持不动——这样能一次对比多个版本。预设下拉会把预设载入编辑区而不会顶掉你现有的对比。</p>
</section>
</main>

<script>${validatorSource}</script>
<script>
// Wrapped so the bench own names cannot collide with the renderer functions
// that are inlined above (both would otherwise sit in the global scope).
(() => {
const DATA = ${payload};
const by = id => document.getElementById(id);
const editor = by('input'), status = by('status'), gridEl = by('grid');

let cells = [];        // {id, scene, source, label, el, frameEl, footEl, error}
let activeId = null;   // 编辑区当前针对的格
let nextId = 1;

function message(kind, text) {
  status.dataset.kind = kind;
  status.textContent = text;
}
function saveJSON(v) { return JSON.stringify(v, null, 2); }

function parseEditor() {
  const text = editor.value.trim();
  if (!text) throw new Error('编辑区是空的。');
  const fence = text.match(/^\`\`\`(?:json)?\\s*\\n([\\s\\S]*?)\\n?\`\`\`$/i);
  const body = fence ? fence[1] : text;
  try { return JSON.parse(body); }
  catch (e) { throw new Error('JSON 解析失败：' + e.message); }
}

// Serialize into a srcdoc document that runs the real renderer once.
function documentFor(scene) {
  const serialized = JSON.stringify(scene).replace(/</g, '\\\\u003c');
  return '<!doctype html><meta charset="utf-8"><style>' + DATA.css + '</style>' +
    DATA.heroMarkup +
    '<script>' + DATA.runtime + '\\nmount(normalizeScene(' + serialized + '));<\\/script>';
}

function setLayout(cell) {
  const mode = by('layout').value;
  cell.el.classList.toggle('native', mode === 'native');
  if (cell.scene) {
    const {width, height} = cell.scene.canvas;
    cell.el.style.setProperty('--ratio', (width / height).toFixed(4));
    cell.el.style.setProperty('--native-ratio', (width / height).toFixed(4));
  }
  const src = cell.frameEl.querySelector('iframe');
  if (src) src.style.aspectRatio = mode === 'native' ? (cell.scene ? cell.scene.canvas.width + '/' + cell.scene.canvas.height : '4/3') : '';
}

function renderCell(cell) {
  cell.frameEl.replaceChildren();
  cell.el.className = 'cell' + (cell.scene ? (cell.el.classList.contains('native') ? ' native' : '') : '');
  if (!cell.scene) {
    cell.footEl.textContent = '空。用“填满全部预设”或从编辑区发一份进来。';
    return;
  }
  const iframe = document.createElement('iframe');
  iframe.setAttribute('title', cell.label);
  iframe.setAttribute('loading', 'lazy');
  iframe.srcdoc = documentFor(cell.scene);
  iframe.addEventListener('error', () => {
    cell.el.classList.add('err');
    cell.footEl.textContent = '渲染失败。';
  });
  cell.frameEl.append(iframe);
  setLayout(cell);
  const layers = cell.scene.layers ? cell.scene.layers.length : 0;
  const moving = (cell.scene.layers || []).filter(l => l.speed && l.speed !== 0).length;
  cell.footEl.textContent = cell.label + ' · ' + layers + ' 层 · ' + moving + ' 层动';
}

function buildCell(initial) {
  const cell = {id: nextId++, scene: null, source: null, label: '新格', error: null, el: document.createElement('div'), frameEl: document.createElement('div'), footEl: document.createElement('div')};
  cell.el.className = 'cell';
  cell.el.innerHTML = '<div class="cell-head"><b></b><span class="meta"></span></div><div class="frame"></div><div class="cell-foot"><span class="msg"></span><span class="spacer"></span><button class="mini edit" type="button">编辑</button><button class="mini dup" type="button">复制</button><button class="mini del" type="button">删除</button></div>';
  cell.frameEl = cell.el.querySelector('.frame');
  cell.footEl = cell.el.querySelector('.cell-foot .msg');
  cell.nameEl = cell.el.querySelector('.cell-head b');
  cell.metaEl = cell.el.querySelector('.cell-head .meta');
  cell.el.querySelector('.edit').onclick = () => loadIntoEditor(cell);
  cell.el.querySelector('.dup').onclick = () => {
    const copy = buildCell();
    copy.scene = cell.scene; copy.source = cell.source; copy.label = cell.label + ' 副本';
    copy.nameEl.textContent = copy.label;
    copy.metaEl.textContent = cell.metaEl.textContent;
    gridEl.insertBefore(copy.el, cell.el.nextSibling);
    cells.splice(cells.indexOf(cell) + 1, 0, copy);
    renderCell(copy);
    syncChrome();
  };
  cell.el.querySelector('.del').onclick = () => {
    const i = cells.indexOf(cell);
    if (i >= 0) cells.splice(i, 1);
    cell.el.remove();
    if (activeId === cell.id) { activeId = cells[0] ? cells[0].id : null; syncChrome(); }
    syncChrome();
  };
  gridEl.append(cell.el);
  cells.push(cell);
  if (initial) {
    cell.scene = initial.scene; cell.source = initial.scene; cell.label = initial.label;
    cell.nameEl.textContent = initial.label;
    cell.metaEl.textContent = initial.meta || '';
    renderCell(cell);
  } else { renderCell(cell); }
  return cell;
}

function syncChrome() {
  const cols = by('cols').value;
  gridEl.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
  document.querySelectorAll('.chip').forEach(c => {
    c.setAttribute('aria-pressed', String(Number(c.dataset.id) === activeId));
  });
  const cell = cells.find(c => c.id === activeId);
  by('caption').textContent = cell && cell.scene
    ? '编辑目标：' + cell.label + ' · ' + cell.scene.canvas.width + '×' + cell.scene.canvas.height
    : '没有选中任何格。';
  for (const c of cells) c.el.style.outline = c.id === activeId ? '1px solid var(--accent)' : '';
}

function loadIntoEditor(cell) {
  activeId = cell.id;
  if (cell.scene) {
    editor.value = saveJSON(cell.scene);
    message('', '已载入「' + cell.label + '」，改完按 Ctrl / ⌘ + Enter 只刷新这一格。');
  } else {
    editor.value = saveJSON(DATA.defaultScene);
    message('', '空格已装入仓库默认场景。');
  }
  syncChrome();
}

function applyToActive() {
  const cell = cells.find(c => c.id === activeId) || cells[0];
  if (!cell) { message('bad', '先加一格。'); return; }
  let payload;
  try { payload = parseEditor(); }
  catch (e) { message('bad', e.message); return; }
  try {
    const scene = normalizeScene(payload);
    const hasImage = scene.layers.some(l => l.visible && l.mode === 'image');
    cell.scene = scene;
    cell.source = payload;
    cell.label = scene.label.title || '未命名';
    cell.nameEl.textContent = cell.label;
    cell.metaEl.textContent = scene.canvas.width + '×' + scene.canvas.height;
    cell.el.classList.remove('err');
    renderCell(cell);
    by('save').disabled = false;
    message(hasImage ? 'warn' : 'ok', hasImage
      ? '已刷新这一格。注意：含 image 模式的层在试片台里取不到本地图片，会画成空白。'
      : '已刷新这一格，其余保持不动。');
    syncChrome();
  } catch (e) {
    message('bad', '校验未通过：' + e.message);
  }
}

by('layout').onchange = () => cells.forEach(setLayout);
by('cols').onchange = syncChrome;
by('add').onclick = () => { buildCell(); syncChrome(); };
by('clearAll').onclick = () => {
  cells = []; gridEl.replaceChildren(); activeId = null; syncChrome();
  message('', '已清空。');
};
by('fillAll').onclick = () => {
  cells = []; gridEl.replaceChildren();
  for (const p of DATA.presets) {
    buildCell({scene: p.scene, label: p.title + ' · ' + p.name, meta: p.size});
  }
  if (cells[0]) activeId = cells[0].id;
  syncChrome();
  message('ok', '已铺开 ' + DATA.presets.length + ' 个预设，' + by('cols').value + ' 个一行。');
};

by('apply').onclick = applyToActive;
by('format').onclick = () => {
  try { editor.value = saveJSON(parseEditor()); message('', '已格式化。'); }
  catch (e) { message('bad', e.message); }
};
by('save').onclick = () => {
  const cell = cells.find(c => c.id === activeId);
  if (!cell || !cell.source) return;
  const url = URL.createObjectURL(new Blob([saveJSON(cell.source) + '\\n'], {type: 'application/json'}));
  const a = document.createElement('a');
  a.href = url; a.download = 'scene.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
};
editor.addEventListener('input', () => { by('save').disabled = true; message('', '有未预览的改动。'); });
editor.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); applyToActive(); }
});

// Start with a small bench: the default scene plus three presets, so opening
// the file shows the comparison behaviour immediately.
by('cols').value = '2';
const start = [
  {scene: DATA.defaultScene, label: '默认 · Contour Field', meta: '1280×384'},
  ...DATA.presets.filter(p => ['riso-sun', 'truchet-maze', 'teletext'].includes(p.slug))
    .map(p => ({scene: p.scene, label: p.title + ' · ' + p.name, meta: p.size})),
];
for (const s of start) buildCell(s);
activeId = cells[0].id;
editor.value = saveJSON(DATA.defaultScene);
by('save').disabled = false;
syncChrome();
message('', '渲染器与 ' + DATA.presets.length + ' 个预设来自仓库当前版本。');
})();
</script>
</body>
</html>
`;

await writeFile(join(root, 'docs', 'scene-lab.html'), html);
console.log(`docs/scene-lab.html written (${(html.length / 1024).toFixed(0)} KB, ${presets.length} presets inlined, runtime ${(runtime.length / 1024).toFixed(1)} KB, fingerprint ${fingerprint})`);
