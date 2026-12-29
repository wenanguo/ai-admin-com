/**
 * 开发期起服务（issue #483）—— **运行时**从 pi 的 models.json 取 provider 路由。
 *
 * ## 为什么有它
 *
 * 凭据**只走环境变量**（⛔ 不许写进任何文件）⇒ 本地要跑起来 ⇒ 得有人把 key 变成环境变量。
 * ⇒ 这个脚本**运行时**读 pi 的 `~/.pi/agent/models.json`（provider `ppu`）⇒ 塞进**子进程的环境变量**
 * ⇒ 再 **spawn** 本模块的服务进程。
 *
 * ⚠️ **不许把 key 写进任何文件或命令行参数** ⇒ 只走 env（不进进程列表、不落盘）。
 * ⚠️ 它只是**开发期便捷脚本** ⇒ `ai/` 的正式代码**不许 import 它**（方向永远是「脚本 ⇒ 正式代码」）。
 * ⚠️ 本文件**没有 key 字面量**（只读本机文件）⇒ 仓里 grep 不到任何真 key。
 *
 * ## 跑法
 *
 * ```bash
 * node ai/scripts/dev-route.mjs                     # 默认 provider（ppu）与默认模型
 * AI_PI_PROVIDER=minimax-cn node ai/scripts/dev-route.mjs
 * AI_PORT=3131 node ai/scripts/dev-route.mjs        # 换端口（禁占端口会被拒）
 * ```
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULTS } from '../src/config.mjs';
import { formatModelIds, readDeclaredModels } from '../src/models.mjs';

/** `ai/` 的根目录。 */
const AI_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** pi 的 models.json 路径（可配）。 */
export function modelsFilePath() {
	return process.env.PI_MODELS_FILE || join(homedir(), '.pi', 'agent', 'models.json');
}

/**
 * 读 provider 路由（**运行时** ⇒ 不落盘）。
 *
 * @returns {{apiKey: string, baseUrl: string, provider: string, models: string[]}} 路由。
 */
export function readPiRoute() {
	const file = modelsFilePath();
	if (!existsSync(file)) {
		throw new Error(
			`找不到 pi 的 models.json（${file}）⇒ 设 PI_MODELS_FILE 指路，或直接设 AI_LLM_API_KEY / AI_LLM_BASE_URL`,
		);
	}
	const provider = process.env.AI_PI_PROVIDER || 'ppu';
	const routes = JSON.parse(readFileSync(file, 'utf8')).providers ?? {};
	const route = routes[provider];
	if (!route?.apiKey || !route?.baseUrl) {
		throw new Error(`${file} 里没有 provider "${provider}" 的 apiKey/baseUrl`);
	}
	const models = (route.models ?? []).map((model) =>
		typeof model === 'string' ? model : (model.id ?? model.name ?? ''),
	);
	return { apiKey: route.apiKey, baseUrl: route.baseUrl, provider, models };
}

/**
 * 起服务（把路由塞进**子进程的 env** ⇒ 正式代码只认环境变量）。
 *
 * @returns {Promise<number>} 子进程的退出码。
 */
export async function main() {
	const route = readPiRoute();
	const apiKeyEnv = process.env.AI_LLM_API_KEY_ENV || 'AI_LLM_API_KEY';
	const baseUrlEnv = process.env.AI_LLM_BASE_URL_ENV || 'AI_LLM_BASE_URL';

	/** 子进程的环境（**key 只在这里** ⇒ 不落盘、不进命令行）。 */
	const env = {
		...process.env,
		[apiKeyEnv]: route.apiKey,
		[baseUrlEnv]: route.baseUrl,
	};
	// ⭐ 选模型：**网关目录 ∩ provider 路由清单**（两边都有 ⇒ 才真能调通）。
	//   - `AI_MODEL` 已经给了 ⇒ 原样留着（`start.mjs` 会校验它在清单里 ⇒ 不在就拒启动）；
	//   - 否则优先用缺省模型 ⇒ 再退到「交集里的第一个」；
	//   - 一个都没有 ⇒ **不设** ⇒ 让 `start.mjs` 抛可读错误（清单 vs 网关目录）。
	if (!env.AI_MODEL) {
		const declared = readDeclaredModels(join(AI_ROOT, 'profiles', 'provider.patch.yml'));
		const usable = declared.filter((model) => route.models.includes(model.id));
		if (usable.some((model) => model.id === DEFAULTS.model)) {
			env.AI_MODEL = DEFAULTS.model;
		} else if (usable.length > 0) {
			env.AI_MODEL = usable[0].id;
		}
		console.log(
			`▶ 模型清单：${formatModelIds(declared)}\n` +
				`▶ 网关目录：${route.models.join(' / ')}\n` +
				`▶ 选用：${env.AI_MODEL ?? '（无交集 ⇒ 启动会拒）'}`,
		);
	}

	// ⛔ 不打印 key ⇒ 只说「从哪个 provider 拿到的」。
	console.log(`▶ 路由来源：pi models.json 的 provider "${route.provider}"（key 只进环境变量 · 不打印 · 不落盘）`);

	const child = spawn(process.execPath, [join(AI_ROOT, 'src', 'start.mjs')], {
		env,
		stdio: 'inherit',
	});

	for (const signal of ['SIGINT', 'SIGTERM']) {
		process.on(signal, () => {
			child.kill(signal);
		});
	}

	return new Promise((resolvePromise) => {
		child.on('exit', (code) => resolvePromise(code ?? 0));
	});
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}`) {
	main()
		.then((code) => process.exit(code))
		.catch((error) => {
			console.error(`✗ 启动失败：${error?.message ?? error}`);
			process.exit(1);
		});
}
