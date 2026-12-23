#!/usr/bin/env node
/**
 * 静态守卫 —— **结构化输出的 schema 只能定义在一处**（issue #521）。
 *
 * ## 它盯什么
 *
 * 1. ⭐ **schema 的唯一出处** —— `ai/src/schemas/` ⇒ 特征字段名（`assignee_hint` / `estimate_hours`）
 *    **只许**出现在允许区；别处出现**且带 JSON Schema 形状** ⇒ 红（⇒ 前端/后端不许另写一份）。
 * 2. ⭐ **登记表完备** —— `ai/src/schemas/registry.mjs` 必须存在 ⇒ 且 `ai/src/schemas/` 下
 *    每个 schema 文件都已登记（**不登记 = 红**）⇒ 且登记的每个 id 都有对应的 schema 文件。
 * 3. ⭐ **运行时零 ajv** —— `ai/src/**` **不许** import `ajv`（它只进 `devDependencies`）。
 * 4. ⭐ **schema 定义文件只许在 `ai/src/schemas/`** —— 别处不许有 `*_SCHEMA` 的定义。
 *
 * ## 跑法
 *
 * ```bash
 * node scripts/e2e/ai-structured-schema.static.cjs   # 退出码 0 / 1
 * npm run e2e:static                                 # 被聚合脚本自动收编
 * ```
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
const SCHEMA_DIR = path.join(ROOT, 'ai', 'src', 'schemas');
const SELF = path.relative(ROOT, path.resolve(__filename)).replace(/\\/g, '/');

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
 * 列出仓里所有文件（跳过 `node_modules` / `.git` / 构建产物）。
 *
 * @param {string} dir 目录。
 * @returns {string[]} 相对仓根的文件路径（正斜杠）。
 */
function listFiles(dir) {
	const out = [];
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') {
			continue;
		}
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			out.push(...listFiles(full));
		} else if (entry.isFile()) {
			out.push(path.relative(ROOT, full).replace(/\\/g, '/'));
		}
	}
	return out;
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
 * 这个路径在允许区里吗（schema 的定义只许出现在允许区）。
 *
 * @param {string} relative 相对仓根的路径。
 * @returns {boolean} 在允许区里。
 */
function isAllowedZone(relative) {
	return (
		relative.startsWith('ai/src/schemas/') || // 定义区（唯一出处）
		relative.startsWith('ai/test/') || // 测试（断言字段形状 ⇒ 不是第二份定义）
		relative.startsWith('docs/') || // 文档（讲字段名）
		relative === 'ai/README.md' || // 服务说明
		relative === SELF // 守卫自己
	);
}

const files = listFiles(ROOT);

// ── ① schema 的唯一出处（特征字段名 × JSON Schema 形状）──────────────────
// ⚠️ 只看字段名会误伤**既有**的 TypeScript 数据字段（`estimate_hours` 在前端早就存在）
// ⇒ 所以必须**同时**带 JSON Schema 的形状标记（`additionalProperties` / `type: 'object'` /
//    `"type": "object"`）⇒ 才算「一份 schema 定义」。
const SIGNATURE_FIELDS = ['assignee_hint', 'estimate_hours'];
const SCHEMA_SHAPE =
	/additionalProperties\s*:\s*false|"type"\s*:\s*"object"|'type'\s*:\s*'object'|\btype\s*:\s*'object'/;
for (const relative of files) {
	if (isAllowedZone(relative)) {
		continue;
	}
	const source = read(relative);
	if (!SCHEMA_SHAPE.test(source)) {
		continue;
	}
	for (const field of SIGNATURE_FIELDS) {
		if (new RegExp(`\\b${field}\\b`).test(source)) {
			fail(
				`schema 的特征字段「${field}」出现在 ${relative}（且带 JSON Schema 形状）` +
					'⇒ schema 定义只许在 ai/src/schemas/（前端/后端不许另写一份）',
			);
		}
	}
}

