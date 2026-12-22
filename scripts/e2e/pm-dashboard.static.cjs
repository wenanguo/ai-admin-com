/**
 * **PM 工作台（PMO 视角）的验收断言**（issue #490）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这个页面的验收标准里有好几条是**「不许回退」**的（回退了不会有编译错误，
 * 只会有口径悄悄变了）：
 *
 * 1. **`/pm/dashboard` 路由必须在** `/pm` 分组下（⇒ 直接访问该 URL 能渲染，
 *    **不依赖侧边栏**）；
 * 2. **口径必须只有一处实现**（`components/pm/progress/health.ts`）
 *    ⇒ 工作台与项目详情「进度」页签（#491）算出同一个数
 *    ⇒ ⇒ 口径文案也必须来自 `KPI_DEFINITIONS`（**不许散落在各组件里**）；
 * 3. **健康度三档的规则**要写在代码里（红 / 黄 / 绿 + 30% 阈值 + 3 天宽限）；
 * 4. **⛔ 不许有燃尽图**（要后端 `module_pm_progress_snapshot` + 每日 cron）
 *    ⇒ ⇒ 前端不许引图表库；
 * 5. **⛔ 浏览器不许直连后端端口**（请求只打相对路径）；
 * 6. **入口不能丢**：项目列表页工具栏的「工作台」按钮 + 项目详情页的回链。
 *
 * 用法：
 *   node scripts/e2e/pm-dashboard.static.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 本单涉及的文件（相对仓根）。 */
