#!/usr/bin/env node
/**
 * 静态守卫 —— **项目助理（意图分类 + 前端取上下文喂 AI）**（issue #524）。
 *
 * ## 它盯什么
 *
 * 1. ⭐ **`intent` schema 存在且已登记** —— `ai/src/schemas/intent.mjs` ⇒ 登记册里有 `intent`；
 * 2. ⭐ **两份意图清单逐字一致** —— `ai/src/schemas/intent.mjs`（枚举的唯一出处）
 *    与 `frontend/src/components/pm/assistant/intents.ts` ⇒ **枚举值 / 文案 / supported 开关全都要一样**
 *    ⇒ ⇒ **改一处必须改另一处**（不许漂移）；
 * 3. ⭐ **枚举建全 10 类 · 第一版可用 7 类** —— 少的 3 类（依赖 / 历史 / 文档）必须是 `supported: false`；
 * 4. ⭐ **降级下拉只列可用的 7 类** —— `AssistantChat.tsx` 的选项**只许**从 `SUPPORTED_INTENTS` 取
 *    ⇒ ⇒ 依赖 / 历史 / 文档**不许**出现在下拉里；
 * 5. ⭐ **界面上写明「刷新即清空 / 不做会话持久化」**；
 * 6. ⭐ **「问本项目」入口在项目详情页**（⛔ 不依赖侧边栏）；
 * 7. ⭐ **不许新增后端 API 路径** —— 取数只许用**现有的** `pm/task` · `pm/milestone` · `pm/risk` ·
 *    `pm/project` 四个 service ⇒ 助手目录里**不许**出现硬编码的 `/api/...` 路径。
 *
 * ## 跑法
 *
 * ```bash
 * node scripts/e2e/project-assistant.static.cjs   # 退出码 0 / 1
 * npm run e2e:static                                # 被聚合脚本自动收编
 * ```
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');

/** 失败清单。 */
const failures = [];

/**
 * 记一条失败。
 *
 * @param {string} detail 详情。
 */
function fail(detail) {
	failures.push(detail);
	console.error(`✗ ${detail}`);
}

/**
 * 读文件内容（读不到 ⇒ 空串）。
 *
 * @param {string} relative 相对仓根的路径。
 * @returns {string} 内容。
 */
function read(relative) {
	try {
		return fs.readFileSync(path.join(ROOT, relative), 'utf8');
	} catch {
		return '';
	}
}

/**
 * 这个文件在吗。
 *
 * @param {string} relative 相对仓根的路径。
 * @returns {boolean} 在。
 */
function exists(relative) {
	return fs.existsSync(path.join(ROOT, relative));
}

/**
 * 在一个子进程里 import 一个 ESM 模块并把结果打成 JSON。
 *
 * @param {string} file 相对仓根的 `.mjs` 路径。
 * @param {string} code 在模块里执行的表达式（结果会被 JSON 化）。
 * @returns {unknown|null} 结果（失败 ⇒ `null`）。
 */
function probeEsm(file, code) {
	const probe = spawnSync(
		process.execPath,
		[
			'--input-type=module',
			'-e',
			`import * as mod from ${JSON.stringify(pathToFileURL(path.join(ROOT, file)).href)};
const value = await (${code});
process.stdout.write(JSON.stringify(value));`,
		],
		{ encoding: 'utf8', cwd: ROOT },
	);
	if (probe.status !== 0) {
		fail(`加载 ${file} 失败：${probe.stderr || probe.stdout}`);
		return null;
	}
	try {
		return JSON.parse(probe.stdout);
	} catch (error) {
		fail(`解析 ${file} 的探测输出失败：${error?.message ?? error}`);
		return null;
	}
}

/** 前端那份清单（`intents.ts`）。 */
const FRONTEND_INTENTS_FILE = 'frontend/src/components/pm/assistant/intents.ts';
/** `ai/` 那份清单（枚举的唯一出处）。 */
const AI_INTENT_FILE = 'ai/src/schemas/intent.mjs';
/** 聊天 UI。 */
const CHAT_FILE = 'frontend/src/components/pm/assistant/AssistantChat.tsx';
/** 项目详情页（「问本项目」入口）。 */
const DETAIL_FILE = 'frontend/src/pages/module_pm/project/detail.tsx';
/** 取数与上下文组装。 */
const CONTEXT_FILE = 'frontend/src/components/pm/assistant/context.ts';

