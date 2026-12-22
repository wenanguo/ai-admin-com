/**
 * AI 聊天页 —— 路由 `/ai`（issue #484）。
 *
 * ## 它有多独立
 *
 * - **一条独立路由**（`config/routes.ts` 顶层一条 `/ai`）⇒ 不挂在 PM 任何页面里；
 * - **极简**：一个输入框 + 一个按钮 + 一个气泡列表（不套 ProCard、不做花哨样式）；
 * - 页面**只**做三件事：发一句话、把回复显示出来、失败时明确提示。
 *
 * ## ⭐ 浏览器永远不直连后端端口
 *
 * 请求打的是**相对路径** `/ai-api/chat` ⇒ 走前端 dev 代理（`config/proxy.ts`）
 * ⇒ 代理转到 AI 模块（端口默认 3100 · `AI_PORT` 可配）。
 *
 * ⚠️ AI 服务**自身不做鉴权**（第一版既定口径：靠「只绑回环 + 前端代理」这一道门保护）
 * ⇒ ⇒ 这里**一个字都不许出现**后端地址 ⇒ 「代理这一道门」就是当前唯一的门
 * ⇒ 由 `scripts/e2e/ai-no-direct-backend.static.cjs` 钉成机器可查。
 *
 * ## 契约（`ai/` 模块 · issue #483）
 *
 * `POST /chat`（body `{ message }`）⇒ `{ ok, reply, model, provider, durationMs }`
 * ⇒ 缺 `message` 或非法 JSON ⇒ **400**；模型失败 ⇒ **502**；**整段返回**（无 SSE）。
 *
 * `GET /health` ⇒ `{ ok, dshVersion, model, provider }` ⇒ 本页**先探它**。
 *
 * ## ⭐ 「服务不可用」为什么要单独探一次
 *
 * 生产链路（第一版**未接入** · nginx 模板只有 `location /api/`）里
 * `/ai-api/health` 会落进 SPA 的 `location /` ⇒ 拿到的是 **index.html（200）**
 * ⇒ ⇒ 直接 POST 的话，前端拿到 **HTML 而不是 JSON** ⇒ 用户看到的是
 * 「Unexpected token < in JSON」这种**诡异报错** ⇒ ⇒ 不是干净提示。
 *
 * ⇒ 所以**发话之前先探一次 `/ai-api/health`** ⇒ 探不通就显示
 *   「AI 服务未就绪（当前部署未接入）」⇒ **不发 chat 请求**。
 *
 * 第一版**不做**：SSE / 逐字 · 会话历史（刷新清空）· 多模型切换 · 智能体选择器。
 *
 * ## 文案为什么是硬编码的中文
 *
 * ⚠️ issue #484 明写「**前端只碰三处**」（路由表 · 代理配置 · 页面文件）
 * ⇒ ⇒ 加 i18n 文案要动 `src/locales/{zh-CN,en-US}/menu.ts` ⇒ **那就是第 4、5 处**
 * ⇒ ⇒ 这一版**不引入 i18n key**（页面文案直接写中文）
 * ⇒ ⇒ 要国际化时**另起一条单**（连带把菜单项的 i18n 一起补齐）。
 */
import { Button, Input } from 'antd';
import { useState } from 'react';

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
 * 探一次健康检查 ⇒ 看 AI 服务**到底在不在**。
 *
 * ## 为什么必须探
 *
 * ⛔ 生产链路（第一版未接入）里 `/ai-api/health` 会返回 **SPA 的 index.html（200）**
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

/**
 * AI 聊天页。
 *
 * @returns 页面。
 */
export default function AiChatPage() {
  /** 已经说过的气泡。 */
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  /** 输入框里的内容。 */
  const [input, setInput] = useState('');
  /** 正在等模型。 */
  const [loading, setLoading] = useState(false);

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

  /** 发一句话。 */
  const send = async () => {
    const message = input.trim();
    if (!message || loading) {
      return;
    }

    push({ role: 'user', text: message });
    setInput('');
    setLoading(true);

    try {
      // ⭐ 先探健康检查 ⇒ 服务没接上就别发 chat（免得用户看到解析报错的原文）
      const unavailable = await probeHealth();
      if (unavailable) {
        push({ role: 'ai', text: unavailable, failed: true });
        return;
      }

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
        push({
          role: 'ai',
          text: `${UNAVAILABLE_TEXT}（服务返回的不是 JSON）`,
          failed: true,
        });
        return;
      }

      if (response.ok && payload.ok === true) {
        const meta = [payload.model, payload.provider]
          .filter(Boolean)
          .join(' · ');
        push({
          role: 'ai',
          text: String(payload.reply ?? ''),
          ...(meta ? { meta } : {}),
        });
        return;
      }

      // 失败 ⇒ **明确提示**（不白屏、不静默）
      const reason = payload.error || `HTTP ${response.status}`;
      push({
        role: 'ai',
        text: `${failurePrefix(response.status)}${reason}`,
        failed: true,
      });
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
