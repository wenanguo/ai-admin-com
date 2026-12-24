/**
 * 任务列表「搜索与筛选收进工具栏」的验收断言（issue #246）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这次改造把任务列表的搜索与筛选从 **ProTable 自带的查询表单**搬到了表格上方的
 * 一行工具栏（`[🔍 搜索框] [查询] [筛选]`）。验收标准里有两条是**「不许回退」**的：
 *
 * 1. **查询表单不许回来**（`.ant-pro-query-filter` 那一整块）——
 *    它一回来，页面就变成「上面一整块表单 + 下面一行工具栏」，白改；
 * 2. **筛选语义不许另起一套** —— 仍由 `filterTasks` 决定（LIKE 字段大小写不敏感包含，
 *    其余严格相等）⇒ `filterTasks.ts` **一行未改**。
 *
 * 这两条都是**结构性的**（改回去不会有编译错误，只会有体验回退）⇒ 靠肉眼看不出来
 * ⇒ 用一个脚本钉死。
 *
 * 用法：
 *   node scripts/e2e/task-list-toolbar.static.cjs
 *
 * ⚠️ 第 ⑦ 条需要 git 历史（拿基线分支的 `filterTasks.ts` 做比对）
 *    ⇒ 没有历史时**跳过**（只警告，不失败）。
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 任务列表的实现文件（相对仓根）。 */
const FILES = {
  list: 'frontend/src/components/pm/task/TaskListView.tsx',
  toolbar: 'frontend/src/components/pm/task/TaskToolbar.tsx',
  popover: 'frontend/src/components/pm/task/TaskFilterPopover.tsx',
  filters: 'frontend/src/components/pm/task/useTaskFilters.ts',
  assignee: 'frontend/src/components/pm/columns/assigneeOptions.ts',
  columns: 'frontend/src/components/pm/columns/task.tsx',
  /** 语义护栏：一行未改 */
  guard: 'frontend/src/components/pm/task/filterTasks.ts',
  /**
   * 四个列表页的搜索框（issue #342 ⇒ **统一**成了 `Input.Search` 形态）。
   *
   * ⚠️ 形态一致这件事**只能跨页断言** ⇒ 放在这里（任务列表是四个页面里
   *    最老的那一个）⇒ 别的三个页面的脚本各自断言「自己那一页的形态」。
   */
  siblings: {
    项目: 'frontend/src/components/pm/project/ProjectToolbar.tsx',
    里程碑: 'frontend/src/components/pm/milestone/MilestoneToolbar.tsx',
    风险: 'frontend/src/components/pm/risk/RiskToolbar.tsx',
  },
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

/** 找基线分支（拿来做「语义护栏没动过」的比对）。找不到 ⇒ null。 */
function findBaseRef() {
  const candidates = [];
  if (process.env.GITHUB_BASE_REF)
    candidates.push(`origin/${process.env.GITHUB_BASE_REF}`);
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

/**
 * 去掉源码里的注释（行注释 + 块注释）。
 *
 * ⚠️ 必须去：注释里写着「不要再挂 `onPressEnter`」之类的话（提醒人别这么写）
 *    不该被当成真代码。
 */
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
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

// ───────────────────────────── ① 查询表单不许回来 ─────────────────────────────
console.log('① 任务列表不再用 ProTable 自带的查询表单');
{
  const list = read(FILES.list);
  check(
    'TaskListView：search={false}（查询表单那一整块关掉）',
    /search=\{false\}/.test(list),
    '没找到 search={false}',
  );
  check(
    'TaskListView：工具栏里渲染 <TaskToolbar',
    list.includes('<TaskToolbar'),
    'toolBarRender 里没有 TaskToolbar',
  );
  check(
    'TaskListView：已生效条件经 params 传进 request',
    /params=\{\{\s*\.\.\.filters\.params/.test(list),
    'params 里没有 …filters.params',
  );
  check(
    'TaskListView：本地切片仍走 filterTasks（筛选语义只有这一份）',
    /filterTasks/.test(list),
    'requestLocal 里没有 filterTasks',
  );
  check(
    'TaskListView：走的是**共享的那一份** filterTasks（issue #418）',
    /*
      ⚠️ **issue #562 改的口径**：列表视图改成「先过滤 → 再组树」
      ⇒ 过滤发生在**渲染期**（`filterTasks(dataset.tasks)`）
      ⇒ 而不是在 `request` 回调里切片（分页已经去掉了）。
      ⇒ 两种写法都算数，但**不许**直接引 `./filterTasks`（那就成第二份筛选了）。
    */
    (/filterTasks\(\s*dataset\.tasks\s*\)/.test(list) ||
      /filterTasksRef\.current\(/.test(list)) &&
      !/import\s*\{\s*filterTasks\s*\}\s*from\s*'\.\/filterTasks'/.test(list),
    '没有用共享的 filterTasks ⇒ 列表与甘特各筛一遍',
  );
}

// ───────────────────────────── ② 工具栏：Input.Search 形态 ─────────────────────────────
console.log('② 工具栏：搜索框（Input.Search · 右侧放大镜）+ 筛选');
{
  const toolbar = read(FILES.toolbar);
  /*
    ⚠️ **断言看的是「代码」不是「注释」**（issue #342）：
    工具栏的注释里写着「不要再挂 `onPressEnter`」之类的话 ⇒ 不去注释
    ⇒ 那些话会被当成真代码 ⇒ 断言就假红了。
  */
  const code = stripComments(toolbar);

  for (const testId of ['task-search-input', 'task-search-button']) {
    check(`TaskToolbar：${testId}`, code.includes(testId), '少了这个控件');
  }
  check(
    'TaskToolbar：独立的「查询」按钮**没有**了（职责归右侧那个放大镜）',
    !code.includes('task-query-button'),
    '「查询」按钮还在',
  );
  check(
    'TaskToolbar：用的是 Input.Search（不是 Input）',
    /<Input\.Search\b/.test(code),
    '还在用 <Input>',
  );
  check(
    'TaskToolbar：显式传了 enterButton（antd 默认 false ⇒ 默认**没有**按钮）',
    code.includes('enterButton'),
    '没传 enterButton',
  );
  check(
    'TaskToolbar：左侧**没有**放大镜图标（prefix）',
    !/prefix\s*=\s*\{\s*<SearchOutlined/.test(code),
    '还留着 prefix={<SearchOutlined />}',
  );
  check('TaskToolbar：搜索框 allowClear（有「×」）', code.includes('allowClear'));
  check(
    'TaskToolbar：回车 / 点右侧放大镜即查询（onSearch）',
    code.includes('onSearch'),
    '搜索框没有把 onSearch 接上',
  );
  check(
    'TaskToolbar：点「×」按 source 分流（**只**清空，不查询）',
    code.includes("source === 'clear'") && code.includes('onClearKeyword()'),
    'onSearch 里没有按 source 分流 ⇒ 点「×」会既清空又查询（破坏 #246 的语义）',
  );
  check(
    'TaskToolbar：**没有**再挂 onPressEnter（antd 自己会转到 onSearch ⇒ 回车会查两次）',
    !code.includes('onPressEnter'),
    '还挂着 onPressEnter',
  );
  check(
    'TaskToolbar：**没有**再挂 onClear（antd 自己会转到 onSearch ⇒ 「×」会清两次）',
    !/onClear\s*=/.test(code),
    '还挂着 onClear',
  );
  check(
    'TaskToolbar：工具栏里挂着筛选面板（「筛选」按钮仍在）',
    code.includes('<TaskFilterPopover'),
    '工具栏里没有 TaskFilterPopover',
  );
  check(
    'TaskToolbar：搜索框宽 260（输入区不比改前的 220 窄）',
    /width:\s*260/.test(code),
    '宽度不是 260',
  );
}

// ───────────────────────────── ③ 筛选面板五个字段 ─────────────────────────────
console.log('③ 筛选面板：五个字段 + 重置/确定');
{
  const popover = read(FILES.popover);
  check(
    'TaskFilterPopover：task-filter-button（「筛选」按钮）',
    popover.includes('task-filter-button'),
    '少了这个控件',
  );
  for (const field of [
    'filter-status',
    'filter-priority',
    'filter-type',
    'filter-project',
    'filter-assignee',
  ]) {
    check(`TaskFilterPopover：${field}`, popover.includes(field), '少了这个字段');
  }
  check('TaskFilterPopover：点「确定」应用条件', popover.includes('filter-apply'));
  check('TaskFilterPopover：点「重置」清条件', popover.includes('filter-reset'));
  check(
    'TaskFilterPopover：处理人远程搜索失败时返回空候选（不崩）',
    /searchAssigneeOptions[\s\S]*?catch\s*\{[\s\S]*?return \[\];/.test(popover),
    '没有「失败 ⇒ 空候选」的兜底',
  );
}

// ───────────────────────────── ④ 生效时机 ─────────────────────────────
console.log('④ 生效时机：草稿 / 已生效 两段');
{
  const filters = read(FILES.filters);
  const reset = functionBody(filters, 'const reset = useCallback');
  check('useTaskFilters：有 reset（重置）', reset !== null);
  check(
    'useTaskFilters：reset 同时清草稿与已生效（立即生效）',
    reset !== null &&
      reset.includes('setDraft(EMPTY)') &&
      reset.includes('setApplied(EMPTY)'),
    'reset 没有把草稿与已生效一起清',
  );

  const clear = functionBody(filters, 'const clearKeyword = useCallback');
  check(
    'useTaskFilters：清空搜索框同时清掉已生效的关键词',
    clear !== null &&
      clear.includes("setKeyword('')") &&
      clear.includes("setAppliedKeyword('')"),
    'clearKeyword 没有把已生效的关键词一起清',
  );
}

// ───────────────────────────── ⑤ 负责人候选共用 ─────────────────────────────
console.log('⑤ 负责人候选：列与筛选面板共用同一个加载函数');
{
  const assignee = read(FILES.assignee);
  const columns = read(FILES.columns);
  const popover = read(FILES.popover);
  check(
    'assigneeOptions：导出 loadAssigneeOptions',
    assignee.includes('export async function loadAssigneeOptions'),
  );
  check(
    'columns/task.tsx：用共用函数取负责人候选',
    columns.includes('loadAssigneeOptions'),
    '列还在自己写一份',
  );
  check(
    'TaskFilterPopover：用共用函数取负责人候选',
    popover.includes('loadAssigneeOptions'),
    '面板还在自己写一份',
  );
}

// ───────────────────────────── ⑥ 语义护栏 ─────────────────────────────
console.log('⑥ 语义护栏：filterTasks.ts 一行未改');
{
  const baseRef = findBaseRef();
  if (!baseRef) {
    console.log('  ⚠ 找不到基线分支（git 历史不可用）⇒ 跳过本项（只警告，不失败）');
  } else {
    const baseText = gitShow(baseRef, FILES.guard);
    if (baseText === null) {
      console.log(`  ⚠ ${FILES.guard}：基线分支没有这个文件 ⇒ 跳过`);
    } else {
      check(
        `${FILES.guard}：与 ${baseRef} 逐字相同（筛选语义没动）`,
        normalizeEol(baseText) === normalizeEol(read(FILES.guard)),
        '这个文件被改了 ⇒ 筛选语义可能变了',
      );
    }
  }
}

// ───────────────────────────── ⑦ 四个列表页的搜索框形态一致 ─────────────────────────────
console.log('⑦ 四个列表页的搜索框形态一致（issue #342）');
{
  /**
   * 取搜索框的「形态签名」：用什么组件 / 有没有按钮 / 左侧有没有图标 /
   * 怎么分流 / 多宽。
   *
   * ⚠️ 只看**代码**（去注释）⇒ 注释里的话不算。
   */
  const shape = (source) => {
    const code = stripComments(source);
    return JSON.stringify({
      组件: /<Input\.Search\b/.test(code) ? 'Input.Search' : 'Input',
      右侧按钮: code.includes('enterButton'),
      左侧图标: /prefix\s*=\s*\{\s*<SearchOutlined/.test(code),
      可清空: code.includes('allowClear'),
      走onSearch: code.includes('onSearch'),
      按source分流: code.includes("source === 'clear'"),
      宽度: (code.match(/width:\s*(\d+)/) ?? [])[1] ?? null,
    });
  };

  const taskShape = shape(read(FILES.toolbar));
  for (const [page, rel] of Object.entries(FILES.siblings)) {
    const other = shape(read(rel));
    check(
      `搜索框形态（${page}页）与任务页一致`,
      other === taskShape,
      `形态不一样：\n      任务页 ${taskShape}\n      ${page}页 ${other}`,
    );
  }
  // 四个页面的搜索框形态**不许**再退回老样子（左侧图标 / 独立「查询」按钮）
  const parsed = JSON.parse(taskShape);
  check(
    '四个页面的搜索框都是 Input.Search + 右侧按钮 + 左侧无图标 + 按 source 分流',
    parsed.组件 === 'Input.Search' &&
      parsed.右侧按钮 === true &&
      parsed.左侧图标 === false &&
      parsed.可清空 === true &&
      parsed.走onSearch === true &&
      parsed.按source分流 === true,
    `形态不对：${taskShape}`,
  );
  check(
    '四个页面的搜索框宽度一致（260）',
    parsed.宽度 === '260',
    `宽度不是 260：${parsed.宽度}`,
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 任务列表工具栏的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 任务列表工具栏的验收断言全部通过（${passed} 项）`);
