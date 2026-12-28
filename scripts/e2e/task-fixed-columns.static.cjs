/**
 * **任务列表的「ID」与「任务标题」两列固定在左侧**（issue #628）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 背景
 *
 * 人 2026-12-24 的原话：
 * 「任务列表中 向右滑动，固定ID 和 任务标题 两列不滑动」
 *
 * ⇒ 任务列表横向滚动时，这两列钉在左边不动，其余列照旧跟着滑。
 *
 * ## 为什么要有它
 *
 * 这一条**回退了也不会有编译错误、也不会报错**：
 *
 * 1. 把 `fixed: 'left'` 去掉 ⇒ 只是「又变成普通列」⇒ **静默的体验回退**；
 * 2. 加了 `fixed: 'left'` 但**忘了 `width`** ⇒ antd **不生效**（固定列必须有宽度）
 *    ⇒ 同样静默；
 * 3. 把 `scroll.x` 去掉 ⇒ 表格根本不横向滚 ⇒ 「固定」也没意义；
 * 4. 顺手把**别的列**也固定了 ⇒ 用户看到一堆钉住的列（issue 明确不许）。
 *
 * ⇒ 用一个脚本钉死**结构**（行为由 vitest 单测与浏览器 e2e 负责）。
 *
 * ## 与浏览器端验收的分工
 *
 * - **本脚本（静态）**：钉**结构** —— 哪两列固定 · 有没有宽度 · 其余列没被固定 ·
 *   `scroll.x` 还在。
 * - **`frontend/src/components/pm/columns/task.test.ts`**（vitest）：钉**列定义**
 *   （`fixed` / `width` / 顺序 / 其余列不固定）。
 * - **`frontend/e2e/task-fixed-columns.spec.ts`**（Playwright）：钉**行为**
 *   —— 横向滚到最右，「ID」与「任务标题」仍钉在左缘。
 *
 * ⚠️ 本脚本**不许删断言**（要改就改）。
 *
 * 用法：
 *   node scripts/e2e/task-fixed-columns.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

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
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/**
 * 去掉注释（块注释 + 行注释）。
 *
 * ⚠️ 源码里到处是解释性注释 ⇒ 直接 `includes` 会把注释里的字当成代码。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/* -------------------------------------------------------------------------- */
/* ① 两列固定在左侧                                                             */
/* -------------------------------------------------------------------------- */
console.log('① 「ID」与「任务标题」两列固定在左侧（issue #628）');
{
  const source = stripComments(read('frontend/src/components/pm/columns/task.tsx'));

  // 「ID」列：title / dataIndex / width / fixed 必须在**同一个对象**里
  const idBlock =
    /\{\s*title:\s*'ID'[\s\S]{0,300}?\}/.exec(source)?.[0] ?? '';
  check(
    '「ID」列：固定在左侧（`fixed: \'left\'`）',
    /fixed:\s*'left'/.test(idBlock),
    '「ID」列没有 `fixed: \'left\'` ⇒ 横向滚动时它会跟着滑走',
  );
  check(
    '「ID」列：有宽度（antd 的固定列**必须**有 width，否则不生效）',
    /width:\s*\d+/.test(idBlock),
    '「ID」列没有宽度 ⇒ antd 的固定列不生效',
  );

  // 「任务标题」列
  const titleBlock =
    /\{\s*title:\s*'任务标题'[\s\S]{0,300}?\}/.exec(source)?.[0] ?? '';
  check(
    '「任务标题」列：固定在左侧（`fixed: \'left\'`）',
    /fixed:\s*'left'/.test(titleBlock),
    '「任务标题」列没有 `fixed: \'left\'` ⇒ 横向滚动时它会跟着滑走',
  );
  check(
    '「任务标题」列：有宽度（antd 的固定列**必须**有 width，否则不生效）',
    /width:\s*\d+/.test(titleBlock),
    '「任务标题」列没有宽度 ⇒ antd 的固定列不生效',
  );
}

/* -------------------------------------------------------------------------- */
/* ② 其余列不许固定                                                             */
/* -------------------------------------------------------------------------- */
console.log('② 其余列一个都不固定（issue #628）');
{
  const source = stripComments(read('frontend/src/components/pm/columns/task.tsx'));
  // 固定列只有两个 ⇒ `fixed:` 出现在源码里的次数应恰好是 2
  const fixedCount = (source.match(/fixed:\s*'left'/g) ?? []).length;
  check(
    '列定义里只有**两处** `fixed: \'left\'`（ID / 任务标题）',
    fixedCount === 2,
    `有 ${fixedCount} 处 ⇒ 多余的列被钉住了（issue 明确不许）`,
  );
  check(
    '没有把别的列固定在右边（`fixed: \'right\'`）',
    !/fixed:\s*'right'/.test(source),
    '有列被固定在右边 ⇒ 与 issue 的口径不符',
  );
}

/* -------------------------------------------------------------------------- */
/* ③ 横向滚动还得在（否则「固定」无意义）                                          */
/* -------------------------------------------------------------------------- */
console.log('③ 表格仍在横向滚动模式（issue #628）');
{
  const source = stripComments(
    read('frontend/src/components/pm/task/TaskListView.tsx'),
  );
  check(
    'TaskListView：表格仍有 `scroll.x`（横向滚动的开关）',
    /scroll=\{\{[\s\S]{0,200}?x:\s*'max-content'/.test(source),
    '表格不横向滚了 ⇒ 「固定」两列没有意义',
  );
}

/* -------------------------------------------------------------------------- */
/* ④ 树形渲染不许动                                                             */
/* -------------------------------------------------------------------------- */
console.log('④ 「任务标题」列的树形渲染不许动（issue #628）');
{
  const source = stripComments(
    read('frontend/src/components/pm/task/TaskListView.tsx'),
  );
  check(
    'TaskListView：标题列的树形 render 覆盖还在（缩进 + 展开按钮）',
    source.includes('TaskTreeTitleCell'),
    '标题列的树形渲染不见了 ⇒ 展开/收起按钮没了',
  );
  check(
    'TaskListView：展开/收起按钮的 testid 照旧（`task-tree-toggle`）',
    source.includes('task-tree-toggle'),
    '展开/收起按钮的 testid 变了 ⇒ 既有 e2e 会红',
  );
}

/* ---------------------------------------------------------------------------------------- */
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 「任务列表固定两列」的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 「任务列表固定两列」的验收断言全部通过（${passed} 项）`);