const FILES = {
  routes: 'frontend/config/routes.ts',
  page: 'frontend/src/pages/module_pm/dashboard/index.tsx',
  workspace: 'frontend/src/components/pm/dashboard/Workspace.tsx',
  kpiCards: 'frontend/src/components/pm/dashboard/KpiCards.tsx',
  healthBoard: 'frontend/src/components/pm/dashboard/HealthBoard.tsx',
  progressTable: 'frontend/src/components/pm/dashboard/ProjectProgressTable.tsx',
  data: 'frontend/src/components/pm/dashboard/dashboardData.ts',
  /** ⭐ 共享口径（#491 也要 import 它 ⇒ 路径不许挪） */
  health: 'frontend/src/components/pm/progress/health.ts',
  projectList: 'frontend/src/components/pm/project/ProjectListView.tsx',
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

// ───────────────────────────── ① 路由 ─────────────────────────────
console.log('① 路由：/pm 分组下有 /pm/dashboard');
{
  const routes = read(FILES.routes);
  check(
    'routes.ts：注册了 /pm/dashboard',
    routes.includes("path: '/pm/dashboard'"),
    '没找到 /pm/dashboard 这条路由',
  );
  check(
    'routes.ts：指向 ./module_pm/dashboard',
    routes.includes("component: './module_pm/dashboard'"),
    '路由没指向新页面',
  );
  const pmGroup = routes.slice(routes.indexOf("path: '/pm',"));
  check(
    'routes.ts：/pm/dashboard 在 /pm 分组里',
    pmGroup.includes("path: '/pm/dashboard'"),
    '这条路由不在 /pm 分组下',
  );
  check(
    '页面壳存在（frontend/src/pages/module_pm/dashboard/index.tsx）',
    fs.existsSync(path.join(ROOT, FILES.page)),
    '页面壳不存在',
  );
}

// ───────────────────────────── ② 口径只有一处 ─────────────────────────────
console.log('② 口径实现只有一处（#491 复用同一套）');
{
  const health = read(FILES.health);
  for (const name of [
    'export function computeDelayRate',
    'export function computeHealth',
    'export function computeMilestoneAchievement',
    'export const KPI_DEFINITIONS',
  ]) {
    check(`health.ts：导出了 ${name.replace('export ', '')}`, health.includes(name));
  }
  check(
    'health.ts：**不依赖 React**（纯函数 ⇒ 任意环境可 import）',
    !/from ['"]react['"]/.test(health),
    'health.ts 里 import 了 react',
  );
  check(
    'health.ts：时间基准由参数传入（today）',
    /today: string = currentDateISO\(\)/.test(health),
    'today 不是参数（或没有默认值）',
  );

  const kpi = read(FILES.kpiCards);
  check(
    'KpiCards.tsx：口径文案来自 KPI_DEFINITIONS（不散落在组件里）',
    kpi.includes('KPI_DEFINITIONS'),
    'KPI 卡没有用 KPI_DEFINITIONS',
  );
  check(
    'KpiCards.tsx：卡下方有口径小字',
    /pm-dashboard-kpi-caliber-/.test(kpi),
    '卡下方没有口径小字',
  );

  const data = read(FILES.data);
  check(
    'dashboardData.ts：指标口径来自 health.ts（自己不另算一套）',
    data.includes("@/components/pm/progress/health"),
    '数据装配没有复用共享口径',
  );
}

// ───────────────────────────── ③ 健康度三档的规则 ─────────────────────────────
console.log('③ 健康度三档的规则写在代码里');
{
  const health = read(FILES.health);
  check('health.ts：红灯阈值 30%', health.includes('HEALTH_RED_DELAY_THRESHOLD = 0.3'));
  check(
    'health.ts：红灯的「到期未完成」宽限 3 天（PRD §3.2 的 at_risk guard）',
    health.includes('HEALTH_OVERDUE_GRACE_DAYS = 3'),
    '宽限不是 3 天',
  );
  check(
    'health.ts：注释里写明「PRD §3.2」（不是随手拍的数字）',
    health.includes('§3.2'),
    '注释没写 PRD 依据',
  );
  check(
    'health.ts：延期率分子 = 到期且未完成（宽限 0）',
    /isMilestoneDue\(milestone, today\)[\s\S]{0,200}isMilestoneDone/.test(health),
    '延期率的分子口径对不上',
  );
  check(
    'health.ts：健康度文案写明「两个定义不一样」（延期率灵敏 / 红灯超期 3 天）',
    health.includes('两个定义不一样'),
    '没有解释两个口径的差别',
  );
  check(
    'health.ts：界面文案写明「按北京时间」',
    health.includes('北京时间'),
    '时间基准口径没写',
  );

  const board = read(FILES.healthBoard);
  check(
    'HealthBoard.tsx：把分档规则渲染到界面上',
    board.includes('HEALTH_RULE_LINES'),
    '健康度规则没上界面',
  );
}

// ───────────────────────────── ④ ⛔ 不许有燃尽图 ─────────────────────────────
console.log('④ ⛔ 页面不含燃尽图（要后端快照表 + cron）');
{
  const files = [
    FILES.page,
    FILES.workspace,
    FILES.kpiCards,
    FILES.healthBoard,
    FILES.progressTable,
    FILES.data,
  ];
  for (const file of files) {
    const source = read(file);
    const hasChart = /@ant-design\/plots|echarts|recharts|Bubble/.test(source);
    check(`${file}：没有图表库`, !hasChart, '引了图表库 ⇒ 像是要做燃尽图');
  }
  check(
    '剩余估时只放「当前值」（口径写明不是燃尽）',
    read(FILES.progressTable).includes('非燃尽'),
    '剩余估时的口径没写明',
  );
}

// ───────────────────────────── ⑤ ⛔ 不许直连后端端口 ─────────────────────────────
console.log('⑤ ⛔ 浏览器不许直连后端端口');
{
  for (const file of Object.values(FILES)) {
    const source = read(file);
    check(
      `${file}：没有后端端口字面量`,
      !/127\.0\.0\.1\s*:\s*\d{2,5}/.test(source) && !/:\s*3100\b/.test(source),
      '出现了后端端口字面量',
    );
  }
}

// ───────────────────────────── ⑥ 入口 ─────────────────────────────
console.log('⑥ 入口：项目列表页工具栏 + 项目详情页回链');
{
  const list = read(FILES.projectList);
  check(
    'ProjectListView：工具栏里有「工作台」按钮',
    list.includes('project-dashboard-entry') && list.includes('工作台'),
    '工具栏里没有「工作台」入口',
  );
  check(
    'ProjectListView：「工作台」指向 /pm/dashboard',
    list.includes('to="/pm/dashboard"'),
    '入口没指向 /pm/dashboard',
  );

  const detail = read(FILES.projectDetail);
  check(
    '项目详情页：有回工作台的链接',
    detail.includes('pm-project-back-to-dashboard') &&
      detail.includes('to="/pm/dashboard"'),
    '详情页没有回工作台的链接',
  );
}

// ───────────────────────────── ⑦ 错误处理 ─────────────────────────────
console.log('⑦ 取数失败 ⇒ 显示「—」（不显示 0）');
{
  const workspace = read(FILES.workspace);
  check(
    'Workspace.tsx：取数失败的指标显示「—」',
    workspace.includes("'—'"),
    '没有「—」的失败态',
  );
  check(
    'Workspace.tsx：顶部只给一条提示',
    workspace.includes('pm-dashboard-error'),
    '没有统一的错误提示',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ PM 工作台的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ PM 工作台的验收断言全部通过（${passed} 项）`);
