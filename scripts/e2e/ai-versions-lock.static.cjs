#!/usr/bin/env node
/**
 * 验收脚本 —— **版本锁**（issue #483）。
 *
 * ## 为什么要有它
 *
 * dsh 的包在 npm 上**多条发布线混用**（`latest` 指向的是老线）⇒ 一旦依赖写成 `^0.2.2-rc.5`，
 * 下次 `npm install` 就会拉到**别的一条线** ⇒ dsh 的插件/运行时与适配器对不上
 * ⇒ **症状是静默的**（插件不加载、模型路由不生效）⇒ 很难查。
 *
 * ⇒ 这条脚本把「dsh 相关包必须是**精确版本**」钉成断言：
 *
 * 1. `ai/package.json` 里所有 `@deepseek-ai/*` 依赖 ⇒ **精确版本**（不带 `^` / `~` / `>` / `*` / 区间）；
 * 2. 这些版本必须与 `ai/dsh-versions.lock.json`（**唯一出处**）**一致**；
 * 3. 锁文件里的每个版本 ⇒ 同样必须是精确版本。
 *
 * ## 用法
 *
 * ```bash
 * node scripts/e2e/ai-versions-lock.static.cjs
 * ```
 *
 * 退出码：0 = 全过；1 = 有违规（打印每一条）。
 */
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..', '..');
const aiRoot = path.join(repoRoot, 'ai');

/** 违规清单。 */
const violations = [];

/**
 * 记一条违规。
 *
 * @param {string} where 出处。
 * @param {string} detail 详情。
 */
function report(where, detail) {
	violations.push({ where, detail });
}

/**
 * 读文件（不存在 ⇒ 空串）。
 *
 * @param {string} file 路径。
 * @returns {string} 内容。
 */
function read(file) {
	try {
		return fs.readFileSync(file, 'utf8');
	} catch {
		return '';
	}
}

/**
 * 判断是不是「精确版本」。
 *
 * @param {string} version 版本串。
 * @returns {boolean} 是不是精确版本。
 */
function isExactVersion(version) {
	return typeof version === 'string' && /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version);
}

/* ① ai/package.json 里的 dsh 依赖必须是精确版本。 */

const manifestPath = path.join(aiRoot, 'package.json');
if (!fs.existsSync(manifestPath)) {
	report('ai/package.json', '文件不存在 ⇒ ai/ 独立包还没建起来');
} else {
	const manifest = JSON.parse(read(manifestPath) || '{}');
	const deps = {
		...(manifest.dependencies ?? {}),
		...(manifest.devDependencies ?? {}),
	};
	for (const [name, version] of Object.entries(deps)) {
		if (!name.startsWith('@deepseek-ai/')) {
			continue;
		}
		if (!isExactVersion(version)) {
			report('ai/package.json', `依赖「${name}」写的是 "${version}" ⇒ 必须是**精确版本**（不带 ^ / ~）`);
		}
	}
}

/* ② 依赖版本必须与锁文件一致 · ③ 锁文件里也得是精确版本。 */

const lockPath = path.join(aiRoot, 'dsh-versions.lock.json');
if (!fs.existsSync(lockPath)) {
	report('ai/dsh-versions.lock.json', '文件不存在 ⇒ dsh 版本锁还没建起来');
} else {
	const lock = JSON.parse(read(lockPath) || '{}');
	for (const [name, version] of Object.entries(lock.packages ?? {})) {
		if (!isExactVersion(version)) {
			report('ai/dsh-versions.lock.json', `包「${name}」写的是 "${version}" ⇒ 必须是精确版本`);
		}
	}
	for (const [name, version] of Object.entries(lock.profilePlugins ?? {})) {
		if (name.startsWith('$')) {
			continue;
		}
		if (!isExactVersion(version)) {
			report('ai/dsh-versions.lock.json', `profile 插件「${name}」写的是 "${version}" ⇒ 必须是精确版本`);
		}
	}

	const manifest = fs.existsSync(manifestPath) ? JSON.parse(read(manifestPath) || '{}') : {};
	const deps = manifest.dependencies ?? {};
	for (const [name, version] of Object.entries(lock.packages ?? {})) {
		if (deps[name] && deps[name] !== version) {
			report(
				'ai/package.json',
				`依赖「${name}」是 "${deps[name]}" ⇒ 与锁文件的 "${version}" 不一致`,
			);
		}
	}
	for (const [name, version] of Object.entries(lock.profilePlugins ?? {})) {
		if (name.startsWith('$')) {
			continue;
		}
		const locked = lock.packages?.[name];
		if (locked && locked !== version) {
			report('ai/dsh-versions.lock.json', `profile 插件「${name}」与 packages 里的 "${locked}" 不一致`);
		}
	}
}

if (violations.length > 0) {
	console.error('✗ 版本锁有问题：');
	for (const violation of violations) {
		console.error(`  - ${violation.where}：${violation.detail}`);
	}
	process.exit(1);
}

console.log('✓ 版本锁：ai/ 里的 dsh 相关包都是精确版本，且与 dsh-versions.lock.json 一致');
