/**
 * AI 聊天页（`/ai`）的单测（issue #484）。
 *
 * 钉死六件事（照 issue 的验收标准）：
 * 1. 发一句话 ⇒ 显示**模型的回复**；
 * 2. 请求中有个「在想…」的态；
 * 3. 三种失败（400 / 502 / 连不上）**都有明确提示**（不白屏、不静默）；
 * 4. 浏览器打的是**相对路径** `/ai-api/chat`（⛔ 不直连后端端口）；
 * 5. ⭐ **服务不可用**（生产链路未接上 · 返回的是 SPA 的 HTML）⇒ 显示
 *    「AI 服务未就绪（当前部署未接入）」⇒ **不发 chat 请求**
 *    ⇒ ⇒ **绝不**让用户看到「Unexpected token < in JSON」这种诡异报错；
 * 6. 空白输入不发送任何请求。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';

import AiChatPage from './index';

/*
  **把取数用的 service 拦掉**（issue #524）。

  ⛔ 不拦 ⇒ `@umijs/max` 会被打进浏览器 ⇒ `process is not defined` ⇒ 整个文件导入失败。
  ⛔ `/ai` 页（自由对话模式）**不取数** ⇒ 拦掉不影响本页断言的行为。
*/
vi.mock('@/services/api/pm/task', () => ({ listTasks: vi.fn() }));
vi.mock('@/services/api/pm/milestone', () => ({ listMilestones: vi.fn() }));
vi.mock('@/services/api/pm/project', () => ({ getProjectDetail: vi.fn() }));
vi.mock('@/services/api/pm/risk', () => ({ listRisks: vi.fn() }));

/**
 * 造一个「像 fetch 响应」的东西。
 *
 * @param status HTTP 状态码。
 * @param body 响应体（对象 ⇒ JSON；字符串 ⇒ 原文，例如 HTML）。
 * @returns 响应。
 */
function makeResponse(status: number, body: unknown): Response {
  const isText = typeof body === 'string';
  const text = isText ? String(body) : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => {
      if (isText) {
        throw new SyntaxError('Unexpected token < in JSON');
      }
      return body;
    },
  } as unknown as Response;
}

/**
 * 装一个 fetch 桩 ⇒ 按 URL 分派。
 *
 * @param handlers 每个 URL 的响应（没给的就是 404）。
 * @returns fetch 的 mock。
 */
