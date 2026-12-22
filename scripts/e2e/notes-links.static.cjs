/**
 * notes 目录归并守卫（issue #394）—— **静态断言**
 *
 * `docs/notes/` 从「89 篇平铺」改成「按 milestone 的代分 5 个子目录」之后，
 * 链接最容易碎 ⇒ 本脚本把「链接全通」变成**机器可查**的证据（不靠肉眼）。
 *
 * ⚠️ **纯文本扫描** ⇒ 不用装任何东西、不用起浏览器、不联网。
 *
 * ## 它钉住
 *
 * | # | 断言 |
 * | - | ---- |
 * | ① | `docs/notes/` 的**结构**是「`INDEX.md` + `TEMPLATE.md` + `assets/` + `v0/` `v1/` `v2/` `v6/` `_未归档/`」 |
 * | ② | **`INDEX.md` 与实际 note 文件一一对应**（每篇 note 都能在索引里找到 · 索引里也没有多出来的）⇒ **一篇不少** |
 * | ③ | **`docs/notes/**` 里的每个相对链接**目标**真实存在**（note 互链 · `../../superpowers/**` · `../../flow/**`） |
 * | ④ | **全仓**（`docs/` 等）里**指向 `docs/notes/` 的**相对链接目标**真实存在**（移动后路径变了 ⇒ 别留死链） |
 *
 * ⚠️ **为什么 ④ 要扫全仓、而 ③ 只扫 `docs/notes/**`**：
 *   仓里**本来就有 23 个坏链接**（`docs/archive/ai/` · `docs/legacy/` · `docs/superpowers/plans/` 里的历史文档）
 *   ⇒ 全仓「不许有坏链接」是**别的单**的事（而且会一直红）⇒ 本脚本只盯**与 `docs/notes/` 有关的**那些。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** `docs/notes/` 在仓里的位置。 */
const NOTES_DIR = path.join(ROOT, 'docs', 'notes');

/** 归并后的**期望结构**：根上只留索引、模板与截图，其余按「代」分子目录。 */
const EXPECTED_ROOT_ENTRIES = ['INDEX.md', 'TEMPLATE.md', 'assets', 'v0', 'v1', 'v2', 'v3', 'v6', '_未归档'];

/** 扫描时跳过的目录（依赖 / 生成物 / 本地一次性脚本 ⇒ 不是人写的链接）。 */
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.umi',
  '.umi-production',
  '.umi-test',
  'dist',
  'coverage',
  '.scratch',
  '.worktrees',
]);

/** markdown 行内链接：`[文字](目标)`（图片 `![图](目标)` 也会被这一条匹配到 ⇒ 正好也要验）。 */
const LINK_RE = /\[[^\]]*\]\(([^)\s]+)\)/g;

/** 断言失败列表。 */
const failures = [];

/** 断言通过的计数。 */
let passed = 0;

/**
 * 记一条断言的结果。
 *
 * @param {string} label 断言的名字。
 * @param {boolean} ok 是否通过。
 * @param {string} detail 失败时的细节（通过时忽略）。
 */
function check(label, ok, detail) {
  if (ok) {
    passed += 1;
    console.log(`✅ ${label}`);
    return;
  }
  failures.push(`${label}${detail ? ` ⇒ ${detail}` : ''}`);
  console.log(`❌ ${label}${detail ? ` ⇒ ${detail}` : ''}`);
}

/**
 * 递归列目录下的文件（跳过 `SKIP_DIRS`）。
 *
 * @param {string} dir 绝对路径。
 * @param {string[]} out 收集结果（原地追加）。
 * @returns {string[]} 收集到的绝对路径。
 */
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
      continue;
    }
    if (entry.isFile()) out.push(full);
  }
  return out;
}

/**
 * 把一个链接目标解析成**绝对路径**（去掉锚点与查询串 · 解 URL 编码）。
 *
 * @param {string} target 链接目标（相对路径）。
 * @param {string} fromDir 链接所在文件的目录。
 * @returns {string} 绝对路径。
 */
function resolveTarget(target, fromDir) {
  const clean = target.split('#')[0].split('?')[0];
  let decoded = clean;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    // 编码不合法 ⇒ 用原样（下面 existsSync 会判它不存在）
  }
  return path.resolve(fromDir, decoded);
}

/**
 * 抽出文件里的所有 markdown 相对链接（**跳过** http / mailto / 纯锚点）。
 *
 * @param {string} file 绝对路径。
 * @returns {{ line: number, target: string }[]} 链接列表。
 */