// ── ① intent schema 存在且已登记 ──────────────────────────────────────────
	if (!exists(AI_INTENT_FILE)) {
	fail(`缺少 ${AI_INTENT_FILE}（意图分类的 schema）`);
} else {
	const registryIds = probeEsm('ai/src/schemas/registry.mjs', 'mod.listSchemaIds()');
	if (registryIds && !registryIds.includes('intent')) {
		fail('登记册（ai/src/schemas/registry.mjs）里没有「intent」⇒ 前端只许传登记过的 id');
	}
}

// ── ② 两份清单逐字一致 ────────────────────────────────────────────────────
/**
 * 从前端 `intents.ts` 的源码里抠出清单（**只认 `{ value: 'x', label: 'y', supported: true }` 这种整行**）。
 *
 * @param {string} source 源码。
 * @returns {{value: string, label: string, supported: boolean}[]} 清单。
 */
function parseFrontendIntents(source) {
	const out = [];
	const pattern =
		/{\s*value:\s*'([a-z_]+)',\s*label:\s*'([^']*)',\s*supported:\s*(true|false)\s*}/g;
	let match = pattern.exec(source);
	while (match !== null) {
		out.push({ value: match[1], label: match[2], supported: match[3] === 'true' });
		match = pattern.exec(source);
	}
	return out;
}

if (!exists(FRONTEND_INTENTS_FILE)) {
	fail(`缺少 ${FRONTEND_INTENTS_FILE}（前端的意图清单）`);
} else {
	const aiMeta = probeEsm(
		AI_INTENT_FILE,
		'mod.ASSISTANT_INTENT_META.map((item) => ({ value: item.id, label: item.label, supported: item.supported }))',
	);
	const frontendMeta = parseFrontendIntents(read(FRONTEND_INTENTS_FILE));

	if (aiMeta && frontendMeta.length === 0) {
		fail(`${FRONTEND_INTENTS_FILE} 里抠不出意图清单（清单被挪走或写法变了）`);
	}
	if (aiMeta && frontendMeta.length > 0) {
		if (JSON.stringify(aiMeta) !== JSON.stringify(frontendMeta)) {
			fail(
				'两份意图清单不一致 ⇒ `ai/src/schemas/intent.mjs` 与 ' +
					`\`${FRONTEND_INTENTS_FILE}\` 必须逐字一致（枚举 / 文案 / supported 开关）\n` +
					`  ai 侧：${JSON.stringify(aiMeta)}\n  前端：${JSON.stringify(frontendMeta)}`,
			);
		}
	}

	// ── ③ 枚举 10 类 · 可用 7 类 ─────────────────────────────────────────
	const EXPECTED_INTENTS = [
		'progress_query',
		'owner_query',
		'risk_query',
		'workload_query',
		'dependency_query',
		'history_query',
		'summary_query',
		'sla_query',
		'document_query',
		'suggestion_query',
	];
	const EXPECTED_SUPPORTED = [
		'progress_query',
		'owner_query',
		'risk_query',
		'workload_query',
		'summary_query',
		'sla_query',
		'suggestion_query',
	];
	const frontendValues = frontendMeta.map((item) => item.value);
	if (JSON.stringify(frontendValues) !== JSON.stringify(EXPECTED_INTENTS)) {
		fail(
			`意图枚举不是 PRD §7.4 的 10 类（顺序也要一致）⇒ 实际：${JSON.stringify(frontendValues)}`,
		);
	}
	const frontendSupported = frontendMeta
		.filter((item) => item.supported)
		.map((item) => item.value);
	if (JSON.stringify(frontendSupported) !== JSON.stringify(EXPECTED_SUPPORTED)) {
		fail(
			`第一版可用的意图不是 7 类 ⇒ 实际：${JSON.stringify(frontendSupported)}`,
		);
	}
	const unsupported = frontendMeta
		.filter((item) => !item.supported)
		.map((item) => item.value);
	if (JSON.stringify(unsupported) !== JSON.stringify([
		'dependency_query',
		'history_query',
		'document_query',
	])) {
		fail(`不支持的 3 类必须是 依赖 / 历史 / 文档 ⇒ 实际：${JSON.stringify(unsupported)}`);
	}
	// 界面文案：`owner_query` 是「负责人查询」
	const owner = frontendMeta.find((item) => item.value === 'owner_query');
	if (owner && owner.label !== '负责人查询') {
		fail(`owner_query 的界面文案必须是「负责人查询」⇒ 实际：「${owner.label}」`);
	}
}

