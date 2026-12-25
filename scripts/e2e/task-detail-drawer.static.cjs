/**
 * 任务详情抽屉（**只读** · issue #359 · 二轮 #370）的**结构断言** —— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这一单的四条验收标准都是**「不许回退」**的，而且**回退了也不会有编译错误**：
 *
 * 1. **打开抽屉时不许请求 detail 接口** —— 数据来自**列表行 / 看板卡片**（`TaskOut`）
 *    ⇒ 一旦有人在**挂载时**就改成 `getTaskDetail(...)` ⇒ 抽屉就**另要一个 `…:detail` 权限**
 *    ⇒ 「有 `…:update` 没 `…:detail` 的角色」会打开一个「加载任务详情失败」的废抽屉
 *    （这正是编辑弹窗早就改掉的那个坑，见 `TaskModalForm.tsx` 的注释）；
 *    ⚠️ **issue #370 起**：抽屉里**多了一个「刷新」按钮**，它**确实**调 detail 接口
 *    ⇒ 但**只许**在那个按钮的点击回调里调（见下面①的断言）；
 * 2. **不许变成第二个编辑弹窗** —— 抽屉里一个可编辑控件都不能有
 *    ⇒ 悄悄塞一个 `Input` 进去不会有任何报错 ⇒ 只能靠断言钉；
 * 3. **不许新造权限码** —— 只许用**后端已有的**那些
 *    ⇒ 抽屉的「详情」入口用 `query`（只读 ⇒ 不需要 update）
 *    ⇒ 「刷新」按钮用 `…:detail`（**后端 detail 接口要的就是它** —— issue #370）；
 * 4. ⛔ **顶部不许再有那条讲数据来源的提示框**（issue #580 删掉了它）
 *    ⇒ 人 2026-12-24 原话：任务详情弹窗里**不要**那条文字说明框
 *    ⇒ ⇒ **不许复活**（连同它那两句文案一起钉死）；
 *    ⚠️ **刷新失败时的错误提示照旧保留**（那是另一条 `type="error"` 的 `Alert`）。
 *
 * ## 断言的都是**结构**，不是**长相**
 *
 * 像素/文案好不好看由 Playwright 与人眼负责；这里钉的是**改回去不会有编译错误**
 * 的那几条（与 `task-view-switcher.static.cjs` / `task-page-title.static.cjs` 同款思路）。
 *
 * 用法：
 *   node scripts/e2e/task-detail-drawer.static.cjs
 *   # 或：npm run e2e:static（一次跑完所有 static 守卫 · issue #396）
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 被断言的实现文件（相对仓根）。 */
const FILES = {
  drawer: 'frontend/src/components/pm/task/TaskDetailDrawer.tsx',
  list: 'frontend/src/components/pm/task/TaskListView.tsx',
  board: 'frontend/src/components/pm/task/TaskBoard.tsx',
  crud: 'frontend/src/components/CrudTable/index.tsx',
  service: 'frontend/src/services/api/pm/task.ts',
  modal: 'frontend/src/components/pm/task/TaskModalForm.tsx',
  gantt: 'frontend/src/components/pm/task/TaskGantt.tsx',
  ganttChart: 'frontend/src/components/pm/gantt/GanttChart.tsx',
};

/**
 * 前端里**允许存在**的任务权限码（**不许新造**）。
 *
 * ⚠️ `query / create / update / delete` 是**后端已有的**
 *    ⇒ 抽屉的「详情」入口用 `query`（只读 ⇒ 不需要 update）。
 * ⚠️ `detail` 也是**后端已有的**（issue #370 查证）：
 *    AiAdmin 后端 `app/plugin/module_pm_project/pm_task/controller.py` 里
 *    `GET /pm_project/pm_task/detail/{id}` 挂的就是
 *    `AuthPermission(["module_pm_project:pm_task:detail"])`；
 *    并且代码生成器（`module_generator/gencode/service.py`）给每个模块都建了
 *    一条 `…:detail` 的按钮菜单 ⇒ 这个码**存在且可授予**。
 *    ⇒ 「刷新」按钮按它门控 ⇒ **没码 ⇒ 按钮不出现**（降级安全）。
 * ⚠️ `export / import / download` 也是**后端已有的**（issue #434 查证）：
 *    AiAdmin 后端 `app/plugin/module_pm_project/pm_task/controller.py` 里
 *    `POST /export` 挂 `AuthPermission(["module_pm_project:pm_task:export"])`、
 *    `POST /import` 挂 `…:import`、`POST /download/template` 挂 `…:download`
 *    ⇒ 三个码**存在且可授予** ⇒ 导入导出那一行的三个按钮按它们门控。
 */
