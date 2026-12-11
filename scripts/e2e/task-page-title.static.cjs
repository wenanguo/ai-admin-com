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
 * 4. **参照物（`MilestoneListView`）的「标题属性」不许被改**
 *    ⇒ 任务页要与它同构；它是**只读参照物**。
 *
 * ⚠️ **issue #294 改了第 ④ 条的断言**（**改断言，不许删断言**）：
 *    原来钉的是「整个 `MilestoneListView.tsx` 与基线分支逐字相同」——
 *    那是代理，不是意图；而 #294（里程碑列表的搜索与筛选收进工具栏）
 *    **正当地**要改那个文件 ⇒ 现在钉的是**它真正要守的那条属性**
 *    （标题仍在 `ProTable` 的 `headerTitle` 上 ⇒ 任务页与它同构）。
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
 * ## issue #336 追加的：**按场景区分**（详情页 vs 独立页）
 *
 * 人拍板的方案「乙」：**详情页的页签里三个视图都不套白卡**
 * （列表 `cardProps={false}` + 看板/甘特去掉 `ProCard`），
 * 而**独立页保持现状**（仍有白卡）⇒ ⇒ 白底这件事**分两种场景**。
 *
 * ⇒ 第 ③ / ⑥ 组里那两条「白底来自 `ProCard`」的断言**按场景改**（**改断言，不许删断言**）：
 *   - **独立页**（不传 `embedded`）⇒ 仍是 `<ProCard>`（#277 的成果不许丢）
 *   - **详情页**（传 `embedded`）⇒ **没有白卡**，且**标题照样在**（不许切过去标题就消失）
 *
 * 用法：
 *   node scripts/e2e/task-page-title.static.cjs
 *
 * ⚠️ **筛选语义（`filterTasks.ts`）不在本脚本里** —— 它由
 *    `scripts/e2e/task-list-toolbar.static.cjs`（issue #246）钉着。
 */
const fs = require('node:fs');
const path = require('node:path');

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
  /** 风险列表（详情页的页签也要不套白卡） */
  risk: 'frontend/src/components/pm/risk/RiskListView.tsx',
  /** 两个入口都挂同一个工作台 ⇒ 标题的行为一致 */
  routeShell: 'frontend/src/pages/module_pm/task/index.tsx',
  projectDetail: 'frontend/src/pages/module_pm/project/detail.tsx',
};

const failures = [];
let passed = 0;

/**
 * 取「embedded 分支」的源码（`if (embedded)` 之后、`<ProCard` 之前）。
 *
 * ⚠️ **为什么要按分支切**：issue #336 之后，看板/甘特**有两种外皮**——
 *   独立页用 `ProCard`（有白卡），详情页的页签**不用**（没有白卡）⇒
 *   「根容器是不是 ProCard」这句话**只对其中一个场景成立**⇒
 *   断言要**按分支**钉，否则就会把「详情页没有白卡」当成回退。
 *
 * @param source **去掉注释后**的源码
 * @returns 分支源码；没有这个分支 ⇒ null
 */
function embeddedBranch(source) {
  const start = source.indexOf('if (embedded)');
  if (start === -1) return null;
  const end = source.indexOf('<ProCard', start);
  return end === -1 ? source.slice(start) : source.slice(start, end);
}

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
    ⚠️ **#336 之后这条只管「独立页那种外皮」**（有白卡的那种）⇒
       详情页那种外皮（没有白卡）由下面那条 + ⑥ 组的分支断言管。
  */
  check(
    `${label}：独立页那种外皮里，标题走 ProCard 的 title（标题与白底同一个组件提供 ⇒ 一处来源）`,
    /title=\{[\s\S]{0,400}?task-view-title/.test(source),
    '标题不是 ProCard 的 title ⇒ 标题与白底两个来源 ⇒ 位置跟列表视图不一致',
  );
  /*
    ⚠️ **#336 追加**：详情页的页签里**没有白卡** ⇒ 标题就不在 ProCard 的 title 上
    ⇒ ⇒ 得单独断言「embedded 分支里也有标题」（不然切过去标题就消失了）。
  */
  const embedded = embeddedBranch(source);
  check(
    `${label}：详情页那种外皮（embedded）里也有标题（不许切过去标题就消失）`,
    embedded !== null && embedded.includes('data-testid="task-view-title"'),
    'embedded 分支里没有标题 ⇒ 详情页切到看板/甘特标题就消失了',
  );
}

