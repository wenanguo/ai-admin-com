/**
 * **e2e 这条必过检查必须「按前端改动决定跑不跑」，但 context 一个都不许少**
 * （issue #647）—— **静态断言**（不装任何东西、不联网、不需要浏览器）。
 *
 * ## 背景
 *
 * 实测：`e2e` job ≈ **6.1min**（`gh api` 查各 run 的 job 时间）⇒ 它是 PR 上
 * **最慢的一条** ⇒ 纯 `docs/` 的 PR（PM 回写、开单回写）白等 6 分钟。
 *
 * ⇒ 人 2026-12-28 拍板 **C 档**：「e2e 只在 `frontend/**` 变更时跑」。
 *
 * ## 为什么这个坑**特别危险**
 *
 * `e2e` 是**分支保护的必过检查**（required contexts =
 * `body-check` / `tsc` / `lint` / `e2e` / `build`）⇒
 * **GitHub 的 `paths:` 过滤是 workflow 级的** ⇒ 一旦给这个 workflow 加
 * `paths: [frontend/**]` ⇒ docs-only PR 上这个 context **永远不出现**
 * ⇒ PR **一直卡在「等待检查」直到过期**（而且没有任何报错提示它为什么不动）。
 *
 * ⇒ ⇒ **正确做法**：**job 名仍是 `e2e`**（context 不变）· **在 job 内部**判
 * 「本次改动有没有动前端」· 没有 ⇒ **快速判空后直接成功**（不装依赖、不装
 * Playwright、不跑用例）· 有 ⇒ 照常全跑。
 *
 * ## 它钉住什么
 *
 * | # | 断言 |
 * | - | ---- |
 * | ① | `.github/workflows/e2e.yml` **不许出现 `paths:` / `paths-ignore:` 过滤**（那会让必过 context 消失 ⇒ PR 卡住） |
 * | ② | `e2e` job **必须保留条件判定**（不许退化成「无条件全跑」）—— 判定步骤 + 四个重步骤都带 `if` |
 * | ③ | 判定所依赖的两件事不许丢：checkout 要 **`fetch-depth: 0`**（否则 base 不在本地 ⇒ 判不出来）· 判定要同时认 **`pull_request` 的 base.sha** 与 **`push` 的 event.before**（否则 main 上 docs-only 的 push 会跳过前端 e2e ⇒ 前端覆盖缺口） |
 * | ④ | **job 名 / 触发条件不许变**（`e2e` 这个 context 是分支保护靠的） |
 *
 * ## 与真实运行的分工
 *
 * 本脚本钉**结构**（不许退化成 paths 过滤 / 不许无条件全跑）；
 * 「有前端改动时照常全跑」与「docs-only 时秒绿」由**真实 PR 的 CI 日志**验证
 * （见 `docs/notes/v3/2026-12-28-ci-e2e-fast-path.md`）。
 *
 * 用法：
 *   node scripts/e2e/e2e-fast-path.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 *
 * ⚠️ 本脚本**不许删断言**（要改就改）。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 被守卫的那份 workflow。 */
const E2E_WORKFLOW = '.github/workflows/e2e.yml';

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

/** 读文件（不存在 ⇒ 抛错，由顶层统一报错退出）。 */
function read(rel) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) {
    console.error(`❌ 文件不存在：${rel}`);
    process.exit(1);
  }
  return fs.readFileSync(abs, 'utf8');
}

/** 去掉 YAML 注释（`#` 开头的那部分）—— 只做行级粗切，够用。 */
function stripComments(text) {
  return text
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*$/, '$1'))
    .join('\n');
}

const raw = read(E2E_WORKFLOW);
const yaml = stripComments(raw);

