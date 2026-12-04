/**
 * 任务页「任务管理」标题的**位置**断言（issue #272）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这次把「任务管理」标题从「工作台第一行的左上角」挪到了**表格上方那一行**
 * （跟搜索 / 查询 / 筛选**同行、靠左** ⇒ 与里程碑页 `headerTitle` 同构）。
 * 验收标准里有四条是**「不许回退」**的：
 *
 * 1. **列表视图的标题不许离开表格上方那一行**（`headerTitle`）
 *    ⇒ 挪回工作台上，标题又跟查询不在一行了；
 * 2. **工作台上不许再写一遍标题**
 *    ⇒ 同一个标题出现两次 = 用户看到两个「任务管理」；
 * 3. **看板 / 甘特不许没有标题**
 *    ⇒ 它们**不过 ProTable**（没有 `headerTitle`）⇒ 自己补一行；
 * 4. **参照物（`MilestoneListView`）不许被改**
 *    ⇒ 任务页要与它同构；它是**只读参照物**。
 *
 * 这四条都是**结构性的**（改回去不会有编译错误，只会有体验回退）⇒ 靠肉眼看不出来
 * ⇒ 用一个脚本钉死。
 *
 * ## issue #277 追加的：白底与标题**同一个组件**
 *
 * 看板 / 甘特的白底改成用 **`ProCard`**（列表视图的白底就是 ProTable 内部那个
 * `ProCard` ⇒ 同一个组件 ⇒ 同款同源）⇒ 于是：
 *
 * 5. **看板 / 甘特的根容器必须是 `<ProCard>`**（下面 **⑥ 组**在钉）
 *    ⇒ 白底不是手写的 `bg-white`（那是「长得像」，不是「同款」）；
 * 6. **看板 / 甘特的标题必须走 `ProCard` 的 `title`**（下面 **③ 组**在钉）
 *    ⇒ 标题与白底**同一个组件提供**（一处来源 ⇒ 位置与列表视图一致）。
 *
 * ⚠️ #277 改了实现（手写的 `text-base font-semibold` 那个 span → `ProCard` 的 `title`）
 *    ⇒ 第 ③ 组里那条「样式是 text-base font-semibold」的断言**同步改了**
 *    （改成「标题走 ProCard 的 title」）—— **改断言，不许删断言**。
 *
 * ## issue #282 追加的：工作台**连切换器也不渲染了**
 *
 * 视图切换器（列表 / 看板 / 甘特）从工作台**挪进各个视图**了
 * ⇒ 工作台上**不该再有** `Segmented`（页面上两个切换器 ⇒ 用户不知道该点哪个）
 * ⇒ 第 ② 组里那条「切换器还在」的断言**同步改了**（改成「工作台不再渲染 `<Segmented`」）
 * —— **改断言，不许删断言**。
 * ⇒ 切换器**落在哪**由 `scripts/e2e/task-view-switcher.static.cjs`（#282 新增）钉。
 *
 * 用法：
 *   node scripts/e2e/task-page-title.static.cjs
 *
 * ⚠️ 第 ④ 条需要 git 历史（拿基线分支的 `MilestoneListView.tsx` 做比对）
 *    ⇒ 没有历史时**跳过**（只警告，不失败）。
 *
 * ⚠️ **筛选语义（`filterTasks.ts`）不在本脚本里** —— 它由
 *    `scripts/e2e/task-list-toolbar.static.cjs`（issue #246）钉着。
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 被断言的实现文件（相对仓根）。 */
const FILES = {
  list: 'frontend/src/components/pm/task/TaskListView.tsx',
  workspace: 'frontend/src/components/pm/task/TaskWorkspace.tsx',
  board: 'frontend/src/components/pm/task/TaskBoard.tsx',
  gantt: 'frontend/src/components/pm/task/TaskGantt.tsx',
  /** 参照物：只读 */
  milestone: 'frontend/src/components/pm/milestone/MilestoneListView.tsx',
  /** 两个入口都挂同一个工作台 ⇒ 标题的行为一致 */
  routeShell: 'frontend/src/pages/module_pm/task/index.tsx',
  projectDetail: 'frontend/src/pages/module_pm/project/detail.tsx',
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

/** 读文件（不存在 ⇒ 抛错，由顶层统一报错退出）。 */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/**
 * 去掉注释（块注释 + 行注释）。
 *
 * ⚠️ **为什么要去掉注释再断言**：源码里到处是解释性注释（比如
 *    「这里不写『任务管理』」）⇒ 直接 `includes('任务管理')` 会把注释里的字当成代码。
 * ⇒ 只看**真正被渲染出来**的东西。
 *
 * ⚠️ 行注释的正则不碰 `://`（`https://` 之类）⇒ 前一个字符是 `:` 就不当注释。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/**
 * 归一化换行符（CRLF → LF）。
 *
 * ⚠️ Windows 上 checkout 出来的工作区文件是 **CRLF**，而 git blob 里是 **LF**
 * ⇒ 直接逐字比会误判「文件被改了」⇒ 比之前先归一化。
 */
function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n');
}

