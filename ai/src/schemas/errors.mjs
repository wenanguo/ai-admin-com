/**
 * 错误码与可读文案（issue #521）。
 *
 * ## 为什么单独一处
 *
 * 错误码是**前后端都要看**的东西 ⇒ 前端按 `code` 分支提示（不是按 HTTP 状态码硬猜）
 * ⇒ 两边各写一份**一定会漂** ⇒ 所以**唯一出处在这里** ⇒ 前端那一份是镜像（有守卫盯着）。
 *
 * ## 五个码
 *
 * | code | HTTP | 什么时候 |
 * | ---- | ---- | -------- |
 * | `bad_request` | 400 | 请求体不对（缺 message / 缺 schema / schema 类型不对 / body 不是合法 JSON） |
 * | `schema_not_found` | 404 | 传了**未登记**的 schema id |
 * | `invalid_output` | 422 | 输出不合规且**重试已用尽** |
 * | `llm_unavailable` | 502 | 模型不可用（调用抛错 / 拿不到回复） |
 * | `timeout` | 504 | 超时 |
 *
 * ⛔ 文案**不许**把 stack 或原始报错糊给用户 ⇒ 原始信息只进服务端日志。
 */

/** 错误码（机器可读枚举）⇒ 唯一出处。 */
export const ERROR_CODES = Object.freeze({
	bad_request: 'bad_request',
	schema_not_found: 'schema_not_found',
	invalid_output: 'invalid_output',
	llm_unavailable: 'llm_unavailable',
	timeout: 'timeout',
});

/** 每个码的中文文案（前端直接显示）。 */
const TEXTS = Object.freeze({
	[ERROR_CODES.bad_request]: '请求不对：请检查请求体（需要 message 与 schema）。',
	[ERROR_CODES.schema_not_found]: '没有这个 schema：请确认 schema id 已在服务端的登记表里。',
	[ERROR_CODES.invalid_output]:
		'模型这次没有给出符合要求的结果（已重试仍不合规）⇒ 请稍后再试，或换一种问法。',
	[ERROR_CODES.llm_unavailable]: '模型暂时不可用（调用失败）⇒ 请稍后再试。',
	[ERROR_CODES.timeout]: '模型响应超时 ⇒ 请稍后再试，或把问题拆小一点。',
});

/**
 * 取某个错误码的可读中文文案。
 *
 * @param {string} code 错误码。
 * @returns {string} 文案（未知码 ⇒ 一句兜底）。
 */
export function errorText(code) {
	return TEXTS[code] ?? '服务出了点问题 ⇒ 请稍后再试。';
}
