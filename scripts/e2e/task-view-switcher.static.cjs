/**
 * 任务页「列表 / 看板 / 甘特」**视图切换器的位置**（issue #282）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 人 2026-12-04 的原话：「把列表 看板 甘特 的切换按钮放到查询/新增 按钮一行里面，放最右边」。
 *
 * 这条要求**改完之后会「静悄悄地回退」**（改回去不会有编译错误，只会有体验回退）⇒ 用脚本钉死。
 *
 * ## 钉住四件事
 *
 * 1. **切换器只有一处实现**（`TaskViewSwitcher`）
 *    ⇒ 三个视图共用一份选项与图标 ⇒ 不会一个改了另一个没改；
 * 2. **列表视图**：切换器在 **`toolBarRender` 的末尾**（= 「新增」按钮之后）
 *    ⇒ 与搜索框 / 查询 / 筛选 / 新增**同一行**，且在**那 3 个图标的左边**
 *    ⇒ ⚠️ **「最右」在本仓的准确含义 =「齿轮左边」**（**不是绝对最右**）——
 *    实测见下面的「物理上限」那一段；
 * 3. **看板 / 甘特**：切换器在 **`ProCard` 的 `extra`**（标题行右侧）
 *    ⇒ **切过去还能切回来**（不许出现「回不来」）；
 * 4. **工作台不再自己渲染切换器**
 *    ⇒ 页面上只有一个切换器（两个切换器 = 用户不知道该点哪个）。
 *
 * ⚠️ **issue #562 追加**：第 4 个视图「树」**没了**（树结构并进列表视图）
 *    ⇒ 下面把「**只有三个选项**」「**没有 `tree`**」「**列表视图是树形表格**」
 *    **钉住**（**改断言，不许删断言**）。
 *
 * ⚠️ **「最右」有个物理上限**（issue #358 · 实测更正）：
 *    ProTable 工具栏行**最右固定是 3 个图标**
 *    （⟳ 刷新 · ⚙ 表格密度 · ⚙ 列设置 ⇒ 合计约 **88px**）
 *    ⇒ `toolBarRender` 的内容渲染在**那 3 个图标的左边**
 *    ⇒ ⇒ **字面意义的「绝对最右」做不到**（除非放弃那 3 个图标 ⇒ 不可接受）
 *    ⇒ ⇒ 断言按「**齿轮左边**」写（⚠️ 不许写成「视觉上就是那一行的最右」）。
 *
 *    ⚠️ **像素口径**（issue #358 钉死）：切换器右边缘 → 工具栏行右边缘的差
 *    **≈ 88px 量级**（实测含间隔约 96px ⇒ 断言写**带容差的量级** 60~120px）
 *    ⇒ 实测像素由 `frontend/e2e/task-workspace.spec.ts`（真浏览器）量
 *    —— 本脚本只钉**结构**（不联网、不装浏览器 ⇒ CI 的 agent-scripts job 每次都跑）。
 *
 * ## issue #336 追加的：**按场景区分**（详情页 vs 独立页）
 *
 * 详情页的页签里三个视图**都不套白卡**（人拍板的方案「乙」）⇒
 * 看板/甘特在详情页里**没有那张 `ProCard`** ⇒ 切换器**不再落在 `ProCard` 的 `extra`**
 * ⇒ ⇒ 第 ③ 组那条断言**按场景改**（**改断言，不许删断言**）：
 *   - **独立页**（不传 `embedded`）⇒ 仍在 `ProCard` 的 `extra`（#282 的成果不许丢）
 *   - **详情页**（传 `embedded`）⇒ 落在自己那一行里（**切过去仍然回得来**）
 *
 * 用法：
 *   node scripts/e2e/task-view-switcher.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 被断言的实现文件（相对仓根）。 */