function extractLinks(file) {
  const src = fs.readFileSync(file, 'utf8');
  const out = [];
  src.split(/\r?\n/).forEach((line, idx) => {
    LINK_RE.lastIndex = 0;
    let m;
    while ((m = LINK_RE.exec(line))) {
      const target = m[1];
      if (/^(https?:|mailto:|data:|#)/i.test(target)) continue;
      out.push({ line: idx + 1, target });
    }
  });
  return out;
}

/**
 * 仓根相对路径（正斜杠）—— 只为打印好看。
 *
 * @param {string} abs 绝对路径。
 * @returns {string} 相对仓根的路径。
 */
function rel(abs) {
  return path.relative(ROOT, abs).replace(/\\/g, '/');
}

// ───────────────────────────── ① 结构 ─────────────────────────────
console.log('① docs/notes/ 的结构（根上只留索引 / 模板 / 截图，其余按「代」分目录）');
{
  const entries = fs.existsSync(NOTES_DIR)
    ? fs.readdirSync(NOTES_DIR, { withFileTypes: true }).map((e) => e.name)
    : [];
  const actual = [...entries].sort();
  const expected = [...EXPECTED_ROOT_ENTRIES].sort();
  check(
    'docs/notes/ 根目录 = INDEX.md + TEMPLATE.md + assets/ + 6 个子目录',
    JSON.stringify(actual) === JSON.stringify(expected),
    `实际：${actual.join(' / ')}`,
  );
  for (const dir of ['v0', 'v1', 'v2', 'v3', 'v6', '_未归档']) {
    check(`docs/notes/${dir}/ 存在且是目录`, fs.existsSync(path.join(NOTES_DIR, dir)));
  }
  for (const file of ['INDEX.md', 'TEMPLATE.md']) {
    check(`docs/notes/${file} 存在`, fs.existsSync(path.join(NOTES_DIR, file)));
  }
}

// ───────────────────────────── ② 索引与文件一一对应 ─────────────────────────────
console.log('\n② INDEX.md 与实际 note 文件一一对应（⇒ 一篇不少 · 也不许多）');
{
  const noteFiles = walk(NOTES_DIR)
    .filter((f) => f.endsWith('.md'))
    .map((f) => rel(f))
    .filter((r) => r !== 'docs/notes/INDEX.md' && r !== 'docs/notes/TEMPLATE.md')
    .sort();

  const indexFile = path.join(NOTES_DIR, 'INDEX.md');
  const indexed = new Set();
  if (fs.existsSync(indexFile)) {
    for (const { target } of extractLinks(indexFile)) {
      const abs = resolveTarget(target, NOTES_DIR);
      // 只认**指向 note 文件本身**的链接（目录链接 / 模板 / 索引自身都不算）
      if (!abs.startsWith(NOTES_DIR) || !abs.endsWith('.md')) continue;
      const r = rel(abs);
      if (r === 'docs/notes/INDEX.md' || r === 'docs/notes/TEMPLATE.md') continue;
      indexed.add(r);
    }
  }

  const missing = noteFiles.filter((r) => !indexed.has(r));
  const extra = [...indexed].filter((r) => !noteFiles.includes(r)).sort();

  check(
    `每篇 note 都能在 INDEX.md 里找到（共 ${noteFiles.length} 篇）`,
    missing.length === 0,
    missing.length ? `缺 ${missing.length} 篇：${missing.slice(0, 5).join(' / ')}…` : '',
  );
  check('INDEX.md 里没有多出来的条目', extra.length === 0, extra.join(' / '));
}

// ───────────────────────────── ③ notes 内部的相对链接 ─────────────────────────────
console.log('\n③ docs/notes/** 里的每个相对链接 ⇒ 目标真实存在');
{
  const broken = [];
  let count = 0;
  for (const file of walk(NOTES_DIR)) {
    if (!file.endsWith('.md')) continue;
    for (const { line, target } of extractLinks(file)) {
      count += 1;
      const abs = resolveTarget(target, path.dirname(file));
      if (!fs.existsSync(abs)) broken.push(`${rel(file)}:${line} ⇒ ${target}`);
    }
  }
  check(
    `docs/notes/** 的 ${count} 个相对链接全部可达`,
    broken.length === 0,
    broken.length ? `坏 ${broken.length} 个：${broken.slice(0, 8).join(' | ')}` : '',
  );
}

// ───────────────────────────── ④ 全仓指向 notes 的相对链接 ─────────────────────────────
console.log('\n④ 全仓里指向 docs/notes/ 的相对链接 ⇒ 目标真实存在');
{
  const broken = [];
  let count = 0;
  for (const file of walk(ROOT)) {
    if (!file.endsWith('.md')) continue;
    const relFile = rel(file);
    if (relFile.startsWith('docs/notes/')) continue;
    for (const { line, target } of extractLinks(file)) {
      const abs = resolveTarget(target, path.dirname(file));
      if (!abs.startsWith(NOTES_DIR)) continue;
      count += 1;
      if (!fs.existsSync(abs)) broken.push(`${relFile}:${line} ⇒ ${target}`);
    }
  }
  check(
    `指向 docs/notes/ 的 ${count} 个相对链接全部可达`,
    broken.length === 0,
    broken.length ? `坏 ${broken.length} 个：${broken.slice(0, 8).join(' | ')}` : '',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ notes 目录归并守卫失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   · ${f}`);
  process.exit(1);
}
console.log(`✅ notes 目录归并守卫全部通过（${passed} 项）`);
