/**
 * **AI 结构化输出的调用层**（issue #523）。
 *
 * ## 它做什么
 *
 * 打 `POST /ai-api/chat/structured`（相对路径 ⇒ 走 dev 代理）
 * ⇒ 传**字符串 schema id**（⛔ 前端不许内联 schema ⇒ schema 的唯一出处是
 * `ai/src/schemas/`）⇒ 拿回**已由服务端校验过**的结构化结果。
 *
 * ## ⭐ 浏览器永远不直连后端端口
 *
 * 与 `/ai` 聊天页同一条口径：只打**相对路径** `/ai-api/…`
 * ⇒ 前端源码里不出现任何后端地址 ⇒ 那道门（dev 代理）还在
 * ⇒ 由 `scripts/e2e/ai-no-direct-backend.static.cjs` 钉死。
 *
 * ## ⭐ 失败 ⇒ 抛异常（**不返回半截数据**）
 *
 * 调用方拿到异常就**什么都不做**（⇒ 零风险零任务被创建）
 * ⇒ 这条纪律是 issue #523 的验收标准之一（「失败不落半截」）。
 */

/** 结构化输出接口 —— **相对路径** ⇒ 只能经 dev 代理出去（⛔ 不直连后端端口）。 */
export const STRUCTURED_ENDPOINT = '/ai-api/chat/structured';

/** 服务端的响应体（只关心这几个字段）。 */
export interface StructuredPayload {
  ok?: boolean;
  data?: unknown;
  error?: string;
  code?: string;
}

/** 结构化输出失败的异常（带服务端的错误码 ⇒ 调用方可读）。 */
export class AiStructuredError extends Error {
  /** 服务端的错误码（`invalid_output` / `llm_unavailable` / `timeout` …）。 */
  code?: string;

  /**
   * @param message 可读的中文提示（直接显示给用户）。
   * @param code 服务端的错误码（可选）。
   */
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'AiStructuredError';
    this.code = code;
  }
}

/**
 * 请求一次结构化输出。
 *
 * @param message 给模型的话（前端自己拼上下文）。
 * @param schemaId **schema 的字符串 id**（如 `risk_suggest`）⇒ 前端不许内联 schema。
 * @returns 服务端校验过的 `data`。
 * @throws {AiStructuredError} 服务不可用 / 输出不合规 / 返回的不是 JSON。
 */
export async function requestStructured<T>(
  message: string,
  schemaId: string,
): Promise<T> {
  const response = await fetch(STRUCTURED_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message, schema: schemaId }),
  });

  const raw = await response.text();
  let payload: StructuredPayload = {};
  try {
    payload = raw ? (JSON.parse(raw) as StructuredPayload) : {};
  } catch {
    // ⛔ 服务返回的不是 JSON（生产 SPA fallback / 服务没起）⇒ 干净提示
    throw new AiStructuredError('AI 服务返回的不是 JSON（服务可能未就绪）');
  }

  if (!response.ok || payload.ok !== true) {
    throw new AiStructuredError(
      payload.error || `AI 服务出错（HTTP ${response.status}）`,
      payload.code,
    );
  }

  return payload.data as T;
}
