/**
 * **「PM 工作台并进 home 页」的验收断言**（issue #539）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 这次改动的验收标准里有几条是**「不许回退」**的 —— 回退了**不会有编译错误**
 * （只是 home 页又变回 eCommerce 的演示数据 ⇒ ⇒ 用户看到的还是假数据）：
 *
 * 1. ⭐ **home 页上不许再有 eCommerce 的字样 / 假数据**
 *    （总销售额 / 访问量 / 支付笔数 / 成交 … ⇒ ⇒ 也不许再有 `fakeChartData`）；
 * 2. ⭐ **home 页必须用 #490 的真取数**（`loadDashboardSnapshot`）
 *    ⇒ ⇒ 四张卡的标题/口径来自 `KPI_DEFINITIONS`（**唯一出处**）；
 * 3. ⭐ **不许两张工作台** ⇒ ⇒ `/pm/dashboard` 路由与页面壳都不许存在；
 * 4. ⭐ **⛔ 不许编同比 / 趋势数字**（PM 侧没有历史快照）
 *    ⇒ ⇒ home 页不许出现「周同比 / 日同比」这类假趋势；
 * 5. ⛔ **不许直连后端端口**（请求只打相对路径）。
 *
 * 用法：
 *   node scripts/e2e/home-pm-workbench.static.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** home 页的源码目录（递归扫） */
const HOME_DIR = 'frontend/src/pages/dashboard/analysis';

/** 关键文件（相对仓根） */
const FILES = {
  routes: 'frontend/config/routes.ts',
  home: 'frontend/src/pages/dashboard/analysis/index.tsx',
  cards: 'frontend/src/pages/dashboard/analysis/components/PmIntroduceRow.tsx',
  distribution:
    'frontend/src/pages/dashboard/analysis/components/PmStatusDistribution.tsx',
  overdue:
    'frontend/src/pages/dashboard/analysis/components/PmOverdueMilestones.tsx',
  data: 'frontend/src/components/pm/dashboard/dashboardData.ts',
  health: 'frontend/src/components/pm/progress/health.ts',
  zhMenu: 'frontend/src/locales/zh-CN/menu.ts',
  enMenu: 'frontend/src/locales/en-US/menu.ts',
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

/** 递归收集源文件（`.ts` / `.tsx`） */
function collect(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collect(full, out);
      continue;
    }
    if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

/**
 * **去掉注释**（只留真代码）
 *
 * ⚠️ **为什么要去注释**：本单的文件里**注释**会提到旧文案（「总销售额 → 活跃项目数」
 *   这类对照说明）⇒ ⇒ 那是**给人看的说明**，不是**页面上的字**
 *   ⇒ ⇒ 断言「页面上不许出现 eCommerce 字样」只该看**真代码**。
 */
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.replace(/(^|[^:])\/\/.*$/, '$1'))
    .join('\n');
}

// ───────────── ① home 页没有 eCommerce 的字样 / 假数据 ─────────────
console.log('① home 页上没有 eCommerce 的字样与假数据');
{
  const files = collect(path.join(ROOT, HOME_DIR));
  check('扫到了 home 页的源文件（守卫本身不是摆设）', files.length > 0);

  const forbidden = [
    '总销售额',
    '访问量',
    '支付笔数',
    '成交',
    '运营活动效果',
    '销售额',
    '门店',
    'fakeChartData',
    'getFakeChartData',
    '周同比',
    '日同比',
  ];
  for (const file of files) {
    // ⚠️ **测试文件跳过**：单测里会**故意**写出这些词（断言「页面上没有它们」）
    //   ⇒ ⇒ 那不是「页面上的字」。
    if (/\.test\.tsx?$/.test(file)) continue;
    const text = stripComments(fs.readFileSync(file, 'utf8'));
    for (const word of forbidden) {
      check(
        `${path.relative(ROOT, file).split(path.sep).join('/')}：没有「${word}」`,
        !text.includes(word),
        '出现了 eCommerce 的文案 / 假数据',
      );
    }
  }

  check(
    '旧的「离线数据」块已删（PM 没有「离线」概念）',
    !fs.existsSync(
      path.join(ROOT, HOME_DIR, 'components', 'OfflineData.tsx'),
    ),
    'OfflineData 还在',
  );
  check(
    '旧的「热门搜索」块已删（它 100% 是 eCommerce mock）',
    !fs.existsSync(path.join(ROOT, HOME_DIR, 'components', 'TopSearch.tsx')),
    'TopSearch 还在',
  );
  check(
    '旧的演示数据文件已删（demoData.ts / service.ts）',
    !fs.existsSync(path.join(ROOT, HOME_DIR, 'demoData.ts')) &&
      !fs.existsSync(path.join(ROOT, HOME_DIR, 'service.ts')),
    '演示数据还在',
  );
}

