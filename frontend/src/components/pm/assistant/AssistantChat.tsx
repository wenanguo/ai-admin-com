/**
 * **项目助理的聊天 UI**（issue #524）。
 *
 * ## 两种模式（同一个组件）
 *
 * | 模式 | 什么时候 | 干什么 |
 * | ---- | -------- | ------ |
 * | **自由对话** | **没有** `projectId` | 就是 v3.0 的 `/ai` 聊天页（行为与 testid **一字不动**） |
 * | **项目助理** | 有 `projectId` | 意图分类 ⇒ 取数 ⇒ 带引用的回答 |
 *
 * ## ⭐ 项目助理的流程
 *
 * ```
 * 用户发一句话
 *    ├─ 探一次 /ai-api/health（服务没接上就别发了 —— v3.0 定下的口径）
 *    ├─ 意图分类（/ai-api/chat/structured · schema='intent'）
 *    │    ├─ 成功 ⇒ 用它
 *    │    └─ 失败 ⇒ ⭐ **降级**：提示 + 意图下拉 ⇒ 人工选一个 ⇒ 再发一次（跳过分类）
 *    ├─ 意图第一版不可用（依赖 / 历史 / 文档）⇒ ⇒ **如实说「这个我查不到」**（不取数、不调模型）
 *    ├─ 按意图取数（只用现有 list 端点）
 *    ├─ 组装上下文（人可读 + 结构化 + 硬约束）⇒ /ai-api/chat
 *    └─ 回答 + **引用块**（数据来自哪个项目 / 哪些任务）
 * ```
 *
 * ## ⛔ 不做会话持久化
 *
 * 对话只在 `useState` 里 ⇒ **刷新即清空** ⇒ ⇒ 界面上**写明了这一点**。
 */
import { Button, Input, Select } from 'antd';
import { useState } from 'react';

import { classifyIntent } from './classify';
import {
  type Citation,
  buildAssistantPrompt,
  buildCitations,
  fetchAssistantContext,
} from './context';
import {
  type AssistantIntent,
  type ContextNeed,
  SUPPORTED_INTENTS,
  intentLabel,
  isSupportedIntent,
  resolveNeeds,
} from './intents';

/** 浏览器打到的地址 —— **相对路径** ⇒ 只能经 dev 代理出去。 */
const CHAT_ENDPOINT = '/ai-api/chat';

/**
 * 健康检查地址 —— **相对路径** ⇒ 同上 ⇒ 由 dev 代理去掉前缀 ⇒ 后端收到 `/health`。
 *
 * ⛔ 同样**不许**写成后端地址（那等于绕过代理那道门）。
 */
const HEALTH_ENDPOINT = '/ai-api/health';

/** 「在想…」的文案（请求中的态）。 */
const THINKING_TEXT = '在想…';

/**
 * 「服务不可用」的文案 —— ⛔ **不许**让用户看到
 * 「Unexpected token < in JSON」这类解析报错的原文。
 */
const UNAVAILABLE_TEXT = 'AI 服务未就绪（当前部署未接入）';

/**
 * ⭐ 「这个我查不到」的统一说法（第一版不支持的意图 / 没有数据时都用它）。
 */
export const CANNOT_FIND_TEXT = '这个我查不到';

/** 一条气泡。 */
type Bubble = {
  /** 气泡 id（列表 key）。 */
  id: string;
  /** 谁说的。 */
  role: 'user' | 'ai';
  /** 正文。 */
  text: string;
  /** 是不是**失败**提示（红色）。 */
  failed?: boolean;
  /** 模型元信息（`model` · `provider`）。 */
  meta?: string;
  /** 识别出的意图（项目助理模式）。 */
  intent?: AssistantIntent;
  /** 引用清单（项目助理模式 ⇒ **恒定存在**，空数组 = 没有可引用的数据）。 */
  citations?: Citation[];
};

/** 失败提示的前缀（按 HTTP 状态码分）。 */
function failurePrefix(status: number): string {
  if (status === 400) {
    return '请求不对：';
  }
  if (status === 502) {
    return '模型没答上来：';
  }
  return `AI 服务出错（HTTP ${status}）：`;
}

/** AI 服务的响应体（只关心这几个字段）。 */
type ChatPayload = {
  ok?: boolean;
  reply?: string;
  model?: string;
  provider?: string;
  error?: string;
};

