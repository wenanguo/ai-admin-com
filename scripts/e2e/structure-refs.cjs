/**
 * 结构断言查询工具（issue #350）—— **只读**
 * （不装任何东西、不联网、不需要浏览器、**不改任何文件**）。
 *
 * ## 为什么要有它
 *
 * 「改结构 ⇒ 既有测试没跟着改」这件事**已经踩了三次**：
 *
 * | # | 改了什么 | 漏改了什么 | 后果 |
 * | - | -------- | ---------- | ---- |
 * | 1 | #327 改了 label（「开始日期」→「计划区间」） | #322 留下的 `form-control-variant.spec.ts` | CI 红 ⇒ 补改才绿 |
 * | 2 | #336 详情页不套白卡 | #306 的 `task-tab-layout.spec.ts`（两条找「白底」的断言） | CI 红 2 项 ⇒ 补改才绿 |
 * | 3 | #342 搜索框改 `Input.Search`（去掉「查询」按钮） | **十几处** `xx-query-button` 断言 | CI 一度红 6 项 |
 *
 * ⇒ 共同点：改的是**结构**（label / 白底 / 布局 / 搜索框形态 / 配色），
 *   而**断言那个结构的测试散落在多个文件**（守卫 + 组件测试 + e2e + **别的模块的 e2e**）
 *   ⇒ ⇒ 改的人**不知道要一起改**。
 *
 * ⇒ 本工具就是那个「**不知道要一起改**」的解药：
 *   **改结构前先跑它** ⇒ 列出所有提到这个结构的断言 ⇒ 挨个改 ⇒ 把输出贴进 PR 正文。
 *
 * ## 用法
 *
 * ```bash
 * node scripts/e2e/structure-refs.cjs <关键词> [更多关键词…]
 * ```
 *
 * - **多个关键词** = **并集**（任一命中即列出）；
 * - 匹配**不区分大小写**（搜 `title` 也能命中 `headerTitle` / `task-view-title`）；
 * - **只读** ⇒ 跑完 `git status` 一定干净；
 * - **无参数** ⇒ 打印用法 + 内置常用关键词清单，**退出码 0**（不是错误）。
 *
 * ## 扫哪三类文件
 *
 * | 组 | 位置 |
 * | -- | ---- |
 * | 守卫 | `scripts/e2e/*.static.cjs` |
 * | 浏览器 e2e | `frontend/e2e/*.spec.ts` |
 * | 组件测试 | `frontend/src/` 下所有 `*.test.ts` / `*.test.tsx` / `*.spec.ts` / `*.spec.tsx` |
 *
 * ⚠️ **只扫这三类**（不是全部源码）⇒ 因为「断言结构的地方」只可能在这三类里
 *    ⇒ 文件数 **123**（守卫 18 + e2e 27 + 组件测试 78）⇒ 毫秒级。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/**
 * 常用关键词（无参数时打印这份清单）。
 *
 * ⚠️ **为什么内置清单**：关键词要人工想 ⇒ 新手会「不知道该搜什么」⇒ 空手而归。
 *    这份清单覆盖了历史上踩坑的那几类结构（白底 / 标题 / 搜索框 / 形态 / 布局）。
 */
const COMMON_KEYWORDS = [
  'ProCard',
  'ant-pro-card',
  'headerTitle',
  'task-view-title',
  'query-button',
  'search-input',
  'embedded',
  'marginBottom',
  'variant',
  'title',
];

/**
 * 扫描范围（三类）。
 *
 * - `dir`：相对仓根的目录；
 * - `recursive`：是否递归；
 * - `match`：文件名过滤器（拿**文件名**，不是全路径）。
 */
const SCAN_GROUPS = [
  {
    label: '守卫',
    dir: path.join(ROOT, 'scripts', 'e2e'),
    recursive: false,
    match: (name) => name.endsWith('.static.cjs'),
  },
  {
    label: '浏览器 e2e',
    dir: path.join(ROOT, 'frontend', 'e2e'),
    recursive: false,
    match: (name) => name.endsWith('.spec.ts'),
  },
  {
    label: '组件测试',
    dir: path.join(ROOT, 'frontend', 'src'),
    recursive: true,
    match: (name) => /\.(test|spec)\.(ts|tsx)$/.test(name),
  },
];

/** 递归时**跳过**的目录（生成物 / 依赖 ⇒ 不是人写的断言）。 */
const SKIP_DIRS = new Set([
  'node_modules',
  '.umi',
  '.umi-production',
  '.umi-test',
  'dist',
  'coverage',
]);

/** 单行输出的最大长度（超了截断 ⇒ 输出能直接贴进 PR 正文）。 */
const MAX_LINE = 160;

/**
 * 列出某个目录下的文件（相对仓根、正斜杠）。
 *
 * @param {string} dir 绝对路径。
 * @param {boolean} recursive 是否递归。
 * @param {(name: string) => boolean} match 文件名过滤器。
 * @returns {string[]} 相对仓根的路径数组（已排序）。
 */
function listFiles(dir, recursive, match) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!recursive) continue;
      if (SKIP_DIRS.has(entry.name)) continue;
      out.push(...listFiles(full, recursive, match));
      continue;
    }
    if (!entry.isFile()) continue;
    if (!match(entry.name)) continue;
    out.push(path.relative(ROOT, full).replace(/\\/g, '/'));
  }
  return out.sort();
}

