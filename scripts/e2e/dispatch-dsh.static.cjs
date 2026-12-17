#!/usr/bin/env node
/**
 * 验收脚本 —— **「pi 拔干净了 + 派活不再靠 pi + provider 归位给 dsh」**（issue #123 · #168）。
 *
 * ## 为什么要有它
 *
 * 「拔 pi」这件事**很容易退回去**：
 * - 有人为了省事又把 `@earendil-works/pi-coding-agent` 加回依赖；
 * - 有人把 `pi-launcher.js` 加回派活器；
 * - 有人 import 了 pi 的类型（⇒ 编译期才发现 ⇒ 太晚）。
 *
 * ⇒ 这条脚本把几件事**钉成可执行的断言**（任何机器 / CI 都能跑，**零依赖**）：
 *
 * 1. **依赖树里没有 pi**（各 `package.json` 的**直接依赖**里没有 `@earendil-works/pi-*`）；
 * 2. **源码里没有 pi**（仓里没有 `import` 任何 `@earendil-works/pi-*`）；
 * 3. **派活器不再 spawn pi**（`scripts/agent/dispatch.cjs` 里没有 `pi-launcher`）。
 * 4. **provider 不再自研**（issue #168 · D5=B ⇒ `dsh-plugin/src/provider.js` 不得复活）。
 * 5. **开发资产还在**（`.pi/skills/**` ⇒ 技能不许丢），
 *    而**旧的 pi 流程提示词已退役**（issue #387 ⇒ `.pi/prompts/{dev,pm}.md` 不许复活）
 *    ⇒ 流程提示词的事实源是 `docs/flow/研发循环.md`。
 *
 * ⚠️ **只管「直接依赖 / 直接 import」**（issue #168）：pi-ai 作为 **dsh 自带适配器的
 *    传递依赖**在依赖树里是**预期的**（那才叫「provider 归位给 dsh」）。
 *
 * ⚠️ **v2.0（issue #238）**：AI 产品线已删除 ⇒ 本仓只剩**两个**有依赖的工程
 *    （仓根 / `frontend/`）⇒ 断言按这两处扫。
 *
 * ⚠️ **issue #411**：dsh 运行时**已搬出本仓**（`dsh/` 整个目录删掉 ⇒ 改为**全局安装**）
 *    ⇒ ① 断言里不再有 `dsh/` 的清单与源码目录；
 *    ⇒ ② 新增第 ⑨ 条：**`dsh/` 不许回来** + **旧候选不许复活**。
 *
 * ## 用法
 *
 * ```bash
 * node scripts/e2e/dispatch-dsh.static.cjs
 * ```
 *
 * 退出码：0 = 全过；1 = 有违规（打印每一条）。
 */
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..', '..');

/** 违规清单。 */
const violations = [];

/** 记一条违规。 */
function report(file, detail) {
  violations.push({ file, detail });
}