/**
 * ⭐ **调一次 `/chat`** —— **模块作用域的纯函数**。
 *
 * ## 为什么放在组件外面
 *
 * 它**用不到任何 local state / props** ⇒ ⇒ 放在组件里的话**每次 render 都重建**
 * ⇒ ⇒ React Doctor 的 `prefer-module-scope-pure-function` 会报 warning
 * ⇒ ⇒ 移到**模块作用域**（行为一个字没变）。
 *
 * @param message 发给模型的那段话。
 * @returns 回复正文 + 元信息。
 */
async function callChat(
  message: string,
): Promise<{ text: string; meta?: string }> {
  const response = await fetch(CHAT_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message }),
  });

  const raw = await response.text();
  let payload: ChatPayload = {};
  let parsed = true;
  try {
    payload = raw ? (JSON.parse(raw) as ChatPayload) : {};
  } catch {
    payload = {};
    parsed = false;
  }

  if (!parsed) {
    // ⛔ 服务返回的不是 JSON（生产 SPA fallback）⇒ 干净提示，别抛解析错误
    throw new Error(`${UNAVAILABLE_TEXT}（服务返回的不是 JSON）`);
  }

  if (!response.ok || payload.ok !== true) {
    const reason = payload.error || `HTTP ${response.status}`;
    throw new Error(`${failurePrefix(response.status)}${reason}`);
  }

  const meta = [payload.model, payload.provider].filter(Boolean).join(' · ');
  return {
    text: String(payload.reply ?? ''),
    ...(meta ? { meta } : {}),
  };
}

/**
 * 探一次健康检查 ⇒ 看 AI 服务**到底在不在**。
 *
 * ## 为什么必须探
 *
 * ⛔ 生产链路（第一版**未接入**）里 `/ai-api/health` 会返回 **SPA 的 index.html（200）**
 * ⇒ ⇒ 「200」**不等于**「服务在」⇒ ⇒ 必须**真的解析出 JSON** 才算就绪。
 *
 * @returns 就绪 ⇒ `null`；不就绪 ⇒ 一句**干净**的提示。
 */
async function probeHealth(): Promise<string | null> {
  let response: Response;
  try {
    response = await fetch(HEALTH_ENDPOINT);
  } catch (error) {
    // 代理都连不上 ⇒ 服务压根没接上
    return `连不上 AI 服务（当前部署未接入）：${(error as Error)?.message ?? String(error)}`;
  }

  if (!response.ok) {
    return `${UNAVAILABLE_TEXT}（健康检查返回 HTTP ${response.status}）`;
  }

  let payload: ChatPayload;
  try {
    payload = (await response.json()) as ChatPayload;
  } catch {
    // ⛔ 拿到的是 HTML（生产 SPA fallback）⇒ **不是** JSON ⇒ 明确提示，别抛解析错误
    return `${UNAVAILABLE_TEXT}（健康检查返回的不是 JSON）`;
  }

  if (payload?.ok !== true) {
    return UNAVAILABLE_TEXT;
  }
  return null;
}

/** 组件的 props。 */
export interface AssistantChatProps {
  /**
   * 项目 id。
   *
   * ⭐ **给了 ⇒ 项目助理模式**（意图分类 + 取数 + 引用）；
   * **不给 ⇒ 自由对话**（v3.0 的 `/ai` 行为）。
   */
  projectId?: number | null;
  /** 项目名（界面上显示用；不给就只显示 id）。 */
  projectName?: string | null;
  /**
   * 取数函数（**可注入** ⇒ 单测不必打后端）。
   *
   * @default fetchAssistantContext
   */
  loadContext?: typeof fetchAssistantContext;
}

/**
 * 聊天区（自由对话 / 项目助理）。
 *
 * @param props props。
 * @returns 界面。
 */
