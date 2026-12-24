/**
 * **意图分类**的调用（issue #524）。
 *
 * ## 它做什么
 *
 * 把用户那句话丢给 `ai/` 的**结构化输出**（`POST /chat/structured`）
 * ⇒ 拿到 `{intent, need, query}` ⇒ 交给前端去**取数**。
 *
 * ## ⭐ 契约（`ai/` 侧 · `ai/src/schemas/intent.mjs`）
 *
 * - 请求：`{ message, schema: 'intent' }` ⇒ ⛔ **只传 id**（登记册的规矩：前端不许传内联 schema）；
 * - 响应：`{ ok, data: { intent, need, query }, model, provider, durationMs }`；
 * - 不合规 ⇒ 服务端 `422 invalid_output` ⇒ ⇒ **前端拿不到不合法 JSON**。
 *
 * ## ⭐ 失败就抛（不静默）
 *
 * ⇒ 上层（`AssistantChat`）接到异常 ⇒ **降级**：让用户从意图下拉里选
 * ⇒ ⇒ **不猜、不瞎编**。
 *
 * ## ⛔ 浏览器不直连后端端口
 *
 * 一律打**相对路径** `/ai-api/...` ⇒ 走前端 dev 代理（`config/proxy.ts`）。
 */
import {
  type AssistantIntent,
  type ContextNeed,
  isAssistantIntent,
  isContextNeed,
} from './intents';

/** 意图分类的 schema id（**唯一准绳在 `ai/` 的登记表里** ⇒ 前端只许传它）。 */
export const INTENT_SCHEMA_ID = 'intent';

/** 意图分类的地址（**相对路径** ⇒ 走 dev 代理）。 */
export const CLASSIFY_ENDPOINT = '/ai-api/chat/structured';

/** 分类的结果。 */
export interface IntentClassification {
  /** 识别出的意图（10 类里任意一个 ⇒ 含第一版不可用的 3 类）。 */
  intent: AssistantIntent;
  /** 模型要的上下文（**只保留词表内的**）。 */
  need: ContextNeed[];
  /** 归一化后的问题。 */
  query: string;
}

/** 分类失败（⇒ 上层降级到意图下拉）。 */
export class ClassifyError extends Error {
  /**
   * @param message 可读中文。
   * @param cause 原始错误。
   */
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'ClassifyError';
    this.cause = cause;
  }
}

/**
 * 把 `ai/` 的响应体读成 `IntentClassification`。
 *
 * @param payload 响应体。
 * @returns 分类结果。
 * @throws 形状不对时抛 `ClassifyError`。
 */
function parseClassification(payload: unknown): IntentClassification {
  const data = (payload as { data?: unknown })?.data;
  if (typeof data !== 'object' || data === null) {
    throw new ClassifyError('意图分类的结果不对（没有 data）');
  }
  const record = data as Record<string, unknown>;
  const intent = record.intent;
  if (!isAssistantIntent(intent)) {
    throw new ClassifyError('意图分类的结果不对（意图不在词表里）');
  }
  const rawNeed = Array.isArray(record.need) ? record.need : [];
  const need = rawNeed.filter((item): item is ContextNeed => isContextNeed(item));
  const query = typeof record.query === 'string' ? record.query : '';
  return { intent, need, query };
}

/**
 * ⭐ **分类一句用户的话**。
 *
 * @param message 用户那句话。
 * @returns 分类结果。
 * @throws 失败时抛 `ClassifyError`（⇒ 上层降级）。
 */
export async function classifyIntent(
  message: string,
): Promise<IntentClassification> {
  let response: Response;
  try {
    response = await fetch(CLASSIFY_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message, schema: INTENT_SCHEMA_ID }),
    });
  } catch (error) {
    throw new ClassifyError(
      `连不上 AI 服务：${(error as Error)?.message ?? String(error)}`,
      error,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    throw new ClassifyError('意图分类失败：服务返回的不是 JSON', error);
  }

  if (!response.ok || (payload as { ok?: boolean })?.ok !== true) {
    const reason =
      (payload as { error?: string })?.error ?? `HTTP ${response.status}`;
    throw new ClassifyError(`意图分类失败：${reason}`);
  }

  return parseClassification(payload);
}
