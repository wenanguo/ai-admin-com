/**
 * 表单控件去掉灰底的验收断言（issue #322）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器、不需要构建）。
 *
 * ## 为什么要有它
 *
 * 人 2026-12-10 的原话：「现在录入框背景是灰色的，我不需要这个灰色，跟界面颜色一致就行」。
 *
 * 根因**不是**某个组件写错了，而是 `frontend/config/config.ts` 的全局
 * `antd.configProvider.variant: 'filled'` ⇒ antd 6 的 `filled` 变体背景是
 * `token.colorFillTertiary` = `rgba(0,0,0,0.04)`（灰）⇒ **全站**的输入框 / 下拉 /
 * 日期 / 数字框都是灰底。
 *
 * 方案（人已拍板「甲」）：全局改成 `variant: 'outlined'`。
 *
 * 这几条是**结构性的**（改回去不会有编译错误，只会有体验回退）⇒ 靠肉眼看不出来
 * ⇒ 用一个脚本钉死：
 *
 * 1. 全局 `variant` 必须是 `'outlined'`（不是 `'filled'`）；
 * 2. `config.ts` 里**只改了这一处**（主题色 / token / 其它 antd 配置一个字没动）；
 * 3. **全站**没有把录入控件的 `variant` 又写回 `'filled'`
 *    （组件级的 `variant` 优先于全局 ⇒ 写死了灰底就回来了）；
 * 4. 没有用**局部 CSS 覆盖**去「假装」改掉灰底（要从根上改配置）；
 * 5. 四个列表页的工具栏搜索框还在（这次改造没顺手改别的结构）。
 *
 * ⚠️ 「实际算不算白底」由 **Playwright e2e** 量 computed 值
 *    （`frontend/e2e/form-control-variant.spec.ts`）—— 静态断言只管「配置与结构」，
 *    两层合起来才是完整验收。
 *
 * 用法：
 *   node scripts/e2e/form-control-variant.static.cjs
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 全局 antd 配置所在的文件。 */
const CONFIG_FILE = 'frontend/config/config.ts';

/** 四个列表页的工具栏搜索框（data-testid）—— 这次改造不许动它们。 */
const TOOLBAR_SEARCH_INPUTS = [
  { file: 'frontend/src/components/pm/task/TaskToolbar.tsx', testId: 'task-search-input' },
  {
    file: 'frontend/src/components/pm/project/ProjectToolbar.tsx',
    testId: 'project-search-input',
  },
  {
    file: 'frontend/src/components/pm/milestone/MilestoneToolbar.tsx',
    testId: 'milestone-search-input',
  },
  { file: 'frontend/src/components/pm/risk/RiskToolbar.tsx', testId: 'risk-search-input' },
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

/** 读文件（不存在 ⇒ 抛错，由顶层统一报错退出）。 */
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/** 归一化换行符（CRLF → LF）。 */
function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n');
}

