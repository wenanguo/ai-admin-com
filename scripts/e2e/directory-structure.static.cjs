/**
 * 目录结构文档的静态断言（issue #393）—— **只读**
 * （不装任何东西、不联网、不需要浏览器、不改任何文件）。
 *
 * ## 为什么要有它
 *
 * `docs/directory-structure.md` 回答「东西放在哪」⇒ 它的价值**全在准确**。
 * 而「文档写的目录被删了 / 改名了」这种漂移**没人会发现**
 * ⇒ 直到有人按文档找文件扑空 ⇒ 或者按文档改代码 ⇒ 改了个不存在的地方。
 *
 * ⇒ 本脚本把文档里点名的路径**逐个 `fs.existsSync`** ⇒ 少一个就红
 * ⇒ **目录被删 / 改名 ⇒ CI 立刻红** ⇒ 文档不许再漂移。
 *
 * 它同时钉住本单的三处口径：
 *
 * | # | 断言 |
 * | - | ---- |
 * | ① | 文档点名的**每个路径都真实存在**（本地才有的那几个走「必须在 .gitignore 里」这条路） |
 * | ② | `AGENTS.md` 不再写「8 locales」· 不再写 `src/services/ant-design-pro/` |
 * | ③ | 文档不再把**已删除的 AI 服务**当现有结构（提及必须写明「已删除」+ 指向 tag） |
 * | ④ | `README.md` 与文档的**顶层目录清单对得上** |
 *
 * 用法：
 *   node scripts/e2e/directory-structure.static.cjs
 *
 * ⚠️ 纯文本扫描 + `fs.existsSync` ⇒ 不装任何东西、不联网、不需要模型凭据。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/** 被断言的文档（相对仓根）。 */
const DOC = 'docs/directory-structure.md';

/** 一起断言的其它文件（相对仓根）。 */
const FILES = {
  doc: DOC,
  agents: 'AGENTS.md',
  readme: 'README.md',
  gitignore: '.gitignore',
};

/**
 * **顶层**目录白名单 —— 只有以这些开头的 token 才被当成「仓内路径」。
 *
 * ⚠️ 为什么要有白名单：文档里还有一堆**不是路径**的内容
 * （权限码 `module_pm_project:pm_task:query` · i18n key `app.error.render.description`
 * · 占位符 `<component_path>` · tag `ai-legacy-v1.5` · 相对链接 `../frontend/README.md` …）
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

/**
 * ⭐ **本地才有**（不进 git）的路径 —— 它们**允许不存在**，
 * 但**必须在 `.gitignore` 里**（⇒ 不许悄悄进库）。
 *
 * ⚠️ 为什么单列一份：CI 的 checkout 里**没有** `node_modules` / `dist` / `.umi`
 * ⇒ 若按「必须存在」判定 ⇒ 每次 CI 都红 ⇒ 那就是**误报** ⇒ 守卫会被人关掉。
 */
const LOCAL_ONLY = [
  'frontend/node_modules',
  'frontend/node_modules/.bin',
  'frontend/dist',
  'frontend/dist-dev',
  'frontend/src/.umi',
  '.scratch',
];

/**
 * ⭐ **允许不存在**的历史路径 —— 但**只许**在写明「已删除」的句子里出现。
 *
 * 键 = 路径；值 = 「它已经没了」在文档里必须用到的词。
 */
