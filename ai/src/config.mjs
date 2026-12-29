/**
 * 配置与纪律（issue #483）。
 *
 * ## 纪律（硬约束 ⇒ 违反就直接拒绝启动）
 *
 * | 纪律 | 怎么保证 |
 * | ---- | -------- |
 * | **只监听 `127.0.0.1`** | `AI_HOST` 默认 `127.0.0.1` ⇒ `0.0.0.0` / `::` 直接抛错 |
 * | **端口纪律** | 默认 `3100`（`AI_PORT` 可配）⇒ `8010 / 8011 / 8001 / 3000 / 3200 / 3400 / 3800 / 3514` 直接抛错 |
 * | **`DSH_HOME` 必须显式** | 默认 `D:/dsh-ai-home`（`AI_DSH_HOME` 可配）⇒ **绝不用 dsh 的默认 home** |
 * | **不许碰主人的 dsh home** | 目标是 `~/.dsh` ⇒ 抛错（主人那里有真凭据 ⇒ **只读也算碰**） |
 * | **不许碰派活链路** | 目标是 `<repo>/.scratch/dispatch/dsh-home` ⇒ 抛错 |
 *
 * ⚠️ 凭据**只走环境变量**（见 `credentials.mjs`）⇒ 本文件**不含任何 key**。
 */
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** `ai/` 包的根目录。 */
export const AI_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** 仓库根（`ai/` 的上一级）。 */
export const REPO_ROOT = resolve(AI_ROOT, '..');

/** ⛔ 禁占的端口（前端 e2e / 派活链路的备用端口等）。 */
export const FORBIDDEN_PORTS = new Set([8010, 8011, 8001, 3000, 3200, 3400, 3800, 3514]);

/** 默认的 dsh home（**D 盘** ⇒ 磁盘纪律）。 */
export const DEFAULT_DSH_HOME = 'D:/dsh-ai-home';

/** 缺省值。 */
export const DEFAULTS = {
	host: '127.0.0.1',
	port: 3100,
	profile: 'sdk',
	/**
	 * 缺省的模型 id。
	 *
	 * ⚠️ **它必须在 provider 补丁的 `models:` 清单里**（`ai/profiles/provider.patch.yml`
	 * ⇒ 清单的唯一出处）⇒ 否则启动即失败（`ai/src/models.mjs` 的校验）⇒
	 * ⇒ 换模型 = 改这里 / 改 `AI_MODEL` 环境变量（清单里挑一个）。
	 */
	model: 'deepseek-v4.1-flash',
	provider: 'ppu',
	apiKeyEnv: 'AI_LLM_API_KEY',
	baseUrlEnv: 'AI_LLM_BASE_URL',
	structuredMaxRetries: 2,
	structuredTimeoutMs: 60_000,
};

/** 不许监听的主机（⛔ 会把服务暴露到局域网）。 */
const FORBIDDEN_HOSTS = new Set(['0.0.0.0', '::', '[::]', '*']);

/**
 * 把路径统一成「小写 + 正斜杠」⇒ 便于比较（Windows 上大小写不敏感）。
 *
 * @param {string} p 路径。
 * @returns {string} 归一化后的路径。
 */
function normalizePath(p) {
	return resolve(p).replace(/\\/g, '/').toLowerCase();
}

/**
 * 读端口。
 *
 * @param {NodeJS.ProcessEnv} env 环境变量。
 * @returns {number} 端口。
 */
function readPort(env) {
	const raw = env.AI_PORT;
	if (raw === undefined || raw === '') {
		return DEFAULTS.port;
	}
	const port = Number.parseInt(raw, 10);
	if (!Number.isInteger(port) || port <= 0 || port > 65535) {
		throw new Error(`端口配置不合法：AI_PORT="${raw}"（应当是 1..65535 的整数）`);
	}
	if (FORBIDDEN_PORTS.has(port)) {
		throw new Error(
			`端口 ${port} 在禁占名单里（${[...FORBIDDEN_PORTS].sort((a, b) => a - b).join(' / ')}）⇒ 换一个端口（AI_PORT）`,
		);
	}
	return port;
}