function mockFetch(handlers: Record<string, Response>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    return handlers[url] ?? makeResponse(404, { ok: false, error: '没有这个接口' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** 健康检查就绪的响应（`GET /health`）。 */
function healthy(): Response {
  return makeResponse(200, {
    ok: true,
    dshVersion: '0.2.2-rc.5',
    model: 'deepseek-v4-flash',
    provider: 'ppu',
  });
}

/** 造一个「永远不结算」的 promise（用来观察请求中的态）。 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/**
 * 点「发送」—— ⭐ **不等 Playwright 的「元素稳定」判定**（issue #518）。
 *
 * ## 为什么不能直接 `userEvent.click(...)`
 *
 * Playwright 的 `locator.click()` 在真点下去之前有一道 actionability 检查：
 * 「visible、enabled、**stable**、receives pointer events」。
 * 其中「stable」= **连续两帧里元素的盒子不能变** ⇒ **这一关靠浏览器的出帧时钟（rAF）**。
 * ⇒ 机器忙 / 整仓并行抢浏览器时，**这一页会长时间不出帧**
 *   （实测：一次挂死的点击里，14 秒只出了 **2 帧**）
 * ⇒ 「stable」这一关**永远过不去** ⇒ `locator.click()` 一直挂着
 * ⇒ 直到 vitest 的 `testTimeout(15s)` 把它打死
 * ⇒ **失败形态**（实测原文）：
 *
 * ```
 * TimeoutError: locator.click: Timeout 14697ms exceeded.
 * Call log:
 *   - waiting for locator(...).getByTestId('ai-chat-send')
 *     - locator resolved to <button type="button" data-testid="ai-chat-send" ...>
 *   - attempting click action
 *     - waiting for element to be visible, enabled and stable
 * ```
 *
 * ## 这里怎么改（⛔ 一条断言都没放松）
 *
 * - 点击**仍然是真·鼠标点击**：`force: true` 只**跳过 actionability**，
 *   事件派发与命中坐标都照旧 ⇒ ⛔ 没有改成 `element.click()`（那会丢掉 hit-test 的真实性）；
 * - 把 `force` 跳过的那部分语义**显式补回来**：按钮**在 DOM 里** + **没被禁用**
 *   （这两件事**不依赖出帧** ⇒ 不会重新打开同一个坑）；
 * - ⛔ 没有 skip / retry / 加长超时；⛔ 组件（`index.tsx`）与业务行为一字未改。
 */
async function clickSend() {
  await expect.element(page.getByTestId('ai-chat-send')).toBeInTheDocument();
  await expect.element(page.getByTestId('ai-chat-send')).toBeEnabled();
  await userEvent.click(page.getByTestId('ai-chat-send'), { force: true });
}

describe('AI 聊天页 /ai（issue #484）', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(async () => {
    await cleanup();
    vi.unstubAllGlobals();
  });

  it('发一句话 ⇒ 显示模型的回复（并带上模型元信息）', async () => {
    mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat': makeResponse(200, {
        ok: true,
        reply: '中国的首都是北京。',
        model: 'deepseek-v4-flash',
        provider: 'ppu',
      }),
    });

    await render(<AiChatPage />);

    await userEvent.fill(page.getByTestId('ai-chat-input'), '中国的首都在哪？');
    await clickSend();

    await expect.element(page.getByText('中国的首都是北京。')).toBeVisible();
    // 模型 / provider 作为小字显示
    await expect.element(page.getByText(/deepseek-v4-flash/)).toBeVisible();
    // 我发的那句也在（用户气泡）
    await expect.element(page.getByText('中国的首都在哪？')).toBeVisible();
  });

  it('请求打的是相对路径 /ai-api/chat（浏览器不直连后端端口）', async () => {
    const fetchMock = mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat': makeResponse(200, { ok: true, reply: '好' }),
    });

    await render(<AiChatPage />);

    await userEvent.fill(page.getByTestId('ai-chat-input'), '在吗');
    await clickSend();

    await expect.element(page.getByText('好')).toBeVisible();

    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls).toContain('/ai-api/health');
    expect(urls).toContain('/ai-api/chat');
    // ⛔ 相对路径 ⇒ 走 dev 代理 ⇒ 浏览器碰不到后端端口
    for (const url of urls) {
      expect(url).not.toMatch(/:\d{2,5}/);
    }
  });

  it('请求中有「在想…」的态', async () => {
    const pending = deferred<Response>();
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (String(input) === '/ai-api/health') {
        return Promise.resolve(healthy());
      }
      return pending.promise;
    });
    vi.stubGlobal('fetch', fetchMock);

    await render(<AiChatPage />);

    await userEvent.fill(page.getByTestId('ai-chat-input'), '在吗');
    await clickSend();

    await expect.element(page.getByTestId('ai-chat-thinking')).toBeVisible();
    await expect.element(page.getByText('在想…')).toBeVisible();

    pending.resolve(makeResponse(200, { ok: true, reply: '在的。' }));

    await expect.element(page.getByText('在的。')).toBeVisible();
    // 拿到回复后「在想…」消失
    await expect
      .element(page.getByTestId('ai-chat-thinking'))
      .not.toBeInTheDocument();
  });

  it('400（请求不对）⇒ 有明确提示', async () => {
    mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat': makeResponse(400, {
        ok: false,
        error: '缺 message（或不是非空字符串）',
      }),
    });

    await render(<AiChatPage />);

    await userEvent.fill(page.getByTestId('ai-chat-input'), '在吗');
    await clickSend();

    await expect.element(page.getByText(/请求不对/)).toBeVisible();
    await expect.element(page.getByText(/缺 message/)).toBeVisible();
    // 不白屏：输入框还在
    await expect.element(page.getByTestId('ai-chat-input')).toBeVisible();
  });

  it('502（模型没答上来）⇒ 有明确提示', async () => {
    mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat': makeResponse(502, {
        ok: false,
        error: '模型调用失败：超时',
      }),
    });

    await render(<AiChatPage />);

    await userEvent.fill(page.getByTestId('ai-chat-input'), '在吗');
    await clickSend();

    await expect.element(page.getByText(/模型没答上来/)).toBeVisible();
    await expect.element(page.getByText(/模型调用失败/)).toBeVisible();
  });

  it('代理 / 服务不可达 ⇒ 有明确提示（不白屏、不静默）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('Failed to fetch')),
    );

    await render(<AiChatPage />);

    await userEvent.fill(page.getByTestId('ai-chat-input'), '在吗');
    await clickSend();

    await expect.element(page.getByText(/连不上 AI 服务/)).toBeVisible();
    await expect.element(page.getByTestId('ai-chat-input')).toBeVisible();
  });

  it('⭐ 服务未接入（健康检查返回的是 SPA 的 HTML）⇒ 明确提示，且不发 chat 请求', async () => {
    const fetchMock = mockFetch({
      // 生产链路未接上 ⇒ nginx 的 SPA fallback ⇒ 200 + index.html
      '/ai-api/health': makeResponse(200, '<!doctype html><html></html>'),
    });

    await render(<AiChatPage />);

    await userEvent.fill(page.getByTestId('ai-chat-input'), '在吗');
    await clickSend();

    await expect.element(page.getByText(/AI 服务未就绪/)).toBeVisible();
    await expect.element(page.getByText(/当前部署未接入/)).toBeVisible();
    // ⛔ 绝不让用户看到解析报错的原文
    const listText =
      page.getByTestId('ai-chat-list').query()?.textContent ?? '';
    expect(listText).not.toContain('Unexpected token');
    expect(listText).toContain('AI 服务未就绪');
    // ⇒ 不发 chat 请求
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls).not.toContain('/ai-api/chat');
    // 不白屏：输入框还在
    await expect.element(page.getByTestId('ai-chat-input')).toBeVisible();
  });

  it('⭐ 健康检查不通（HTTP 500）⇒ 明确提示「未就绪」', async () => {
    mockFetch({
      '/ai-api/health': makeResponse(500, { ok: false, error: '炸了' }),
    });

    await render(<AiChatPage />);

    await userEvent.fill(page.getByTestId('ai-chat-input'), '在吗');
    await clickSend();

    await expect.element(page.getByText(/AI 服务未就绪/)).toBeVisible();
    await expect.element(page.getByText(/HTTP 500/)).toBeVisible();
  });

  it('空输入不发送请求', async () => {
    const fetchMock = mockFetch({});

    await render(<AiChatPage />);

    await userEvent.fill(page.getByTestId('ai-chat-input'), '   ');
    await clickSend();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  /**
   * ⭐ **「刷新即清空」在界面上写明了**（issue #524 · ⛔ 本版不做会话持久化）。
   *
   * 自由对话模式（`/ai` 不带 `project_id`）**也要写明** ⇒
   * ⇒ 否则用户以为对话会被存下来。
   */
  it('⭐ 界面上写明了「刷新即清空」（不做会话持久化）', async () => {
    mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat': makeResponse(200, { ok: true, reply: '好' }),
    });

    await render(<AiChatPage />);

    await expect
      .element(page.getByTestId('ai-assistant-no-persist'))
      .toBeVisible();
    await expect.element(page.getByText(/刷新即清空/)).toBeVisible();
  });
});