export default function AssistantChat(props: AssistantChatProps) {
  const { projectId, projectName, loadContext = fetchAssistantContext } = props;

  /** 已经说过的气泡。 */
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  /** 输入框里的内容。 */
  const [input, setInput] = useState('');
  /** 正在等模型。 */
  const [loading, setLoading] = useState(false);
  /** 人工选定的意图（**有值 ⇒ 跳过分类** ⇒ 降级路径）。 */
  const [intentOverride, setIntentOverride] = useState<
    AssistantIntent | undefined
  >(undefined);
  /** 意图识别失败的提示（降级时出现）。 */
  const [intentWarning, setIntentWarning] = useState<string | null>(null);

  /** 项目助理模式？ */
  const isProjectMode = typeof projectId === 'number' && projectId > 0;

  /**
   * 追加一条气泡。
   *
   * @param bubble 气泡（id 自动生成）。
   */
  const push = (bubble: Omit<Bubble, 'id'>) => {
    setBubbles((previous) => [
      ...previous,
      { ...bubble, id: `${Date.now()}-${previous.length}` },
    ]);
  };

  /**
   * 自由对话（v3.0 的行为）。
   *
   * @param message 用户那句话。
   */
  const sendFreeChat = async (message: string) => {
    try {
      const result = await callChat(message);
      push({ role: 'ai', text: result.text, ...(result.meta ? { meta: result.meta } : {}) });
    } catch (error) {
      push({
        role: 'ai',
        text: `连不上 AI 服务：${(error as Error)?.message ?? String(error)}`,
        failed: true,
      });
    }
  };

  /**
   * 项目助理：意图分类 ⇒ 取数 ⇒ 回答。
   *
   * @param message 用户那句话。
   */
  const sendProjectQuestion = async (message: string) => {
    /** 意图（人工选 or 模型分类）。 */
    let intent: AssistantIntent;
    /** 模型要的上下文。 */
    let need: ContextNeed[] = [];
    /** 归一化后的问题。 */
    let query = '';

    if (intentOverride) {
      // ⭐ 人工选过 ⇒ **跳过分类**（降级路径）
      intent = intentOverride;
    } else {
      try {
        const result = await classifyIntent(message);
        intent = result.intent;
        need = result.need;
        query = result.query;
      } catch (error) {
        const reason = (error as Error)?.message ?? String(error);
        setIntentWarning(
          `意图识别失败：${reason}。请从下拉里选一个意图，再点一次「发送」。`,
        );
        push({
          role: 'ai',
          text: `意图识别失败：${reason}。请从下拉里选一个意图，再点一次「发送」。`,
          failed: true,
        });
        return;
      }
    }

    // ⭐ 第一版不支持的意图（依赖 / 历史 / 文档）⇒ ⇒ 如实说「这个我查不到」
    if (!isSupportedIntent(intent)) {
      const label = intentLabel(intent);
      push({
        role: 'ai',
        text: `${CANNOT_FIND_TEXT}：「${label}」需要的数据源不在本仓（后端还没有对应端点）⇒ 本版不做。可用意图：${SUPPORTED_INTENTS.map(
          (item) => item.label,
        ).join(' / ')}。`,
        intent,
        citations: [],
      });
      return;
    }

    const needs = resolveNeeds(intent, need);
    const ctx = await loadContext({ projectId: projectId as number, intent, needs });
    const prompt = buildAssistantPrompt({ question: message, query, ctx });

    let result: { text: string; meta?: string };
    try {
      result = await callChat(prompt);
    } catch (error) {
      push({
        role: 'ai',
        text: `连不上 AI 服务：${(error as Error)?.message ?? String(error)}`,
        failed: true,
        intent,
        citations: buildCitations(ctx),
      });
      return;
    }

    push({
      role: 'ai',
      text: result.text,
      ...(result.meta ? { meta: result.meta } : {}),
      intent,
      citations: buildCitations(ctx),
    });
  };

  /** 发一句话。 */
  const send = async () => {
    const message = input.trim();
    if (!message || loading) {
      return;
    }

    push({ role: 'user', text: message });
    setInput('');
    setLoading(true);
    setIntentWarning(null);

    try {
      // ⭐ 先探健康检查 ⇒ 服务没接上就别发 chat（免得用户看到解析报错的原文）
      const unavailable = await probeHealth();
      if (unavailable) {
        push({ role: 'ai', text: unavailable, failed: true });
        return;
      }

      if (isProjectMode) {
        await sendProjectQuestion(message);
        return;
      }
      await sendFreeChat(message);
    } catch (error) {
      push({
        role: 'ai',
        text: `连不上 AI 服务：${(error as Error)?.message ?? String(error)}`,
        failed: true,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-4 p-4">
      {/* 头部：模式说明 + 意图下拉 */}
      {isProjectMode ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">项目助理</span>
            <span className="text-gray-500">
              {projectName ? `当前项目：${projectName}` : `当前项目 id=${projectId}`}
            </span>
            <div data-testid="ai-assistant-intent-select">
              <Select<AssistantIntent>
                style={{ minWidth: 160 }}
                allowClear
                placeholder="自动识别意图"
                value={intentOverride}
                onChange={(value) => {
                  setIntentOverride(value);
                  setIntentWarning(null);
                }}
                options={SUPPORTED_INTENTS.map((item) => ({
                  value: item.value,
                  label: item.label,
                }))}
              />
            </div>
          </div>
          {intentWarning ? (
            <div
              data-testid="ai-assistant-intent-warning"
              className="text-sm text-red-600 dark:text-red-400"
            >
              {intentWarning}
            </div>
          ) : null}
          <div className="text-xs text-gray-500">
            本版可用 7 类意图：{SUPPORTED_INTENTS.map((item) => item.label).join(' / ')}。
            依赖查询 / 历史查询 / 文档查询的数据源不在本仓（后端还没有对应端点）⇒ 本版不做。
          </div>
        </div>
      ) : null}

      {/* ⭐ 「刷新即清空」的说明（两种模式都写明 ⇒ ⛔ 不做会话持久化） */}
      <div data-testid="ai-assistant-no-persist" className="text-xs text-gray-500">
        对话只保存在当前页面内存里，刷新即清空（本版不做会话持久化）。
      </div>

      {/* 气泡列表 */}
      <div
        data-testid="ai-chat-list"
        className="flex flex-1 flex-col gap-3 overflow-auto"
      >
        {bubbles.length === 0 ? (
          <div className="text-gray-500">（还没有对话）</div>
        ) : null}

        {bubbles.map((bubble) => (
          <div
            key={bubble.id}
            data-testid="ai-chat-bubble"
            data-role={bubble.role}
            className={
              bubble.role === 'user'
                ? 'max-w-[80%] self-end rounded-lg bg-[#1677ff] px-3 py-2 text-white'
                : 'max-w-[80%] self-start rounded-lg bg-gray-100 px-3 py-2 dark:bg-gray-800'
            }
          >
            <div className={bubble.failed ? 'text-red-600 dark:text-red-400' : ''}>
              {bubble.text}
            </div>
            {bubble.meta ? (
              <div className="mt-1 text-xs text-gray-400">{bubble.meta}</div>
            ) : null}
            {bubble.intent ? (
              <div
                data-testid="ai-assistant-bubble-intent"
                className="mt-1 text-xs text-gray-400"
              >
                意图：{intentLabel(bubble.intent)}
              </div>
            ) : null}
            {bubble.citations ? (
              <div
                data-testid="ai-assistant-citations"
                className="mt-2 border-t border-gray-300 pt-1 text-xs text-gray-500 dark:border-gray-600"
              >
                {bubble.citations.length > 0 ? (
                  <>
                    <div>引用（数据来自这里）：</div>
                    {bubble.citations.map((citation) => (
                      <div
                        key={`${citation.kind}-${citation.id}`}
                        data-testid="ai-assistant-citation"
                      >
                        · {citation.kind === 'project' ? '项目' : citation.kind === 'task' ? '任务' : citation.kind === 'milestone' ? '里程碑' : '风险'}
                        #{citation.id} {citation.label}
                      </div>
                    ))}
                  </>
                ) : (
                  <div>本次没有可引用的数据（{CANNOT_FIND_TEXT}）</div>
                )}
              </div>
            ) : null}
          </div>
        ))}

        {/* 请求中的态 */}
        {loading ? (
          <div
            data-testid="ai-chat-thinking"
            className="max-w-[80%] self-start rounded-lg bg-gray-100 px-3 py-2 text-gray-500 dark:bg-gray-800"
          >
            {THINKING_TEXT}
          </div>
        ) : null}
      </div>

      {/* 输入框 + 发送 */}
      <div className="flex gap-2">
        <Input
          data-testid="ai-chat-input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onPressEnter={send}
          placeholder="说点什么…"
          disabled={loading}
        />
        <Button
          data-testid="ai-chat-send"
          type="primary"
          loading={loading}
          onClick={send}
        >
          发送
        </Button>
      </div>
    </div>
  );
}
