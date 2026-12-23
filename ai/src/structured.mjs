/**
 * 结构化输出（issue #521）—— **按 schema 出结构化结果**。
 *
 * ## 流程
 *
 * 1. **提示词约束** —— 把 schema 拼进提示词 ⇒ 要求「只回一个 JSON 对象」；
 * 2. **剥围栏** —— 模型爱给 ` ```json … ``` ` ⇒ 剥掉（语言标记与裸围栏都剥）；
 * 3. **解析** —— `JSON.parse`（失败 ⇒ 算「不合规」）；
 * 4. **校验** —— 自研校验器（`schemas/validate.mjs`）⇒ **⛔ 绝不把不合规的数据放行**；
 * 5. **有限重试** —— 不过 ⇒ 把错误信息带回提示词再试（默认重试 2 次 ⇒ 共 3 次尝试）
 *    ⇒ 仍不过 ⇒ 抛 `invalid_output`（**HTTP 422**）。
 *
 * ## 为什么是「提示词 + 服务端校验」而不是 dsh 原生约束
 *
 * 已核实（2026-12-23）：`dsh-sdk-client` 的 `run()` 入参只有文本/内容块（**没有** responseFormat 出口）
 * ⇒ pi-ai 的 `constrainedSampling` 只作用于**工具调用参数**（且我们这条链路不暴露 tools）
 * ⇒ 详见 `docs/superpowers/specs/2026-12-23-ai-structured-output-design.md` §4。
 *
 * ⚠️ 无论走哪条路，**服务端校验都必须存在**（不能只信提示词）。
 *
 * ## 不落库
 *
 * ⛔ 本模块**不写任何会话/历史到磁盘**（v3.3 明确不做会话持久化 ⇒ 排 v3.4）。
 */
import { ERROR_CODES, errorText } from './schemas/errors.mjs';
import { validateAgainstSchema } from './schemas/validate.mjs';

/** 默认重试次数（**不含**第一次尝试 ⇒ 共 3 次）。 */
export const DEFAULT_MAX_RETRIES = 2;

/** 默认超时（毫秒）。 */
export const DEFAULT_TIMEOUT_MS = 60_000;

/**
 * 结构化输出的失败（带机器可读 `code` + 可读中文 `message`）。
 */
export class StructuredError extends Error {
	/**
	 * @param {string} code 错误码（`ERROR_CODES` 里的一个）。
	 * @param {string} [detail] 内部细节（**只进日志**，不进用户文案）。
	 */
	constructor(code, detail = '') {
		// ⛔ 用户文案只给可读中文 ⇒ 原始报错/stack **不许**进 message。
		super(errorText(code));
		this.name = 'StructuredError';
		this.code = code;
		this.detail = detail;
	}
}

/**
 * 剥掉 markdown 代码围栏。
 *
 * 模型爱给两种：` ```json … ``` `（**带语言标记**）与 ` ``` … ``` `（裸的）。
 *
 * @param {string} text 原文。
 * @returns {string} 剥掉围栏后的文本（没有围栏 ⇒ 原样返回）。
 */
export function stripFences(text) {
	const trimmed = (text ?? '').trim();
	const fenced = trimmed.match(/^```[ \t]*([A-Za-z0-9_+-]*)[ \t]*\r?\n([\s\S]*?)\r?\n?```$/);
	if (fenced) {
		return fenced[2].trim();
	}
	// 没有围栏但整体就是一段 JSON ⇒ 原样交给 JSON.parse。
	return trimmed;
}

/**
 * 解析模型输出里的 JSON。
 *
 * @param {string} text 模型输出。
 * @returns {{ok: true, value: unknown} | {ok: false, reason: string}} 解析结果。
 */
export function parseModelJson(text) {
	const candidate = stripFences(text);
	try {
		return { ok: true, value: JSON.parse(candidate) };
	} catch (error) {
		return { ok: false, reason: `模型输出不是合法 JSON：${error?.message ?? error}` };
	}
}

