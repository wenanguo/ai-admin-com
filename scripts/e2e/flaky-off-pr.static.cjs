/**
 * 「前端抗 flaky（连跑）」**不许回到 PR 路径**（issue #266）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * issue #266 干的事很小：删掉 `.github/workflows/flaky-frontend.yml` 的
 * `pull_request:` + `paths: frontend/**` 触发块 ⇒ 每个动 `frontend/**` 的 PR
 * 少等 **4~7 分钟**（实测：连跑 10 轮 = 6 分 29 秒 / 4 分 49 秒 / 6 分 29 秒）。
 *
 * 但这种「删触发器」的改动有个典型毛病：**没有钉住** ⇒ 哪天有人觉得
 * 「连跑还是放 PR 上比较保险」⇒ 一行 `pull_request:` 加回来 ⇒
 * 每个 PR 又多等 4~7 分钟，而且**没人记得为什么删过**。
 *
 * ⇒ 所以把它钉成一条断言：**PR 路径上不许有连跑**，
 * 而且**覆盖必须还在**（main 兜底 / 手动 / schedule 三条路都还在）。
 *
 * ## 它钉住什么
 *
 * | # | 断言 |
 * | - | ---- |
 * | ① | `flaky-frontend.yml` 的 `on:` 段里**没有** `pull_request` ⇒ PR 不再触发连跑 |
 * | ② | `on:` 段里**还有** `schedule`（带 cron）与 `workflow_dispatch`（带 `rounds` 输入） |
 * | ③ | `ci.yml` 里**还有** `frontend-flaky-nightly` job（**main 兜底链路不许被删**） |
 * | ④ | 那个 job 的条件**仍然只认 push 到 main** ⇒ 它**不影响 PR** |
 * | ⑤ | 那个 job dispatch 的**正是** `flaky-frontend.yml`（兜底别指错文件） |
 * | ⑥ | `frontend/scripts/repeat-vitest.mjs` **还在**（连跑脚本不许被删） |
 * | ⑦ | 五个**必过检查**还在（`body-check` / `tsc` / `lint` / `e2e` / `build`）⇒ 本单不许动必过检查 |
 * | ⑧ | `flaky-frontend.yml` 的注释里**写清楚了**「为什么删 · 覆盖靠谁 · 代价」（钉住 issue #266 要的说明） |
 *
 * 用法：
 *   node scripts/e2e/flaky-off-pr.static.cjs
 *
 * ⚠️ 纯文本扫描 ⇒ CI 的 `agent-scripts` job（**不装依赖**）也能跑。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

const FILES = {
  flaky: '.github/workflows/flaky-frontend.yml',
  ci: '.github/workflows/ci.yml',
  bodyCheck: '.github/workflows/pr-body-check.yml',
  e2e: '.github/workflows/e2e.yml',
  repeat: 'frontend/scripts/repeat-vitest.mjs',
};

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

/** 读文件。 */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/**
 * 去掉注释 ⇒ 只留「代码」。
 *
 * ⚠️ 为什么必须去：issue #266 的说明**就写在注释里**
 * （`on:` 段下面那句「⚠️ **没有 `pull_request:`**」就是注释）
 * ⇒ 不去注释的话，断言会把**自己的说明**当成「触发器还在」⇒ 误报。
 *
 * 规则（够用即可）：整行注释（去掉行首空白后以 `#` 开头）+ 行尾 ` #...`。
 */
function stripComments(text) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('#')) return '';
      return line.replace(/\s+#.*$/, '');
    })
    .join('\n');
}

/**
 * 取某个**顶层键**下面那一段（到下一个顶层键为止）。
 *
 * @param {string} text  文件全文
 * @param {string} key   顶层键名（如 `on`）
 * @returns {string}     那一段的代码（已去注释）
 */
function topLevelBlock(text, key) {
  const lines = stripComments(text).split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^${key}\\s*:`).test(line));
  if (start === -1) return '';
  const body = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    // 下一个顶层键（0 空格缩进）⇒ 这一段结束。
    if (/^[A-Za-z0-9_-]+\s*:/.test(lines[i])) break;
    body.push(lines[i]);
  }
  return body.join('\n');
}

/**
 * 取某个 **job 段**（`jobs:` 下的 2 空格缩进键）到下一个同级 job 为止。
 *
 * @param {string} text  文件全文
 * @param {string} job   job 名
 * @returns {string}     那一段的代码（已去注释）
 */
function jobBlock(text, job) {
  const lines = stripComments(text).split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^ {2}${job}\\s*:`).test(line));
  if (start === -1) return '';
  const body = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^ {2}[A-Za-z0-9_-]+\s*:/.test(lines[i])) break;
    body.push(lines[i]);
  }
  return body.join('\n');
}