const ALLOWED_TASK_PERMS = [
  'query',
  'create',
  'update',
  'delete',
  'detail',
  'export',
  'import',
  'download',
];

/**
 * 抽屉里**不许出现**的可编辑控件（issue #359：它不是第二个编辑弹窗）。
 *
 * ⚠️ `Descriptions` / `Drawer` / `Tag` / `Alert` 是**展示**组件，不在里面。
 */
const FORBIDDEN_CONTROLS = [
  'Input',
  'Select',
  'DatePicker',
  'TimePicker',
  'InputNumber',
  'TextArea',
  'AutoComplete',
  'TreeSelect',
  'Cascader',
  'Checkbox',
  'Radio',
  'Switch',
  'Slider',
  'Rate',
  'Upload',
  'Form',
  'ModalForm',
  'ProForm',
];

/**
 * 抽屉里**要有**的字段（issue #359：字段清单**照 `TaskModalForm` 的 15 个字段**，
 * 外加 issue 正文点名的**报告人**与**实际起止** —— 全都在同一个 `TaskOut` 里）。
 */
const REQUIRED_FIELDS = [
  'title',
  'project_id',
  'milestone_id',
  'parent_id',
  'type_code',
  'status_code',
  'priority_code',
  'estimate_hours',
  'actual_hours',
  'assignee_id',
  'reporter_id',
  'start_date',
  'due_date',
  'actual_start_date',
  'actual_end_date',
  'reviewers',
  'labels',
  'blocked_reason',
  'description',
];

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
 *    （比如「这里**不**写输入框」）⇒ 直接 `includes('Input')` 会把注释里的字当成代码。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** 递归列出目录下的所有源码文件（相对仓根）。 */
function listSourceFiles(dir) {
  const out = [];
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return out;
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listSourceFiles(rel));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}

