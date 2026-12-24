/**
 * 「探测 / 调试残留」**不许进仓** —— 静态断言（issue #531）。
 * （不装任何东西、不联网、不需要浏览器、不改任何文件。）
 *
 * ## 为什么要有它（★ 团队级纪律，不是个人偏好）
 *
 * 「worker 调试时随手造一个探测文件，收尾忘了删 ⇒ 混进 PR」这件事
 * **已经被实证过两次**，而且**不是同一个人的疏忽**：
 *
 * | # | 事实 | 后果 |
 * | - | ---- | ---- |
 * | ① | `frontend/probe-gan.cjs` 进了主干（`a65fa0e` 引入）⇒ 一次性调试脚本（起 chromium · 打 `D:/tmp/gantt-now.png` · 点「新增」看弹窗） | 主干里留着一个只对作者本人有意义的一次性脚本 |
 * | ② | issue #516 的工作区里出现过 `frontend/src/components/pm/project/__screenshots__/__tmp_probe516.test.tsx`（**已被代删 · 未进 PR**） | **差一步**就把一个截图 + 临时用例合进主干 |
 *
 * ⇒ ⇒ **根因不是「谁忘了删」，是「没有机制拦」**：
 * 多 worker 并行的环境里（每人一个工作区 · 反复造探测文件调试）
 * ⇒ **人工检查一定会漏**（收尾时谁记得别人的工作区？）
 * ⇒ ⇒ 但 **CI 不会漏** ⇒ ⇒ 所以把它钉成一条断言。
 *
 * ⇒ **一条守卫比「每次记得清」可靠**。
 *
 * ## 它拦什么（★ 只看**文件名 / 路径**，不看内容）
 *
 * | # | 模式 | 例子 |
 * | - | ---- | ---- |
 * | ① | 路径里**任一段**以 `__debug` / `__tmp` / `_shot` **开头** | `frontend/src/__debug_probe.test.tsx` · `frontend/src/__tmp/x.ts` · `frontend/e2e/_shot/` |
 * | ② | 路径里**任一段等于** `__screenshots__` | `frontend/src/.../__screenshots__/shot.png` |
 * | ③ | **文件名**含 `probe`（**且**扩展名 ∈ `.js` / `.cjs` / `.mjs` / `.ts` / `.tsx`） | `frontend/probe-gan.cjs` · `src/probe-x.tsx` |
 *
 * ⛔ **③ 为什么要限扩展名**：`probe` 是个普通英文词 ⇒ 不限扩展名的话
 * `docs/probe-notes.md` 这种**正经文档**会被误伤 ⇒ ⇒ 守卫被误伤一次
 * 就等于「守卫没用」⇒ ⇒ 只盯**可执行代码**的扩展名。
 *
 * ⛔ **为什么只看文件名、不看内容**：内容扫描（找敏感词 / 找 `console.log`）
 * ⇒ 误报率极高 ⇒ ⇒ 守卫一旦常红就等于没有守卫
 * ⇒ ⇒ **只管「这个文件该不该存在」**（⇒ 存在即错）⇒ ⇒ 判定**零歧义**。
 *
 * ## 怎么排除生成物（⇒ 不许误伤本地与 CI）
 *
 * 生成物目录（`node_modules` / `dist` / `.umi` / `build` / `coverage` / …）
 * **整段跳过** ⇒ 它们不入库 ⇒ 本地也不会让守卫变红。
 *
 * ⚠️ 注意：**CI 的 checkout 里没有 `node_modules` / `dist` / `.umi`**
 * ⇒ 若按「必须存在」判定就会每次 CI 都红 ⇒ ⇒ 那就是误报 ⇒ ⇒ 守卫会被关掉。
 * ⇒ 所以这里是「**扫不到就当没有**」这条路（不是「必须存在」）。
 *
 * ## 它不管什么（边界）
 *
 * - ⛔ 不删任何**有正经用途**的文件（本脚本只**断言**，不删东西）；
 * - ⛔ 不扫**文件内容**；
 * - ⛔ 不改前端业务代码。
 *
 * ## ⭐ **零豁免**（守卫自己也不例外）
 *
 * 本脚本的**文件名刻意不含 `probe`**（叫 `no-debug-residue.static.cjs`）⇒
 * ⇒ 它**不会把自己抓出来** ⇒ ⇒ **不需要任何豁免名单**
 * ⇒ ⇒ 「守卫自己也能被自己抓出来」这条性质**成立**
 * （⇒ 哪天有人把它改名成 `probe-xxx.static.cjs` ⇒ 它立刻会把自己点出来 ⇒ 提醒改名）。
 *
 * ⚠️ 这也是**为什么它不叫 `no-probe-files.static.cjs`**：
 * 那样叫的话 ⇒ 它自己会被自己的规则 ③ 命中 ⇒ ⇒ 要么永远红、要么加豁免
 * ⇒ ⇒ 而 issue #531 的验收标准是 **`git ls-files | grep -i probe` 为空**
 * ⇒ ⇒ 守卫与 note 的文件名都**不含 `probe`** ⇒ ⇒ 那条验收标准才成立。
 *
 * 用法：
 *   node scripts/e2e/no-debug-residue.static.cjs
 *
 * ⚠️ 纯文件系统扫描 ⇒ CI 的 `agent-scripts` job（**不装依赖**）也能跑。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/**
 * **整段跳过**的目录名（生成物 · 不入库）。
 *
 * ⚠️ 为什么必须跳：这些目录里可能有海量的第三方文件
 * （`node_modules` 里带 `probe` 的包名一搜一大把）⇒ 不跳就是误报满屏。
 */