// ───────────── ② home 页用 #490 的真取数 + 唯一口径 ─────────────
console.log('② home 页复用 #490 的取数与口径（不另算一套）');
{
  const home = read(FILES.home);
  check(
    'home 页：用工作台的取数 hook',
    home.includes('@/components/pm/dashboard/useDashboardData'),
    '没有用工作台的取数 hook',
  );
  check(
    'home 页：复用 HealthBoard（健康度分布）',
    home.includes('@/components/pm/dashboard/HealthBoard'),
    '没有复用 HealthBoard',
  );
  check(
    'home 页：复用 ProjectProgressTable（项目进度概览）',
    home.includes('@/components/pm/dashboard/ProjectProgressTable'),
    '没有复用 ProjectProgressTable',
  );
  check(
    'home 页：⛔ 不自己算口径（不 import 计算函数）',
    !/computeHealth|computeDelayRate|computeMilestoneAchievement|computeTaskCompletion/.test(
      home,
    ),
    'home 页自己算口径了',
  );

  const cards = read(FILES.cards);
  check(
    '四张卡：口径标题来自 KPI_DEFINITIONS（唯一出处）',
    cards.includes(
      "from '@/components/pm/progress/health'",
    ) && cards.includes('KPI_DEFINITIONS'),
    '卡没有用 KPI_DEFINITIONS',
  );
  for (const key of [
    'activeProjects',
    'taskCompletion',
    'milestoneAchievement',
    'redProjects',
  ]) {
    check(
      `四张卡：包含 ${key}`,
      cards.includes(`KPI_DEFINITIONS.${key}`),
      `卡里没有 ${key}`,
    );
  }
  check(
    '⭐ 取数失败显示「—」（不显示 0）',
    cards.includes("'—'"),
    '没有「—」的失败态',
  );
  check(
    '⭐ 副文案写明口径（暂停 N 个 / done / 总任务数 …）',
    cards.includes('暂停项目') &&
      cards.includes('done / 总任务数') &&
      cards.includes('已 done / 应 done'),
    '副文案缺口径',
  );

  const data = read(FILES.data);
  check(
    '数据装配：仍从共享口径模块 import（没有第二份算法）',
    data.includes("@/components/pm/progress/health"),
    '数据装配没有复用共享口径',
  );
}

// ───────────── ③ 不许两张工作台 ─────────────
console.log('③ ⛔ 不许两张工作台（/pm/dashboard 已删）');
{
  const routes = read(FILES.routes);
  check(
    'routes.ts：没有 /pm/dashboard 这条路由',
    !routes.includes("path: '/pm/dashboard'"),
    '/pm/dashboard 还在 ⇒ 两张工作台',
  );
  check(
    'routes.ts：home 页（/dashboard/analysis）在',
    routes.includes("path: '/dashboard/analysis'"),
    'home 页路由不见了',
  );
  check(
    '旧的工作台页面目录已删',
    !fs.existsSync(path.join(ROOT, 'frontend/src/pages/module_pm/dashboard')),
    'frontend/src/pages/module_pm/dashboard 还在',
  );

  // ⇒ 全前端不许再引用 /pm/dashboard
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.umi', 'dist', 'coverage'].includes(entry.name)) {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(entry.name)) continue;
      // ⚠️ 认的是**路由字面量**（带引号）⇒ ⇒ `@/components/pm/dashboard/…` 的 import 不算
      if (
        stripComments(fs.readFileSync(full, 'utf8')).includes("'/pm/dashboard'")
      ) {
        offenders.push(path.relative(ROOT, full).split(path.sep).join('/'));
      }
    }
  };
  walk(path.join(ROOT, 'frontend/src'));
  walk(path.join(ROOT, 'frontend/config'));
  check(
    '前端不再引用 /pm/dashboard（入口都改指 home 页）',
    offenders.length === 0,
    offenders.join(' / '),
  );
}

// ───────────── ④ ⛔ 不许编同比 / 趋势数字 ─────────────
console.log('④ ⛔ 不许编同比 / 趋势数字（PM 侧没有历史快照）');
{
  const cards = read(FILES.cards);
  check(
    '卡上没有「周同比 / 日同比」这类假趋势',
    !stripComments(cards).includes('周同比') &&
      !stripComments(cards).includes('日同比'),
    '卡里还有假趋势文案',
  );
  check(
    'home 页的图表只有「任务状态分布」的饼图（不许燃尽图）',
    read(FILES.distribution).includes("from '@ant-design/plots'") &&
      !/echarts|recharts|from ['"]d3/.test(read(FILES.home)),
    'home 页引了不该有的图表库',
  );
  check(
    '逾期里程碑清单：口径写明「到期未完成」',
    read(FILES.overdue).includes('到期未完成'),
    '逾期清单没写口径',
  );
}

// ───────────── ⑤ ⛔ 不许直连后端端口 ─────────────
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

// ───────────── ⑥ 页面标题 ─────────────
console.log('⑥ 页面标题 / 面包屑 = 工作台');
{
  check(
    "zh-CN：menu.dashboard.analysis = '工作台'",
    read(FILES.zhMenu).includes("'menu.dashboard.analysis': '工作台'"),
    '中文标题没改成「工作台」',
  );
  check(
    "en-US：menu.dashboard.analysis = 'Workbench'",
    read(FILES.enMenu).includes("'menu.dashboard.analysis': 'Workbench'"),
    '英文标题没改成 Workbench',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 「PM 工作台并进 home 页」的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(
  `✅ 「PM 工作台并进 home 页」的验收断言全部通过（${passed} 项）`,
);
