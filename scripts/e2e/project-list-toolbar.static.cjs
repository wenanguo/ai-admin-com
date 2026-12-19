/**
 * 项目列表「搜索与筛选收进工具栏」的验收断言（issue #293）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这次改造把项目列表的搜索与筛选从 **ProTable 自带的查询表单**搬到了表格上方的
 * 一行工具栏（`[🔍 搜索框] [查询] [筛选]`）。验收标准里有三条是**「不许回退」**的：
 *
 * 1. **查询表单不许回来**（`.ant-pro-query-filter` 那一整块）——
 *    它一回来，页面就变成「上面一整块表单 + 下面一行工具栏」，白改；
 * 2. **筛选语义不许另起一套** —— 仍由 `filterProjects` 决定（LIKE 字段大小写不敏感包含，
 *    其余严格相等）⇒ `filterProjects.ts` **一行未改**；
 * 3. **筛选字段不许多也不许少** —— 面板里只有状态 / 优先级 / 负责人 / 编码四个
 *    （少一个 ⇒ 原来能筛到的筛不到了；多一个 ⇒ 「后端筛得到、本地筛不到」的分裂）。
 *
 * 这三条都是**结构性的**（改回去不会有编译错误，只会有体验回退）⇒ 靠肉眼看不出来
 * ⇒ 用一个脚本钉死。
 *
 * 用法：
 *   node scripts/e2e/project-list-toolbar.static.cjs
 *
 * ⚠️ 第 ⑤ 条需要 git 历史（拿基线分支的 `filterProjects.ts` 做比对）
 *    ⇒ 没有历史时**跳过**（只警告，不失败）。
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 项目列表的实现文件（相对仓根）。 */
const FILES = {
  list: 'frontend/src/components/pm/project/ProjectListView.tsx',
  toolbar: 'frontend/src/components/pm/project/ProjectToolbar.tsx',
  popover: 'frontend/src/components/pm/project/ProjectFilterPopover.tsx',
  filters: 'frontend/src/components/pm/project/useProjectFilters.ts',
  assignee: 'frontend/src/components/pm/columns/assigneeOptions.ts',
  /** 语义护栏：一行未改 */
  guard: 'frontend/src/components/pm/project/filterProjects.ts',
  /** ⚠️ issue #433：关键词口径搬到这里了（卡片视图也要用同一份） */
  narrow: 'frontend/src/components/pm/project/narrowByKeyword.ts',
  /** ⚠️ issue #433：两个视图共享的筛选状态 */
  shared: 'frontend/src/components/pm/project/useSharedProjectFilters.tsx',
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
console.log('① 项目列表不再用 ProTable 自带的查询表单');
{
  const list = read(FILES.list);
  check(
    'ProjectListView：search={false}（查询表单那一整块关掉）',
    /search=\{false\}/.test(list),
    '没找到 search={false}',
  );
  check(
    'ProjectListView：工具栏里渲染 <ProjectToolbar',
    list.includes('<ProjectToolbar'),
    'toolBarRender 里没有 ProjectToolbar',
  );
  check(
    'ProjectListView：已生效条件经 params 传进 request',
    /params=\{\{\s*\.\.\.filters\.params/.test(list),
    'params 里没有 …filters.params',
  );
  check(
    'ProjectListView：本地切片仍走 filterProjects（筛选语义只有这一份）',
    /filterProjects\(/.test(list),
    'requestLocal 里没有 filterProjects(',
  );
  check(
    'ProjectListView：「新增」按钮还在工具栏里（位置与权限不变）',
    list.includes("access.hasPermission('module_pm_project:pm_project:create')"),
    '「新增」的权限判断不见了',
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

  for (const testId of ['project-search-input', 'project-search-button']) {
    check(`ProjectToolbar：${testId}`, code.includes(testId), '少了这个控件');
  }
  check(
    'ProjectToolbar：独立的「查询」按钮**没有**了（职责归右侧那个放大镜）',
    !code.includes('project-query-button'),
    '「查询」按钮还在',
  );
  check(
    'ProjectToolbar：用的是 Input.Search（不是 Input）',
    /<Input\.Search\b/.test(code),
    '还在用 <Input>',
  );
  check(
    'ProjectToolbar：显式传了 enterButton（antd 默认 false ⇒ 默认**没有**按钮）',
    code.includes('enterButton'),
    '没传 enterButton',
  );
  check(
    'ProjectToolbar：左侧**没有**放大镜图标（prefix）',
    !/prefix\s*=\s*\{\s*<SearchOutlined/.test(code),
    '还留着 prefix={<SearchOutlined />}',
  );
  check('ProjectToolbar：搜索框 allowClear（有「×」）', code.includes('allowClear'));
  check(
    'ProjectToolbar：回车 / 点右侧放大镜即查询（onSearch）',
    code.includes('onSearch'),
    '搜索框没有把 onSearch 接上',
  );
  check(
    'ProjectToolbar：点「×」按 source 分流（**只**清空，不查询）',
    code.includes("source === 'clear'") && code.includes('onClearKeyword()'),
    'onSearch 里没有按 source 分流 ⇒ 点「×」会既清空又查询（破坏 #246 的语义）',
  );
  check(
    'ProjectToolbar：**没有**再挂 onPressEnter（antd 自己会转到 onSearch ⇒ 回车会查两次）',
    !code.includes('onPressEnter'),
    '还挂着 onPressEnter',
  );
  check(
    'ProjectToolbar：**没有**再挂 onClear（antd 自己会转到 onSearch ⇒ 「×」会清两次）',
    !/onClear\s*=/.test(code),
    '还挂着 onClear',
  );
  check(
    'ProjectToolbar：工具栏里挂着筛选面板（「筛选」按钮仍在）',
    code.includes('<ProjectFilterPopover'),
    '工具栏里没有 ProjectFilterPopover',
  );
  check(
    'ProjectToolbar：搜索框宽 260（输入区不比改前的 220 窄）',
    /width:\s*260/.test(code),
    '宽度不是 260',
  );
}

// ───────────────────────────── ③ 筛选面板四个字段 ─────────────────────────────
console.log('③ 筛选面板：四个字段 + 重置/确定');
{
  const popover = read(FILES.popover);
  check(
    'ProjectFilterPopover：project-filter-button（「筛选」按钮）',
    popover.includes('project-filter-button'),
    '少了这个控件',
  );
  const fields = [
    'project-filter-status',
    'project-filter-priority',
    'project-filter-owner',
    'project-filter-code',
  ];
  for (const field of fields) {
    check(`ProjectFilterPopover：${field}`, popover.includes(field), '少了这个字段');
  }
  check(
    'ProjectFilterPopover：面板里**只有**这四个筛选字段（不多）',
    // ⚠️ 只数**字段的包裹 div**（`<div data-testid="project-filter-…">`）——
    //    「筛选」「确定」「重置」三个按钮也是 project-filter- 前缀 ⇒ 不算字段。
    (popover.match(/<div data-testid="project-filter-/g) ?? []).length ===
      fields.length,
    '筛选字段的个数不是 4 ⇒ 字段范围变了',
  );
  check(
    'ProjectFilterPopover：没有 visibility_code（后端能筛但白名单里没有 ⇒ 加了就分裂）',
    !popover.includes('visibility_code'),
    '面板里出现了白名单之外的字段',
  );
  check('ProjectFilterPopover：点「确定」应用条件', popover.includes('project-filter-apply'));
  check('ProjectFilterPopover：点「重置」清条件', popover.includes('project-filter-reset'));
  check(
    'ProjectFilterPopover：负责人远程搜索失败时返回空候选（不崩）',
    /searchOwnerOptions[\s\S]*?catch\s*\{[\s\S]*?return \[\];/.test(popover),
    '没有「失败 ⇒ 空候选」的兜底',
  );
}

// ───────────────────────────── ④ 生效时机 ─────────────────────────────
console.log('④ 生效时机：草稿 / 已生效 两段');
{
  const filters = read(FILES.filters);
  const reset = functionBody(filters, 'const reset = useCallback');
  check('useProjectFilters：有 reset（重置）', reset !== null);
  check(
    'useProjectFilters：reset 同时清草稿与已生效（立即生效）',
    reset !== null &&
      reset.includes('setDraft(EMPTY)') &&
      reset.includes('setApplied(EMPTY)'),
    'reset 没有把草稿与已生效一起清',
  );

  const clear = functionBody(filters, 'const clearKeyword = useCallback');
  check(
    'useProjectFilters：清空搜索框同时清掉已生效的关键词',
    clear !== null &&
      clear.includes("setKeyword('')") &&
      clear.includes("setAppliedKeyword('')"),
    'clearKeyword 没有把已生效的关键词一起清',
  );

  check(
    'useProjectFilters：关键词走自己的参数 key（不与面板的 code 条件打架）',
    /keyword:\s*appliedKeyword/.test(filters),
    'params 里没有独立的 keyword',
  );
}

// ───────────────────────────── ⑤ 语义护栏 ─────────────────────────────
console.log('⑤ 语义护栏：filterProjects.ts 一行未改');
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

// ───────────────────────────── ⑥ 关键词的口径 ─────────────────────────────
console.log('⑥ 关键词：命中「名称或编码」（不是「名称与编码」）');
{
  /*
    ⚠️ **issue #433 把 `narrowByKeyword` 搬到了独立模块**：
    卡片视图也要用**同一份**关键词口径 ⇒ 它不能只住在列表视图里
    ⇒ 搬到了 `./narrowByKeyword.ts`（列表视图再导出一次 ⇒ 老的 import 路径照旧能用）。
  */
  const narrowFile = read(FILES.narrow);
  const narrow = functionBody(narrowFile, 'export function narrowByKeyword');
  check(
    'narrowByKeyword.ts：有 narrowByKeyword（关键词单独处理）',
    narrow !== null,
    '找不到 narrowByKeyword',
  );
  check(
    'narrowByKeyword：名称与编码**各调一次** filterProjects（语义只有这一份）',
    narrow !== null &&
      narrow.includes('filterProjects(projects, { name: text })') &&
      narrow.includes('filterProjects(projects, { code: text })'),
    '没有按名称/编码各走一次 filterProjects',
  );
  check(
    'narrowByKeyword：两次的结果取**并集**（命中任一个即可）',
    narrow !== null &&
      /new Set<ProjectOut>\(\[\s*\.\.\.filterProjects/.test(narrow),
    '没有把两次的结果合成一个集合（= 与关系 ⇒ 搜名字搜不到）',
  );
  const list = read(FILES.list);
  check(
    'ProjectListView：再导出 narrowByKeyword（老的 import 路径照旧能用）',
    /export \{ narrowByKeyword \}/.test(list) ||
      list.includes("export { narrowByKeyword } from './narrowByKeyword'"),
    '列表视图没有再导出它 ⇒ 老的 import 路径断了',
  );
  check(
    'ProjectListView：requestLocal 走**共享**的过滤入口（关键词 + 面板条件一份）',
    list.includes('shared.filterProjects(dataset.projects)'),
    'requestLocal 自己筛一遍 ⇒ 与卡片视图可能不是同一份',
  );
  check(
    '共享 hook（useSharedProjectFilters）：只暴露**一个**过滤入口',
    read(FILES.shared).includes('filterProjects'),
    '共享 hook 没有暴露过滤入口',
  );
}

// ───────────────────────────── ⑦ 负责人候选共用 ─────────────────────────────
console.log('⑦ 负责人候选：与任务列表共用同一个加载函数');
{
  const assignee = read(FILES.assignee);
  const popover = read(FILES.popover);
  check(
    'assigneeOptions：导出 loadAssigneeOptions',
    assignee.includes('export async function loadAssigneeOptions'),
  );
  check(
    'ProjectFilterPopover：用共用函数取负责人候选（不自己写一份）',
    popover.includes('loadAssigneeOptions'),
    '面板还在自己写一份',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 项目列表工具栏的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 项目列表工具栏的验收断言全部通过（${passed} 项）`);