// ───────────────────── ① 抽屉组件：只读 · 打开时不请求 detail · 标注快照 ─────────────────────
console.log('① 抽屉组件：用 antd 的 Drawer · **详情区**只读 · 打开时不请求 detail · 评论**并进抽屉**（issue #584）');
{
  const source = stripComments(read(FILES.drawer));

  check(
    'TaskDetailDrawer：用 antd 的 Drawer（不许自造抽屉）',
    /import\s*\{[^}]*\bDrawer\b[^}]*\}\s*from\s*'antd'/.test(source),
    '不是 antd 的 Drawer ⇒ 抽屉的交互/动效跟全站不一致',
  );
  check(
    'TaskDetailDrawer：内容用 Descriptions（纯展示）',
    /\bDescriptions\b/.test(source),
    '抽屉里没有 Descriptions ⇒ 内容不知道怎么渲染的',
  );
  /*
    ⚠️ **issue #370**：抽屉里**多了一个「刷新」按钮**（它**确实**调 detail 接口）
    ⇒ 这条断言从「一个都不许有」改成「**只许在刷新按钮的回调里**有」。
    ⇒ 「打开抽屉时不请求 detail」这条不变（那是 #359 的口径）。
  */
  const detailCalls = source.match(/getTaskDetail\s*\(/g) ?? [];
  check(
    'TaskDetailDrawer：detail 接口**只调一次**（不许在挂载时偷偷调）',
    detailCalls.length === 1,
    `抽屉里调了 ${detailCalls.length} 次 getTaskDetail ⇒ 打开抽屉就可能要 ` +
      '`…:detail` 权限 ⇒ 没这个权限的角色会看到废抽屉',
  );
  check(
    'TaskDetailDrawer：detail 接口**只在「刷新」按钮的回调里**调',
    /const handleRefresh = useCallback\([\s\S]*?getTaskDetail\s*\(/.test(source) &&
      /onClick=\{handleRefresh\}/.test(source),
    'getTaskDetail 不在「刷新」按钮的点击回调里 ⇒ 它被挪到了别处（多半是挂载时）',
  );
  check(
    'TaskDetailDrawer：「刷新」按钮按 `module_pm_project:pm_task:detail` 门控',
    source.includes("'module_pm_project:pm_task:detail'") &&
      /access\.hasPermission\(/.test(source),
    '「刷新」按钮没按 `…:detail` 权限门控 ⇒ 没这个权限的角色点了就报错',
  );
  check(
    'TaskDetailDrawer：⛔ 顶部**不再有**那条讲数据来源的提示框（issue #580）',
    !source.includes('数据来自当前视图快照') &&
      !source.includes('已按最新数据刷新') &&
      !/type="info"/.test(source),
    '那条讲数据来源的提示框又回来了 ⇒ 人已经明确不要它（issue #580）',
  );
  check(
    'TaskDetailDrawer：刷新失败有**错误提示**（抽屉其余内容仍可看）',
    source.includes('刷新失败') &&
      /type="error"/.test(source) &&
      source.includes('task-detail-refresh-error'),
    '刷新失败没有错误提示 ⇒ 用户只看到「点了没反应」',
  );
  check(
    'TaskDetailDrawer：类型 / 状态 / 优先级复用现有的 DictTag',
    source.includes('DictTag') &&
      source.includes('module_pm_task_type') &&
      source.includes('module_pm_task_status') &&
      source.includes('module_pm_priority'),
    '没复用 DictTag ⇒ 徽标颜色不跟字典配置走（另写了一套）',
  );
  for (const control of FORBIDDEN_CONTROLS) {
    check(
      `TaskDetailDrawer：里面没有 \`${control}\`（**详情区**只读 ⇒ 不是第二个编辑弹窗）`,
      !new RegExp(`\\b${control}\\b`).test(source),
      `抽屉里出现了 ${control} ⇒ 详情区变成了第二个编辑弹窗`,
    );
  }
  /*
    ⚠️ **issue #584**：评论**并进抽屉**了 ⇒ 「只读」这条**收窄到详情区**
    ⇒ ⇒ 抽屉里**必须**渲染通用评论面板（内嵌形态）
    ⇒ ⇒ 而评论输入框在 **`CommentsPanel` 里**（不在这个文件的源码里）
    ⇒ ⇒ 所以上面那条「不许出现表单控件」仍然成立。
  */
  check(
    'TaskDetailDrawer：⭐ 评论**并进抽屉**了（内嵌的通用评论面板 · issue #584）',
    /<CommentsPanel/.test(source) &&
      /embedded/.test(source) &&
      /targetTypeCode="task"/.test(source) &&
      /testIdPrefix="task"/.test(source),
    '抽屉里没有内嵌评论面板 ⇒ 评论还是分开的（人 2026-12-24 的要求没满足）',
  );
  check(
    'TaskDetailDrawer：⭐ 详情区**自己可滚** + 评论列表自己滚 + 输入框固定底部（issue #584）',
    source.includes('task-detail-details') &&
      /maxHeight:\s*'40%'/.test(source) &&
      /overflow:\s*'auto'/.test(source),
    '抽屉里没有「详情区自己可滚」的结构 ⇒ 详情长了会把评论区挤没',
  );
  /*
    ⚠️ **issue #599**：详情区从**一列**改成**响应式多列**——
    小字段（类型 / 状态 / 优先级 …）一行三列 · 长字段（标题 / 描述 / 阻塞原因 / 标签）整行。
  */
  check(
    'TaskDetailDrawer：⭐ 详情区是**响应式多列**（宽屏三列 · issue #599）',
    /column=\{DETAIL_COLUMNS\}/.test(source) &&
      /DETAIL_COLUMNS\s*=\s*\{[^}]*md:\s*3/.test(source),
    '详情区还是一列（`column={1}`）⇒ 人 2026-12-24 要的「一行三列」没做',
  );
  check(
    'TaskDetailDrawer：⭐ **长字段独占一行**（标题 / 描述 / 阻塞原因 / 标签 · issue #599）',
    (source.match(/span:\s*FULL_ROW_SPAN/g) ?? []).length >= 4 &&
      /FULL_ROW_SPAN\s*=\s*\{[^}]*md:\s*3/.test(source),
    '长字段没有独占一行（`span`）⇒ 描述 / 阻塞原因 会被挤成三列里的一格',
  );
  check(
    'TaskDetailDrawer：⭐ 抽屉**加宽**到 760（不然三列挤在一起 · issue #599）',
    /width=\{760\}/.test(source),
    '抽屉宽度不是 760 ⇒ 三列挤在一起',
  );
}

// ───────────────────── ② 字段清单：照 TaskModalForm 的 15 个字段 ─────────────────────
console.log('② 字段清单：与 TaskModalForm 对齐（不许增删字段语义）');
{
  const source = stripComments(read(FILES.drawer));
  const modal = stripComments(read(FILES.modal));

  for (const field of REQUIRED_FIELDS) {
    check(
      `TaskDetailDrawer：有「${field}」这个字段`,
      new RegExp(`\\?\\.${field}\\b`).test(source),
      `抽屉里没有 ${field} ⇒ 字段清单与 TaskModalForm 对不上`,
    );
  }

  // 表单里的 15 个字段一个都不许少（反过来钉一遍：表单加了字段，抽屉也要跟上）
  const formFields = [
    'project_id',
    'milestone_id',
    'parent_id',
    'title',
    'description',
    'type_code',
    'status_code',
    'priority_code',
    'estimate_hours',
    'actual_hours',
    'assignee_id',
    'reviewers',
    'labels',
    'blocked_reason',
  ];
  for (const field of formFields) {
    check(
      `TaskModalForm：仍有「${field}」（抽屉的字段清单照它）`,
      new RegExp(`\\b${field}\\b`).test(modal),
      `表单里没有 ${field} ⇒ 抽屉的字段清单要跟着重算`,
    );
  }
}

// ───────────────────── ③ 入口：操作列有「详情」· 权限码用已有的 query ─────────────────────
console.log('③ 入口：任务列表操作列有「详情」· 权限码是已有的 `…:query`');
{
  const list = stripComments(read(FILES.list));

  check(
    'TaskListView：渲染了 <TaskDetailDrawer',
    list.includes('<TaskDetailDrawer'),
    '抽屉没挂上 ⇒ 点「详情」什么都不会发生',
  );
  check(
    'TaskListView：操作列给了 onDetail（详情入口的回调）',
    /onDetail:\s*openDetail/.test(list),
    '操作列没有 onDetail ⇒ 没有详情入口',
  );
  check(
    "TaskListView：详情入口的权限码是 `module_pm_project:pm_task:query`",
    /detailPerm:\s*'module_pm_project:pm_task:query'/.test(list),
    '权限码不是 query ⇒ 详情入口要么打不开、要么要了不该要的权限',
  );
  check(
    'TaskListView：详情入口**没有**用 update 权限（只读 ⇒ 只要 query）',
    !/detailPerm:\s*'module_pm_project:pm_task:update'/.test(list),
    '详情入口用了 update 权限 ⇒ 只读的角色看不了详情',
  );
  check(
    'TaskListView：详情抽屉的数据来自**列表行**（存的是行对象）',
    /detailRecord/.test(list) && /useState<TaskOut\s*\|/.test(list),
    '抽屉的数据不是列表行 ⇒ 违背「不请求 detail」的约定',
  );
}

// ───────────────────── ④ 权限码：只许后端已有的 ─────────────────────
console.log('④ 权限码：前端里只许出现**后端已有**的 `pm_task:*`（`…:detail` 是后端 detail 接口要的码）');
{
  const seen = new Map();
  for (const file of listSourceFiles('frontend/src')) {
    const source = read(file);
    for (const match of source.matchAll(/pm_task:([a-z_]+)/g)) {
      const action = match[1];
      if (!seen.has(action)) seen.set(action, []);
      seen.get(action).push(file);
    }
  }
  for (const action of [...seen.keys()].sort()) {
    check(
      `前端里的任务权限码 \`pm_task:${action}\` 是后端已有的（不在新造之列）`,
      ALLOWED_TASK_PERMS.includes(action),
      `新造了 \`pm_task:${action}\`（出现在 ${seen.get(action).join(' · ')}）⇒ 没人有这个码 ⇒ 入口点不开`,
    );
  }
  check(
    '服务层（services/api/pm/task.ts）没有出现权限码（前端不判权限）',
    !/pm_task:/.test(read(FILES.service)),
    '服务层里出现权限码 ⇒ 权限判断跑到后端契约层了',
  );
}

// ───────────────────── ⑤ 共享脚手架：useCrudColumns 的「详情」入口 ─────────────────────
console.log('⑤ 共享脚手架：操作列支持「详情」入口（在「编辑」左边 · 缺一不渲染）');
{
  const crud = stripComments(read(FILES.crud));

  check(
    'useCrudColumns：支持 onDetail / detailPerm（成对给才渲染）',
    crud.includes('onDetail') && crud.includes('detailPerm'),
    '共享脚手架不支持「详情」入口 ⇒ 任务模块只能自己抄一份操作列',
  );
  check(
    'useCrudColumns：「详情」按钮在「编辑」按钮**左边**（只读入口在前）',
    crud.indexOf('详情') < crud.indexOf('编辑'),
    '「详情」不在「编辑」左边 ⇒ 入口顺序不对',
  );
  check(
    'useCrudColumns：「详情」按钮按权限码门控（没权限就不渲染）',
    /access\.hasPermission\(detailPermission\)/.test(crud),
    '「详情」没有权限门控 ⇒ 谁都能看到入口',
  );
}

// ───────────────────── ⑥ 看板的详情入口（issue #370）─────────────────────
console.log('⑥ 看板：点卡片能打开详情抽屉 · 拖拽不误触发 · 权限用已有的 `…:query`');
{
  const board = stripComments(read(FILES.board));

  check(
    'TaskBoard：渲染了 <TaskDetailDrawer（复用现有的抽屉，不新建）',
    board.includes('<TaskDetailDrawer'),
    '看板没有挂详情抽屉 ⇒ 点卡片什么都不会发生',
  );
  check(
    'TaskBoard：详情入口的权限码是 `module_pm_project:pm_task:query`',
    /canOpenDetail = access\.hasPermission\('module_pm_project:pm_task:query'\)/.test(
      board,
    ),
    '看板的详情入口没用 query ⇒ 权限口径与列表不一致',
  );
  check(
    'TaskBoard：详情入口**按权限门控**（没权限就不给回调 ⇒ 点卡片什么也不发生）',
    /onOpenDetail=\{canOpenDetail \? openDetail : undefined\}/.test(board),
    '看板的详情入口没按权限门控 ⇒ 只读角色也会被弹抽屉',
  );
  /*
    ⚠️ **点击 vs 拖拽**：看板卡片**可拖拽**（拖到别的列改状态）
    ⇒ 必须**分开判定**，否则**拖完松手就弹抽屉**。
  */
  check(
    'TaskBoard：用**位移阈值**区分「点」与「拖」（点开详情，拖拽不弹）',
    /DRAG_MOVE_THRESHOLD/.test(board) &&
      /onPointerDown/.test(board) &&
      /onClick/.test(board),
    '看板没有区分「点」与「拖」⇒ 拖完松手会误弹详情抽屉',
  );
  check(
    'TaskBoard：**拖拽改状态的逻辑还在**（dragstart / dragend / drop 都没丢）',
    /onDragStart/.test(board) && /onDragEnd/.test(board) && /onDrop/.test(board),
    '看板的拖拽事件不见了 ⇒ 拖拽改状态被这次改动弄坏了',
  );
}

// ───────────────────── ⑦ 甘特的详情入口（issue #375）─────────────────────
console.log('⑦ 甘特：点条形能打开详情抽屉 · 拖拽不误触发 · 权限用已有的 `…:query`');
{
  const chart = stripComments(read(FILES.ganttChart));
  const gantt = stripComments(read(FILES.gantt));

  check(
    'GanttChart：暴露「点条形」的回调（onTaskBarClick）',
    chart.includes('onTaskBarClick'),
    '甘特图没有暴露「点条形」的回调 ⇒ 页面收不到任务 id',
  );
  /*
    ⚠️ **必须用捕获阶段的原生监听**：dhtmlx 自己在网格上监听事件并
      `stopPropagation` ⇒ 事件到不了 React 根容器 ⇒ React 的 onClick
      根本不触发（实测）⇒ 用 React 的 onClick 写 ⇒ 永远点不开。
  */
  check(
    'GanttChart：条形的「点」用**捕获阶段**的原生监听（dhtmlx 会吞掉冒泡事件）',
    /addEventListener\('click',\s*handleBarClick,\s*true\)/.test(chart) &&
      /addEventListener\('mousedown',\s*handleBarMouseDown,\s*true\)/.test(chart),
    '条形的点击不是捕获阶段的原生监听 ⇒ dhtmlx 会把事件吞掉 ⇒ 点条形没反应',
  );
  /*
    ⚠️ **「点 vs 拖」必须用现成的拖拽快照**（`dragSnapshotsRef` 的 before/after）
      ⇒ 不另造阈值机制（另造 = 第二套口径 = 迟早打架）。
  */
  check(
    'GanttChart：「点 vs 拖」的判定用**拖拽快照**（dragSnapshotsRef 的 before/after）',
    chart.includes('dragSnapshotsRef') &&
      /snapshot\.before/.test(chart) &&
      /snapshot\?\.after/.test(chart),
    '判定没用拖拽快照 ⇒ 拖完松手会误弹详情抽屉（或点不开）',
  );
  check(
    'GanttChart：**分组行**（项目/里程碑）不报详情（人已拍板：它们没有计划起止）',
    /isGroupRowId\(rowId\)/.test(chart),
    '分组行也会报详情 ⇒ 会弹出一个没有计划起止的抽屉',
  );
  check(
    'GanttChart：**拖拽写回的三个函数还在**（onBeforeTaskDrag / onAfterTaskDrag / revertTask）',
    chart.includes('onBeforeTaskDrag') &&
      chart.includes('onAfterTaskDrag') &&
      chart.includes('revertTask'),
    '拖拽写回被这次改动弄坏了 ⇒ 拖完日期写不回去',
  );

  check(
    'TaskGantt：渲染了 <TaskDetailDrawer（复用现有的抽屉，不新建）',
    gantt.includes('<TaskDetailDrawer'),
    '甘特没有挂详情抽屉 ⇒ 点条形什么都不会发生',
  );
  check(
    'TaskGantt：详情入口的权限码是 `module_pm_project:pm_task:query`',
    /canOpenDetail = access\.hasPermission\('module_pm_project:pm_task:query'\)/.test(
      gantt,
    ),
    '甘特的详情入口没用 query ⇒ 权限口径与列表/看板不一致',
  );
  check(
    'TaskGantt：详情入口**按权限门控**（没权限就不给回调 ⇒ 点条形什么也不发生）',
    /onTaskBarClick=\{canOpenDetail \? handleBarClick : undefined\}/.test(gantt),
    '甘特的详情入口没按权限门控 ⇒ 只读角色也会被弹抽屉',
  );
  check(
    'TaskGantt：抽屉的数据来自**共享数据集**（不发请求 ⇒ 打开零延迟）',
    /useState<TaskOut\s*\|/.test(gantt) &&
      !/getTaskDetail\s*\(/.test(gantt),
    '甘特的抽屉不是用手上那份任务行 ⇒ 打开抽屉要多发一个请求',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 任务详情抽屉的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 任务详情抽屉的验收断言全部通过（${passed} 项）`);