/**
 * ⭐ 回归用例（issue #518）—— **把「Playwright 的「元素稳定」这一关过不去」钉死**。
 *
 * ## 它复现的是什么
 *
 * 真实的 flaky 里，页面**长时间不出帧**（实测：一次挂死的点击里，14 秒只出了 **2 帧**）
 * ⇒ Playwright 的 actionability 里「**stable**」这一关（连续两次采样里元素的盒子不能变，
 *   而**采样靠 `requestAnimationFrame`**）永远过不去
 * ⇒ `locator.click()` 一直挂着 ⇒ 直到 `testTimeout(15s)` 把它打死。
 *
 * 「浏览器不出帧」没法在测试里直接制造 ⇒ 这里用**等价物**：
 * **每一帧都改一次按钮的盒子**（`requestAnimationFrame` 循环里改宽度）
 * ⇒ 任何两次采样（Playwright 至少隔 15ms 采一次）拿到的盒子都不同
 * ⇒ 「stable」这一关**同样永远过不去**
 * ⇒ ⛔ **修回老写法**（`userEvent.click(locator)`，不带 `force`）时本用例**必红**
 *   （实测 5/5：`TimeoutError: locator.click: Timeout 4000ms exceeded.`）
 * ⇒ ✅ 修好后本用例**必绿**（实测：点击 35~149ms 完成，回复照常出现）。
 *
 * ## 它还钉住了什么
 *
 * - 这一下**真的点在「发送」按钮上**（回复出现了 ⇒ `onClick` 真的跑了）；
 * - 请求**照常发出去**（`/ai-api/chat` 在 fetch 的调用里）。
 */
describe('AI 聊天页 /ai · Playwright 的「元素稳定」判定过不去时（issue #518 · 回归）', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(async () => {
    await cleanup();
    vi.unstubAllGlobals();
  });

  it('按钮的盒子每帧都在变 ⇒ 这一下点击仍然打得准（老写法必挂）', async () => {
    const fetchMock = mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat': makeResponse(200, {
        ok: true,
        reply: '中国的首都是北京。',
        model: 'deepseek-v4-flash',
        provider: 'ppu',
      }),
    });

    await render(<AiChatPage />);

    await userEvent.fill(page.getByTestId('ai-chat-input'), '中国的首都在哪？');

    // ⛔ 每帧都改一次「发送」按钮的宽度 ⇒ 它的盒子永远不稳定
    const button = document.querySelector(
      '[data-testid="ai-chat-send"]',
    ) as HTMLElement | null;
    let wide = false;
    let rafId = 0;
    const spin = () => {
      wide = !wide;
      if (button) {
        button.style.width = wide ? '120px' : '80px';
      }
      rafId = requestAnimationFrame(spin);
    };
    rafId = requestAnimationFrame(spin);

    try {
      await clickSend();

      // 这一下真的点中了「发送」⇒ 回复出现
      await expect.element(page.getByText('中国的首都是北京。')).toBeVisible();
      // 请求也照常发出去了
      const urls = fetchMock.mock.calls.map((call) => String(call[0]));
      expect(urls).toContain('/ai-api/chat');
    } finally {
      cancelAnimationFrame(rafId);
    }
  });
});
