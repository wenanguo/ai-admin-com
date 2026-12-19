/**
 * 风险列表「搜索与筛选收进工具栏」的验收断言（issue #295）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这次改造把风险列表的搜索与筛选从 **ProTable 自带的查询表单**搬到了表格上方的
 * 一行工具栏（`[🔍 搜索框] [查询] [筛选]`）。验收标准里有五条是**「不许回退」**的：
 *
 * 1. **查询表单不许回来**（`.ant-pro-query-filter` 那一整块）——
 *    它一回来，页面就变成「上面一整块表单 + 下面一行工具栏」，白改；
 * 2. **筛选仍在后端跑**（风险列表是后端分页）⇒ 参数名照后端 API
 *    （`RiskListParams`：`title` / `project_id` / `category_code` / `status_code` /
 *    `owner_id`）⇒ **后端不用改**；
 * 3. **筛选字段不许多也不许少** —— 面板里**只有 4 个**
 *    （所属项目 / 分类 / 状态 / 负责人 = `columns/risk.tsx` 里没标 `search: false`
 *    的字段里除 `title`（= 关键词）之外的全部）；
 * 4. ⚠️ **页签限定的 `project_id` 不许丢**（丢了就会显示全部项目的风险）
 *    ⇒ 而且它**写在 params 的最后**（页签限定优先于筛选面板里选的「所属项目」）；
 * 5. ⚠️ **热力图格子的过滤不许丢**（`probability` / `impact`）——
 *    丢了热力图就不再过滤下面的列表。
 *
 * 这五条都是**结构性的**（改回去不会有编译错误，只会有体验回退）⇒ 靠肉眼看不出来
 * ⇒ 用一个脚本钉死。
 *
 * 用法：
 *   node scripts/e2e/risk-list-toolbar.static.cjs
 *
 * ⚠️ 第 ⑥ 组需要 git 历史（拿基线分支的文件做比对）
 *    ⇒ 没有历史时**跳过**（只警告，不失败）。
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 风险列表的实现文件（相对仓根）。 */
const FILES = {
  list: 'frontend/src/components/pm/risk/RiskListView.tsx',
  toolbar: 'frontend/src/components/pm/risk/RiskToolbar.tsx',
  popover: 'frontend/src/components/pm/risk/RiskFilterPopover.tsx',
  filters: 'frontend/src/components/pm/risk/useRiskFilters.ts',
  /** 语义护栏：列定义一行未改 */
  columns: 'frontend/src/components/pm/columns/risk.tsx',
  /** 边界护栏：已上线的任务列表 / 项目列表 / 里程碑列表一个字节都不许动 */
  taskToolbar: 'frontend/src/components/pm/task/TaskToolbar.tsx',
  taskPopover: 'frontend/src/components/pm/task/TaskFilterPopover.tsx',
  taskFilters: 'frontend/src/components/pm/task/useTaskFilters.ts',
  projectToolbar: 'frontend/src/components/pm/project/ProjectToolbar.tsx',
  projectPopover: 'frontend/src/components/pm/project/ProjectFilterPopover.tsx',
  projectFilters: 'frontend/src/components/pm/project/useProjectFilters.ts',
  milestoneToolbar: 'frontend/src/components/pm/milestone/MilestoneToolbar.tsx',
  milestonePopover:
    'frontend/src/components/pm/milestone/MilestoneFilterPopover.tsx',
  milestoneFilters:
    'frontend/src/components/pm/milestone/useMilestoneFilters.ts',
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

/** 找基线分支（拿来做「护栏文件没动过」的比对）。找不到 ⇒ null。 */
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

/**
 * 去掉注释（块注释 + 行注释）。
 *
 * ⚠️ 「面板里不许出现某个字段」这种断言要查的是**代码**，
 *    不是注释里那句「不许加 probability」⇒ 先把注释剥掉再查。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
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
console.log('① 风险列表不再用 ProTable 自带的查询表单');
{
  const list = read(FILES.list);
  check(
    'RiskListView：search={false}（查询表单那一整块关掉）',
    /search=\{false\}/.test(list),
    '没找到 search={false}',
  );
  check(
    'RiskListView：旧的 search={{ labelWidth: 80 }} 不许还在',
    !/search=\{\{/.test(list),
    '查询表单的配置还在',
  );
  check(
    'RiskListView：工具栏里渲染 <RiskToolbar',
    list.includes('<RiskToolbar'),
    'toolBarRender 里没有 RiskToolbar',
  );
  check(
    'RiskListView：「新增」按钮还在工具栏里（位置与权限不变）',
    list.includes("access.hasPermission('module_pm_risk:pm_risk:create')"),
    '「新增」的权限判断不见了',
  );
  check(
    'RiskListView：筛选仍走后端分页（request={requestRisks}）',
    list.includes('request={requestRisks}'),
    '取数不再走后端了 ⇒ 筛选语义变了',
  );
}

// ───────────────────────────── ② params 的合并 ─────────────────────────────
console.log('② params：已生效条件 + 热力图格子 + 页签限定，三个都在');
{
  const list = read(FILES.list);
  check(
    'RiskListView：已生效条件经 params 传进 request',
    /params=\{\{[\s\S]*?\.\.\.filters\.params/.test(list),
    'params 里没有 …filters.params',
  );
  check(
    'RiskListView：热力图格子的过滤还在（probability / impact）',
    list.includes('probability: cell.probability') &&
      list.includes('impact: cell.impact'),
    '热力图的过滤不见了 ⇒ 点格子不再过滤列表',
  );
  check(
    'RiskListView：页签限定的 project_id 仍然带着',
    list.includes('project_id: projectId'),
    'project_id 不见了 ⇒ 项目详情页的页签会显示全部项目的风险',
  );

  // ⚠️ **顺序**：页签限定的 project_id 必须写在最后 ⇒ 筛选面板顶不掉它
  const paramsAt = list.indexOf('params={{');
  const filtersAt = list.indexOf('...filters.params', paramsAt);
  const cellAt = list.indexOf('probability: cell.probability', paramsAt);
  const projectAt = list.indexOf('project_id: projectId', paramsAt);
  check(
    'RiskListView：页签限定的 project_id 写在 …filters.params **之后**（不被顶掉）',
    filtersAt !== -1 && projectAt !== -1 && projectAt > filtersAt,
    'params 里的展开顺序不对',
  );
  check(
    'RiskListView：热力图格子写在 …filters.params **之后**（不被顶掉）',
    filtersAt !== -1 && cellAt !== -1 && cellAt > filtersAt,
    'params 里的展开顺序不对',
  );
}

// ───────────────────────────── ③ 工具栏：Input.Search 形态 ─────────────────────────────
console.log('③ 工具栏：搜索框（Input.Search · 右侧放大镜）+ 筛选');
{
  const toolbar = read(FILES.toolbar);
  /*
    ⚠️ **断言看的是「代码」不是「注释」**（issue #342）：
    工具栏的注释里写着「不要再挂 `onPressEnter`」之类的话 ⇒ 不去注释
    ⇒ 那些话会被当成真代码 ⇒ 断言就假红了。
  */
  const code = stripComments(toolbar);

  for (const testId of ['risk-search-input', 'risk-search-button']) {
    check(`RiskToolbar：${testId}`, code.includes(testId), '少了这个控件');
  }
  check(
    'RiskToolbar：独立的「查询」按钮**没有**了（职责归右侧那个放大镜）',
    !code.includes('risk-query-button'),
    '「查询」按钮还在',
  );
  check(
    'RiskToolbar：用的是 Input.Search（不是 Input）',
    /<Input\.Search\b/.test(code),
    '还在用 <Input>',
  );
  check(
    'RiskToolbar：显式传了 enterButton（antd 默认 false ⇒ 默认**没有**按钮）',
    code.includes('enterButton'),
    '没传 enterButton',
  );
  check(
    'RiskToolbar：左侧**没有**放大镜图标（prefix）',
    !/prefix\s*=\s*\{\s*<SearchOutlined/.test(code),
    '还留着 prefix={<SearchOutlined />}',
  );
  check('RiskToolbar：搜索框 allowClear（有「×」）', code.includes('allowClear'));
  check(
    'RiskToolbar：回车 / 点右侧放大镜即查询（onSearch）',
    code.includes('onSearch'),
    '搜索框没有把 onSearch 接上',
  );
  check(
    'RiskToolbar：点「×」按 source 分流（**只**清空，不查询）',
    code.includes("source === 'clear'") && code.includes('onClearKeyword()'),
    'onSearch 里没有按 source 分流 ⇒ 点「×」会既清空又查询（破坏 #246 的语义）',
  );
  check(
    'RiskToolbar：**没有**再挂 onPressEnter（antd 自己会转到 onSearch ⇒ 回车会查两次）',
    !code.includes('onPressEnter'),
    '还挂着 onPressEnter',
  );
  check(
    'RiskToolbar：**没有**再挂 onClear（antd 自己会转到 onSearch ⇒ 「×」会清两次）',
    !/onClear\s*=/.test(code),
    '还挂着 onClear',
  );
  check(
    'RiskToolbar：工具栏里挂着筛选面板（「筛选」按钮仍在）',
    code.includes('<RiskFilterPopover'),
    '工具栏里没有 RiskFilterPopover',
  );
  check(
    'RiskToolbar：搜索框宽 260（输入区不比改前的 220 窄）',
    /width:\s*260/.test(code),
    '宽度不是 260',
  );
}

// ───────────────────────────── ④ 筛选面板：只有 4 个字段 ─────────────────────────────
console.log('④ 筛选面板：只有 4 个字段 + 重置/确定');
{
  const popover = read(FILES.popover);
  check(
    'RiskFilterPopover：risk-filter-button（「筛选」按钮）',
    popover.includes('risk-filter-button'),
    '少了这个控件',
  );
  for (const field of ['project', 'category', 'status', 'owner']) {
    check(
      `RiskFilterPopover：risk-filter-${field}（${field} 字段）`,
      popover.includes(`risk-filter-${field}`),
      '少了这个字段',
    );
  }
  const fieldCount = (popover.match(/<div data-testid="risk-filter-/g) ?? []).length;
  check(
    'RiskFilterPopover：面板里**只有**这 4 个筛选字段（不多）',
    // ⚠️ 只数**字段的包裹 div**（`<div data-testid="risk-filter-…">`）——
    //    「筛选」「确定」「重置」三个按钮也是这个前缀 ⇒ 不算字段。
    fieldCount === 4,
    `筛选字段的个数不是 4（是 ${fieldCount}）⇒ 字段范围变了`,
  );
  // ⚠️ 查**代码**（剥掉注释）—— 注释里那句「不许加 probability」不算命中
  const popoverCode = stripComments(popover);
  const setFields = Array.from(
    popoverCode.matchAll(/setField\('([^']+)'/g),
  ).map((match) => match[1]);
  check(
    'RiskFilterPopover：被设置的字段只有那 4 个（project_id / category_code / status_code / owner_id）',
    setFields.length === 4 &&
      ['project_id', 'category_code', 'status_code', 'owner_id'].every((key) =>
        setFields.includes(key),
      ),
    `面板里设置的字段是 ${JSON.stringify(setFields)}`,
  );
  for (const forbidden of [
    'probability',
    'impact',
    'score',
    'due_date',
    'mitigation_plan',
    'contingency_plan',
    'trigger_date',
    'created_via_code',
    'ai_suggestion',
  ]) {
    check(
      `RiskFilterPopover：没有 ${forbidden}（列定义里标了 search: false）`,
      !popoverCode.includes(forbidden),
      '面板里出现了不该有的字段',
    );
  }
  check(
    'RiskFilterPopover：关键词的参数 title 不在面板里（由搜索框负责）',
    !/setField\('title'/.test(popoverCode),
    '面板里出现了 title ⇒ 关键词与面板重复',
  );
  check(
    'RiskFilterPopover：点「确定」应用条件',
    popover.includes('risk-filter-apply'),
  );
  check(
    'RiskFilterPopover：点「重置」清条件',
    popover.includes('risk-filter-reset'),
  );
  check(
    'RiskFilterPopover：负责人走远程搜索（与任务列表同一套 loadAssigneeOptions）',
    popover.includes('loadAssigneeOptions'),
    '负责人不是远程搜索的候选',
  );
}

// ───────────────────────────── ⑤ 生效时机与参数名 ─────────────────────────────
console.log('⑤ 生效时机：草稿 / 已生效 两段；参数名照后端 API');
{
  const filters = read(FILES.filters);
  const reset = functionBody(filters, 'const reset = useCallback');
  check('useRiskFilters：有 reset（重置）', reset !== null);
  check(
    'useRiskFilters：reset 同时清草稿与已生效（立即生效）',
    reset !== null &&
      reset.includes('setDraft(EMPTY)') &&
      reset.includes('setApplied(EMPTY)'),
    'reset 没有把草稿与已生效一起清',
  );

  const clear = functionBody(filters, 'const clearKeyword = useCallback');
  check(
    'useRiskFilters：清空搜索框同时清掉已生效的关键词',
    clear !== null &&
      clear.includes("setKeyword('')") &&
      clear.includes("setAppliedKeyword('')"),
    'clearKeyword 没有把已生效的关键词一起清',
  );

  check(
    'useRiskFilters：关键词走后端参数 title（不是 keyword / name）',
    /title:\s*appliedKeyword/.test(filters),
    'params 里没有 title',
  );
  for (const field of [
    'project_id',
    'category_code',
    'status_code',
    'owner_id',
  ]) {
    check(
      `useRiskFilters：筛选字段 ${field}（后端 API 的名字）`,
      new RegExp(`${field}\\?:\\s*(number|string)`).test(filters),
      `筛选字段不是 ${field}`,
    );
  }
}

// ───────────────────────────── ⑥ 边界护栏：别的文件不许动 ─────────────────────────────
console.log('⑥ 边界护栏：列定义与已上线的三个列表一个字节都不许动');
{
  const baseRef = findBaseRef();
  if (!baseRef) {
    console.log('  ⚠ 找不到基线分支（git 历史不可用）⇒ 跳过本项（只警告，不失败）');
  } else {
    /*
      ⚠️ **issue #342 把「工具栏」从这份护栏里拿掉了**：
      任务 / 项目 / 里程碑 / 风险 **四个**列表页的搜索框**统一**成了
      `Input.Search` 形态 ⇒ 别的页面的工具栏**本来就会变** ⇒
      还拿它们跟基线逐字比 ⇒ 每次改搜索框都会假红。
      ⇒ 护栏只留**筛选语义**那几份（popover / filters）—— 那才是本单不许碰的。
      ⇒ 四个页面的搜索框形态是否一致，由 `task-list-toolbar.static.cjs`
        的「四个列表页的搜索框形态一致」那一节断言。
    */
    const guards = [
      FILES.columns,
      FILES.taskPopover,
      FILES.projectPopover,
      FILES.milestonePopover,
    ];
    for (const rel of guards) {
      const baseText = gitShow(baseRef, rel);
      if (baseText === null) {
        console.log(`  ⚠ ${rel}：基线分支没有这个文件 ⇒ 跳过`);
        continue;
      }
      check(
        `${rel}：与 ${baseRef} 逐字相同`,
        normalizeEol(baseText) === normalizeEol(read(rel)),
        '这个文件被改了 ⇒ 超出本单范围',
      );
    }

    /*
      ⚠️ **issue #418 把「任务列表的筛选 hook」从逐字护栏里拿掉了**：
      那一单要让**列表 / 看板 / 甘特共用同一份筛选状态** ⇒ `useTaskFilters`
      必然要长出「初始条件」与「已生效条件变化回调」两个**可选参数**
      ⇒ 逐字比基线就必然假红。

      ⇒ 护栏换成**语义级**的（下面那几条）：**两段状态**（草稿 / 已生效）
        与 `params` 的口径一个字不许变 ⇒ 筛选语义不许被顺带改掉。
      ⇒ 「筛选语义真正由谁决定」由 `filterTasks.ts` 的逐字护栏把守。
    */
    const taskFilters = read(FILES.taskFilters);
    check(
      'useTaskFilters：仍是「草稿 / 已生效」两段（draft ≠ applied）',
      /draft/.test(taskFilters) && /applied/.test(taskFilters),
      '两段状态不见了',
    );
    check(
      'useTaskFilters：params = 已生效的条件 + 已生效的关键词',
      /params\s*=\s*useMemo/.test(taskFilters) &&
        taskFilters.includes('...applied') &&
        taskFilters.includes('title: appliedKeyword'),
      'params 的口径变了',
    );
    check(
      'useTaskFilters：关键词要点「查询」才生效（query 才 setAppliedKeyword）',
      /const query = useCallback/.test(taskFilters) &&
        /setAppliedKeyword\(keyword\)/.test(taskFilters),
      '关键词的生效时机变了',
    );
    check(
      'useTaskFilters：筛选条件要点「确定」才生效（apply 才 setApplied）',
      /const apply = useCallback/.test(taskFilters) &&
        /setApplied\(draft\)/.test(taskFilters),
      '筛选条件的生效时机变了',
    );
    check(
      'useTaskFilters：重置同时清草稿与已生效（立即生效）',
      /const reset = useCallback/.test(taskFilters) &&
        taskFilters.includes('setDraft(EMPTY)') &&
        taskFilters.includes('setApplied(EMPTY)'),
      '重置的语义变了',
    );

    /*
      ⚠️ **issue #433 把「另两个域的筛选 hook」也从逐字护栏里拿掉了**：
      那一单要让**里程碑 / 风险 / 项目的筛选落在 URL 上** ⇒ 这三个 hook
      必然要长出「初始条件」与「已生效条件变化回调」两个**可选参数**
      ⇒ 逐字比基线就必然假红。

      ⇒ 护栏换成**语义级**的：**两段状态**（草稿 / 已生效）与 `params` 的口径
        一个字不许变 ⇒ 筛选语义不许被顺带改掉。
    */
    const projectFilters = read(FILES.projectFilters);
    check(
      'useProjectFilters：仍是「草稿 / 已生效」两段（draft ≠ applied）',
      /draft/.test(projectFilters) && /applied/.test(projectFilters),
      '两段状态不见了',
    );
    check(
      'useProjectFilters：params = 已生效的条件 + 已生效的关键词',
      /params\s*=\s*useMemo/.test(projectFilters) &&
        projectFilters.includes('...applied') &&
        projectFilters.includes('keyword: appliedKeyword'),
      'params 的口径变了',
    );
    check(
      'useProjectFilters：关键词要点「查询」才生效（query 才 setAppliedKeyword）',
      /const query = useCallback/.test(projectFilters) &&
        /setAppliedKeyword\(keyword\)/.test(projectFilters),
      '关键词的生效时机变了',
    );
    check(
      'useProjectFilters：筛选条件要点「确定」才生效（apply 才 setApplied）',
      /const apply = useCallback/.test(projectFilters) &&
        /setApplied\(draft\)/.test(projectFilters),
      '筛选条件的生效时机变了',
    );
    check(
      'useProjectFilters：重置同时清草稿与已生效（立即生效）',
      /const reset = useCallback/.test(projectFilters) &&
        projectFilters.includes('setDraft(EMPTY)') &&
        projectFilters.includes('setApplied(EMPTY)'),
      '重置的语义变了',
    );

    const milestoneFilters = read(FILES.milestoneFilters);
    check(
      'useMilestoneFilters：仍是「草稿 / 已生效」两段（draft ≠ applied）',
      /draft/.test(milestoneFilters) && /applied/.test(milestoneFilters),
      '两段状态不见了',
    );
    check(
      'useMilestoneFilters：params = 已生效的条件 + 已生效的关键词（后端参数 name）',
      /params\s*=\s*useMemo/.test(milestoneFilters) &&
        milestoneFilters.includes('...applied') &&
        milestoneFilters.includes('name: appliedKeyword'),
      'params 的口径变了',
    );
    check(
      'useMilestoneFilters：关键词要点「查询」才生效（query 才 setAppliedKeyword）',
      /const query = useCallback/.test(milestoneFilters) &&
        /setAppliedKeyword\(keyword\)/.test(milestoneFilters),
      '关键词的生效时机变了',
    );
    check(
      'useMilestoneFilters：筛选条件要点「确定」才生效（apply 才 setApplied）',
      /const apply = useCallback/.test(milestoneFilters) &&
        /setApplied\(draft\)/.test(milestoneFilters),
      '筛选条件的生效时机变了',
    );
    check(
      'useMilestoneFilters：重置同时清草稿与已生效（立即生效）',
      /const reset = useCallback/.test(milestoneFilters) &&
        milestoneFilters.includes('setDraft(EMPTY)') &&
        milestoneFilters.includes('setApplied(EMPTY)'),
      '重置的语义变了',
    );
  }
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 风险列表工具栏的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 风险列表工具栏的验收断言全部通过（${passed} 项）`);