// ───────────────────── ④ 参照物：标题属性不许被改 ─────────────────────
console.log('④ 参照物：MilestoneListView 的「标题」属性不许被改');
{
  /*
    ⚠️ **issue #294 改了这条断言**（**改断言，不许删断言**）。
    原来钉的是「整个 `MilestoneListView.tsx` 与基线分支**逐字相同**」——
    那是「只读参照物」的**代理**，不是它真正要守的东西。
    ⚠️ 而 issue #294（里程碑列表的搜索与筛选收进工具栏）**正当地**要改那个文件
       ⇒ 「逐字相同」这条代理从此永远为红 ⇒ 它得让位给**真正的意图**：
       **任务页要与里程碑页同构** ⇒ 里程碑页的标题仍得在 **ProTable 的 `headerTitle` 上**
       （= 表格上方那一行 · 与任务页 `headerTitle="任务管理"` 同一个位置）。
    ⇒ 现在钉的是**那条属性**，不是整个文件。
  */
  const milestone = read(FILES.milestone);
  check(
    `${FILES.milestone}：仍有 headerTitle="里程碑管理"（任务页与它同构的依据）`,
    /headerTitle="里程碑管理"/.test(milestone),
    '参照物的标题属性不见了 ⇒ 任务页与里程碑页不再同构',
  );
  check(
    `${FILES.milestone}：标题仍在 <ProTable> 上（表格上方那一行 · 与任务页同构）`,
    /<ProTable[\s\S]*?headerTitle="里程碑管理"/.test(milestone),
    '参照物的标题不在 ProTable 上 ⇒ 与任务页不再同构',
  );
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
console.log('⑥ 看板 / 甘特：独立页那种外皮的白底来自 ProCard（与列表视图同款同源）');
for (const [label, file] of [
  ['TaskBoard', FILES.board],
  ['TaskGantt', FILES.gantt],
]) {
  const source = stripComments(read(file));
  /*
    ⚠️ **#336 之后这条只管「独立页那种外皮」**（有白卡的那种）：
    详情页的页签里**故意没有白卡**（人拍板的方案「乙」）⇒
    ⇒ 断言要**按分支**钉（下面那条钉「详情页那种外皮没有白卡」）。
  */
  const cardBranch = source.slice(source.indexOf('<ProCard'));
  check(
    `${label}：独立页那种外皮的根容器是 <ProCard>（白底/圆角/内边距与列表视图同一张卡）`,
    cardBranch !== '' && cardBranch.includes('<ProCard'),
    '独立页不用 ProCard ⇒ 白底不是「同款」，只是长得像',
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

// ─── ⑦ 详情页的页签：三个视图都不套白卡（issue #336 · 人拍板的方案「乙」）───
console.log('⑦ 详情页的页签：三个视图都不套白卡（独立页保持现状）');
{
  // ⑦-1 详情页**显式**告诉三个视图「嵌在页签里」
  const detail = stripComments(read(FILES.projectDetail));
  check(
    `${FILES.projectDetail}：里程碑页签传了 embedded`,
    /<MilestoneListView[^>]*embedded/.test(detail.replace(/\s+/g, ' ')),
    '里程碑页签没传 embedded ⇒ 详情页里它还会套白卡',
  );
  check(
    `${FILES.projectDetail}：任务页签传了 embedded`,
    /<TaskWorkspace[^>]*embedded/.test(detail.replace(/\s+/g, ' ')),
    '任务页签没传 embedded ⇒ 详情页里它还会套白卡',
  );
  check(
    `${FILES.projectDetail}：风险页签传了 embedded`,
    /<RiskListView[^>]*embedded/.test(detail.replace(/\s+/g, ' ')),
    '风险页签没传 embedded ⇒ 详情页里它还会套白卡',
  );
  // ⑦-2 独立页**不许**传 embedded ⇒ 保持现状（仍有白卡）
  const routeShell = stripComments(read(FILES.routeShell));
  check(
    `${FILES.routeShell}：独立任务页没有传 embedded（独立页保持现状·仍有白卡）`,
    !/<TaskWorkspace[^>]*embedded/.test(routeShell.replace(/\s+/g, ' ')),
    '独立任务页传了 embedded ⇒ 独立页的白卡被这次改动波及了',
  );

  // ⑦-3 三个列表视图：embedded ⇒ 不套白卡（cardProps={false}）
  for (const [label, file] of [
    ['TaskListView', FILES.list],
    ['MilestoneListView', FILES.milestone],
    ['RiskListView', FILES.risk],
  ]) {
    const source = stripComments(read(file));
    check(
      `${label}：embedded 时不套白卡（cardProps={embedded ? false : undefined}）`,
      /cardProps=\{embedded \? false : undefined\}/.test(source),
      '列表视图没有按 embedded 关掉那张 ProCard ⇒ 详情页里还是有白卡',
    );
  }

  // ⑦-4 看板 / 甘特：embedded 分支里**没有** ProCard（= 没有白卡）
  for (const [label, file] of [
    ['TaskBoard', FILES.board],
    ['TaskGantt', FILES.gantt],
  ]) {
    const source = stripComments(read(file));
    const embedded = embeddedBranch(source);
    check(
      `${label}：详情页那种外皮（embedded）里没有 ProCard ⇒ 没有白卡`,
      embedded !== null && !embedded.includes('<ProCard'),
      'embedded 分支里还有 ProCard ⇒ 详情页里还是有白卡 ⇒ 三个视图不一致',
    );
    check(
      `${label}：详情页那种外皮（embedded）里仍然渲染视图切换器（切得回去）`,
      embedded !== null && embedded.includes('<TaskViewSwitcher'),
      'embedded 分支里没有切换器 ⇒ 切到看板/甘特就回不来了',
    );
  }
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