const SKIP_DIRS = new Set([
  '.git',
  '.scratch',
  '.umi',
  '.umi-production',
  '.umi-test',
  '.umi-test-production',
  '.umi-undefined',
  'build',
  'coverage',
  'dist',
  'dist-dev',
  'e2e-out',
  'node_modules',
  'out',
]);

/** 规则 ③ 盯的**可执行代码**扩展名（⇒ `.md` 之类不触发）。 */
const CODE_EXTENSIONS = new Set(['.js', '.cjs', '.mjs', '.ts', '.tsx']);

/** 规则 ①：路径段以这些前缀开头（⇒ 调试 / 临时 / 截图目录）。 */
const DEBUG_SEGMENT_PREFIXES = ['__debug', '__tmp', '_shot'];

/** 规则 ②：路径段**恰好等于**它。 */
const SCREENSHOT_SEGMENT = '__screenshots__';

/** 规则 ③：文件名含它（不区分大小写）。 */
const PROBE_NAME = 'probe';

/**
 * 判定一个（相对仓根 · 正斜杠）路径**该不该存在**。
 *
 * @param {string} relPath 相对仓根的路径（正斜杠分隔）。
 * @returns {{ ok: boolean, reasons: string[] }} `ok=false` ⇒ 这是探测残留。
 */
function classify(relPath) {
  const segments = relPath.split('/');
  const reasons = [];

  // 规则 ① / ②：路径里任一段
  for (const seg of segments) {
    for (const prefix of DEBUG_SEGMENT_PREFIXES) {
      if (seg.startsWith(prefix)) {
        reasons.push(`路径段 \`${seg}\` 以 \`${prefix}\` 开头`);
      }
    }
    if (seg === SCREENSHOT_SEGMENT) {
      reasons.push(`路径段 \`${seg}\` 是截图目录`);
    }
  }

  // 规则 ③：文件名含 `probe`（**且**是代码扩展名）
  const base = segments[segments.length - 1];
  const ext = path.extname(base).toLowerCase();
  if (CODE_EXTENSIONS.has(ext) && base.toLowerCase().includes(PROBE_NAME)) {
    reasons.push(`文件名 \`${base}\` 含 \`${PROBE_NAME}\``);
  }

  return { ok: reasons.length === 0, reasons };
}

