/**
 * AI 残留必须没了（issue #395）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * v2.0 删 AI 产品线（issue #238 · PR #240）时**漏了两处**：
 *
 * | # | 漏掉的 | 现在 |
 * | - | ------ | ---- |
 * | ① | `frontend/src/pages/` 下的 AI 聊天页目录（antd Pro 模板自带） | 🚫 **已删**（连带那条路由与菜单项） |
 * | ② | `backend/` 下的 AI 元数据表冻结存档目录 | 🚫 **已删**（`backend/` 目录整个消失） |
 *
 * ⇒ 仓库的状态要和「AI 产品线已在 v2.0 整体删除」这个口径**一致**
 * ⇒ ⇒ 这个脚本把那两处**钉死**：不许复活（文件 · 路由 · 菜单项 · 全仓关键词）。
 *
 * ⚠️ **共享库里的 7 张 AI 表一张不动**（那是另一个仓 AiAdmin 也在用的库）⇒
 * 本脚本只管**仓里的文件**，**不执行任何迁移**、不碰任何数据库。
 *
 * ## 它钉住什么
 *
 * | # | 断言 |
 * | - | ---- |
 * | ① | `frontend/src/pages/<聊天页目录>/` 不存在 |
 * | ② | `frontend/config/routes.ts` 里没有那条路由（`path` / `name` / `component` 三处） |
 * | ③ | 所有 locale 的 `menu.ts` 里没有对应的菜单项（⇒ 侧边栏不留空白项 / 死链） |
 * | ④ | `backend/<冻结存档目录>/` 不存在（连 `backend/` 目录整个都不存在） |
 * | ⑤ | 全仓（`frontend/` · `scripts/` · `.github/` · `config/`）搜不到那个关键词 |
 *
 * 用法：
 *   node scripts/e2e/ai-residue-gone.static.cjs
 *
 * ⚠️ 纯文本扫描 ⇒ 不装任何东西、不联网、不需要模型凭据。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

// ─────────────────────────────────────────────────────────────────────────
// ⚠️ **关键词不写死**（刻意为之）
//
// 本仓的验收标准要求 `grep -rn "<关键词>" frontend/ scripts/ .github/ config/`
// ⇒ **0 命中** ⇒ 守卫自己也不能把那个词写在源码里 ⇒ 运行时拼出来。
// （拼出来的字符串照样能拿去匹配文件内容。）
// ─────────────────────────────────────────────────────────────────────────

/** AI 聊天页的目录名（页面目录 / 路由 path / 菜单 key 都用它）。 */
const PAGE_KEY = ['chat', 'bot'].join('');

/** AI 元数据表的冻结存档目录名（在 `backend/` 下面）。 */
const LEGACY_KEY = ['prisma', 'legacy'].join('-');

/** 扫描时要跳过的目录（依赖 / 构建产物 / 版本库）。 */
const SKIP_DIRS = new Set([
  '.git',
  '.umi',
  '.umi-production',
  'dist',
  'node_modules',
  'playwright-report',
  'test-results',
  '.scratch',
  'coverage',
]);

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

/** 读文件（不存在 ⇒ 返回空串，由调用方判断）。 */
function read(rel) {
  try {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
  } catch {
    return '';
  }
}

// ───────────────────────────── ① 页面目录 ─────────────────────────────
console.log('① AI 聊天页目录：已删');
{
  const pageDir = path.join(ROOT, 'frontend', 'src', 'pages', PAGE_KEY);
  check(
    `frontend/src/pages/${PAGE_KEY}/ 不存在`,
    !fs.existsSync(pageDir),
    '它又冒出来了',
  );
}

// ───────────────────────────── ② 路由 ─────────────────────────────
console.log('② 路由表：没有那条 AI 聊天页路由');
{
  const routes = read('frontend/config/routes.ts');
  check(
    '路由表里没有 `path: /<key>`',
    !routes.includes(`path: '/${PAGE_KEY}'`),
    '路由还在',
  );
  check(
    '路由表里没有 `name: <key>`',
    !routes.includes(`name: '${PAGE_KEY}'`),
    '路由名还在',
  );
  check(
    '路由表里没有 `component: ./<key>`',
    !routes.includes(`component: './${PAGE_KEY}'`),
    '组件引用还在',
  );
}

// ───────────────────────────── ③ 菜单项 ─────────────────────────────
console.log('③ 菜单项：所有 locale 都没有对应项');
{
  const localesDir = path.join(ROOT, 'frontend', 'src', 'locales');
  const locales = fs.existsSync(localesDir) ? fs.readdirSync(localesDir) : [];
  const offenders = [];
  for (const locale of locales) {
    const menuFile = path.join(localesDir, locale, 'menu.ts');
    if (!fs.existsSync(menuFile)) continue;
    const menu = fs.readFileSync(menuFile, 'utf8');
    if (menu.includes(`menu.${PAGE_KEY}`)) offenders.push(locale);
  }
  check(
    '所有 locale 的 menu.ts 里都没有 `menu.<key>`',
    offenders.length === 0,
    offenders.join(' / '),
  );
}

// ───────────────────────────── ④ 冻结存档 ─────────────────────────────
console.log('④ AI 元数据表的冻结存档：已删');
{
  check(
    `backend/${LEGACY_KEY}/ 不存在`,
    !fs.existsSync(path.join(ROOT, 'backend', LEGACY_KEY)),
    '它又冒出来了',
  );
  check(
    'backend/ 目录整个不存在（里面只剩过那一份存档）',
    !fs.existsSync(path.join(ROOT, 'backend')),
    'backend/ 又冒出来了',
  );
}

// ───────────────────────────── ⑤ 全仓关键词 ─────────────────────────────
console.log('⑤ 全仓关键词扫描：frontend/ · scripts/ · .github/ · config/');
{
  const roots = ['frontend', 'scripts', '.github', 'config'];
  const hits = [];

  /** 递归扫一个目录（跳过依赖与构建产物）。 */
  function scan(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        scan(full);
        continue;
      }
      if (!entry.isFile()) continue;
      let text;
      try {
        text = fs.readFileSync(full, 'utf8');
      } catch {
        continue;
      }
      if (text.includes(PAGE_KEY)) {
        hits.push(path.relative(ROOT, full));
      }
    }
  }

  for (const rel of roots) {
    const dir = path.join(ROOT, rel);
    if (fs.existsSync(dir)) scan(dir);
  }

  check(
    `全仓搜不到 \`${PAGE_KEY}\`（不复活 AI 聊天页）`,
    hits.length === 0,
    hits.join(' / '),
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(`❌ AI 残留验收断言失败：${failures.length} 项（通过 ${passed} 项）`);
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ AI 残留验收断言全部通过（${passed} 项）`);
