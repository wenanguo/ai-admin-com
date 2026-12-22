/**
 * 凭据（issue #483）。
 *
 * ## 规矩
 *
 * - **只从环境变量读** ⇒ 仓里 grep 不到任何真 key（连注释 / 示例 / 测试 fixture 都没有）。
 * - 开发期要 key ⇒ **运行时**从 pi 的 `~/.pi/agent/models.json` 导出成环境变量
 *   （见 `ai/scripts/dev-route.mjs` ⇒ 那份脚本只读本机文件，**不含 key 字面量**）。
 * - ⛔ **不采用**「复用 `~/.dsh/openai-gateway/` 里现成的 provider profile」⇒ 那是主人的 dsh home
 *   ⇒ **只读也算碰**。
 *
 * ⚠️ 本文件**不含任何 key**（连注释里都没有）。
 */

/**
 * 读凭据。
 *
 * @param {NodeJS.ProcessEnv} env 环境变量。
 * @param {{apiKeyEnv?: string, baseUrlEnv?: string}} [options] 环境变量名（可配）。
 * @returns {{apiKey: string, baseUrl: string, apiKeyEnv: string, baseUrlEnv: string}} 凭据。
 */
export function resolveCredentials(env = process.env, options = {}) {
	const apiKeyEnv = options.apiKeyEnv || env.AI_LLM_API_KEY_ENV || 'AI_LLM_API_KEY';
	const baseUrlEnv = options.baseUrlEnv || env.AI_LLM_BASE_URL_ENV || 'AI_LLM_BASE_URL';

	const apiKey = env[apiKeyEnv];
	if (!apiKey) {
		throw new Error(
			`缺少模型凭据：请设置环境变量 ${apiKeyEnv}（⛔ key 不许写进任何文件）` +
				`—— 开发期可用 \`node ai/scripts/dev-route.mjs\` 从 pi 的 models.json 运行时导出`,
		);
	}

	const baseUrl = env[baseUrlEnv];
	if (!baseUrl) {
		throw new Error(
			`缺少模型网关地址：请设置环境变量 ${baseUrlEnv}（⛔ 不许写进任何文件）` +
				`—— 开发期可用 \`node ai/scripts/dev-route.mjs\` 从 pi 的 models.json 运行时导出`,
		);
	}

	return { apiKey, baseUrl, apiKeyEnv, baseUrlEnv };
}