/**
 * 读 dsh home ⇒ 并**校验纪律**。
 *
 * @param {NodeJS.ProcessEnv} env 环境变量。
 * @returns {string} dsh home 的绝对路径。
 */
function readDshHome(env) {
	const raw = env.AI_DSH_HOME || DEFAULT_DSH_HOME;
	if (!isAbsolute(raw)) {
		throw new Error(`DSH_HOME 必须是绝对路径：AI_DSH_HOME="${raw}"`);
	}
	const target = normalizePath(raw);

	// ⛔ 主人的 dsh home（里面有真凭据 ⇒ 只读也算碰）。
	const ownerHome = normalizePath(join(homedir(), '.dsh'));
	if (target === ownerHome || target.startsWith(`${ownerHome}/`)) {
		throw new Error(
			`⛔ DSH_HOME 不许指向主人的 dsh home（${join(homedir(), '.dsh')}）⇒ 本模块必须用自己的 home（默认 ${DEFAULT_DSH_HOME}）`,
		);
	}

	// ⛔ 派活链路的 dsh home（开发侧的地盘）。
	const dispatchHome = normalizePath(join(REPO_ROOT, '.scratch', 'dispatch', 'dsh-home'));
	if (target === dispatchHome || target.startsWith(`${dispatchHome}/`)) {
		throw new Error(
			`⛔ DSH_HOME 不许指向派活链路的 dsh home（${join(REPO_ROOT, '.scratch', 'dispatch', 'dsh-home')}）⇒ 本模块必须用自己的 home`,
		);
	}

	return resolve(raw);
}

/**
 * 读一个非负整数（env）。
 *
 * @param {NodeJS.ProcessEnv} env 环境变量。
 * @param {string} key 变量名。
 * @param {number} fallback 缺省值。
 * @returns {number} 值。
 */
function readNonNegativeInt(env, key, fallback) {
	const raw = env[key];
	if (raw === undefined || raw === '') {
		return fallback;
	}
	const value = Number.parseInt(raw, 10);
	if (!Number.isInteger(value) || value < 0) {
		throw new Error(`${key} 配置不合法：「${raw}」（应当是非负整数）`);
	}
	return value;
}

/**
 * 读配置。
 *
 * @param {NodeJS.ProcessEnv} env 环境变量（默认 `process.env`）。
 * @returns {{host: string, port: number, profile: string, model: string, provider: string, dshHome: string, apiKeyEnv: string, baseUrlEnv: string, structuredMaxRetries: number, structuredTimeoutMs: number}} 配置。
 */
export function loadConfig(env = process.env) {
	const host = env.AI_HOST || DEFAULTS.host;
	if (FORBIDDEN_HOSTS.has(host)) {
		throw new Error(`⛔ 不许监听 ${host}（本服务只监听 127.0.0.1）`);
	}
	return {
		host,
		port: readPort(env),
		profile: env.AI_PROFILE || DEFAULTS.profile,
		model: env.AI_MODEL || DEFAULTS.model,
		provider: env.AI_PROVIDER || DEFAULTS.provider,
		dshHome: readDshHome(env),
		apiKeyEnv: env.AI_LLM_API_KEY_ENV || DEFAULTS.apiKeyEnv,
		baseUrlEnv: env.AI_LLM_BASE_URL_ENV || DEFAULTS.baseUrlEnv,
		structuredMaxRetries: readNonNegativeInt(
			env,
			'AI_STRUCTURED_MAX_RETRIES',
			DEFAULTS.structuredMaxRetries,
		),
		structuredTimeoutMs: readNonNegativeInt(
			env,
			'AI_STRUCTURED_TIMEOUT_MS',
			DEFAULTS.structuredTimeoutMs,
		),
	};
}