/** 从 git 读某个 ref 下的文件内容；读不到 ⇒ null。 */
function gitShow(ref, rel) {
  try {
    return execFileSync('git', ['show', `${ref}:${rel}`], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

/** 找基线分支（拿来做「只改了一处」的比对）。找不到 ⇒ null。 */
function findBaseRef() {
  const candidates = [];
  if (process.env.GITHUB_BASE_REF) {
    candidates.push(`origin/${process.env.GITHUB_BASE_REF}`);
  }
  candidates.push('origin/main', 'origin/master', 'main', 'master');
  for (const ref of candidates) {
    try {
      execFileSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], {
        cwd: ROOT,
        stdio: 'ignore',
      });
      return ref;
    } catch {
      /* 试下一个 */
    }
  }
  return null;
}

/**
 * 取出 `antd: { … }` 这一块的源码（按大括号配平）。
 *
 * ⚠️ 只用于「这个配置块里有没有被顺手改过」这种断言 ⇒ 不需要真正的解析器。
 */
function antdBlock(source) {
  const match = /\n[ \t]*antd\s*:\s*\{/.exec(source);
  if (!match) return null;
  const open = source.indexOf('{', match.index);
  if (open === -1) return null;
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  return null;
}

/**
 * 去掉源码里的注释（行注释 + 块注释）。
 *
 * ⚠️ 必须去：**注释里写着 `variant="filled"`（提醒人别这么写）不该被当成真代码**。
 */
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

/**
 * 把配置块**归一化**：去掉注释、去掉 `variant` 那一行、压掉空白。
 *
 * 用途：断言「除了 variant，别的 antd 配置一个字没动」。
 */
function normalizeBlock(block) {
  return block
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .split('\n')
    .filter((line) => !/\bvariant\s*:/.test(line))
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

/** 递归列出 `frontend/src` 下的源码文件（跳过构建产物与依赖）。 */
function listSourceFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.umi' || entry.name.startsWith('.umi-')) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listSourceFiles(full, acc);
    } else if (/\.(ts|tsx|less|css)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

/**
 * 找出 `variant="filled"` 这类属性，并报出它挂在**哪个组件**上。
 *
 * antd 的 `variant` 有两套含义：
 * - **表单控件**（Input / Select / DatePicker …）的 `filled` = 灰底 ⇒ **不许出现**；
 * - **卡片**（Card / StatisticCard）的 `filled` = 卡片填充样式 ⇒ 与本单无关。
 *
 * ⇒ 这里用「白名单」区分：白名单里的组件放行，其它一律当作「灰底回来了」。
 */
function findFilledVariants(source) {
  const hits = [];
  const attr = /\bvariant\s*=\s*(?:"filled"|'filled'|\{\s*['"]filled['"]\s*\})/g;
  const opens = [...source.matchAll(/<([A-Za-z][\w.]*)/g)].map((m) => ({
    name: m[1],
    index: m.index,
  }));
  let match;
  while ((match = attr.exec(source)) !== null) {
    let tag = '(未知)';
    for (const open of opens) {
      if (open.index < match.index) tag = open.name;
      else break;
    }
    hits.push(tag);
  }
  return hits;
}

// ───────────────────────────── ① 全局 variant ─────────────────────────────
console.log('① 全局 antd 变体：filled → outlined');
{
  const config = read(CONFIG_FILE);
  const block = antdBlock(config);
  check(`${CONFIG_FILE}：找得到 antd 配置块`, block !== null);
  const variant = block && block.match(/variant\s*:\s*'([a-z]+)'/);
  check(
    `${CONFIG_FILE}：configProvider.variant 是 'outlined'`,
    variant !== null && variant[1] === 'outlined',
    variant === null ? '没找到 variant 配置' : `现在是 '${variant[1]}'`,
  );
}

// ───────────────────────────── ② 只改了这一处 ─────────────────────────────
console.log('② config.ts：除了 variant，别的 antd 配置一个字没动');
{
  const baseRef = findBaseRef();
  if (!baseRef) {
    console.log('  ⚠ 找不到基线分支（git 历史不可用）⇒ 跳过本项（只警告，不失败）');
  } else {
    const baseText = gitShow(baseRef, CONFIG_FILE);
    if (baseText === null) {
      console.log(`  ⚠ ${CONFIG_FILE}：基线分支没有这个文件 ⇒ 跳过`);
    } else {
      const baseBlock = antdBlock(baseText);
      const nowBlock = antdBlock(read(CONFIG_FILE));
      check(
        `${CONFIG_FILE}：antd 配置块与 ${baseRef} 逐字相同（去掉注释与 variant 行后）`,
        baseBlock !== null &&
          nowBlock !== null &&
          normalizeBlock(baseBlock) === normalizeBlock(nowBlock),
        'antd 配置块里多了/少了东西 ⇒ 超出本单的范围',
      );
    }
  }
}

// ───────────────────────────── ③ 没有局部的 filled 覆盖 ─────────────────────────────
console.log('③ 全站：录入控件不许再写 variant="filled"');
{
  // 卡片类的 filled 变体与本单无关（antd 的 Card 也有 variant）⇒ 白名单放行。
  const CARD_VARIANT_ALLOWLIST = new Set(['Card', 'StatisticCard']);
  const files = listSourceFiles(path.join(ROOT, 'frontend', 'src'));
  let bad = 0;
  for (const file of files) {
    const source = stripComments(fs.readFileSync(file, 'utf8'));
    for (const tag of findFilledVariants(source)) {
      if (CARD_VARIANT_ALLOWLIST.has(tag)) continue;
      bad += 1;
      console.log(
        `  ✗ ${path.relative(ROOT, file).replace(/\\/g, '/')}：<${tag}> 上写着 variant="filled"`,
      );
    }
  }
  check('frontend/src 里没有录入控件写死 variant="filled"', bad === 0, `有 ${bad} 处`);
}

// ───────────────────────────── ④ 没有用 CSS 覆盖假装修好 ─────────────────────────────
console.log('④ 没有用局部 CSS 覆盖去「假装」改掉灰底');
{
  const files = listSourceFiles(path.join(ROOT, 'frontend', 'src')).filter((f) =>
    /\.(less|css)$/.test(f),
  );
  let bad = 0;
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    if (source.includes('colorFillTertiary')) {
      bad += 1;
      console.log(`  ✗ ${rel}：出现了 colorFillTertiary（灰底的那个 token）`);
    }
    // 局部改 antd 表单控件背景 ⇒ 只能是「假装修好了」⇒ 不许有
    const override = source.match(
      /\.ant-(input|select|picker|input-number)[^{]*\{[^}]*background[^}]*\}/g,
    );
    if (override) {
      bad += 1;
      console.log(`  ✗ ${rel}：有覆盖 antd 表单控件背景的规则`);
    }
  }
  check('frontend/src 的样式文件里没有改 antd 表单控件背景的规则', bad === 0, `有 ${bad} 处`);
}

// ───────────────────────────── ⑤ 结构没动 ─────────────────────────────
console.log('⑤ 四个列表页的工具栏搜索框还在');
{
  for (const { file, testId } of TOOLBAR_SEARCH_INPUTS) {
    const source = read(file);
    check(`${file}：${testId}`, source.includes(testId), '少了这个控件');
  }
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 表单控件配色的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 表单控件配色的验收断言全部通过（${passed} 项）`);
