/**
 * **PM 工作台（PMO 视角）的验收断言**（issue #490 · **issue #539 搬家**）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这个页面的验收标准里有好几条是**「不许回退」**的（回退了不会有编译错误，
 * 只会有口径悄悄变了）：
 *
 * 1. ⭐ **issue #539**：工作台**已经并进 home 页**（`/dashboard/analysis`）
 *    ⇒ ⇒ `/pm/dashboard` 这条路由**必须不存在**（不许两张工作台）
 *    ⇒ ⇒ 入口（项目列表页工具栏 / 项目详情页回链）**指向 home 页**；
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
  /** ⭐ issue #539：工作台现在住在 home 页 */
  homePage: 'frontend/src/pages/dashboard/analysis/index.tsx',
  homeCards: 'frontend/src/pages/dashboard/analysis/components/PmIntroduceRow.tsx',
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

/** ⭐ issue #539：**旧的工作台页面壳已经删掉**（路由也删了 ⇒ 壳没人用） */
const OLD_PAGE_SHELL = 'frontend/src/pages/module_pm/dashboard/index.tsx';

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
console.log('① 路由：工作台在 home 页（/dashboard/analysis）· /pm/dashboard 已删');
{
  const routes = read(FILES.routes);
  check(
    'routes.ts：注册了 /dashboard/analysis（home 页 = 工作台）',
    routes.includes("path: '/dashboard/analysis'"),
    '没找到 /dashboard/analysis 这条路由',
  );
  check(
    'routes.ts：/dashboard/analysis 指向 ./dashboard/analysis',
    routes.includes("component: './dashboard/analysis'"),
    'home 页路由没指向 dashboard/analysis',
  );
  check(
    'routes.ts：⛔ /pm/dashboard 已删（不许两张工作台）',
    !routes.includes("path: '/pm/dashboard'"),
    '/pm/dashboard 这条路由还在 ⇒ 两张工作台',
  );
  check(
    'routes.ts：⛔ 旧的工作台页面壳已删',
    !fs.existsSync(path.join(ROOT, OLD_PAGE_SHELL)),
    '旧的工作台页面壳还在（路由已删 ⇒ 没人用）',
  );
  check(
    'home 页：用 #490 的取数（loadDashboardSnapshot）',
    read(FILES.homePage).includes('@/components/pm/dashboard/useDashboardData'),
    'home 页没有用工作台的取数 hook',
  );
  check(
    'home 页：复用 HealthBoard / ProjectProgressTable（不重写）',
    read(FILES.homePage).includes('@/components/pm/dashboard/HealthBoard') &&
      read(FILES.homePage).includes(
        '@/components/pm/dashboard/ProjectProgressTable',
      ),
    'home 页没有复用 #490 的组件',
  );
  check(
    'home 页的卡：口径标题来自 KPI_DEFINITIONS（唯一出处）',
    read(FILES.homeCards).includes('KPI_DEFINITIONS'),
    'home 页的卡没有用 KPI_DEFINITIONS',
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
    FILES.homePage,
    FILES.homeCards,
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
console.log('⑥ 入口：项目列表页工具栏 + 项目详情页回链（都指向 home 页）');
{
  const list = read(FILES.projectList);
  check(
    'ProjectListView：工具栏里有「工作台」按钮',
    list.includes('project-dashboard-entry') && list.includes('工作台'),
    '工具栏里没有「工作台」入口',
  );
  check(
    'ProjectListView：「工作台」指向 /dashboard/analysis（home 页）',
    list.includes('to="/dashboard/analysis"'),
    '入口没指向 home 页',
  );

  const detail = read(FILES.projectDetail);
  // ⚠️ issue #560：详情页标题栏的「← 工作台」回链**已删**（人 2026-12-24 的需求）
  //    ⇒ 这里**钉住「不再有」**（不许简单删掉这条断言 ⇒ 防止以后又被加回来）
  check(
    '项目详情页：**不再有**回工作台的链接（issue #560）',
    !detail.includes('pm-project-back-to-dashboard') &&
      !detail.includes('to="/dashboard/analysis"'),
    '详情页又出现了回工作台的链接',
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
