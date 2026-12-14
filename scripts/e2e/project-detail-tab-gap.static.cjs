/**
 * 项目详情页「页签栏与内容之间那条空白带」的**验收断言**（issue #346）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * 人 2026-12-14 的原话（带截图）：「我标红的这个部分还是有很多空白，请把这个空白缩小」
 * ⇒ 标红的是**页签栏（概览 / 里程碑 / 任务 / 风险 / 成员）**与**其下方内容**之间的
 *    一条**横向空白带**。
 *
 * 根因（读 antd 6 源码，不是猜）：
 * - `.ant-tabs-nav`（页签栏）自带 `margin: var(--ant-tabs-horizontal-margin)`
 *   ⇒ `horizontalMargin = '0 0 16px 0'` ⇒ **页签栏自己就有 16px 的下边距**；
 * - antd 给「Card 里的 Tabs」还有一层 `--ant-card-tabs-margin-bottom`（负值）
 *   ⇒ **两层 margin 会叠加**（Tabs 是 flex 列容器 ⇒ 子项 margin 不折叠）
 *   ⇒ ⇒ 改的时候必须**一起看净效果**（别把间距改成负的、也别反而更大）。
 *
 * ## 钉死四件事（都是**不许回退**的）
 *
 * 1. **收边距的方式**：用 antd 6 的**语义化样式 prop** `styles.header`
 *    （`header` = 页签栏那块）⇒ **不许写全局 CSS 覆盖 `.ant-tabs-nav`**
 *    （那会影响**全站**所有页面的 Tabs）；
 * 2. **收成 0，不许是负数**（负间距 ⇒ 内容会顶到页签文字上）；
 * 3. **只改这个页面**（PM 模块里不许出现全局的 `.ant-tabs-nav` 覆盖）；
 * 4. **别顺手带走别的东西**：Card 的 padding（#336 定的 12）、页签栏的位置（`tabPosition`）
 *    、五个页签（它们共用这一个 Tabs）。
 *
 * ⚠️ **实测像素**由 `frontend/e2e/project-detail-tab-gap.spec.ts`（真浏览器）量
 *    —— 本脚本只钉**结构**（不联网、不装浏览器 ⇒ CI 的 agent-scripts job 每次都跑）。
 *
 * 用法：
 *   node scripts/e2e/project-detail-tab-gap.static.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 被断言的实现文件（相对仓根）。 */
const FILES = {
  detail: 'frontend/src/pages/module_pm/project/detail.tsx',
};

/** 「PM 模块」整个目录（不许出现全局的 `.ant-tabs-nav` 覆盖）。 */
const PM_MODULE_DIR = path.join(ROOT, 'frontend', 'src', 'pages', 'module_pm');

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
 * ⚠️ **为什么要去掉注释再断言**：源码里到处是解释性注释（比如
 *    「不写全局 CSS 覆盖 `.ant-tabs-nav`」）⇒ 直接 `includes` 会把**注释里的字**
 *    当成代码 ⇒ 断言会一直绿 ⇒ 守卫失效。
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/**
 * 递归列出目录下的源码文件（相对仓根）。
 *
 * ⚠️ **测试文件不算**（`*.test.tsx` / `*.spec.ts`）：它们里的 `.ant-tabs-nav`
 *    是**选择器**（量像素用的），不是样式覆盖 ⇒ 不该被当成「全局 CSS」。
 */
function listSources(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listSources(full));
    } else if (/\.(ts|tsx|css|less)$/.test(entry.name)) {
      if (/\.(test|spec)\.(ts|tsx)$/.test(entry.name)) continue;
      out.push(path.relative(ROOT, full).split(path.sep).join('/'));
    }
  }
  return out;
}

// ───────────────── ① 收边距的方式：语义化 styles prop（不许全局 CSS） ─────────────────
console.log('① 详情页：用 Tabs 的语义化 styles prop 收页签栏的下外边距');
{
  const source = stripComments(read(FILES.detail));
  check(
    'Tabs 传了 styles prop（antd 6 的语义化样式）',
    /<Tabs[\s\S]{0,400}?styles=\{\{/.test(source),
    'Tabs 上没有 styles ⇒ 只能用全局 CSS 覆盖 ⇒ 会影响全站所有 Tabs',
  );
  check(
    'styles 里收的是 header（= 页签栏那块）的 marginBottom',
    /styles=\{\{[^}]*header[^}]*marginBottom/.test(source),
    'styles 里没有 header.marginBottom ⇒ 收的不是页签栏 ⇒ 白改',
  );
  check(
    '页签栏的下外边距收成 0',
    /styles=\{\{[^}]*header[^}]*marginBottom:\s*0\s*\}/.test(source),
    '页签栏的下外边距不是 0 ⇒ 那条 16px 的空白带还在',
  );
  check(
    '不许是负间距（净效果必须 ≥ 0 ⇒ 内容不许顶到页签文字上）',
    !/marginBottom:\s*-/.test(source),
    '页签栏的下外边距是负数 ⇒ 内容会顶到页签文字上',
  );
}

// ───────────────── ② 不许全局 CSS 覆盖 .ant-tabs-nav ─────────────────
console.log('② 不许全局 CSS 覆盖 .ant-tabs-nav / .ant-tabs-top');
{
  const offenders = [];
  for (const rel of listSources(PM_MODULE_DIR)) {
    const source = stripComments(read(rel));
    if (/\.ant-tabs-(nav|top)\b/.test(source)) {
      offenders.push(rel);
    }
  }
  check(
    'PM 模块里没有覆盖 .ant-tabs-nav / .ant-tabs-top 的样式',
    offenders.length === 0,
    `这些文件里覆盖了页签栏的样式（会影响整个 PM 模块）：${offenders.join('、')}`,
  );
}

// ───────────────── ③ 只改这个页面：别的页面没被波及 ─────────────────
console.log('③ 只改这个页面：Card 的 padding / 页签栏的位置 / 五个页签');
{
  const source = stripComments(read(FILES.detail));
  check(
    'Card 的 body padding 还是 12（#336 定的值不许被这次改动带走）',
    /styles=\{\{\s*body:\s*\{\s*padding:\s*12\s*\}\s*\}\}/.test(source),
    'Card 的 body padding 不再是 12 ⇒ 详情页四周的留白被带偏了',
  );
  check(
    'Tabs 的位置没改（不许出现 tabPosition）',
    !source.includes('tabPosition'),
    '页签栏的位置被改了 ⇒ 那是另一个问题，不许混进本单',
  );
  for (const key of ['overview', 'milestones', 'tasks', 'risks', 'members']) {
    check(
      `页签「${key}」还在（五个页签共用这一个 Tabs）`,
      source.includes(`key: '${key}'`),
      `少了「${key}」页签 ⇒ 五个页签不再共用这个 Tabs`,
    );
  }
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 项目详情页页签空白带的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 项目详情页页签空白带的验收断言全部通过（${passed} 项）`);
