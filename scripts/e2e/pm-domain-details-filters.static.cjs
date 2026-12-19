/**
 * **三域拉齐**（issue #433）的验收断言 —— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这一单的三条子项都是**结构性的** —— 改回去**不会有编译错误**，只会有体验回退：
 *
 * | 子项 | 回退后的症状 |
 * | ---- | ------------ |
 * | ① 三个只读详情抽屉 | 「详情」按钮消失 / 没权限也出现（点了就报错）/ 抽屉里冒出输入框 |
 * | ② 项目两视图共享筛选 | 卡片视图又自己筛一套 ⇒ 两个视图筛出来的不一样 |
 * | ③ 三域筛选落 URL | 刷新后条件没了 / 切视图把筛选条件弄丢 |
 *
 * ⇒ 靠肉眼看不出来 ⇒ 用一个脚本钉死。
 *
 * 钉死的六组：
 * 1. 三个列表视图的「详情」入口**成对**（`onDetail` + `detailPerm`）；
 * 2. 权限码就是**后端 detail 接口**要的那三个（不许新造）；
 * 3. 三个抽屉**只读**（不许冒出可编辑控件）；
 * 4. 卡片视图**不再自己持有**筛选状态（自己的 `useState` / `matchesKeyword` 都删掉）；
 * 5. 卡片视图走**共享**的那一份筛选（`useSharedProjectFilters`）；
 * 6. 三域的 URL 参数名 = 各自 `use*Filters` 的键名，且写回时**保留别的参数**。
 *
 * 用法：
 *   node scripts/e2e/pm-domain-details-filters.static.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 本单涉及的实现文件（相对仓根）。 */