const FILES = {
  switcher: 'frontend/src/components/pm/task/TaskViewSwitcher.tsx',
  list: 'frontend/src/components/pm/task/TaskListView.tsx',
  workspace: 'frontend/src/components/pm/task/TaskWorkspace.tsx',
  board: 'frontend/src/components/pm/task/TaskBoard.tsx',
  gantt: 'frontend/src/components/pm/task/TaskGantt.tsx',
  /** 树组装的纯函数（issue #562：列表视图复用它） */
  tree: 'frontend/src/components/pm/task/buildTaskTree.ts',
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
 * ⚠️ **为什么要去掉注释再断言**：源码里到处是解释性注释
 *    （比如「⚠️ 切换器挪进工具栏行了」）⇒ 直接 `includes` 会把注释里的字当成代码
 *    ⇒ 只看**真正被渲染出来**的东西。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/**
 * 取一段源码里的**函数体**（粗略但够用：按大括号配平）。
 *
 * ⚠️ 只用于「这个函数里有没有做某件事」这种断言 ⇒ 不需要真正的解析器。
 */
function functionBody(source, signature) {
  const start = source.indexOf(signature);
  if (start === -1) return null;
  const open = source.indexOf('{', start);
  if (open === -1) return null;
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  return null;
}

// ───────────────────── ① 切换器只有一处实现 ─────────────────────
console.log('① 切换器：三个视图共用一个组件（TaskViewSwitcher）');
{
  const switcher = stripComments(read(FILES.switcher));
  check(
    'TaskViewSwitcher：存在且用的是 <Segmented',
    switcher.includes('<Segmented'),
    '切换器不是 Segmented ⇒ 跟改造前的观感不一致',
  );
  check(
    'TaskViewSwitcher：三个选项都在（列表 / 看板 / 甘特）',
    switcher.includes("'list'") &&
      switcher.includes("'board'") &&
      switcher.includes("'gantt'"),
    '少了某个视图 ⇒ 切不过去',
  );
  /*
    ⚠️ **issue #562**：第 4 个选项「树」**没了**
    ⇒ 树结构**并进列表视图**了 ⇒ 切换器回到**三个选项**。
  */
  check(
    "TaskViewSwitcher：没有第 4 个选项 'tree'（树结构并进列表视图了）",
    !switcher.includes("'tree'"),
    "还有 'tree' ⇒ 树视图又回来了（issue #562 要求只有三个选项）",
  );
  check(
    'TaskViewSwitcher：视图类型 TaskView 只有 list / board / gantt 三种',
    /export type TaskView =[^;]*'list'[^;]*'board'[^;]*'gantt'/.test(switcher) &&
      !/export type TaskView =[^;]*'tree'/.test(switcher),
    "TaskView 里还有 'tree' ⇒ 类型与切换器对不上",
  );
  check(
    'TaskViewSwitcher：导出了视图类型 TaskView（一处来源）',
    switcher.includes('export type TaskView'),
    '视图类型不在切换器这里 ⇒ 类型定义会漂',
  );
}

// ───────────────────── ② 列表视图：切换器在工具栏行末尾 ─────────────────────
console.log(
  '② 列表视图：切换器在「查询/新增」那一行里，贴右（= 齿轮左边 · 不是绝对最右）',
);
{
  const list = stripComments(read(FILES.list));
  const toolbar = functionBody(list, 'toolBarRender=');
  check(
    'TaskListView：工具栏行还在（toolBarRender）',
    toolbar !== null,
    'toolBarRender 不见了 ⇒ 切换器没有落点',
  );
  check(
    'TaskListView：工具栏行里渲染了 <TaskViewSwitcher',
    toolbar !== null && toolbar.includes('<TaskViewSwitcher'),
    '工具栏行里没有切换器 ⇒ 又跑回工作台上那一行了',
  );
  if (toolbar !== null) {
    const createIndex = toolbar.indexOf('key="create"');
    const switcherIndex = toolbar.indexOf('<TaskViewSwitcher');
    check(
      'TaskListView：切换器在「新增」按钮**之后**（= 那一行里最靠右 · 齿轮左边）',
      createIndex !== -1 && switcherIndex > createIndex,
      '切换器不在「新增」之后 ⇒ 它不是「贴右」（ProTable 的 3 个图标固定在最右，只能到它左边）',
    );
    check(
      'TaskListView：切换器拿到了当前视图与切视图的回调',
      toolbar.includes('value={view}') && toolbar.includes('onChange={onViewChange}'),
      '切换器没接上 view / onViewChange ⇒ 选中项不对 / 点了没反应',
    );
    /*
      ⚠️ **#358 追加**：「贴右」的**前提**是切换器**紧挨着**最右那 3 个图标
      ⇒ ⇒ 它必须是 `toolBarRender` 里的**最后一个**（后面再挂别的 ⇒ 它就不贴右了）。
    */
    const afterSwitcher = toolbar.slice(switcherIndex);
    // 找切换器这个元素的**结尾**（自闭合 `/>` 或显式闭合 `</TaskViewSwitcher>`）
    const selfClose = afterSwitcher.indexOf('/>');
    const closeTag = afterSwitcher.indexOf('</TaskViewSwitcher>');
    let restAfterSwitcher = afterSwitcher;
    if (selfClose !== -1 && (closeTag === -1 || selfClose < closeTag)) {
      restAfterSwitcher = afterSwitcher.slice(selfClose + 2);
    } else if (closeTag !== -1) {
      restAfterSwitcher = afterSwitcher.slice(
        closeTag + '</TaskViewSwitcher>'.length,
      );
    }
    check(
      'TaskListView：切换器是工具栏行里的**最后一个**（紧挨着最右那 3 个图标）',
      !restAfterSwitcher.includes('<'),
      '切换器后面还挂着别的元素 ⇒ 它不紧挨着那 3 个图标 ⇒ 贴右的口径变了',
    );
    /*
      ⚠️ **#358 追加**：那 3 个图标（⟳ 刷新 · ⚙ 表格密度 · ⚙ 列设置 ≈ 88px）
      是 ProTable `options` 的**默认值** ⇒ ⇒ 不许在本页改 `options`
      （关掉哪一个 ⇒ 「最右」的上限就变了 ⇒ 口径要重新评估）。
      ⚠️ 只认 **JSX 属性**的写法 `options={…}`（普通变量的 `options = …` 不算）。
    */
    check(
      'TaskListView：没有改 ProTable 的 options（那 3 个默认图标还在 ⇒ 「贴右」的上限还在）',
      !/\boptions\s*=\s*\{/.test(list),
      '改了 ProTable 的 options ⇒ 工具栏行最右那几个图标变了 ⇒ 「齿轮左边 ≈ 88px」的口径要重新评估',
    );
  }
}

/**
 * 取「embedded 分支」的源码（`if (embedded)` 之后、`<ProCard` 之前）。
 *
 * ⚠️ **为什么要按分支切**：issue #336 之后，看板/甘特**有两种外皮**——
 *   独立页用 `ProCard`（切换器在它的 `extra` 里），详情页的页签**不用**
 *   ⇒ ⇒ 「切换器在不在 `ProCard` 的 `extra` 里」这句话**只对其中一个场景成立**。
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

// ───────────────────── ③ 看板 / 甘特：切换器在卡片标题行右侧 ─────────────────────
console.log('③ 看板 / 甘特：切换器仍然可见可点（切过去回得来）');
for (const [label, file] of [
  ['TaskBoard', FILES.board],
  ['TaskGantt', FILES.gantt],
]) {
  const source = stripComments(read(file));
  /*
    ⚠️ **#336 之后这条只管「独立页那种外皮」**（有白卡的那种）：
    详情页的页签里没有那张 ProCard ⇒ 切换器改落在自己那一行里
    ⇒ ⇒ 下面两条断言钉「详情页那种外皮里也有切换器」。
  */
  const cardBranch = source.slice(source.indexOf('<ProCard'));
  check(
    `${label}：独立页那种外皮里，切换器在 ProCard 的 extra（标题行右侧）`,
    /extra=\{<TaskViewSwitcher/.test(cardBranch),
    '切换器不在 ProCard 的 extra 里 ⇒ 切到这个视图就回不来了',
  );
  check(
    `${label}：切换器拿到了当前视图与切视图的回调`,
    source.includes('value={view}') && source.includes('onChange={onViewChange}'),
    '切换器没接上 view / onViewChange ⇒ 选中项不对 / 点了没反应',
  );
  /*
    ⚠️ **#336 追加**：详情页那种外皮里**也**得有切换器（否则切过去回不来）。
  */
  const embedded = embeddedBranch(source);
  check(
    `${label}：详情页那种外皮（embedded）里也有切换器（切过去回得来）`,
    embedded !== null && embedded.includes('<TaskViewSwitcher'),
    'embedded 分支里没有切换器 ⇒ 详情页里切到看板/甘特就回不来了',
  );
  check(
    `${label}：详情页那种外皮（embedded）里，切换器也接上了 view / onViewChange`,
    embedded !== null &&
      embedded.includes('value={view}') &&
      embedded.includes('onChange={onViewChange}'),
    'embedded 分支里的切换器没接上 view / onViewChange ⇒ 选中项不对 / 点了没反应',
  );
}

// ───────────────────── ④ 工作台不再自己渲染切换器 ─────────────────────
console.log('④ 工作台：不再自己渲染切换器（页面上只有一个切换器）');
{
  const workspace = stripComments(read(FILES.workspace));
  check(
    'TaskWorkspace：不再渲染 <Segmented（切换器搬进各个视图了）',
    !workspace.includes('<Segmented'),
    '工作台里还有 Segmented ⇒ 页面上有两个切换器 ⇒ 用户不知道该点哪个',
  );
  /*
    ⚠️ **issue #562**：`parseTaskView` **不再产出 `'tree'`**
    ⇒ 旧深链接 `?view=tree` **兜底落到「列表」**（不报错、不白屏）。
  */
  check(
    "TaskWorkspace：parseTaskView 不再产出 'tree'（旧深链接兜底落列表）",
    !/parseTaskView[\s\S]{0,400}?'tree'/.test(workspace),
    "parseTaskView 还认 'tree' ⇒ 树视图又回来了（issue #562 要求树结构并进列表）",
  );
  check(
    "TaskWorkspace：parseTaskView 认 'list' / 'board' / 'gantt'",
    /parseTaskView[\s\S]{0,400}?'list'/.test(workspace) &&
      /parseTaskView[\s\S]{0,400}?'board'/.test(workspace) &&
      /parseTaskView[\s\S]{0,400}?'gantt'/.test(workspace),
    "parseTaskView 认不出某个视图 ⇒ 切不过去",
  );
  check(
    'TaskWorkspace：不再挂树视图（TaskTreeView 已删 · 树结构并进列表视图）',
    !workspace.includes('TaskTreeView'),
    '工作台里还挂 TaskTreeView ⇒ 那个组件已被 issue #562 删掉了',
  );
  for (const [label, tag] of [
    ['列表', 'TaskListView'],
    ['看板', 'TaskBoard'],
    ['甘特', 'TaskGantt'],
  ]) {
    check(
      `TaskWorkspace：${label}视图接到了 view / onViewChange`,
      new RegExp(
        `<${tag}[\\s\\S]{0,200}?view=\\{view\\}[\\s\\S]{0,200}?onViewChange=\\{changeView\\}`,
      ).test(workspace),
      `${label}视图没拿到 view / onViewChange ⇒ 切换器不知道当前是哪个视图`,
    );
    /*
      ⚠️ **#336 追加**：工作台要把「嵌在详情页页签里」这个标记**传给三个视图**
      ⇒ 否则详情页里它们不知道该不套白卡（⇒ 详情页又有白卡了）。
    */
    check(
      `TaskWorkspace：${label}视图接到了 embedded（详情页里不套白卡）`,
      new RegExp(`<${tag}[\\s\\S]{0,300}?embedded=\\{embedded\\}`).test(workspace),
      `${label}视图没拿到 embedded ⇒ 详情页里它还会套白卡 ⇒ 三个视图不一致`,
    );
  }
}

// ───────────────────── ⑤ 切视图不重新取数 ─────────────────────
console.log('⑤ 切视图：只改 URL，不重新取数');
{
  const workspace = stripComments(read(FILES.workspace));
  const changeView = functionBody(workspace, 'const changeView =');
  check(
    'TaskWorkspace：切视图走 setSearchParams（只改 URL）',
    changeView !== null && changeView.includes('setSearchParams'),
    '切视图没有走 setSearchParams',
  );
  check(
    'TaskWorkspace：切视图不重新取数（没有 refetch / reload / fetch）',
    changeView !== null &&
      !changeView.includes('refetch') &&
      !changeView.includes('reload') &&
      !changeView.includes('fetch'),
    '切视图里出现了取数调用 ⇒ 切一次视图发一次请求（老症状）',
  );
}

// ───────────────────── ⑥ 列表视图 = 树形表格（issue #562） ─────────────────────
console.log('⑥ 列表视图：树结构并进列表（可展开的树形表格 · 默认展开）');
{
  const list = stripComments(read(FILES.list));
  const tree = stripComments(read(FILES.tree));

  check(
    'TaskListView：复用了组树的纯函数（buildTaskTree / flattenTaskTree）',
    list.includes('buildTaskTree') && list.includes('flattenTaskTree'),
    '列表视图没有用 buildTaskTree / flattenTaskTree ⇒ 树结构不是按父子层级渲染的',
  );
  check(
    'buildTaskTree：还在（组树逻辑只有一份，列表与提示共用）',
    tree.includes('export function buildTaskTree') &&
      tree.includes('export function flattenTaskTree'),
    '组树的纯函数不见了 ⇒ 列表视图的树结构没了依据',
  );
  /*
    ⚠️ **顺序不能反**：**先过滤 → 再组树**
    ⇒ 树里看到的行集合 == 过滤后的任务集合（一条不少）。
  */
  const filterIndex = list.indexOf('filterTasks(dataset.tasks)');
  const treeIndex = list.indexOf('buildTaskTree(');
  check(
    'TaskListView：先过滤、再组树（filterTasks 在 buildTaskTree 之前）',
    filterIndex !== -1 && treeIndex !== -1 && filterIndex < treeIndex,
    '组树在过滤之前 ⇒ 树里看到的行 ≠ 过滤后的任务集合',
  );
  check(
    'TaskListView：组树用的是**过滤后**的那一批（buildTaskTree(visibleTasks)）',
    /buildTaskTree\(visibleTasks\)/.test(list),
    'buildTaskTree 没吃过滤后的数据 ⇒ 顺序反了',
  );
  /* 展开 / 收起：默认全部展开（收起的 key 初始是空集） */
  check(
    'TaskListView：有展开 / 收起的交互（task-tree-toggle + 收起状态）',
    list.includes('task-tree-toggle') && list.includes('collapsedKeys'),
    '列表视图里没有展开 / 收起 ⇒ 树形表格不能收起',
  );
  check(
    'TaskListView：默认全部展开（收起的 key 初始为空集）',
    /useState<Set<string>>\(\s*\(\)\s*=>\s*new Set\(\)/.test(list),
    '收起的 key 初始不是空集 ⇒ 默认不是「全部展开」',
  );
  /*
    ⚠️ **issue #609**：树形列表的展开 / 收起图标换成里程碑同款的 `+` / `-` 方框
    （折叠 = PlusSquareOutlined · 展开 = MinusSquareOutlined）
    ⇒ **只换图标** ⇒ 旧的箭头图标（RightOutlined / DownOutlined）不许再当树形开关用。
  */
  check(
    'TaskListView：树形开关用里程碑同款的 `+` / `-` 方框图标（issue #609）',
    list.includes('PlusSquareOutlined') &&
      list.includes('MinusSquareOutlined') &&
      /expanded \? <MinusSquareOutlined \/> : <PlusSquareOutlined \/>/.test(
        list,
      ),
    '树形开关的图标不是里程碑同款的 `+` / `-` 方框 ⇒ 两处视觉不一致',
  );
  check(
    'TaskListView：树形开关不再用旧箭头图标（RightOutlined / DownOutlined）',
    !list.includes('RightOutlined') && !list.includes('DownOutlined'),
    '旧的箭头图标还在 ⇒ 树形开关的样式可能回退了',
  );
  /* 三条「不静默」提示（#492 的口径不许丢） */
  for (const [label, testid] of [
    ['层级超过 3 层', 'task-tree-depth-warning'],
    ['孤儿任务当根', 'task-tree-orphan-warning'],
    ['父子成环当根', 'task-tree-cycle-warning'],
  ]) {
    check(
      `TaskListView：保留了「${label}」的提示（${testid}）`,
      list.includes(testid),
      `提示不见了 ⇒ ${label}变成静默的`,
    );
  }
  /* 树形表格不分页 */
  check(
    'TaskListView：不分页（树形表格不分页 · pagination={false}）',
    /pagination=\{false\}/.test(list),
    '还在分页 ⇒ 分页器只数根节点却渲染整棵树 ⇒ 会数错',
  );
  /* 独立组件不许复活 */
  check(
    'TaskTreeView.tsx：已删除（不再有独立的「树视图」组件）',
    !fs.existsSync(path.join(ROOT, 'frontend/src/components/pm/task/TaskTreeView.tsx')),
    'TaskTreeView.tsx 又回来了 ⇒ 树视图变成第 4 个视图了',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 任务页视图切换器位置的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 任务页视图切换器位置的验收断言全部通过（${passed} 项）`);
