/**
 * 真调模型（issue #483）。
 *
 * ## 怎么调
 *
 * `DeepSeekHarness`（dsh 自带的 SDK client）⇒ 起一个 dsh 子进程（stdio JSON-RPC）
 * ⇒ 按我们生成的 profile 补丁（provider 路由）⇒ **真的**发一次模型请求 ⇒ 拿 `finalResponse`。
 *
 * ⚠️ **不是 mock**：这里没有任何假数据路径 ⇒ 拿不到模型的回复就是**失败**（抛错），不返回空串冒充成功。
 *
 * ## 凭据
 *
 * 只走环境变量（`credentials.mjs`）⇒ 子进程的环境里也只放环境变量 ⇒ **不落盘**。
 *
 * ⚠️ 本文件不含任何凭据。
 */
import { DeepSeekHarness } from '@deepseek-ai/dsh-sdk-client';

/**
 * 造一个「真调模型」的 chat 服务。
 *
 * @param {object} options 选项。
 * @param {object} options.config 配置（provider / model / profile / dshHome）。
 * @param {{apiKey: string, baseUrl: string}} options.credentials 凭据（只来自环境变量）。
 * @param {string} options.dshBin dsh 的 `lib/bin.js`。
 * @param {string} options.patchFile provider 路由的补丁文件。
 * @param {Function} [options.runHarness] 注入的 harness 执行器（单测用；不给 ⇒ 用真的）。
 * @returns {(message: string) => Promise<{reply: string, model: string, provider: string, durationMs: number}>} chat 服务。
 */
export function createChat(options) {
	const { config, credentials, dshBin, patchFile, runHarness } = options;

	/**
	 * 跑一次真模型。
	 *
	 * @param {string} message 用户的话。
	 * @returns {Promise<{finalResponse: string}>} dsh 的运行结果。
	 */
	async function defaultRunHarness(message) {
		const harness = new DeepSeekHarness({
			profile: config.profile,
			dshHome: config.dshHome,
			dshBin,
			patches: [patchFile],
			provider: config.provider,
			model: config.model,
			maxTokens: 2048,
			env: {
				...process.env,
				DSH_HOME: config.dshHome,
				// provider 路由的凭据 ⇒ 只走环境变量（补丁里用 apiKeyEnv 读它）。
				[credentials.apiKeyEnv ?? 'AI_LLM_API_KEY']: credentials.apiKey,
				[credentials.baseUrlEnv ?? 'AI_LLM_BASE_URL']: credentials.baseUrl,
			},
		});
		try {
			return await harness.run(message);
		} finally {
			await harness.close().catch(() => {});
		}
	}

	const runner = runHarness ?? defaultRunHarness;

	/**
	 * 说一句话 ⇒ 拿模型的真实回复。
	 *
	 * @param {string} message 用户的话。
	 * @returns {Promise<{reply: string, model: string, provider: string, durationMs: number}>} 结果。
	 */
	return async function chat(message) {
		const startedAt = Date.now();
		const result = await runner(message);
		const reply = (result?.finalResponse ?? '').trim();
		if (!reply) {
			throw new Error(
				`模型没有回复（provider=${config.provider} · model=${config.model}）⇒ ① 看 dsh 的 stderr（模型路由没生效？）· ② 网关超时（408）⇒ 换清单里的另一个模型（AI_MODEL=…，清单见 ai/profiles/provider.patch.yml）`,
			);
		}
		return {
			reply,
			model: config.model,
			provider: config.provider,
			durationMs: Date.now() - startedAt,
		};
	};
}
