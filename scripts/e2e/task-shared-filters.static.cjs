/**
 * **搜索与筛选跨视图共享**（issue #418）的验收断言 —— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这次改造把筛选状态从 `TaskListView` **内部**提升到**三个视图之上**，
 * 并让三个视图都走**同一份** `filterTasks`。这两件事都是**结构性的**
 * —— 改回去不会有编译错误，只会有体验回退（「切视图条件丢了」
 * 「两个视图筛出来的不一样」）⇒ 靠肉眼看不出来 ⇒ 用一个脚本钉死。
 *
 * 钉死的六条：
 * 1. 共享 hook 存在（`useSharedTaskFilters`）⇒ 状态有一处归属；
 * 2. `TaskWorkspace` 挂着 Provider ⇒ 三个视图真的在它下面；
 * 3. 三个视图都从**共享 hook** 取筛选状态（不许各建各的）；
 * 4. 三个视图都走**同一份** `filterTasks`（不许两处各写一套过滤）；
 * 5. 甘特**没有**残留的「按项目筛选」下拉（能力并进筛选面板）；
 * 6. `filterTasks.ts` **一行未改**（筛选语义照后端，不动）。
 *
 * 用法：
 *   node scripts/e2e/task-shared-filters.static.cjs
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 本单涉及的实现文件（相对仓根）。 */
const FILES = {
  workspace: 'frontend/src/components/pm/task/TaskWorkspace.tsx',
  shared: 'frontend/src/components/pm/task/useSharedTaskFilters.tsx',
  params: 'frontend/src/components/pm/task/taskFilterParams.ts',
  list: 'frontend/src/components/pm/task/TaskListView.tsx',
  gantt: 'frontend/src/components/pm/task/TaskGantt.tsx',
  board: 'frontend/src/components/pm/task/TaskBoard.tsx',
  toolbar: 'frontend/src/components/pm/task/TaskToolbar.tsx',
  toolbarProps: 'frontend/src/components/pm/task/useTaskToolbarProps.ts',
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

/** 归一化换行符（CRLF → LF）。 */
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

/** 去掉源码里的注释（行注释 + 块注释）。 */
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

// ───────────────────────────── ① 共享 hook 存在 ─────────────────────────────
console.log('① 共享筛选状态有一处归属（useSharedTaskFilters）');
{
  const shared = read(FILES.shared);
  const code = stripComments(shared);
  check(
    'useSharedTaskFilters.tsx：导出 SharedTaskFiltersProvider',
    code.includes('export function SharedTaskFiltersProvider'),
    '少了 Provider',
  );
  check(
    'useSharedTaskFilters.tsx：导出 useSharedTaskFilters（视图取它的入口）',
    code.includes('export function useSharedTaskFilters'),
    '少了取状态的 hook',
  );
  check(
    'useSharedTaskFilters.tsx：Provider 里用 useTaskFilters（条件状态只有一份）',
    code.includes('useTaskFilters('),
    'Provider 没有用 useTaskFilters',
  );
  check(
    'useSharedTaskFilters.tsx：暴露**唯一**的过滤入口 filterTasks',
    code.includes('filterTasks(tasks: TaskOut[])') ||
      code.includes('filterTasks(tasks: TaskOut[])'),
    '没有暴露绑定了共享条件的 filterTasks',
  );
  check(
    'useSharedTaskFilters.tsx：过滤用的是 filterTasks.ts 那一份（不另写一套）',
    /import\s+\{\s*filterTasks\s*\}/.test(code) &&
      code.includes("from './filterTasks'"),
    '没有从 ./filterTasks 引入',
  );
}

// ───────────────────────────── ② Provider 挂在工作台 ─────────────────────────────
console.log('② Provider 挂在 TaskWorkspace 上（三个视图之上）');
{
  const workspace = read(FILES.workspace);
  const code = stripComments(workspace);
  check(
    'TaskWorkspace：渲染 <SharedTaskFiltersProvider',
    code.includes('<SharedTaskFiltersProvider'),
    '工作台没有挂 Provider',
  );
  check(
    'TaskWorkspace：从 URL 解析初始条件（刷新后条件还在）',
    code.includes('parseTaskFilterParams('),
    '没有解析 URL 上的筛选参数',
  );
  check(
    'TaskWorkspace：把已生效条件写回 URL（writeTaskFilterParams）',
    code.includes('writeTaskFilterParams('),
    '没有写回 URL',
  );
  check(
    'TaskWorkspace：切视图时保留别的参数（筛选条件跟着走）',
    // ⚠️ 允许两种写法：`searchParams`（这一轮渲染闭包里的那份）
    //    与 `searchParamsRef.current`（最新的一份 · 切视图前刚改过筛选条件时更稳）
    code.includes('new URLSearchParams(searchParams') &&
      code.includes("params.set('view'"),
    '切视图没有复制现有参数',
  );
}

// ───────────────────────────── ③ 三个视图都取共享状态 ─────────────────────────────
console.log('③ 三个视图都从共享 hook 取筛选状态');
{
  for (const [label, rel] of [
    ['列表', FILES.list],
    ['甘特', FILES.gantt],
    ['看板', FILES.board],
  ]) {
    const code = stripComments(read(rel));
    check(
      `${label}视图：从 useSharedTaskFilters 取共享状态`,
      code.includes('useSharedTaskFilters'),
      '没有用共享 hook（自己建了一份 state ⇒ 切视图就丢条件）',
    );
    check(
      `${label}视图：不再自己调 useTaskFilters（条件不许有第二份）`,
      !/useTaskFilters\(/.test(code),
      '视图里还有 useTaskFilters( ⇒ 状态有第二份',
    );
  }
}

// ───────────────────────────── ④ 三个视图都走同一份 filterTasks ─────────────────────────────
console.log('④ 过滤只走同一份 filterTasks（三个视图共用）');
{
  const shared = read(FILES.shared);
  const list = stripComments(read(FILES.list));
  const gantt = stripComments(read(FILES.gantt));
  const board = stripComments(read(FILES.board));

  check(
    '共享 hook：绑定共享条件的那一份 filterTasks 在这里',
    /filterTasks\(tasks, params\)/.test(stripComments(shared)),
    '共享 hook 里没有绑定 params 的 filterTasks',
  );
  check(
    '列表视图：用共享的那份 filterTasks 过滤（不自己再筛一遍）',
    /*
      ⚠️ **issue #562 改的口径**：列表视图改成「**先过滤 → 再组树**」
      ⇒ 过滤发生在**渲染期**（`filterTasks(dataset.tasks)`）
      ⇒ 而不是在 `request` 回调里切片（分页已经去掉了）。
      ⇒ 两种写法都算数，但**不许**直接引 `./filterTasks`（那就成第二份筛选了）。
    */
    (/filterTasks\(\s*dataset\.tasks\s*\)/.test(list) ||
      /filterTasksRef\.current\(/.test(list)) &&
      !/import\s*\{\s*filterTasks\s*\}\s*from\s*'\.\/filterTasks'/.test(list),
    '列表视图没有走共享的 filterTasks（或直接引了 filterTasks.ts）',
  );
  check(
    '甘特视图：把共享的那份 filterTasks 传给数据 hook',
    gantt.includes('filter: filterTasks'),
    '甘特没有把共享过滤传下去',
  );
  check(
    '看板视图：把共享的那份 filterTasks 传给数据 hook',
    board.includes('filter: filterTasks'),
    '看板没有把共享过滤传下去',
  );
  check(
    '数据 hook（useGanttTasks）：收下 filter 并用它收窄',
    stripComments(read('frontend/src/components/pm/task/useGanttTasks.ts')).includes(
      'filter',
    ),
    'useGanttTasks 没有 filter 参数',
  );
  check(
    '数据 hook（useBoardColumns）：收下 filter 并用它收窄',
    stripComments(
      read('frontend/src/components/pm/task/useBoardColumns.ts'),
    ).includes('filter'),
    'useBoardColumns 没有 filter 参数',
  );
}

// ───────────────────────────── ⑤ 同款面板 + 甘特没有残留下拉 ─────────────────────────────
console.log('⑤ 甘特接入同款面板，且「按项目筛选」下拉没了');
{
  const gantt = read(FILES.gantt);
  const ganttCode = stripComments(gantt);
  const board = stripComments(read(FILES.board));
  const toolbarProps = stripComments(read(FILES.toolbarProps));

  check(
    '甘特视图：渲染 <TaskToolbar（与列表同一个组件）',
    ganttCode.includes('<TaskToolbar'),
    '甘特没有用 TaskToolbar',
  );
  check(
    '看板视图：渲染 <TaskToolbar（与列表同一个组件）',
    board.includes('<TaskToolbar'),
    '看板没有用 TaskToolbar',
  );
  check(
    '工具栏 props 走同一个 helper（三个视图接法一致）',
    toolbarProps.includes('export function useTaskToolbarProps'),
    '少了 useTaskToolbarProps',
  );
  check(
    '甘特视图：**没有**「按项目筛选」下拉（验收标准第 5 条）',
    !ganttCode.includes('按项目筛选'),
    '甘特里还留着「按项目筛选」',
  );
  check(
    '甘特视图：不再有那个下拉的 state（filterProjectId）',
    !ganttCode.includes('filterProjectId'),
    '甘特里还留着 filterProjectId',
  );
  check(
    '筛选面板里有「所属项目」（那个能力并进来了）',
    read('frontend/src/components/pm/task/TaskFilterPopover.tsx').includes(
      'filter-project',
    ),
    '筛选面板里没有「所属项目」',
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
    `❌ 跨视图共享筛选的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 跨视图共享筛选的验收断言全部通过（${passed} 项）`);