/**
 * 造提示词。
 *
 * @param {string} message 用户的话。
 * @param {object} schema JSON Schema。
 * @param {string[]} [feedback] 上一次不合规的原因（重试时带上 ⇒ 模型才有机会改对）。
 * @returns {string} 提示词。
 */
export function buildPrompt(message, schema, feedback = []) {
	const lines = [
		'你是一个只输出 JSON 的助手。',
		'规则：',
		'1. 只输出**一个** JSON 对象（不要任何解释、不要 markdown 代码围栏）。',
		'2. 输出必须**严格**符合下面这个 JSON Schema（字段名、类型、必填项、多余字段都不许出错）。',
		'3. 拿不准的字段就省略（除非它是必填的）。',
		'',
		'JSON Schema：',
		JSON.stringify(schema, null, 2),
	];
	if (feedback.length > 0) {
		lines.push('', '上一次你的输出**不合规**（原因如下）⇒ 请修正后再输出一次：');
		for (const item of feedback) {
			lines.push(`- ${item}`);
		}
	}
	lines.push('', '用户的话：', message);
	return lines.join('\n');
}

/**
 * 带超时的调用。
 *
 * @param {Promise<unknown>} promise 原始 promise。
 * @param {number} timeoutMs 超时（毫秒）。
 * @returns {Promise<unknown>} 原 promise 的结果。
 */
function withTimeout(promise, timeoutMs) {
	if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
		return promise;
	}
	let timer;
	const timeout = new Promise((_resolve, reject) => {
		// ⚠️ **不许** `timer.unref()` ⇒ 当进程里只剩那个永不 resolve 的模型调用 promise 时
		//    ⇒ 事件循环里就没有活着的 handle ⇒ Node 会**直接退出**（而不是等超时）
		//    ⇒ 超时永远不会触发（回归测试：`ai/test/structured-timeout.test.mjs`）。
		timer = setTimeout(() => {
			reject(new StructuredError(ERROR_CODES.timeout, `等了 ${timeoutMs}ms`));
		}, timeoutMs);
	});
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * 造一个「按 schema 出结构化结果」的服务。
 *
 * @param {object} options 选项。
 * @param {object} options.config 配置（`model` / `provider`）。
 * @param {(message: string) => Promise<object>} options.chat 真调模型的那一层（可注入 ⇒ 单测不碰真模型）。
 * @param {number} [options.maxRetries] 最多重试几次（默认 2 ⇒ 共 3 次尝试）。
 * @param {number} [options.timeoutMs] 单次模型调用的超时（默认 60000ms）。
 * @returns {(message: string, schema: object) => Promise<{data: unknown, model: string, provider: string, durationMs: number}>} 结构化服务。
 */
export function createStructured(options) {
	const { config, chat, maxRetries = DEFAULT_MAX_RETRIES, timeoutMs = DEFAULT_TIMEOUT_MS } = options;

	return async function structured(message, schema) {
		const startedAt = Date.now();
		let feedback = [];

		for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
			let reply;
			try {
				const result = await withTimeout(Promise.resolve(chat(buildPrompt(message, schema, feedback))), timeoutMs);
				reply = (result?.reply ?? '').trim();
				if (!reply) {
					throw new StructuredError(
						ERROR_CODES.llm_unavailable,
						`模型没有回复（provider=${config.provider} · model=${config.model}）`,
					);
				}
			} catch (error) {
				if (error instanceof StructuredError) {
					throw error;
				}
				throw new StructuredError(ERROR_CODES.llm_unavailable, error?.message ?? String(error));
			}

			const parsed = parseModelJson(reply);
			if (!parsed.ok) {
				feedback = [parsed.reason];
				continue;
			}

			const validation = validateAgainstSchema(parsed.value, schema);
			if (validation.ok) {
				return {
					data: parsed.value,
					model: config.model,
					provider: config.provider,
					durationMs: Date.now() - startedAt,
				};
			}
			feedback = validation.errors;
		}

		throw new StructuredError(ERROR_CODES.invalid_output, feedback.join('；'));
	};
}
