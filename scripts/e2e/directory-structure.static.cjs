/**
 * 目录结构文档的静态断言（issue #393）—— **只读**
 * （不装任何东西、不联网、不需要浏览器、不改任何文件）。
 *
 * ## 🚧 状态：骨架（skeleton）
 *
 * 本文件先落**骨架**（解析器 + 候选路径抽取）⇒ 后续提交再补齐断言。
 * 骨架阶段只**打印**解析结果（退出码 0）⇒ 不误报。
 *
 * ## 为什么要有它
 *
 * `docs/directory-structure.md` 回答「东西放在哪」⇒ 它的价值全在**准确**。
 * 而「文档写的目录被删了 / 改名了」这类漂移**没人会发现** ⇒ 直到有人按文档找文件扑空。
 *
 * ⇒ 这个脚本把文档里点名的路径**逐个 `fs.existsSync`** ⇒ 少一个就红 ⇒ CI 立刻知道文档过期了。
 *
 * 用法：
 *   node scripts/e2e/directory-structure.static.cjs
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 被断言的文档（相对仓根）。 */
const DOC = 'docs/directory-structure.md';

/**
 * **顶层**目录白名单 —— 只有以这些开头的 token 才被当成「仓内路径」。
 *
 * ⚠️ 为什么要有白名单：文档里还有一堆**不是路径**的反引号内容
 *    （权限码 `module_pm_project:pm_task:query` · i18n key `app.error.render.description`
 *    · 占位符 `<component_path>` · 命令 `npx max openapi` …）
 * ⇒ 一律不查。
 */
const TOP_LEVEL_DIRS = [
  '.agents',
  '.claude',
  '.github',
  '.husky',
  '.pi',
  'backend',
  'docker',
  'docs',
  'dsh',
  'frontend',
  'scripts',
];

/** 读文件（不存在 ⇒ 抛错，由顶层统一报错退出）。 */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/**
 * 从文档里抽出**候选仓内路径**。
 *
 * @param {string} text 文档全文。
 * @returns {string[]} 去重后的候选路径（相对仓根、正斜杠、已排序）。
 */
function extractCandidatePaths(text) {
  /** 文档里所有反引号包裹的内容。 */
  const tokens = text.match(/`[^`\n]+`/g) || [];
  const out = new Set();

  for (const raw of tokens) {
    const token = raw.slice(1, -1).trim();
    // 占位符 / 通配 ⇒ 不是「某一个具体路径」⇒ 跳过
    if (/[<>*?]/.test(token)) continue;
    // 必须含 `/` 且首段是已知顶层目录 ⇒ 否则不是仓内路径
    if (!token.includes('/')) continue;
    const top = token.split('/')[0];
    if (!TOP_LEVEL_DIRS.includes(top)) continue;
    out.add(token.replace(/\/+$/, ''));
  }

  return [...out].sort();
}

/**
 * 命令行入口。
 *
 * @returns {number} 退出码。
 */
function main() {
  console.log('🚧 目录结构静态断言（issue #393）—— **骨架阶段**：只解析，不判定');
  console.log('');

  const text = read(DOC);
  const candidates = extractCandidatePaths(text);

  console.log(`📄 ${DOC} 里解析出 ${candidates.length} 个候选仓内路径：`);
  for (const p of candidates) {
    const exists = fs.existsSync(path.join(ROOT, p));
    console.log(`   ${exists ? '✓' : '✗'} ${p}`);
  }
  console.log('');
  console.log('💡 下一提交：把上面的「存在性」变成**断言**（缺一个就红）+ 补齐文档一致性检查。');
  return 0;
}

module.exports = { main, extractCandidatePaths, TOP_LEVEL_DIRS };

// ⚠️ **只有直接跑它才执行**（被测试 `require` 时只导出函数）
if (require.main === module) {
  process.exit(main());
}