/** 取一段代码里的**键名**（2 空格缩进那一层的键）。 */
function keysOf(block) {
  return block
    .split(/\r?\n/)
    .map((line) => line.match(/^ {2}([A-Za-z0-9_-]+)\s*:/))
    .filter(Boolean)
    .map((m) => m[1]);
}

// ───────────────────────────── ① PR 路径不再触发 ─────────────────────────────
console.log('① flaky-frontend.yml：PR 路径不再触发连跑');
const flakyText = read(FILES.flaky);
const flakyOn = topLevelBlock(flakyText, 'on');
{
  const triggers = keysOf(flakyOn);
  check(
    '`on:` 段找得到',
    flakyOn.trim().length > 0,
    '没找到顶层 `on:` 段',
  );
  check(
    '`on:` 段里没有 `pull_request`',
    !triggers.includes('pull_request'),
    `触发器：${triggers.join(' / ')}`,
  );
}

// ───────────────────────────── ② schedule / 手动 保留 ─────────────────────────────
console.log('② flaky-frontend.yml：schedule 与 workflow_dispatch 保留');
{
  const triggers = keysOf(flakyOn);
  check('还有 `schedule`', triggers.includes('schedule'), `触发器：${triggers.join(' / ')}`);
  check(
    '`schedule` 里带 cron',
    /cron\s*:\s*["']\d+/.test(flakyOn),
    '`schedule` 段里没找到 cron',
  );
  check(
    '还有 `workflow_dispatch`',
    triggers.includes('workflow_dispatch'),
    `触发器：${triggers.join(' / ')}`,
  );
  check(
    '`workflow_dispatch` 里有 `rounds` 输入',
    /rounds\s*:/.test(flakyOn),
    '手动触发少了 `rounds` 输入',
  );
}

// ───────────────────────────── ③~⑤ main 兜底链路 ─────────────────────────────
console.log('③ ci.yml：main 兜底（frontend-flaky-nightly）还在');
const ciText = read(FILES.ci);
const nightly = jobBlock(ciText, 'frontend-flaky-nightly');
{
  check('`ci.yml` 里还有 `frontend-flaky-nightly` job', nightly.length > 0, '那个 job 不见了');
  check(
    '它的条件**只认 push 到 main**（⇒ 不影响 PR）',
    /event_name\s*==\s*'push'/.test(nightly) && /refs\/heads\/main/.test(nightly),
    `条件行没找到：\n${nightly.trim().split(/\r?\n/).slice(0, 3).join('\n')}`,
  );
  check(
    '它 dispatch 的正是 `flaky-frontend.yml`',
    /gh workflow run\s+flaky-frontend\.yml/.test(nightly),
    '没找到 `gh workflow run flaky-frontend.yml`',
  );
}

// ───────────────────────────── ⑥ 连跑脚本不许被删 ─────────────────────────────
console.log('⑥ 连跑脚本本身还在');
{
  check(
    '`frontend/scripts/repeat-vitest.mjs` 存在',
    fs.existsSync(path.join(ROOT, FILES.repeat)),
    '连跑脚本不见了（issue #266 明令不许删）',
  );
}

// ───────────────────────────── ⑦ 必过检查不许被动 ─────────────────────────────
console.log('⑦ 五个必过检查还在');
{
  const ciJobs = keysOf(topLevelBlock(ciText, 'jobs'));
  for (const job of ['tsc', 'lint', 'build']) {
    check(`ci.yml 里还有 \`${job}\` job`, ciJobs.includes(job), `ci.yml 的 job：${ciJobs.join(' / ')}`);
  }
  check(
    '`pr-body-check.yml` 里还有 `body-check` job',
    jobBlock(read(FILES.bodyCheck), 'body-check').length > 0,
    '`body-check` job 不见了',
  );
  check(
    '`e2e.yml` 里还有 `e2e` job',
    jobBlock(read(FILES.e2e), 'e2e').length > 0,
    '`e2e` job 不见了',
  );
}

// ───────────────────────────── ⑧ 注释写清楚了为什么 ─────────────────────────────
console.log('⑧ flaky-frontend.yml 的注释写清了「为什么删 · 覆盖靠谁 · 代价」');
{
  const header = flakyText.split(/^name\s*:/m)[0];
  check('注释里提到 `issue #266`', header.includes('issue #266'), '说明被删了');
  check(
    '注释里点名了兜底链路（`frontend-flaky-nightly`）',
    header.includes('frontend-flaky-nightly'),
    '没说清覆盖靠谁',
  );
  check(
    '注释里写清了代价（`不卡合并`）',
    header.includes('不卡合并'),
    '没写「红了也不卡合并」这个代价',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(`❌ 「连跑不许回 PR 路径」验收断言失败：${failures.length} 项（通过 ${passed} 项）`);
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 「连跑不许回 PR 路径」验收断言全部通过（${passed} 项）`);
