/**
 * 启动入口（issue #483）—— 自举 dsh ⇒ 起 HTTP 服务。
 *
 * ## 顺序
 *
 * 1. 读配置（端口纪律 · `DSH_HOME` 纪律 ⇒ 违反就**拒绝启动**）；
 * 2. 定位 dsh 二进制；
 * 3. 读凭据（**只从环境变量**）；
 * 4. **自举 profile**（建 profile ⇒ `pnpm add` provider 适配包 ⇒ 校验可解析）⇒ **幂等**；
 * 5. 探测 patch 模式（改已有条目 / `insert`）⇒ 选仓里的 YAML；
 * 6. **校验模型在清单里**（`AI_MODEL` 不在 provider 路由的 `models:` 里 ⇒ 启动即失败）；
 * 7. 起 HTTP 服务（`127.0.0.1:<port>`）。
 *
 * ⚠️ 本文件不含任何凭据。
 */
import { DEFAULTS, loadConfig } from './config.mjs';
import { resolveCredentials } from './credentials.mjs';
import { resolveDshBin, readDshVersion } from './dsh-bin.mjs';
import { detectPatchMode, ensureDshHome, ensureProfile, pickPatchFile } from './bootstrap.mjs';
import { assertModelDeclared, formatModelIds, readDeclaredModels } from './models.mjs';
import { createChat } from './chat.mjs';
import { createServer } from './server.mjs';
import { createStructured } from './structured.mjs';

/**
 * 启动。
 *
 * @param {NodeJS.ProcessEnv} [env] 环境变量。
 * @returns {Promise<{server: import('node:http').Server, config: object}>} 服务与配置。
 */
export async function start(env = process.env) {
	const config = loadConfig(env);
	const dshBin = resolveDshBin(env);
	const credentials = resolveCredentials(env, {
		apiKeyEnv: config.apiKeyEnv,
		baseUrlEnv: config.baseUrlEnv,
	});

	console.log(`▶ dsh home：${config.dshHome}（本模块自己的 ⇒ 不碰主人的 ~/.dsh）`);
	console.log(`▶ dsh 二进制：${dshBin}`);

	ensureDshHome(config.dshHome);
	const bootstrap = await ensureProfile({
		dshHome: config.dshHome,
		profile: config.profile,
		dshBin,
		version: env.AI_PROVIDER_PACKAGE_VERSION ?? '0.2.2-rc.5',
	});
	console.log(
		`▶ profile 自举：${bootstrap.profileDir}` +
			`（建 profile：${bootstrap.created ? '是' : '否（已在）'} · 装适配包：${bootstrap.installed ? '是' : '否（已就位）'}）`,
	);

	const mode = await detectPatchMode({
		dshHome: config.dshHome,
		profile: config.profile,
		dshBin,
	});
	const patchFile = pickPatchFile(mode);
	console.log(`▶ provider 路由补丁：${patchFile}（模式：${mode}）`);

	// ④ 模型必须在 provider 路由的清单里 ⇒ 不在 ⇒ **启动即失败**（而不是等模型调用时炸）。
	const declaredModels = readDeclaredModels(patchFile);
	assertModelDeclared(declaredModels, config.model, patchFile);
	console.log(
		`▶ 模型清单：${formatModelIds(declaredModels)}（当前：${config.model}）`,
	);

	const chat = createChat({ config, credentials, dshBin, patchFile });
	const structured = createStructured({
		config,
		chat,
		maxRetries: config.structuredMaxRetries,
		timeoutMs: config.structuredTimeoutMs,
	});
	const health = () => ({
		ok: true,
		dshVersion: readDshVersion(dshBin),
		model: config.model,
		provider: config.provider,
	});

	const server = createServer({ chat, structured, health, log: (line) => console.log(line) });
	await new Promise((resolve) => server.listen(config.port, config.host, resolve));
	console.log(
		`▶ HTTP 服务：http://${config.host}:${config.port}（POST /chat · POST /chat/structured · GET /health）`,
	);

	return { server, config };
}

// 直接 `node src/start.mjs` ⇒ 启动。
if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}`) {
	start().catch((error) => {
		console.error(`✗ 启动失败：${error?.message ?? error}`);
		process.exit(1);
	});
}

export { DEFAULTS };
