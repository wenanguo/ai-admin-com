#!/usr/bin/env node
/**
 * 验收脚本 —— **凭据不入库**（issue #483）。
 *
 * ## 为什么要有它
 *
 * 本仓的模型凭据**只走环境变量** ⇒ 仓里**不许出现任何真实 key**（代码 / 注释 / 文档 / 测试 fixture 都不许）。
 * ⇒ 这条脚本做两件事：
 *
 * 1. **真 key 现场比对** —— 运行时读 pi 的 `~/.pi/agent/models.json` ⇒ 把里面的**真 key** 拿出来
 *    ⇒ 扫**整个仓**（排除 `node_modules` 等）⇒ **一处都不许命中**；
 * 2. **形态扫描** —— `ai/` 里不许出现 `apiKey: <值>` / `sk-…` 这类**key 字面量**的形态。
 *
 * ⚠️ 脚本**自己也不含 key**（它只在本机运行时读 models.json ⇒ 不落盘）。
 *
 * ## 用法
 *
 * ```bash
 * node scripts/e2e/ai-no-secrets.static.cjs
 * ```
 *
 * 退出码：0 = 全过；1 = 有违规（打印每一条）。
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..', '..');
const aiRoot = path.join(repoRoot, 'ai');
const frontendRoot = path.join(repoRoot, 'frontend');

/** 扫描时跳过的目录（依赖 / 产物 / 本地状态）。 */
const SKIP_DIRS = new Set([
	'node_modules',
	'.git',
	'.umi',
	'.umi-production',
	'.umi-test',
	'dist',
	'dist-dev',
	'out',
	'coverage',
	'.scratch',
	'.pnpm-store',
	'e2e-out',
	'.turbo',
	'.cache',
]);

/** 扫描时跳过的文件（体积大 / 二进制）。 */
const SKIP_FILES = new Set(['package-lock.json', 'pnpm-lock.yaml']);

const violations = [];

/**
 * 记一条违规。
 *
 * @param {string} file 出处。
 * @param {string} detail 详情。
 */
function report(file, detail) {
	violations.push({ file, detail });
}

/**
 * 收集仓里所有「值得扫」的文本文件。
 *
 * @param {string} dir 目录。
 * @param {string[]} [out] 收集结果。
 * @returns {string[]} 文件路径。
 */
function collectFiles(dir, out = []) {
	for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
		if (item.name.startsWith('.git') && item.isDirectory()) {
			continue;
		}
		const full = path.join(dir, item.name);
		if (item.isDirectory()) {
			if (SKIP_DIRS.has(item.name)) {
				continue;
			}
			collectFiles(full, out);
			continue;
		}
		if (!item.isFile()) {
			continue;
		}
		if (SKIP_FILES.has(item.name)) {
			continue;
		}
		// ⚠️ `.env` / `.env.*` 是**本地状态**（gitignored · 里面有本地凭据）⇒ 不归本守卫管
		//    （本守卫管的是**会被提交的文件**）⇒ 显式跳过，避免误报淹没真违规。
		if (item.name === '.env' || item.name.startsWith('.env.')) {
			continue;
		}
		try {
			const stat = fs.statSync(full);
			if (stat.size > 2 * 1024 * 1024) {
				continue;
			}
		} catch {
			continue;
		}
		out.push(full);
	}
	return out;
}

/**
 * 取本机 models.json 里的**真 key**（运行时读 ⇒ 不落盘）。
 *
 * @returns {string[]} key 列表。
 */
function readRealKeys() {
	const file = process.env.PI_MODELS_FILE || path.join(os.homedir(), '.pi', 'agent', 'models.json');
	if (!fs.existsSync(file)) {
		return [];
	}
	let manifest;
	try {
		manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
	} catch {
		return [];
	}
	const keys = [];
	for (const route of Object.values(manifest.providers ?? {})) {
		if (typeof route?.apiKey === 'string' && route.apiKey.length >= 16) {
			keys.push(route.apiKey);
		}
	}
	return keys;
}

const files = collectFiles(repoRoot);
const realKeys = readRealKeys();
console.log(`▶ 扫 ${files.length} 个文件 · 本机真实 key ${realKeys.length} 个`);

for (const file of files) {
	const relativePath = path.relative(repoRoot, file).replace(/\\/g, '/');
	let content;
	try {
		content = fs.readFileSync(file, 'utf8');
	} catch {
		continue;
	}
	// ① 真 key 现场比对。
	for (const key of realKeys) {
		if (content.includes(key)) {
			report(relativePath, '文件里出现了**真实的模型 key** ⇒ 凭据只走环境变量，不许入库');
		}
	}
	// ② key 字面量的形态（扫 `ai/`（本单新增的目录）与 `frontend/`（万一把 key 写进 mock））。
	//    ⚠️ `ai/test/` 例外：单测里可以放**明摆着是假的** key（⛔ 真实 key 仍然一票否决）。
	const scannedForShape =
		file.startsWith(aiRoot + path.sep) || file.startsWith(frontendRoot + path.sep);
	if (scannedForShape && !relativePath.startsWith('ai/test/')) {
		if (/apiKey\s*[:=]\s*['"][^'"]{8,}['"]/.test(content)) {
			report(relativePath, '出现了 `apiKey: "…"` 形态的字面量 ⇒ key 只走环境变量');
		}
		if (/(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{20,}/.test(content)) {
			report(relativePath, '出现了 `sk-…` 形态的 key ⇒ key 只走环境变量');
		}
	}
}

if (violations.length > 0) {
	console.error('✗ 凭据入库检查有问题：');
	for (const violation of violations) {
		console.error(`  - ${violation.file}：${violation.detail}`);
	}
	process.exit(1);
}

console.log('✓ 凭据不入库：仓里没有任何真实 key，ai/ 里也没有 key 字面量');