/** 从 git 读某个 ref 下的文件内容；读不到 ⇒ null。 */
function gitShow(ref, rel) {
  try {
    return execFileSync('git', ['show', `${ref}:${rel}`], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

/** 找基线分支（拿来做「参照物没动过」的比对）。找不到 ⇒ null。 */
function findBaseRef() {
  const candidates = [];
  if (process.env.GITHUB_BASE_REF) {
    candidates.push(`origin/${process.env.GITHUB_BASE_REF}`);
  }
  candidates.push('origin/main', 'origin/master', 'main', 'master');
  for (const ref of candidates) {
    try {
      execFileSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], {
        cwd: ROOT,
        stdio: 'ignore',
      });
      return ref;
    } catch {
      /* 试下一个 */
    }
  }
  return null;
}

// ───────────────────── ① 列表视图：标题在表格上方那一行 ─────────────────────
console.log('① 列表视图：标题在表格上方那一行（与工具栏同行、靠左）');
{
  const list = stripComments(read(FILES.list));
  check(
    'TaskListView：ProTable 有 headerTitle="任务管理"',
    /headerTitle="任务管理"/.test(list),
    '标题不在 ProTable 的 headerTitle 上',
  );
  check(
    'TaskListView：工具栏还在（标题与搜索/查询/筛选同一行 ⇒ toolBarRender）',
    list.includes('toolBarRender') && list.includes('<TaskToolbar'),
    '工具栏不见了 ⇒ 标题跟查询不在同一行',
  );
  check(
    'TaskListView：旧的「不要 headerTitle」注释已经不在了',
    !read(FILES.list).includes('不要 headerTitle'),
    '那条注释还在 ⇒ 会误导下一个人把标题又删掉',
  );
}

// ───────────────────── ② 工作台自己不再写标题 ─────────────────────
console.log('② 工作台：不再写标题，也不再渲染切换器（都搬进各个视图了）');
{
  const workspace = stripComments(read(FILES.workspace));
  check(
    'TaskWorkspace：不再渲染「任务管理」（同一个标题只出现一次）',
    !workspace.includes('任务管理'),
    '工作台里还有「任务管理」⇒ 页面上会出现两个标题',
  );
  /*
    ⚠️ **这条断言在 #282 同步改过**（改断言，不许删断言）：
    以前工作台的**第一行只剩 `Segmented`** ⇒ 断言是「切换器还在工作台上」。
    现在切换器**搬进各个视图**了（列表 = 工具栏行末尾；看板 / 甘特 = 卡片 `extra`）
    ⇒ 工作台上**不该再有** `Segmented`（页面上两个切换器 ⇒ 用户不知道该点哪个）
    ⇒ 断言改成「工作台不再渲染 `<Segmented`」。
    ⇒ 切换器**在不在、落在哪**由 `scripts/e2e/task-view-switcher.static.cjs`（#282 新增）钉。
  */
  check(
    'TaskWorkspace：不再自己渲染 <Segmented（切换器搬进各个视图了）',
    !workspace.includes('<Segmented'),
    '工作台里还有 <Segmented ⇒ 页面上有两个切换器 ⇒ 用户不知道该点哪个',
  );
}

// ───────────────────── ③ 看板 / 甘特：补上同一个标题 ─────────────────────
console.log('③ 看板 / 甘特：标题仍然可见（不许切过去就消失）');
for (const [label, file] of [
  ['TaskBoard', FILES.board],
  ['TaskGantt', FILES.gantt],
]) {
  const source = stripComments(read(file));
  check(
    `${label}：有「任务管理」标题`,
    source.includes('任务管理'),
    '这个视图里没有标题 ⇒ 切过去标题就消失了',
  );
  check(
    `${label}：标题带 data-testid="task-view-title"（e2e 靠它定位）`,
    source.includes('data-testid="task-view-title"'),
    '少了这个 testid ⇒ playwright 的用例定位不到',
  );
  /*
    ⚠️ **这条断言在 #277 同步改过**（改断言，不许删断言）：
    以前标题是手写的 `<span className="text-base font-semibold">`
    ⇒ 现在标题走 **`ProCard` 的 `title`** ⇒ 与白底**同一个组件提供**（一处来源）
    ⇒ 断言从「样式类名」改成「标题是不是 ProCard 的 title」。
  */
  check(
    `${label}：标题走 ProCard 的 title（标题与白底同一个组件提供 ⇒ 一处来源）`,
    /title=\{[\s\S]{0,400}?task-view-title/.test(source),
    '标题不是 ProCard 的 title ⇒ 标题与白底两个来源 ⇒ 位置跟列表视图不一致',
  );
}

// ───────────────────── ④ 参照物只读 ─────────────────────
console.log('④ 参照物：MilestoneListView 不许被改');
{
  const baseRef = findBaseRef();
  if (!baseRef) {
    console.log('  ⚠ 找不到基线分支（git 历史不可用）⇒ 跳过本项（只警告，不失败）');
  } else {
    const baseText = gitShow(baseRef, FILES.milestone);
    if (baseText === null) {
      console.log(`  ⚠ ${FILES.milestone}：基线分支没有这个文件 ⇒ 跳过`);
    } else {
      check(
        `${FILES.milestone}：与 ${baseRef} 逐字相同（参照物只读）`,
        normalizeEol(baseText) === normalizeEol(read(FILES.milestone)),
        '参照物被改了 ⇒ 任务页与里程碑页不再同构',
      );
    }
  }
}

// ───────────────────── ⑤ 两个入口共用同一个工作台 ─────────────────────
console.log('⑤ 入口：独立任务页与项目详情页的「任务」页签共用同一个工作台');
{
  check(
    `${FILES.routeShell}：渲染 <TaskWorkspace`,
    read(FILES.routeShell).includes('<TaskWorkspace'),
    '独立任务页没挂工作台',
  );
  check(
    `${FILES.projectDetail}：「任务」页签渲染 <TaskWorkspace`,
    read(FILES.projectDetail).includes('<TaskWorkspace'),
    '项目详情页的任务页签没挂工作台 ⇒ 它的标题行为会跟独立页不一致',
  );
}

// ───────────────────── ⑥ 白底：与列表视图同款同源（issue #277）─────────────────────
console.log('⑥ 看板 / 甘特：白底来自 ProCard（与列表视图同款同源）');
for (const [label, file] of [
  ['TaskBoard', FILES.board],
  ['TaskGantt', FILES.gantt],
]) {
  const source = stripComments(read(file));
  check(
    `${label}：根容器是 <ProCard>（白底/圆角/内边距与列表视图同一张卡）`,
    source.includes('<ProCard'),
    '没用 ProCard ⇒ 白底不是「同款」，只是长得像',
  );
  check(
    `${label}：没有手写 bg-white 去模仿白底`,
    !source.includes('bg-white'),
    '手写 bg-white 是「长得像」不是「同款」⇒ 圆角/内边距会跟列表视图不一致',
  );
  check(
    `${label}：卡片有 data-testid="task-view-card"（e2e 靠它定位那张白卡）`,
    source.includes('data-testid="task-view-card"'),
    '少了这个 testid ⇒ playwright 定位不到看板/甘特的白卡',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 任务页标题位置的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 任务页标题位置的验收断言全部通过（${passed} 项）`);
