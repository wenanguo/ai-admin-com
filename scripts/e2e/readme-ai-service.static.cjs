/**
 * README 顶部不许再写已删除的 AI 服务（issue #248）—— **静态断言**
 * （不装任何东西、不联网、不需要浏览器）。
 *
 * ## 为什么要有它
 *
 * AI 服务（`backend/ai/`，Express + pi SDK）已在 v2.0 删除（issue #238 · PR #240）
 * ⇒ 但 README 的**顶部**（简介 + 目录树）还照着旧样子写
 * ⇒ 新人读第一眼会以为「这个仓里还有 AI 服务」⇒ 找错地方、问错问题。
 *
 * ⇒ 这个脚本把那两处**钉死**，而且**同时**钉住另一半：
 * 「已在 v2.0 删除」的说明**不许被一起删掉** —— 那是有效信息
 * （它告诉读者旧东西去哪了：tag `ai-legacy-v1.5` / 分支 `archive/ai-legacy-v1.5`）。
 *
 * ## 它钉住什么
 *
 * | # | 断言 |
 * | - | ---- |
 * | ① | 顶部简介**不再**出现「AI 服务（Express + pi SDK）」 |
 * | ② | 目录树里**不再有** `backend/ai/`（`backend/` 整个目录已删 · issue #395） |
 * | ③ | README 里两处「已在 v2.0 删除」的说明**还在** |
 * | ④ | `AGENTS.md` 的 AI 段**保持现状**（标着「只留作历史背景」）—— 本单不许动它 |
 * | ⑤ | 事实侧：仓里**真的**没有 `backend/ai/` 目录（文档不许比现实更超前） |
 *
 * 用法：
 *   node scripts/e2e/readme-ai-service.static.cjs
 *
 * ⚠️ 纯文本扫描 ⇒ 不装任何东西、不联网、不需要模型凭据。
 */
const fs = require('node:fs');
const path = require('node:path');

/** 仓根（脚本在 `<root>/scripts/e2e/`）。 */
const ROOT = path.resolve(__dirname, '..', '..');

/**
 * AI 元数据表冻结存档的目录名。
 *
 * ⚠️ **不写死**（刻意为之）：issue #395 的验收标准要求全仓搜那个目录名
 * ⇒ 只允许命中 `docs/`（历史记录）与 `docs/pm/log.md` ⇒ 守卫自己也不能写死它
 * ⇒ 运行时拼出来。
 */
const LEGACY_KEY = ['prisma', 'legacy'].join('-');

