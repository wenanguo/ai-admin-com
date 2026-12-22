/**
 * 定位 dsh 二进制（issue #483）。
 *
 * ## 为什么自己写一份（不 import `scripts/agent/lib/dsh-dispatch.cjs`）
 *
 * ⛔ `scripts/agent/` 是**开发侧派活链路的地盘**（本单明令不许碰）⇒ 这里**只复用思路**，不 import、不改它。
 *
 * 候选顺序：
 * 1. `AI_DSH_BIN`（显式指路）；
 * 2. `ai/node_modules/@deepseek-ai/dsh/lib/bin.js`（**本包自己的**依赖 ⇒ `ai/` 独立可跑）；
 * 3. **全局安装**（`npm root -g` ⇒ `<global>/@deepseek-ai/dsh/lib/bin.js`）⇒ 与派活链路同一思路。
 *
 * ⚠️ 本文件不含任何凭据。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { AI_ROOT } from './config.mjs';

/** dsh 包在全局安装里的相对路径。 */
const GLOBAL_DSH_RELATIVE = join('@deepseek-ai', 'dsh', 'lib', 'bin.js');

/**
 * 找全局 `node_modules` 的位置（`npm root -g`）。
 *
 * @returns {string | null} 路径（找不到 ⇒ null）。
 */
export function resolveGlobalNodeModules() {
	try {
		const result = spawnSync('npm', ['root', '-g'], { encoding: 'utf8', shell: true });
		if (result.status !== 0) {
			return null;
		}
		const root = (result.stdout || '').trim();
		return root ? resolve(root) : null;
	} catch {
		return null;
	}
}

/**
 * 定位 dsh 的 `lib/bin.js`。
 *
 * @param {NodeJS.ProcessEnv} [env] 环境变量。
 * @returns {string} 绝对路径。
 */
export function resolveDshBin(env = process.env) {
	/** 候选（按优先级）。 */
	const candidates = [];

	if (env.AI_DSH_BIN) {
		candidates.push(resolve(env.AI_DSH_BIN));
	}
	candidates.push(join(AI_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'));

	const globalRoot = resolveGlobalNodeModules();
	if (globalRoot) {
		candidates.push(join(globalRoot, GLOBAL_DSH_RELATIVE));
	}

	for (const candidate of candidates) {
		if (existsSync(candidate)) {
			return candidate;
		}
	}

	throw new Error(
		`找不到 dsh 运行时 ⇒ 试过的候选：${candidates.join(' / ')}\n` +
			'修法：① 设 AI_DSH_BIN 指向 dsh 的 lib/bin.js；② 在 ai/ 里 `npm install`（自带 @deepseek-ai/dsh）；③ 全局装 dsh（npm i -g @deepseek-ai/dsh）',
	);
}

/**
 * 读 dsh 的版本号（读它自己 package.json ⇒ 不用起进程）。
 *
 * @param {string} dshBin dsh 的 `lib/bin.js`。
 * @returns {string} 版本号（读不到 ⇒ 'unknown'）。
 */
export function readDshVersion(dshBin) {
	try {
		// dshBin = <包>/lib/bin.js ⇒ 包清单在 <包>/package.json
		const manifest = join(dirname(dirname(dshBin)), 'package.json');
		return JSON.parse(readFileSync(manifest, 'utf8')).version ?? 'unknown';
	} catch {
		return 'unknown';
	}
}
