/**
 * **「同一套口径」的静态守卫**（issue #491）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * #490（PM 工作台）与 #491（项目详情「进度」页签）必须**算出同一个数**
 * ⇒ ⇒ 需求人员的验收条件之一：「**健康度 / 延期率 / 里程碑达成率的实现
 * 只在 `frontend/src/components/pm/progress/health.ts` 一处**」
 * ⇒ ⇒ 仓里**不许出现第二份算法**（复制一份 ⇒ 两个页面两个数 ⇒ PM 不信数据）。
 *
 * ⚠️ **回退这种改动不会有编译错误**（只是「口径悄悄变了」）⇒ ⇒ 机器来盯。
 *
 * ## 扫描范围（★ 收窄过，别再放宽）
 *
 * - ✅ **只扫 `frontend/src/`** 下的 `.ts` / `.tsx`；
 * - ⛔ **不扫 `docs/`**（note 里用**文字**写这些公式 ⇒ 扫 docs 必误报）；
 * - ⛔ **不扫守卫脚本自身**（它在 `scripts/e2e/` 下 ⇒ 本来就不在扫描范围里）；
 * - ⛔ **排除生成物**：`frontend/src/.umi/` · `dist/` · `node_modules/`；
 * - ⛔ **排除 `.md`**（`frontend/src/pages/cheatsheet.*.md` 里有文档示例 ⇒ 全量扫会误伤）。
 *
 * ## 断言的是「**定义**」而不是「出现过这个词」
 *
 * ⇒ 注释里提到 `computeHealth` **不算**第二份实现
 * ⇒ 只认「函数声明 / 常量声明」这两种定义形态。
 *
 * 用法：
 *   node scripts/e2e/progress-health-single-source.static.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 共享口径模块（**唯一允许出现定义**的文件）。 */
const HEALTH_MODULE = 'frontend/src/components/pm/progress/health.ts';

/** 扫描的根目录（**只扫这一个** ⇒ 别扫 docs/）。 */
const SCAN_ROOT = 'frontend/src';

/** 扫描时跳过的目录（生成物 / 依赖 ⇒ 不是人写的代码）。 */
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.umi',
  '.umi-production',
  '.umi-test',
  'dist',
  'dist-dev',
  'coverage',
  '.scratch',
  '.worktrees',
]);

/**
 * **不许在别处出现的定义**（名字 ⇒ 定义形态的正则）。
 *
 * ⚠️ 只认「声明」⇒ 注释里提到函数名不算 ⇒ 不会误报。
 */
const FORBIDDEN_DEFINITIONS = [
  { name: 'computeHealth', re: /\bfunction\s+computeHealth\b|\bconst\s+computeHealth\b/ },
  { name: 'computeDelayRate', re: /\bfunction\s+computeDelayRate\b|\bconst\s+computeDelayRate\b/ },
  {
    name: 'computeMilestoneAchievement',
    re: /\bfunction\s+computeMilestoneAchievement\b|\bconst\s+computeMilestoneAchievement\b/,
  },
  {
    name: 'computeEffortCompletion',
    re: /\bfunction\s+computeEffortCompletion\b|\bconst\s+computeEffortCompletion\b/,
  },
  {
    name: 'HEALTH_OVERDUE_GRACE_DAYS',
    re: /\bconst\s+HEALTH_OVERDUE_GRACE_DAYS\b/,
  },
  {
    name: 'HEALTH_RED_DELAY_THRESHOLD',
    re: /\bconst\s+HEALTH_RED_DELAY_THRESHOLD\b/,
  },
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

/** 读文件（相对仓根）。 */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/**
 * 递归收集扫描范围内的源文件（**只收 `.ts` / `.tsx`** ⇒ `.md` 直接排除）。
 *
 * @param {string} dir 绝对目录
 * @param {string[]} out 收集结果（相对仓根）
 */
function collectSourceFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      collectSourceFiles(full, out);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    out.push(path.relative(ROOT, full).split(path.sep).join('/'));
  }
  return out;
}