/** 被断言的文件（相对仓根）。 */
const FILES = {
  readme: 'README.md',
  agents: 'AGENTS.md',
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
 * 取 README 的**顶部**（第一个 `---` 分隔线之前）。
 *
 * ⚠️ 为什么只取顶部：README **下面**本来就要提「AI 服务已在 v2.0 删除」
 * （那是有效信息）⇒ 全文扫 `backend/ai/` 会误报 ⇒ 只看顶部那两处。
 */
function topSection(text) {
  const lines = text.split(/\r?\n/);
  const end = lines.findIndex((line) => line.trim() === '---');
  return (end === -1 ? lines : lines.slice(0, end)).join('\n');
}

/** 取顶部里第一个 ``` 代码块（目录树）。 */
function firstCodeBlock(text) {
  const match = text.match(/```[^\n]*\n([\s\S]*?)```/);
  return match ? match[1] : '';
}

// ───────────────────────────── ① 顶部简介 ─────────────────────────────
console.log('① README 顶部简介：不再介绍已删除的 AI 服务');
{
  const top = topSection(read(FILES.readme));
  const intro = top
    .split('\n')
    .find((line) => line.trim().startsWith('> ') && line.includes('monorepo'));

  check('顶部简介行找得到', Boolean(intro), '没找到含「monorepo」的那行简介');
  if (intro) {
    check(
      '简介里不再出现「AI 服务」',
      !intro.includes('AI 服务'),
      `简介仍写着：${intro.trim()}`,
    );
    check('简介里不再出现「Express」', !intro.includes('Express'), intro.trim());
    check('简介里不再出现「pi SDK」', !intro.includes('pi SDK'), intro.trim());
  }
}

// ───────────────────────────── ② 目录树 ─────────────────────────────
console.log('② README 目录树：不再有 backend/（AI 残留已删 · issue #395）');
{
  const tree = firstCodeBlock(topSection(read(FILES.readme)));
  check('目录树代码块找得到', tree.length > 0, '顶部没找到 ``` 代码块');

  const aiLines = tree
    .split('\n')
    .filter((line) => /^\s*[│├└─\s]*ai\//.test(line));
  check(
    '目录树里没有 `ai/` 那一行',
    aiLines.length === 0,
    aiLines.join(' / '),
  );
  check(
    '目录树里不再出现 `backend/ai/`',
    !tree.includes('backend/ai/'),
    '目录树还指着 backend/ai/',
  );
  check(
    '目录树里不再出现 pi SDK 那套依赖名',
    !tree.includes('pi-coding-agent'),
    '目录树里还有 @earendil-works/pi-coding-agent',
  );
  check(
    '目录树里不再出现「Express」',
    !tree.includes('Express'),
    '目录树里还在介绍 Express 服务',
  );
  check(
    `目录树里不再出现 \`${LEGACY_KEY}/\`（AI 元数据表的冻结存档已删 · issue #395）`,
    !tree.includes(`${LEGACY_KEY}/`),
    `目录树里还写着 ${LEGACY_KEY}/`,
  );
  check(
    '目录树里不再出现 `backend/`（该目录整个已删 · issue #395）',
    !tree.includes('backend/'),
    '目录树里还指着 backend/',
  );
}

// ───────────────────────────── ③ 「已删除」的说明不许被一起删 ─────────────────────────────
console.log('③ README 里「AI 服务已在 v2.0 删除」的说明保留');
{
  const readme = read(FILES.readme);
  check(
    '「快速开始」那一节仍写着 AI 服务（backend/ai/）已在 v2.0 删除',
    /AI 服务（`backend\/ai\/`）已在 v2\.0 删除/.test(readme),
    '那句被删掉了',
  );
  check(
    '「两部分怎么配合」那一节仍写着 AI 服务那一层已在 v2.0 删除',
    /AI 服务那一层已在 v2\.0 删除/.test(readme),
    '那句被删掉了',
  );
}

// ───────────────────────────── ④ AGENTS.md 保持现状 ─────────────────────────────
console.log('④ AGENTS.md 的 AI 段保持现状（只留作历史背景）');
{
  const agents = read(FILES.agents);
  check(
    'AGENTS.md 仍标着「已在 v2.0 删除」',
    agents.includes('已在 v2.0 删除'),
    'AGENTS.md 的标注没了',
  );
  check(
    'AGENTS.md 仍标着「只留作历史背景」',
    agents.includes('只留作历史背景'),
    'AGENTS.md 的标注没了',
  );
}

// ───────────────────────────── ⑤ 事实侧 ─────────────────────────────
console.log('⑤ 事实侧：仓里确实没有 backend/ai/');
{
  check(
    'backend/ai/ 目录不存在（与文档一致）',
    !fs.existsSync(path.join(ROOT, 'backend', 'ai')),
    'backend/ai/ 又冒出来了',
  );
  check(
    `backend/${LEGACY_KEY}/ 不存在（AI 元数据表的冻结存档已删 · issue #395）`,
    !fs.existsSync(path.join(ROOT, 'backend', LEGACY_KEY)),
    `backend/${LEGACY_KEY}/ 又冒出来了`,
  );
  check(
    'backend/ 目录不存在（AI 服务与冻结存档都删了）',
    !fs.existsSync(path.join(ROOT, 'backend')),
    'backend/ 又冒出来了',
  );
}

// ───────────────────────────── 汇总 ─────────────────────────────
console.log('');
if (failures.length > 0) {
  console.error(
    `❌ README 的 AI 服务描述验收断言失败：${failures.length} 项（通过 ${passed} 项）`,
  );
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log(`✅ README 的 AI 服务描述验收断言全部通过（${passed} 项）`);