/**
 * 收集要扫的全部文件（三类，按组顺序）。
 *
 * @returns {{ group: string, files: string[] }[]} 每组一份。
 */
function collectTargets() {
  return SCAN_GROUPS.map((g) => ({
    group: g.label,
    files: listFiles(g.dir, g.recursive, g.match),
  }));
}

/**
 * 一行里有没有命中任一关键词（**不区分大小写**）。
 *
 * @param {string} line 该行内容。
 * @param {string[]} lowered 预先小写化的关键词。
 * @returns {boolean} 命中与否。
 */
function lineMatches(line, lowered) {
  const haystack = line.toLowerCase();
  return lowered.some((kw) => haystack.includes(kw));
}

/**
 * 截断超长的行（保留前面的部分 ⇒ 断言的关键字一般都在前面）。
 *
 * @param {string} line 该行内容。
 * @returns {string} 处理后的行（去掉行尾空白）。
 */
function shorten(line) {
  const trimmed = line.replace(/\s+$/, '');
  return trimmed.length > MAX_LINE ? `${trimmed.slice(0, MAX_LINE)}…` : trimmed;
}

/** 打印用法 + 内置常用关键词清单。 */
function printUsage() {
  console.log('🔍 结构断言查询（issue #350）—— 只读：不改任何文件');
  console.log('');
  console.log('用法：');
  console.log('  node scripts/e2e/structure-refs.cjs <关键词> [更多关键词…]');
  console.log('');
  console.log('例：');
  console.log('  node scripts/e2e/structure-refs.cjs query-button');
  console.log('  node scripts/e2e/structure-refs.cjs ProCard 开始日期');
  console.log('');
  console.log('💡 常用关键词（改什么就搜什么）：');
  for (const kw of COMMON_KEYWORDS) console.log(`   · ${kw}`);
  console.log('');
  console.log('📂 扫描范围（只读）：');
  console.log('   · scripts/e2e/*.static.cjs');
  console.log('   · frontend/e2e/*.spec.ts');
  console.log('   · frontend/src/ 下所有 *.test.ts / *.test.tsx / *.spec.ts / *.spec.tsx');
  console.log('');
  console.log('⚠️ 匹配**不区分大小写**；多个关键词 = 并集；没有命中也退出 0。');
}

/**
 * 查一个（或多个）关键词。
 *
 * @param {string[]} keywords 关键词（去重、去空）。
 * @returns {{ files: number, hits: number }} 命中的**文件数**与**处数**。
 */
function search(keywords) {
  const lowered = keywords.map((k) => k.toLowerCase());
  const targets = collectTargets();

  console.log(
    `🔍 结构断言查询（issue #350）—— 只读：不改任何文件 · 关键词：${keywords.join(' / ')}`,
  );
  console.log('');

  let fileCount = 0;
  let hitCount = 0;

  for (const { group, files } of targets) {
    /** 这一组里命中的文件（按组收集，最后统一按路径排序输出）。 */
    const hits = [];
    for (const rel of files) {
      const source = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      const lines = source.split(/\r?\n/);
      const matched = [];
      lines.forEach((line, idx) => {
        if (!lineMatches(line, lowered)) return;
        matched.push({ no: idx + 1, text: shorten(line) });
      });
      if (matched.length > 0) hits.push({ rel, matched });
    }
    if (hits.length === 0) continue;

    console.log(`── ${group} ──────────────────────────────`);
    for (const { rel, matched } of hits) {
      console.log(rel);
      for (const m of matched) console.log(`  ${m.no}: ${m.text}`);
      console.log('');
      fileCount += 1;
      hitCount += matched.length;
    }
  }

  if (fileCount === 0) {
    console.log('（没有命中 —— 换个别关键词试试？中文标签请原样写。）');
    console.log('');
  }

  console.log(`共 ${fileCount} 个文件 / ${hitCount} 处`);
  console.log('');
  console.log('💡 这些就是「改这个结构时**要一起改**」的地方 ⇒ 挨个改完再提 PR。');
  return { files: fileCount, hits: hitCount };
}

// ───────────────────────────── 入口 ─────────────────────────────

/**
 * 命令行入口（**只有直接跑这个脚本时才走** ⇒ 被 `require` 时不会自动执行）。
 *
 * @returns {number} 退出码。
 */
function main() {
  const args = process.argv.slice(2);

  // 无参数 / 要帮助 ⇒ 打印用法（**退出码 0** —— 不是错误）
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
    printUsage();
    return 0;
  }

  const unknown = args.filter((a) => a.startsWith('-'));
  if (unknown.length > 0) {
    console.error(`❌ 不认识的参数：${unknown.join(' ')}`);
    console.error('');
    printUsage();
    return 1;
  }

  const keywords = [...new Set(args.map((a) => a.trim()).filter((a) => a.length > 0))];
  if (keywords.length === 0) {
    printUsage();
    return 0;
  }

  try {
    search(keywords);
  } catch (err) {
    console.error(`❌ 查询失败：${err && err.message ? err.message : String(err)}`);
    return 1;
  }
  return 0;
}

module.exports = {
  main,
  search,
  printUsage,
  collectTargets,
  COMMON_KEYWORDS,
};

// ⚠️ **只有直接跑它才执行**（被测试 `require` 时只导出函数 ⇒ 不会自己跑一遍）
if (require.main === module) {
  process.exit(main());
}