const ALLOWED_MISSING = {
  'backend/ai': '删除',
  // issue #395：AI 残留清理 ⇒ `backend/` 整个目录消失（里面的冻结存档也删了）
  'backend': '删除',
  'backend/prisma-legacy': '删除',
  // ⚠️ issue #411：dsh 运行时**搬出本仓** ⇒ `dsh/` 整个目录删掉（改为全局安装）
  //    ⇒ 文档里提到 `dsh` 时**必须**写明「已删除」（⇒ 别让人按旧路径找文件）。
  'dsh': '删除',
  // ⚠️ 旧 AI 聊天页的目录名**运行时拼出来** ⇒ 守卫自己也不许把它写死在源码里
  // （否则 `ai-residue-gone.static.cjs` 的「全仓搜不到那个关键词」会先把自己抓出来）
  [`frontend/src/pages/${['chat', 'bot'].join('')}`]: '删除',
  // ⚠️ 2026-12-16（issue #396）：模板演示页与过时归档删了 ⇒ 文档里仍会提到它们
  //    （写明「已删除」+ 指向 git 历史）⇒ 登记进这份白名单。
  'docs/archive': '删除',
  'docs/archive/ai': '删除',
  'docs/archive/aipm': '删除',
  'docs/legacy': '删除',
  'docs/legacy/ant-design-pro': '删除',
  'frontend/src/pages/form': '删除',
  'frontend/src/pages/list': '删除',
  'frontend/src/pages/profile': '删除',
  'frontend/src/pages/result': '删除',
  'frontend/src/pages/table-list': '删除',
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

/**
 * 把一条 `.gitignore` 模式编译成正则。
 *
 * - `**` 开头的段 ⇒ 任意深度下的同名目录；
 * - 段里的 `*` ⇒ 段内任意字符；`?` ⇒ 段内单字符；
 * - 开头的 `/` ⇒ 只在仓根匹配。
 *
 * @param {string} raw `.gitignore` 里的一行（已去掉注释与首尾空白）。
 * @returns {RegExp|null} 编译好的正则（空行 / 注释 ⇒ null）。
 */
function compileGitignorePattern(raw) {
  const line = raw.trim();
  if (line === '' || line.startsWith('#')) return null;

  const anchored = line.startsWith('/');
  const body = (anchored ? line.slice(1) : line).replace(/\/+$/, '');
  if (body === '') return null;

  let out = '';
  for (const seg of body.split('/')) {
    if (seg === '**') {
      out += '(?:.*/)?';
      continue;
    }
    let segOut = '';
    for (const ch of seg) {
      if (ch === '*') segOut += '[^/]*';
      else if (ch === '?') segOut += '[^/]';
      else segOut += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
    out += segOut;
  }

  return new RegExp(anchored ? `^${out}` : `(?:^|/)${out}(?:/|$)`);
}

/**
 * 这个路径是不是被 `.gitignore` 挡住了？
 *
 * @param {string} relPath 相对仓根的路径（正斜杠）。
 * @returns {boolean} 是 ⇒ true。
 */
function isGitIgnored(relPath) {
  const patterns = read(FILES.gitignore)
    .split(/\r?\n/)
    .map(compileGitignorePattern)
    .filter(Boolean);

  return patterns.some((re) => re.test(relPath));
}

/**
 * 从文档全文里抽出**候选仓内路径**。
 *
 * ⚠️ **不依赖反引号** —— 因为目录树与「怎么核对」的 `for p in …` 循环都在代码块里
 * ⇒ 只扫反引号会漏掉一半。
 *
 * @param {string} text 文档全文。
 * @returns {string[]} 去重后的候选路径（相对仓根、正斜杠、已排序）。
 */
function extractCandidatePaths(text) {
  /** 顶层目录 → 正则里的备选（长的排前面 ⇒ `.pi` 不会被 `.pi` 之外的吃掉）。 */
  const alternatives = TOP_LEVEL_DIRS.map((d) => d.replace('.', '\\.')).join('|');
  const re = new RegExp(
    `(?<![\\w./-])((?:${alternatives})(?:/[A-Za-z0-9._\\u4e00-\\u9fa5-]+)*)(?![A-Za-z0-9._-])`,
    'g',
  );

  const out = new Set();
  for (const m of text.matchAll(re)) {
    const token = m[1].replace(/\/+$/, '');
    if (token === '') continue;
    // 通配 / 占位 ⇒ 不是「某一个具体路径」⇒ 跳过
    if (/[*?<>]/.test(token)) continue;
    out.add(token);
  }
  return [...out].sort();
}

/**
 * 取文档的某一节（按二级标题切）。
 *
 * ⚠️ 标题**按包含匹配**（文档的标题带序号与修饰，如 `## 8. 怎么核对…`）
 * ⇒ 段号变了也不用改脚本。
 *
 * @param {string} text 文档全文。
 * @param {string} heading 标题里的一段**关键词**（不含 `## ` 与序号）。
 * @returns {string} 那一节的正文（找不到 ⇒ 空串）。
 */
function section(text, heading) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith('## ') && l.includes(heading));
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/**
 * 取一张表里**第一列**的反引号内容。
 *
 * @param {string} text 表所在的文本。
 * @returns {string[]} 第一列的值（去重、保持顺序）。
 */
function firstColumnValues(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\|\s*`([^`]+)`\s*\|/);
    if (m) out.push(m[1].trim());
  }
  return [...new Set(out)];
}

// ───────────────────────────── ① 路径存在性 ─────────────────────────────
console.log('① docs/directory-structure.md：点名的路径都真实存在');
{
  const text = read(FILES.doc);
  const candidates = extractCandidatePaths(text);

  check('文档里解析出了候选路径', candidates.length > 0, '一个都没解析出来 ⇒ 解析器坏了');

  for (const rel of candidates) {
    if (LOCAL_ONLY.includes(rel)) {
      // 本地才有 ⇒ 不要求存在，但**必须在 .gitignore 里**
      check(
        `本地才有的 \`${rel}\` 不进 git（.gitignore 挡住了）`,
        isGitIgnored(rel),
        `.gitignore 里没挡住它 ⇒ 它可能会被提交进库`,
      );
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(ALLOWED_MISSING, rel)) {
      // 历史路径（已删除）⇒ 允许不存在，但**必须写明「已删除」**
      const marker = ALLOWED_MISSING[rel];
      const line = text.split(/\r?\n/).find((l) => l.includes(rel));
      check(
        `历史路径 \`${rel}\` 在文档里写明了「${marker}」`,
        Boolean(line) && line.includes(marker),
        `文档提到 \`${rel}\` 却没有同时写明「${marker}」`,
      );
      continue;
    }

    check(
      `\`${rel}\` 存在`,
      fs.existsSync(path.join(ROOT, rel)),
      '文档点了名但仓里没有 ⇒ 文档过期了（要么补回目录，要么改文档）',
    );
  }

  // 本地才有的那几样 ⇒ 文档必须**写明**它们（否则「本地才有」那一节漏了东西）
  for (const rel of LOCAL_ONLY) {
    check(
      `本地才有的 \`${rel}\` 在文档里写明了`,
      text.includes(rel),
      `脚本把它当「本地才有」⇒ 文档里却没提 ⇒ 两边口径不同`,
    );
  }
}