/**
 * 扫出仓里所有**探测残留**（⇒ 已排除生成物目录）。
 *
 * @returns {{ rel: string, reasons: string[] }[]} 命中的文件（已排序）。
 */
function scan() {
  /** @type {{ rel: string, reasons: string[] }[]} */
  const hits = [];

  /** 递归扫一个目录。 */
  function walk(dir) {
    /** @type {fs.Dirent[]} */
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return; // 读不到（权限 / 竞态）⇒ 跳过，不制造误报
    }

    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue; // 符号链接 ⇒ 不跟（避免绕圈与外部目录）
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;

      const rel = path.relative(ROOT, full).split(path.sep).join('/');
      const verdict = classify(rel);
      if (!verdict.ok) hits.push({ rel, reasons: verdict.reasons });
    }
  }

  walk(ROOT);
  return hits.sort((a, b) => a.rel.localeCompare(b.rel));
}

const failures = [];
let passed = 0;

/** 断言：条件为真。 */
function check(label, ok, detail) {
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${label}`);
    return;
  }
  failures.push(detail ? `${label} —— ${detail}` : label);
  console.log(`  ✗ ${label}${detail ? ` —— ${detail}` : ''}`);
}

// ───────────────────────────── ① 判定逻辑自检（守卫生牙的前提） ─────────────────────────────
console.log('① 判定逻辑自检（模式该中的一定中 · 不该中的一定不中）');
{
  /** @type {{ path: string, want: boolean }[]} */
  const cases = [
    { path: 'frontend/src/__debug_probe.test.tsx', want: true },
    { path: 'frontend/src/__tmp/x.ts', want: true },
    { path: 'frontend/e2e/_shot/shot.png', want: true },
    { path: 'frontend/src/components/pm/project/__screenshots__/shot.png', want: true },
    { path: 'frontend/probe-gan.cjs', want: true },
    { path: 'frontend/src/probe-x.tsx', want: true },
    { path: 'frontend/src/ProbeThing.mjs', want: true },
    // ⛔ 不该中
    { path: 'docs/probe-notes.md', want: false }, // 扩展名不是代码
    { path: 'docs/notes/INDEX.md', want: false },
    { path: 'frontend/src/components/__tests__/a.test.tsx', want: false }, // `__tests__` 不是 `__tmp`
    { path: 'frontend/src/services/probe/index.ts', want: false }, // 规则 ③ 只看**文件名**（目录名不算）
    { path: 'frontend/src/App.tsx', want: false },
  ];

  for (const c of cases) {
    const verdict = classify(c.path);
    check(
      `\`${c.path}\` ⇒ ${c.want ? '拦' : '放行'}`,
      verdict.ok !== c.want,
      `期望 ${c.want ? '拦下' : '放行'}，实际 ${verdict.ok ? '放行' : `拦下（${verdict.reasons.join(' / ')}）`}`,
    );
  }
}

// ───────────────────────────── ② 全仓扫描 ─────────────────────────────
console.log('② 全仓扫描（已排除生成物目录）');
{
  const hits = scan();
  if (hits.length === 0) {
    passed += 1;
    console.log('  ✓ 仓里没有探测残留（零命中是**常态**）');
  } else {
    for (const hit of hits) {
      failures.push(`探测残留：\`${hit.rel}\` —— ${hit.reasons.join(' / ')}`);
      console.log(`  ✗ 探测残留：\`${hit.rel}\` —— ${hit.reasons.join(' / ')}`);
    }
  }
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(`❌ 「探测残留不许进仓」验收断言失败：${failures.length} 项（通过 ${passed} 项）`);
  for (const f of failures) console.error(`   - ${f}`);
  console.error('');
  console.error('   ⇒ 处置：删掉这些文件（或移到仓外，例如 `D:/tmp/`）⇒ 探测文件不许进主干。');
  process.exit(1);
}
console.log(`✅ 「探测残留不许进仓」验收断言全部通过（${passed} 项）`);