// ── ② 登记表完备 ──────────────────────────────────────────────────────────
const registryFile = path.join(SCHEMA_DIR, 'registry.mjs');
if (!fs.existsSync(registryFile)) {
	fail('缺少 ai/src/schemas/registry.mjs（schema 的唯一登记表）');
} else {
	const nonSchemaFiles = new Set(['registry.mjs', 'validate.mjs', 'errors.mjs']);
	const schemaFiles = fs
		.readdirSync(SCHEMA_DIR)
		.filter((name) => name.endsWith('.mjs') && !nonSchemaFiles.has(name))
		.map((name) => name.replace(/\.mjs$/, ''));

	// 直接**加载**登记表 ⇒ 判据来自真实数据（不是文本猜测）。
	// ⚠️ 登记表是 ESM ⇒ 本脚本是 CJS ⇒ 另起一个 node 子进程 import 它（同步等结果）。
	let registry = null;
	const probe = spawnSync(
		process.execPath,
		[
			'--input-type=module',
			'-e',
			`import { SCHEMA_REGISTRY, listSchemaIds } from ${JSON.stringify(pathToFileURL(registryFile).href)};
const out = { ids: listSchemaIds(), entries: {} };
for (const id of listSchemaIds()) {
	const entry = SCHEMA_REGISTRY[id];
	out.entries[id] = { hasSchema: Boolean(entry?.schema), capability: entry?.capability ?? '', issue: entry?.issue ?? '' };
}
process.stdout.write(JSON.stringify(out));`,
		],
		{ encoding: 'utf8' },
	);
	if (probe.status !== 0) {
		fail(`加载 ai/src/schemas/registry.mjs 失败：${probe.stderr || probe.stdout}`);
	} else {
		try {
			registry = JSON.parse(probe.stdout);
		} catch (error) {
			fail(`解析 registry.mjs 的探测输出失败：${error?.message ?? error}`);
		}
	}
	if (registry) {
		const registered = registry.ids ?? [];
		if (registered.length === 0) {
			fail('registry.mjs 里没有登记任何 schema ⇒ 登记表是空的');
		}
		for (const id of registered) {
			if (!schemaFiles.includes(id)) {
				fail(`registry.mjs 登记了「${id}」⇒ 但 ai/src/schemas/${id}.mjs 不存在`);
			}
			const entry = registry.entries?.[id];
			if (!entry?.hasSchema) {
				fail(`registry.mjs 登记的「${id}」没有 schema`);
			}
			// 每个 id 必须写清它对应哪个能力（前端不许猜）。
			if (!entry?.capability || !entry?.issue) {
				fail(`registry.mjs 登记的「${id}」缺 capability / issue ⇒ 前端不许猜`);
			}
		}
		for (const id of schemaFiles) {
			if (!registered.includes(id)) {
				fail(`ai/src/schemas/${id}.mjs 没有登记进 registry.mjs ⇒ 不登记 = 红`);
			}
		}
	}
}

// ── ③ 运行时零 ajv（ajv 只进 devDependencies）─────────────────────────────
for (const relative of files) {
	if (!relative.startsWith('ai/src/')) {
		continue;
	}
	if (/from\s+['"]ajv['"]|require\(['"]ajv['"]\)/.test(read(relative))) {
		fail(`${relative} import 了 ajv ⇒ 运行时零依赖（ajv 只许在 ai/test/ 里做交叉验证）`);
	}
}

// ── ④ schema 定义文件只许在 ai/src/schemas/ ───────────────────────────────
for (const relative of files) {
	if (relative.startsWith('ai/src/schemas/') || relative.startsWith('ai/test/')) {
		continue;
	}
	if (!/\.(mjs|js|ts|tsx)$/.test(relative)) {
		continue;
	}
	if (/export\s+const\s+\w*_SCHEMA\b/.test(read(relative))) {
		fail(`${relative} 里定义了 schema（*_SCHEMA）⇒ schema 定义只许在 ai/src/schemas/`);
	}
}

if (failures.length > 0) {
	console.error(`\n✗ 结构化输出守卫失败：${failures.length} 条`);
	process.exit(1);
}
console.log('✓ 结构化输出守卫通过（schema 唯一出处 · 登记表完备 · 运行时零 ajv）');