const FILES = {
  // ① 只读详情抽屉
  frame: 'frontend/src/components/pm/DetailDrawer.tsx',
  milestoneDrawer: 'frontend/src/components/pm/milestone/MilestoneDetailDrawer.tsx',
  riskDrawer: 'frontend/src/components/pm/risk/RiskDetailDrawer.tsx',
  projectDrawer: 'frontend/src/components/pm/project/ProjectDetailDrawer.tsx',
  milestoneList: 'frontend/src/components/pm/milestone/MilestoneListView.tsx',
  riskList: 'frontend/src/components/pm/risk/RiskListView.tsx',
  projectList: 'frontend/src/components/pm/project/ProjectListView.tsx',
  // ② 项目两视图共享筛选
  cardView: 'frontend/src/components/pm/project/ProjectCardView.tsx',
  sharedProject: 'frontend/src/components/pm/project/useSharedProjectFilters.tsx',
  narrow: 'frontend/src/components/pm/project/narrowByKeyword.ts',
  // ③ 三域筛选落 URL
  milestoneParams: 'frontend/src/components/pm/milestone/milestoneFilterParams.ts',
  riskParams: 'frontend/src/components/pm/risk/riskFilterParams.ts',
  projectParams: 'frontend/src/components/pm/project/projectFilterParams.ts',
  milestoneWorkspace: 'frontend/src/components/pm/milestone/MilestoneWorkspace.tsx',
  riskWorkspace: 'frontend/src/components/pm/risk/RiskWorkspace.tsx',
  projectWorkspace: 'frontend/src/components/pm/project/ProjectWorkspace.tsx',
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

/** 去掉源码里的注释（行注释 + 块注释）—— 只看**代码**。 */
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

// ───────────────────── ① 「详情」入口成对 + 权限码不许新造 ─────────────────────
console.log('① 三个列表视图的「详情」入口成对（onDetail + detailPerm）');
{
  const domains = [
    { name: '里程碑', file: FILES.milestoneList, perm: 'MILESTONE_DETAIL_PERMISSION' },
    { name: '风险', file: FILES.riskList, perm: 'RISK_DETAIL_PERMISSION' },
    { name: '项目', file: FILES.projectList, perm: 'PROJECT_DETAIL_PERMISSION' },
  ];
  for (const domain of domains) {
    const code = stripComments(read(domain.file));
    check(
      `${domain.name}列表：传了 onDetail（点「详情」开抽屉）`,
      code.includes('onDetail:'),
      '少了 onDetail ⇒ 操作列没有「详情」按钮',
    );
    check(
      `${domain.name}列表：传了 detailPerm（与 onDetail **成对**）`,
      code.includes('detailPerm:'),
      '少了 detailPerm ⇒ 按脚手架口径「缺一不渲染」⇒ 按钮不会出现',
    );
    check(
      `${domain.name}列表：权限码取自常量（${domain.perm}）`,
      code.includes(`detailPerm: ${domain.perm}`),
      '不许写字面量（容易写错 ⇒ 按钮静默不出现）',
    );
    check(
      `${domain.name}列表：渲染了对应的只读抽屉`,
      code.includes('DetailDrawer'),
      '操作列有「详情」按钮却没渲染抽屉',
    );
  }
}

console.log('② 权限码就是后端 detail 接口要的那三个（不许新造）');
{
  const perms = [
    {
      name: '里程碑',
      code: 'module_pm_project:pm_milestone:detail',
      file: FILES.milestoneDrawer,
    },
    { name: '风险', code: 'module_pm_risk:pm_risk:detail', file: FILES.riskDrawer },
    {
      name: '项目',
      code: 'module_pm_project:pm_project:detail',
      file: FILES.projectDrawer,
    },
  ];
  for (const perm of perms) {
    const source = read(perm.file);
    check(
      `${perm.name}抽屉：用后端 detail 接口的权限码（${perm.code}）`,
      source.includes(perm.code),
      '权限码写错 ⇒ 「刷新」按钮对所有人都不出现（或对没权限的人出现）',
    );
  }
}

// ───────────────────────────── ③ 抽屉只读 ─────────────────────────────
console.log('③ 三个抽屉是**只读**的（不许冒出可编辑控件）');
{
  const drawers = [
    { name: '里程碑', file: FILES.milestoneDrawer },
    { name: '风险', file: FILES.riskDrawer },
    { name: '项目', file: FILES.projectDrawer },
  ];
  for (const drawer of drawers) {
    const code = stripComments(read(drawer.file));
    const editable = ['<Input', '<Select', '<InputNumber', '<DatePicker', '<TextArea'];
    const found = editable.filter((tag) => code.includes(tag));
    check(
      `${drawer.name}抽屉：没有可编辑控件（只读）`,
      found.length === 0,
      `出现了 ${found.join(' / ')} ⇒ 它就不是只读抽屉了`,
    );
  }
  // 公共骨架：只渲染 Descriptions（纯展示）
  const frame = stripComments(read(FILES.frame));
  check(
    '公共骨架（DetailDrawer）：用 Descriptions 展示（纯展示）',
    frame.includes('<Descriptions'),
    '少了 Descriptions ⇒ 抽屉里没东西可看',
  );
  check(
    '公共骨架（DetailDrawer）：「刷新」按钮按 detail 权限门控',
    frame.includes('access.hasPermission(detailPermission)'),
    '没门控 ⇒ 没权限的人点了就报错',
  );
  check(
    '公共骨架（DetailDrawer）：失败时给错误提示（其余内容仍可看）',
    frame.includes('refresh-error'),
    '刷新失败没有提示 ⇒ 用户只看到「点了没反应」',
  );
}

// ───────────────── ④ 卡片视图不再自己持有筛选（② 的核心） ─────────────────
console.log('④ 卡片视图**不再自己持有**筛选状态');
{
  const code = stripComments(read(FILES.cardView));
  check(
    '卡片视图：没有自己的 `matchesKeyword`（关键词口径以列表的并集为准）',
    !code.includes('matchesKeyword'),
    '卡片视图又自己写了一套关键词口径 ⇒ 两个视图迟早筛出不一样的结果',
  );
  check(
    '卡片视图：没有自己的筛选 `useState`',
    !/useState\s*\(/.test(code),
    '卡片视图还在自己持有筛选 ⇒ 切视图条件就丢',
  );
  check(
    '卡片视图：走**共享**的那一份筛选（useSharedProjectFilters）',
    code.includes('useSharedProjectFilters'),
    '没走共享 ⇒ 两个视图不是同一份条件',
  );
  check(
    '卡片视图：过滤走共享的**唯一入口**（shared.filterProjects）',
    code.includes('shared.filterProjects'),
    '自己再筛一遍 ⇒ 两处各筛一遍',
  );
  check(
    '共享 hook：过滤入口只有一个（filterProjects）',
    stripComments(read(FILES.sharedProject)).includes('filterProjects'),
    '共享 hook 没有暴露过滤入口',
  );
  check(
    '关键词口径只有一份（narrowByKeyword · 名称 ∪ 编码）',
    stripComments(read(FILES.narrow)).includes('filterProjects'),
    '关键词口径搬家了 ⇒ 列表与卡片可能不是同一份',
  );
}

// ───────────────────────── ⑤ 三域的 URL 参数名 ─────────────────────────
console.log('⑤ 三域的 URL 参数名 = 各自 use*Filters 的键名');
{
  const tables = [
    {
      name: '里程碑',
      file: FILES.milestoneParams,
      keys: ['name', 'status_code'],
    },
    {
      name: '风险',
      file: FILES.riskParams,
      keys: ['title', 'project_id', 'category_code', 'status_code', 'owner_id'],
    },
    {
      name: '项目',
      file: FILES.projectParams,
      keys: ['keyword', 'status_code', 'priority_code', 'owner_id', 'code'],
    },
  ];
  for (const table of tables) {
    const code = stripComments(read(table.file));
    for (const key of table.keys) {
      check(
        `${table.name}：URL 参数名里有 ${key}（= 筛选字段名）`,
        code.includes(`${key}: '${key}'`),
        `参数名表里没有 ${key} ⇒ 读写对不上`,
      );
    }
    check(
      `${table.name}：有读（parse）与写（write）两个入口`,
      code.includes('export function parse') && code.includes('export function write'),
      '编解码缺一个 ⇒ URL 与条件对不上',
    );
  }
}

console.log('⑥ 写回 URL 时**保留别的参数**（`view` 等）');
{
  const workspaces = [
    { name: '里程碑', file: FILES.milestoneWorkspace },
    { name: '风险', file: FILES.riskWorkspace },
    { name: '项目', file: FILES.projectWorkspace },
  ];
  for (const workspace of workspaces) {
    const code = stripComments(read(workspace.file));
    check(
      `${workspace.name}工作台：写回时基于**当前** URL（保留别的参数）`,
      code.includes('new URLSearchParams(searchParamsRef.current)'),
      '基于旧的 searchParams 写 ⇒ 会把别的参数（如 view）抹掉',
    );
    check(
      `${workspace.name}工作台：写回用 replace（不往历史里塞垃圾）`,
      code.includes('replace: true'),
      '没用 replace ⇒ 浏览器历史里塞一堆垃圾',
    );
    check(
      `${workspace.name}工作台：初始条件**只在首次挂载**解析`,
      code.includes('useState(() =>'),
      '每次渲染都重新解析 ⇒ 用户刚改的条件会被冲掉',
    );
  }
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(`✗ ${failures.length} 项断言失败（共 ${passed + failures.length} 项）`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`✓ 全部 ${passed} 项断言通过`);