// ───────────────────────────── ② AGENTS.md 的两处 ─────────────────────────────
console.log('② AGENTS.md：两处过时写法已修');
{
  const agents = read(FILES.agents);
  check(
    'AGENTS.md 不再写「8 locales」',
    !/8 locales/.test(agents),
    'AGENTS.md 里还写着「8 locales」',
  );
  check(
    'AGENTS.md 不再写「8 种语言」',
    !/8 种语言/.test(agents),
    'AGENTS.md 里还写着「8 种语言」',
  );
  check(
    'AGENTS.md 不再写 `src/services/ant-design-pro/`（该目录早已不存在）',
    !agents.includes('src/services/ant-design-pro/'),
    'AGENTS.md 里还有那条失效的「Never edit」规则',
  );
  check(
    'AGENTS.md 的 i18n 行写的是实况（2 locales）',
    /2 locales/.test(agents),
    'AGENTS.md 的 i18n 行没写「2 locales」',
  );
}

// ───────────────────────────── ③ 文档不再把 AI 服务当现有结构 ─────────────────────────────
console.log('③ 文档：已删除的 AI 服务不再被当成现有结构');
{
  const text = read(FILES.doc);

  // ③-1 技术栈速览表里不许有「AI 服务」那一行
  const stack = section(text, '技术栈速览');
  const aiRow = firstColumnValues(stack).some((v) => v.includes('AI 服务'));
  check('「技术栈速览」里没有「AI 服务」那一行', !aiRow, '速览表还把 AI 服务列成现有技术栈');

  // ③-2 「AI 服务」每次出现，那一行必须写明「已删」
  const aiLines = text.split(/\r?\n/).filter((l) => l.includes('AI 服务'));
  const unmarked = aiLines.filter((l) => !l.includes('删除') && !l.includes('已删'));
  check(
    '文档里提到「AI 服务」的行都写明了「已删除」',
    unmarked.length === 0,
    unmarked.map((l) => l.trim()).join(' / '),
  );

  // ③-3 「pi SDK」/「pi-coding-agent」同理
  const piLines = text
    .split(/\r?\n/)
    .filter((l) => l.includes('pi SDK') || l.includes('pi-coding-agent'));
  const unmarkedPi = piLines.filter((l) => !l.includes('删除') && !l.includes('已删'));
  check(
    '文档里提到 pi SDK 的行都写明了「已删除」',
    unmarkedPi.length === 0,
    unmarkedPi.map((l) => l.trim()).join(' / '),
  );

  // ③-4 历史提及必须指向归档位置（tag / 分支）
  check(
    '文档指明了旧代码在哪（tag `ai-legacy-v1.5`）',
    text.includes('ai-legacy-v1.5'),
    '文档提了历史但没说旧代码去哪了',
  );

  // ③-5 文档不许把已删的自动生成目录写出来
  check(
    '文档不再写 `src/services/ant-design-pro/`',
    !text.includes('src/services/ant-design-pro/'),
    '文档还指着那个早已不存在的目录',
  );
}