// ── ④ 降级下拉只列可用的 7 类 ──────────────────────────────────────────────
if (!exists(CHAT_FILE)) {
	fail(`缺少 ${CHAT_FILE}（项目助理的聊天 UI）`);
} else {
	const chatSource = read(CHAT_FILE);
	if (!/options=\{SUPPORTED_INTENTS\.map/.test(chatSource)) {
		fail(
			`${CHAT_FILE} 的意图下拉没有只从 SUPPORTED_INTENTS 取选项` +
				'⇒ 降级下拉只许列第一版可用的 7 类',
		);
	}
	// ⛔ 下拉的选项里不许硬编码那 3 类
	for (const banned of ['dependency_query', 'history_query', 'document_query']) {
		const pattern = new RegExp(`value:\\s*'${banned}'`);
		if (pattern.test(chatSource)) {
			fail(`${CHAT_FILE} 里出现了「${banned}」的选项 ⇒ 降级下拉只许列可用的 7 类`);
		}
	}
	// ── ⑤ 界面上写明「刷新即清空 / 不做会话持久化」────────────────────────
	if (!chatSource.includes('刷新即清空')) {
		fail(`${CHAT_FILE} 里没有写明「刷新即清空」⇒ 界面上必须写明不做会话持久化`);
	}
	if (!chatSource.includes('不做会话持久化')) {
		fail(`${CHAT_FILE} 里没有写明「不做会话持久化」`);
	}
}

// ── ⑥ 「问本项目」入口 ────────────────────────────────────────────────────
if (!exists(DETAIL_FILE)) {
	fail(`缺少 ${DETAIL_FILE}`);
} else {
	const detailSource = read(DETAIL_FILE);
	if (!detailSource.includes('问本项目')) {
		fail(`${DETAIL_FILE} 里没有「问本项目」入口（⛔ 入口不许依赖侧边栏）`);
	}
	if (!detailSource.includes('pm-project-ask-assistant')) {
		fail(`${DETAIL_FILE} 里没有「问本项目」按钮的 testid（pm-project-ask-assistant）`);
	}
}

// ── ⑦ 取数不许新增后端 API 路径 ───────────────────────────────────────────
if (!exists(CONTEXT_FILE)) {
	fail(`缺少 ${CONTEXT_FILE}（取数与上下文组装）`);
} else {
	const contextSource = read(CONTEXT_FILE);
	const serviceImports = [
		...contextSource.matchAll(/from\s+'@\/services\/api\/pm\/([a-z]+)'/g),
	].map((match) => match[1]);
	const allowed = new Set(['task', 'milestone', 'risk', 'project']);
	for (const name of serviceImports) {
		if (!allowed.has(name)) {
			fail(
				`${CONTEXT_FILE} import 了未知的 service「${name}」` +
					'⇒ 取数只许用现有的 task / milestone / risk / project 四个 service',
			);
		}
	}
	// ⛔ 不许硬编码后端 API 路径（前端只许走 service / 相对路径）
	const hardcoded = contextSource.match(/['"`]\/api\/[^'"`]+['"`]/g);
	if (hardcoded) {
		fail(
			`${CONTEXT_FILE} 里出现了硬编码的后端 API 路径：${hardcoded.join('、')}` +
				'⇒ 前端不许新增/直连后端路径',
		);
	}
	// ⭐ 取数函数必须只调这四个 service（不许有第五个取数通道）
	for (const call of ['getProjectDetail', 'listTasks', 'listMilestones', 'listRisks']) {
		if (!contextSource.includes(`${call}(`)) {
			fail(`${CONTEXT_FILE} 里没有调用「${call}」⇒ 取数只许用现有的 list 端点`);
		}
	}
}

if (failures.length > 0) {
	console.error(`\n✗ 项目助理守卫失败：${failures.length} 条`);
	process.exit(1);
}
console.log(
	'✓ 项目助理守卫通过（intent 已登记 · 两份清单一致 · 10 类枚举 / 7 类可用 · 下拉只列 7 类 · 写明刷新清空 · 问本项目入口 · 不新增 API 路径）',
);
