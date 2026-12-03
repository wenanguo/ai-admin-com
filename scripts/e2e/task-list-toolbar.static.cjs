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
    /filterTasks\(/.test(list),
    'requestLocal 里没有 filterTasks(',
  );
}

// ───────────────────────────── ② 工具栏三个控件 ─────────────────────────────
console.log('② 工具栏：搜索框 + 查询 + 筛选');
{
  const toolbar = read(FILES.toolbar);
  for (const testId of ['task-search-input', 'task-query-button']) {
    check(`TaskToolbar：${testId}`, toolbar.includes(testId), '少了这个控件');
  }
  check(
    'TaskToolbar：工具栏里挂着筛选面板（面板里才是「筛选」按钮）',
    toolbar.includes('<TaskFilterPopover'),
    '工具栏里没有 TaskFilterPopover',
  );
  check('TaskToolbar：搜索框 allowClear（有「×」）', toolbar.includes('allowClear'));
  check(
    'TaskToolbar：回车即查询（onPressEnter）',
    toolbar.includes('onPressEnter'),
  );
  check(
    'TaskToolbar：点「×」走 onClearKeyword（清掉已生效的关键词）',
    toolbar.includes('onClear={onClearKeyword}'),
    '搜索框没有把 onClear 接上',
  );
  check(
    'TaskToolbar：点「查询」走 onQuery',
    toolbar.includes('onClick={onQuery}'),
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