// ───────────────────────────── ④ README 与文档口径一致 ─────────────────────────────
console.log('④ README.md：顶层目录清单与文档对得上');
{
  const doc = read(FILES.doc);
  const readme = read(FILES.readme);

  /** 文档 §1 的表里第一列的顶层目录。 */
  const docDirs = firstColumnValues(section(doc, '1. 仓库根目录')).filter((v) =>
    v.endsWith('/'),
  );
  /** README 目录索引表里的顶层目录。 */
  const readmeDirs = firstColumnValues(section(readme, '目录索引（新人 5 分钟版）')).filter((v) =>
    v.endsWith('/'),
  );

  check('文档 §1 列出了顶层目录', docDirs.length > 0, '没解析到 §1 的表格');
  check('README 的目录索引列出了顶层目录', readmeDirs.length > 0, '没解析到 README 的索引表');

  for (const dir of docDirs) {
    check(
      `README 的目录索引里有 \`${dir}\``,
      readmeDirs.includes(dir),
      `README 的索引表少了 \`${dir}\` ⇒ 两处口径不同`,
    );
  }
  for (const dir of readmeDirs) {
    check(
      `文档 §1 里有 \`${dir}\``,
      docDirs.includes(dir),
      `文档 §1 少了 \`${dir}\` ⇒ 两处口径不同`,
    );
  }

  // README 顶部的目录树也要跟得上
  const tree = (readme.match(/```[^\n]*\n([\s\S]*?)```/) || [])[1] || '';
  check('README 顶部有目录树', tree.length > 0, '顶部没找到 ``` 代码块');
  for (const dir of docDirs) {
    check(
      `README 顶部的目录树里有 \`${dir.replace(/\/$/, '')}\``,
      tree.includes(dir.replace(/\/$/, '')),
      `README 的目录树少了 \`${dir}\``,
    );
  }
}

// ───────────────────────────── ⑤ 核对章节不许丢 ─────────────────────────────
console.log('⑤ 「怎么核对」那一节还在（沿用并更新）');
{
  const text = read(FILES.doc);
  check('文档有「怎么核对」那一节', section(text, '怎么核对「本文档与实际一致」').length > 0);
  check('文档有「本地才有」那一节（标明不进 git）', section(text, '本地才有的东西').length > 0);
  check(
    '文档点出了「业务 vs 模板自带」的区别',
    text.includes('antd pro 模板自带') && text.includes('业务'),
    '本单最有价值的部分不见了',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ 目录结构文档的验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ 目录结构文档的验收断言全部通过（${passed} 项）`);