/* -------------------------------------------------------------------------- */
/* ① 不许用 paths 过滤（会让必过 context 消失 ⇒ PR 卡住）                        */
/* -------------------------------------------------------------------------- */
console.log('① 不许用 workflow 级 paths 过滤（issue #647）');
{
  const pathsLines = yaml
    .split('\n')
    .filter((line) => /^\s*paths(-ignore)?\s*:/.test(line));
  check(
    `${E2E_WORKFLOW} 里没有 \`paths:\` / \`paths-ignore:\` 过滤`,
    pathsLines.length === 0,
    pathsLines.length
      ? `出现了 ${pathsLines.length} 行路径过滤 ⇒ docs-only PR 上 \`e2e\` 这个 context 永远不出现 ⇒ PR 卡在「等待检查」直到过期`
      : '',
  );
  check(
    '触发条件仍是 `[push, pull_request]`（没被改成只跑某条路径）',
    /on:\s*\[push,\s*pull_request\]/.test(yaml),
    '触发条件被改了 ⇒ 必过检查可能不再被触发',
  );
}

/* -------------------------------------------------------------------------- */
/* ② job 名 / context 不许变                                                   */
/* -------------------------------------------------------------------------- */
console.log('② `e2e` 这个 context 不许变（分支保护靠它）');
{
  check(
    'job 的键名仍是 `e2e`（context 名字不能改）',
    /^ {2}e2e:\s*$/m.test(yaml),
    'job 键名不是 `e2e` ⇒ 分支保护里的 required context 对不上 ⇒ PR 永远卡住',
  );
  check(
    'workflow 名字仍是 `e2e CI`',
    /^name:\s*e2e CI\s*$/m.test(yaml),
    'workflow 名字变了 ⇒ 检查显示名变了（context 名没变，但人会认不出）',
  );
}

/* -------------------------------------------------------------------------- */
/* ③ 条件判定必须还在（不许退化成「无条件全跑」）                                */
/* -------------------------------------------------------------------------- */
console.log('③ 条件判定不许退化成「无条件全跑」（issue #647）');
{
  check(
    '有条件判定步骤（带 `id:` 的那一步）',
    /id:\s*detect\b/.test(yaml),
    '判定步骤不见了 ⇒ 又变成无条件全跑 ⇒ 提速目标回退（而且没人会报错）',
  );
  check(
    '判定结果通过 `should_run` 这个 output 传下去',
    /should_run/.test(yaml),
    '判定结果没有输出 ⇒ 后面没法用 `if` 卡住',
  );
  // 四个重步骤（装 npm / 装依赖 / 装 Playwright / 跑用例）都必须带 if
  const guarded = (yaml.match(/steps\.detect\.outputs\.should_run\s*==\s*'true'/g) ?? [])
    .length;
  check(
    '四个重步骤都带 `if: should_run == \'true\'`（装 npm · npm ci · Playwright · npm run e2e）',
    guarded >= 4,
    `只有 ${guarded} 处 ⇒ 有重步骤是「无条件跑」的 ⇒ 提速只做了一半`,
  );
  check(
    '判定同时认 `pull_request` 的 base.sha 与 `push` 的 event.before',
    /github\.event\.pull_request\.base\.sha/.test(yaml) &&
      /github\.event\.before/.test(yaml),
    '判定只看一边 ⇒ push 到 main 的那次 e2e 没按同一口径判 ⇒ main 上 docs-only 的 push 会跳过前端 e2e（前端覆盖缺口）',
  );
  check(
    '判定看的是 `frontend/` 前缀的改动（口径不许漂）',
    /'\^frontend\/'/.test(yaml),
    '判定的前缀不是 `frontend/` ⇒ 口径漂了',
  );
}

/* -------------------------------------------------------------------------- */
/* ④ 判定所依赖的两件事不许丢                                                   */
/* -------------------------------------------------------------------------- */
console.log('④ 判定所依赖的两件事不许丢');
{
  check(
    'checkout 带 `fetch-depth: 0`（否则 base 分支不在本地 ⇒ 判不出来）',
    /fetch-depth:\s*0/.test(yaml),
    '浅克隆 ⇒ base 提交不在本地 ⇒ 判定要么永远判不出、要么每次都判成「有前端改动」',
  );
  check(
    'checkout 还是原来那个固定版本（不许换成浮动的 tag）',
    /actions\/checkout@[0-9a-f]{40}/.test(yaml),
    'checkout 的版本不再是固定 SHA ⇒ 供应链口径变了',
  );
}

/* ---------------------------------------------------------------------------------------- */
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 「e2e 按前端改动提速」的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 「e2e 按前端改动提速」的验收断言全部通过（${passed} 项）`);