/** 读文件（不存在 ⇒ 空串）。 */
function read(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

/* ① 依赖树里没有 pi（**直接依赖**）。 */

/** 要扫的清单文件（**直接依赖**就在这些文件里）。 */
const MANIFESTS = ['package.json', 'frontend/package.json'];

for (const rel of MANIFESTS) {
  const manifestPath = path.join(repoRoot, rel);
  if (!fs.existsSync(manifestPath)) {
    continue;
  }
  const manifest = JSON.parse(read(manifestPath) || '{}');
  const deps = {
    ...(manifest.dependencies ?? {}),
    ...(manifest.devDependencies ?? {}),
    ...(manifest.peerDependencies ?? {}),
  };
  for (const name of Object.keys(deps)) {
    if (name.startsWith('@earendil-works/pi')) {
      report(rel, `依赖清单里有 pi 的包「${name}」`);
    }
  }
}

/* ② 源码里没有 pi（**含 pi-ai**）。 */

/** 收集目录下的文件。 */
function filesOf(dir, extensions) {
  const out = [];
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...filesOf(full, extensions));
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

/** 要扫的源码目录（**我们的代码** ⇒ 不扫依赖）。 */
const SOURCE_DIRS = [
  path.join(repoRoot, 'frontend', 'src'),
  path.join(repoRoot, 'scripts'),
  path.join(repoRoot, 'backend'),
];

for (const dir of SOURCE_DIRS) {
  for (const file of filesOf(dir, ['.ts', '.tsx', '.js', '.mjs', '.cjs'])) {
    const source = fs.readFileSync(file, 'utf8');
    // ⚠️ 只看**真的 import**（字符串里提一句「pi」不算 ⇒ 断言里会写那个名字）。
    const pattern = /(?:from|import|require)\s*\(?\s*["'](@earendil-works\/pi[^"']*)["']/g;
    let match;
    while ((match = pattern.exec(source)) !== null) {
      report(path.relative(repoRoot, file), `源码里 import 了 pi 的包「${match[1]}」`);
    }
  }
}

/* ③ 派活器不再 spawn pi。 */

const dispatchPath = path.join(repoRoot, 'scripts', 'agent', 'dispatch.cjs');
const dispatchSource = read(dispatchPath);
for (const needle of ['pi-launcher', 'pi-launcher.js', "'.pi', 'agent', 'bin'"]) {
  if (dispatchSource.includes(needle)) {
    report(path.relative(repoRoot, dispatchPath), `派活器里还有 pi 的东西：「${needle}」`);
  }
}

/* ④ 派活器**确实**用 dsh（别把派活弄没了）。 */

const dshDispatchPath = path.join(repoRoot, 'scripts', 'agent', 'lib', 'dsh-dispatch.cjs');
if (!fs.existsSync(dshDispatchPath)) {
  report(path.relative(repoRoot, dshDispatchPath), '派活的 dsh 后端不在');
} else {
  const dshSource = read(dshDispatchPath);
  if (!dshSource.includes('--profile')) {
    report(path.relative(repoRoot, dshDispatchPath), 'dsh 后端没有起 profile（⇒ 派不了活）');
  }
}

/* ⑤ **provider 不再自研**（issue #168 · D5=B）⇒ 归位给 dsh 自带的适配器。 */

const pluginDir = path.join(repoRoot, 'scripts', 'agent', 'dsh-plugin');
const providerPath = path.join(pluginDir, 'src', 'provider.js');
if (fs.existsSync(providerPath)) {
  report(
    path.relative(repoRoot, providerPath),
    '自研 provider 复活了（provider 归位给 dsh 自带的 @deepseek-ai/dsh-llm-pi-ai）',
  );
}
for (const file of filesOf(pluginDir, ['.js', '.mjs', '.cjs'])) {
  const source = fs.readFileSync(file, 'utf8');
  if (/extends\s+LlmAdapter/.test(source) || /\bregisterAdapter\s*\(/.test(source)) {
    report(
      path.relative(repoRoot, file),
      'dsh 侧插件里出现了自研 provider 的形状（extends LlmAdapter / registerAdapter）',
    );
  }
}

/* ⑥ 旧的 pi 流程提示词**已退役**（issue #387）⇒ 流程事实源是 `docs/flow/研发循环.md`。 */

for (const retired of [
  path.join(repoRoot, '.pi', 'prompts', 'dev.md'),
  path.join(repoRoot, '.pi', 'prompts', 'pm.md'),
]) {
  if (fs.existsSync(retired)) {
    report(
      path.relative(repoRoot, retired),
      '旧的 pi 流程提示词复活了（issue #387 ⇒ 已退役 ⇒ 事实源是 docs/flow/研发循环.md）',
    );
  }
}

const FLOW_DOC = path.join(repoRoot, 'docs', 'flow', '研发循环.md');
if (!fs.existsSync(FLOW_DOC)) {
  report(
    path.relative(repoRoot, FLOW_DOC),
    '研发流程的唯一事实源不见了（issue #387 ⇒ 旧的 pi 提示词已退役 ⇒ 它是唯一替代）',
  );
}

/* ⑥之补 技能资产**保留**（`.pi/skills/` ⇒ 技能不许丢）。 */

if (!fs.existsSync(path.join(repoRoot, '.pi', 'skills'))) {
  report('.pi/skills', '技能资产不见了（提示词退役了，但技能必须留着）');
}

/* ⑦ 技能正文**保留**（提示词资产）。 */

const skillsDir = path.join(repoRoot, '.pi', 'skills');
if (fs.existsSync(skillsDir)) {
  const skills = fs.readdirSync(skillsDir).filter((name) => fs.statSync(path.join(skillsDir, name)).isDirectory());
  if (skills.length === 0) {
    report(path.relative(repoRoot, skillsDir), '技能正文不见了');
  }
}

/* ⑧ **派活器的自愈与报错**不许退回去（issue #255）。 */

const dshLibPath = path.join(repoRoot, 'scripts', 'agent', 'lib', 'dsh-dispatch.cjs');
if (fs.existsSync(dshLibPath)) {
  const libSource = read(dshLibPath);
  // ⚠️ **旧实现只包了一句「失败（需要 pnpm）」** ⇒ pnpm **跑了但失败**也这么说
  //    ⇒ 真因（插件搬过家 ⇒ 旧目录不存在 ⇒ ENOENT）被埋掉 ⇒ 报错看不出该干嘛。
  if (libSource.includes('失败（需要 pnpm）')) {
    report(
      'scripts/agent/lib/dsh-dispatch.cjs',
      '又把「pnpm 跑了但失败」包成「失败（需要 pnpm）」了（issue #255 ⇒ 真因被埋掉）',
    );
  }
  // ⚠️ **自愈**：插件搬过家 ⇒ 旧 lockfile 里记着指向已不存在目录的 file: 依赖
  //    ⇒ pnpm 解析它就 ENOENT ⇒ 派活卡死 ⇒ 必须清掉它。
  if (!libSource.includes('pnpm-lock.yaml')) {
    report(
      'scripts/agent/lib/dsh-dispatch.cjs',
      '没有清旧 lockfile ⇒ 插件搬过家就会 ENOENT 卡死派活（issue #255）',
    );
  }
}

/* ⑨ **dsh 运行时已搬出本仓**（issue #411）⇒ `dsh/` 不许回来 · 旧候选不许复活。 */

/**
 * ⭐ **旧候选的路径**（**不许再出现在「现状描述」里**）。
 *
 * ⚠️ **为什么要拼出来**（而不是直接写字符串）：这个文件**自己**也要被扫
 *    ⇒ 直接写 ⇒ 它会把自己抓出来 ⇒ 守卫把自己判红。
 */
const LEGACY_DSH_PATH = ['dsh', 'node_modules'].join('/');

/** 仓里那个 `dsh/` 目录（**已删** ⇒ 不许复活）。 */
if (fs.existsSync(path.join(repoRoot, 'dsh'))) {
  report(
    'dsh/',
    'dsh/ 目录复活了（issue #411 ⇒ dsh 运行时已搬出本仓 ⇒ 改为全局安装）',
  );
}

/**
 * **现状描述**里不许再提那个旧路径。
 *
 * ⚠️ **只扫「现状」** —— `docs/notes/`（历史交接记录）与 `docs/pm/`（PM 的账本）
 *    里留着当时的文字是**对的**（那是历史，不是现状）⇒ 不扫（也不许去改它们）。
 */
const CURRENT_STATE_PATHS = [
  'AGENTS.md',
  'README.md',
  'docs/directory-structure.md',
  'docs/process.md',
  'docs/flow',
  'scripts',
  'frontend/src',
  'frontend/e2e',
];
for (const rel of CURRENT_STATE_PATHS) {
  const abs = path.join(repoRoot, rel);
  if (!fs.existsSync(abs)) {
    continue;
  }
  const stat = fs.statSync(abs);
  const files = stat.isDirectory()
    ? filesOf(abs, ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.md'])
    : [abs];
  for (const file of files) {
    if (read(file).includes(LEGACY_DSH_PATH)) {
      report(
        path.relative(repoRoot, file),
        `还写着旧路径「${LEGACY_DSH_PATH}」（dsh 已搬出本仓 ⇒ 那条路径没了）`,
      );
    }
  }
}

/* ⑨之补 派活后端里**必须有全局候选**（不然新机器上派不了活）。 */
if (fs.existsSync(dshLibPath)) {
  const libSource = read(dshLibPath);
  if (!libSource.includes('npm root -g')) {
    report(
      'scripts/agent/lib/dsh-dispatch.cjs',
      '派活后端里没有「全局候选」（issue #411 ⇒ dsh 运行时靠 `npm root -g` 找）',
    );
  }
  if (!libSource.includes('npm i -g @deepseek-ai/dsh')) {
    report(
      'scripts/agent/lib/dsh-dispatch.cjs',
      '找不到 dsh 时没有说清怎么装（issue #411 ⇒ 必须给安装命令，不许静默跳过）',
    );
  }
}

/* -------------------------------------------------------------- 打印 */

if (violations.length === 0) {
  console.log('✅ pi 拔干净了（依赖 / 源码 / 派活器 / provider 归位 / 旧提示词已退役 / 技能资产在位）');
  process.exit(0);
}

for (const violation of violations) {
  console.error(`❌ ${violation.file}：${violation.detail}`);
}
console.error(`\n共 ${violations.length} 条违规。`);
process.exit(1);
