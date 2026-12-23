/**
 * **进度预测的 AI 说明**（issue #525）。
 *
 * ## 做什么
 *
 * 把**前端算好**的那几个数字交给 `ai/` 服务（`POST /chat`）⇒ 让它把数字
 * **讲成人话**（当前进度点评 + 主要风险 + 建议关注点）。
 *
 * ## ⭐ 数字以前端算的为准（AI 不许自己编数字）
 *
 * - 提示词里**给全**前端算好的数字，并明确要求「只许引用这些数字」；
 * - 客户端**再校验一次**（`validateNarrativeNumbers`）⇒ AI 的文本里出现
 *   **白名单之外**的数字 ⇒ ⛔ 判为不可靠 ⇒ **降级为「AI 说明暂不可用」**
 *   （宁可不给说明，也不给一个编了数字的说明）。
 *
 * ## 浏览器永远不直连后端端口
 *
 * 请求打的是**相对路径** `/ai-api/chat`（dev 代理把 `/ai-api/` 改写成 `/`）
 * ⇒ ⇒ 前端源码里**不出现**任何后端地址（`scripts/e2e/ai-no-direct-backend.static.cjs`
 * 钉着这条）。
 *
 * ## 为什么用自由文本（`/chat`）而不是结构化输出（`/chat/structured`）
 *
 * 本单要的是**一段人话** ⇒ ⇒ 自由文本就够 ⇒ ⇒ ⛔ **不改 `ai/`**（不新增 schema）
 * ⇒ ⇒ 「尽量少动 `ai/`」这条边界守住了。
 */
import type { ProgressPrediction } from '@/components/pm/progress/prediction';
import { validateNarrativeNumbers } from '@/components/pm/progress/prediction';

/** 浏览器打到的地址 —— **相对路径** ⇒ 只能经 dev 代理出去。 */
export const PROGRESS_NARRATIVE_ENDPOINT = '/ai-api/chat';

/** AI 说明的请求结果（**失败也返回结构**，不抛 ⇒ 界面好降级）。 */
export interface ProgressNarrativeResult {
  /** 成功？ */
  ok: boolean;
  /** 说明正文（失败时为空串） */
  text: string;
  /** 失败原因（成功时为 `undefined`） */
  reason?: string;
}

/** 请求选项（测试可注入 `fetch`）。 */
export interface ProgressNarrativeOptions {
  /** 注入的 `fetch`（单测用 ⇒ 不真打网络） */
  fetchImpl?: typeof fetch;
  /** 附加上下文（项目名等 ⇒ 只给模型看，不参与数字校验） */
  context?: {
    projectName?: string | null;
    projectId?: number | null;
  };
}

/** 把可预测的数字排成给模型看的「事实清单」。 */
function factLines(prediction: ProgressPrediction): string[] {
  const lines: string[] = [];
  if (prediction.taskCompletionRate != null) {
    lines.push(
      `- 任务完成率：${(prediction.taskCompletionRate * 100).toFixed(1)}%（done ${prediction.doneCount} / 共 ${prediction.taskCount} 个任务）`,
    );
  }
  lines.push(`- 剩余估时：${prediction.remainingHours} 小时`);
  lines.push(`- 已交付实际工时：${prediction.completedHours} 小时`);
  if (prediction.ratePerDay != null) {
    lines.push(`- 当前速率：${prediction.ratePerDay.toFixed(1)} 小时/天`);
  }
  if (prediction.elapsedDays != null) {
    lines.push(`- 已耗时：${prediction.elapsedDays} 天`);
  }
  if (prediction.daysRemaining != null) {
    lines.push(`- 预计还需：${prediction.daysRemaining} 天`);
  }
  if (prediction.etaDate) {
    lines.push(`- 预计完成日：${prediction.etaDate}`);
  }
  return lines;
}

/**
 * **给模型的提示词**（含全部数字 + 硬规矩「不许编数字」）。
 *
 * ⚠️ 提示词里的每个数字都来自**前端算出的量** ⇒ ⇒ 模型没有别的数字可用。
 */
export function buildProgressNarrativePrompt(
  prediction: ProgressPrediction,
  context: ProgressNarrativeOptions['context'] = {},
): string {
  const project = context.projectName
    ? `项目「${context.projectName}」`
    : '该项目';
  return [
    `你是项目进度助理。下面是系统**已经算好**的项目进度数字（唯一可信口径）：`,
    '',
    '【事实清单】',
    ...factLines(prediction),
    '',
    '【任务】',
    `请为${project}写一段中文说明，包含三部分：`,
    '① 当前进度点评；② 主要风险；③ 建议关注点。',
    '',
    '【硬规矩（必须遵守）】',
    '1. 只能引用上面【事实清单】里的数字，不得推算、换算或编造任何其它数字；',
    '2. 不要写任何列表序号（如「1.」「第一」）或其它数字；',
    '3. 日期只写【事实清单】里的「预计完成日」，不要写别的日期；',
    '4. 不要把全部数字罗列一遍，只在句子里自然引用；',
    '5. 全文不超过 200 字，语气客观。',
  ].join('\n');
}

/**
 * **要一段 AI 说明**（失败 ⇒ 结构化降级，不抛）。
 *
 * ## 失败/降级的几种情形（全部 ⇒ `ok: false`）
 *
 * - 网络错误 / 拿不到响应；
 * - 响应不是 JSON（生产 SPA fallback 会返回 index.html）；
 * - HTTP 非 2xx 或 `ok !== true`；
 * - 说明正文为空；
 * - ⭐ **正文里的数字不在前端白名单里**（AI 编了数字）⇒ 不可靠 ⇒ 降级。
 */
export async function requestProgressNarrative(
  prediction: ProgressPrediction,
  options: ProgressNarrativeOptions = {},
): Promise<ProgressNarrativeResult> {
  const doFetch = options.fetchImpl ?? fetch;
  const message = buildProgressNarrativePrompt(prediction, options.context);

  let response: Response;
  try {
    response = await doFetch(PROGRESS_NARRATIVE_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message }),
    });
  } catch (error) {
    return {
      ok: false,
      text: '',
      reason: `连不上 AI 服务：${(error as Error)?.message ?? String(error)}`,
    };
  }

  let raw = '';
  try {
    raw = await response.text();
  } catch {
    return { ok: false, text: '', reason: 'AI 服务返回的内容读不出来' };
  }

  let payload: { ok?: boolean; reply?: string; error?: string } = {};
  try {
    payload = raw ? (JSON.parse(raw) as typeof payload) : {};
  } catch {
    return { ok: false, text: '', reason: 'AI 服务返回的不是 JSON' };
  }

  if (!response.ok || payload?.ok !== true) {
    return {
      ok: false,
      text: '',
      reason: payload?.error || `HTTP ${response.status}`,
    };
  }

  const text = String(payload.reply ?? '').trim();
  if (!text) {
    return { ok: false, text: '', reason: 'AI 没有返回内容' };
  }

  // ⭐ 数字校验（AI 不许编数字 ⇒ 编了就降级）
  const check = validateNarrativeNumbers(text, prediction);
  if (!check.reliable) {
    return {
      ok: false,
      text: '',
      reason: `AI 说明里的数字与前端计算不一致（${check.unexpected.join('、')}）`,
    };
  }

  return { ok: true, text };
}