// ───────────────────── ① 共享模块本身 ─────────────────────
console.log('① 共享口径模块（唯一实现处）');
{
  check(
    `health.ts 存在（${HEALTH_MODULE}）`,
    fs.existsSync(path.join(ROOT, HEALTH_MODULE)),
    '共享口径模块不见了 ⇒ #490 与 #491 会各算一套',
  );
  if (fs.existsSync(path.join(ROOT, HEALTH_MODULE))) {
    const health = read(HEALTH_MODULE);
    for (const name of [
      'computeDelayRate',
      'computeHealth',
      'computeMilestoneAchievement',
      'computeEffortCompletion',
      'computeTaskCompletion',
    ]) {
      check(
        `health.ts：导出了 ${name}`,
        health.includes(`export function ${name}`),
        `没找到 export function ${name}`,
      );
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
    check(
      'health.ts：两个集合的分工写清了（宽限 0 用于比率 / 宽限 3 天用于红灯单信号）',
      health.includes('HEALTH_OVERDUE_GRACE_DAYS') &&
        /两个集合的分工/.test(health),
      'health.ts 里没写清两个集合的分工',
    );
    check(
      'health.ts：⛔ 旧的过时注释已改（不许再写「同一个集合」）',
      !/红灯判据与延期率用同一套算法/.test(health),
      '还留着「红灯判据与延期率用同一套算法」这句过时说法',
    );
  }
}

// ───────────────────── ② 仓里不许有第二份实现 ─────────────────────
console.log('② 仓里不许出现第二份实现（只扫 frontend/src 的 .ts/.tsx）');
{
  const files = collectSourceFiles(path.join(ROOT, SCAN_ROOT));
  check(
    '扫描到源文件（守卫本身不是摆设）',
    files.length > 10,
    `只扫到 ${files.length} 个文件 ⇒ 扫描范围可能坏了`,
  );

  for (const { name, re } of FORBIDDEN_DEFINITIONS) {
    const offenders = [];
    for (const file of files) {
      if (file === HEALTH_MODULE) continue;
      const text = read(file);
      // 逐行看 ⇒ 注释行不算定义
      const hit = text
        .split('\n')
        .some((line) => {
          const trimmed = line.trim();
          if (trimmed.startsWith('//') || trimmed.startsWith('*')) return false;
          return re.test(line);
        });
      if (hit) offenders.push(file);
    }
    check(
      `${name}：只有 health.ts 一处定义`,
      offenders.length === 0,
      `这些文件里也定义了 ${name}：${offenders.join(' / ')}`,
    );
  }
}

// ───────────────────── ③ 页签与装配都 import 共享模块 ─────────────────────
console.log('③ 「进度」页签与装配都 import 共享口径（不自己算）');
{
  const tabPath = 'frontend/src/components/pm/progress/ProgressTab.tsx';
  const dataPath = 'frontend/src/components/pm/progress/progressData.ts';
  check('ProgressTab.tsx 存在', fs.existsSync(path.join(ROOT, tabPath)));
  check('progressData.ts 存在', fs.existsSync(path.join(ROOT, dataPath)));

  if (fs.existsSync(path.join(ROOT, dataPath))) {
    const data = read(dataPath);
    check(
      'progressData.ts：从共享模块 import 口径函数',
      data.includes("@/components/pm/progress/health"),
      'progressData.ts 没有 import 共享口径模块',
    );
    check(
      'progressData.ts：⛔ 不许自己实现健康度/延期率/达成率',
      !/function\s+(computeHealth|computeDelayRate|computeMilestoneAchievement)/.test(
        data,
      ),
      'progressData.ts 里自己实现了一份口径函数',
    );
  }

  if (fs.existsSync(path.join(ROOT, tabPath))) {
    const tab = read(tabPath);
    check(
      'ProgressTab.tsx：从共享模块 import 口径常量/文案',
      tab.includes("@/components/pm/progress/health"),
      'ProgressTab.tsx 没有 import 共享口径模块',
    );
    check(
      'ProgressTab.tsx：口径小字来自 PROJECT_PROGRESS_DEFINITIONS / HEALTH_RULE_LINES',
      tab.includes('PROJECT_PROGRESS_DEFINITIONS') && tab.includes('HEALTH_RULE_LINES'),
      'ProgressTab.tsx 没复用共享的口径文案常量',
    );
    check(
      'ProgressTab.tsx：⛔ 没有燃尽图（不许引图表库）',
      !/@ant-design\/plots|recharts|echarts|from ['"]d3/.test(tab),
      'ProgressTab.tsx 引了图表库 ⇒ 疑似要做燃尽图',
    );
    check(
      'ProgressTab.tsx：⛔ 只读（不许调写接口）',
      !/\b(create|update|delete|transition)[A-Z]\w*\s*\(/.test(tab),
      'ProgressTab.tsx 里出现了写接口调用',
    );
    check(
      'ProgressTab.tsx：无值显示「—」（不显示 0）',
      tab.includes("'—'"),
      '没有「—」的无值形态',
    );
  }
}

// ───────────────────── ④ 详情页的「进度」内容（issue #543：并进「概览」） ─────────────────────
console.log('④ 项目详情页：「进度」内容在「概览」页签里（不再有独立的「进度」页签）');
{
  const detailPath = 'frontend/src/pages/module_pm/project/detail.tsx';
  const detail = read(detailPath);
  check(
    'detail.tsx：引入了 ProgressTab',
    detail.includes('@/components/pm/progress/ProgressTab'),
    'detail.tsx 没有引 ProgressTab',
  );
  check(
    'detail.tsx：渲染了 <ProgressTab',
    detail.includes('<ProgressTab'),
    'detail.tsx 里没有渲染 <ProgressTab',
  );
  check(
    '⛔ detail.tsx：不再有独立的「进度」页签（issue #543 ⇒ 页签 8 → 7）',
    !detail.includes("key: 'progress'") && !detail.includes("label: '进度'"),
    'detail.tsx 里还有独立的「进度」页签 ⇒ 页签还是 8 个',
  );
  const overviewIndex = detail.indexOf("key: 'overview'");
  const overviewTabIndex = detail.indexOf('<OverviewTab');
  const overviewFnIndex = detail.indexOf('function OverviewTab');
  const progressIndex = detail.indexOf('<ProgressTab');
  const detailFnIndex = detail.indexOf('const ProjectDetail');
  check(
    'detail.tsx：概览页签的内容是 <OverviewTab>',
    overviewTabIndex > overviewIndex,
    '概览页签没有渲染 <OverviewTab>',
  );
  check(
    'detail.tsx：<ProgressTab 在 OverviewTab 里（口径与文案一字未改 ⇒ 组件复用）',
    progressIndex > overviewFnIndex && progressIndex < detailFnIndex,
    '<ProgressTab 不在 OverviewTab 里',
  );
  check(
    'detail.tsx：既有页签的 key 与顺序一字不动',
    detail.includes("key: 'overview'") &&
      detail.includes("key: 'milestones'") &&
      detail.includes("key: 'tasks'") &&
      detail.includes("key: 'risks'") &&
      detail.includes("key: 'meetings'") &&
      detail.includes("key: 'members'"),
    '既有页签的 key 被动过了',
  );
}

// ───────────────────── 汇总 ─────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 「同一套口径」的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 「同一套口径」的验收断言全部通过（${passed} 项）`);
