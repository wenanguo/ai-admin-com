/**
 * 单测 —— **项目助理的聊天 UI**（issue #524）。
 *
 * 钉死七件事：
 * 1. **自由对话**（没有项目）⇒ 行为与 v3.0 一字不变；
 * 2. **项目助理** ⇒ 先意图分类（`/ai-api/chat/structured`）⇒ 再回答（`/ai-api/chat`）；
 * 3. ⭐ **回答带引用**（能看出数据来自哪个项目 / 哪些任务）；
 * 4. ⭐ **意图分类失败 ⇒ 降级到意图下拉** ⇒ 人工选一个 ⇒ **不再打分类接口**；
 * 5. ⭐ **第一版不支持的意图 ⇒ 如实说「这个我查不到」**（⛔ 不调回答接口）；
 * 6. ⭐ **取不到数据 ⇒ 上下文里明说「查不到」**（⛔ 不许编造）；
 * 7. ⭐ **刷新即清空**（⛔ 任何持久化调用都没有）⇒ 且**界面上写明了**。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';

import AssistantChat from './AssistantChat';
import type { AssistantContext } from './intents';

/**
 * ⛔ **把取数用的 service 拦掉**（不拦 ⇒ `@umijs/max` 会被打进浏览器 ⇒ `process is not defined`）。
 *
 * ⛔ 本单**只调现有端点** ⇒ 真调用在 `context.test.ts` 里用 `vi.mock('@umijs/max')` 验。
 */
vi.mock('@/services/api/pm/task', () => ({ listTasks: vi.fn() }));
vi.mock('@/services/api/pm/milestone', () => ({ listMilestones: vi.fn() }));
vi.mock('@/services/api/pm/project', () => ({ getProjectDetail: vi.fn() }));
vi.mock('@/services/api/pm/risk', () => ({ listRisks: vi.fn() }));

/** 造一个「像 fetch 响应」的东西。 */
function makeResponse(status: number, body: unknown): Response {
  const isText = typeof body === 'string';
  const text = isText ? String(body) : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => {
      if (isText) throw new SyntaxError('Unexpected token < in JSON');
      return body;
    },
  } as unknown as Response;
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

/** 装一个 fetch 桩 ⇒ 按 URL 分派。 */
function mockFetch(handlers: Record<string, Response>) {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      return (
        handlers[url] ?? makeResponse(404, { ok: false, error: '没有这个接口' })
      );
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** 造一个上下文（项目 + 2 个任务）。 */
function makeContext(): AssistantContext {
  return {
    projectId: 12,
    intent: 'progress_query',
    needs: ['project', 'tasks'],
    project: { id: 12, name: '星河项目', code: 'PRJ-001' },
    projectError: null,
    tasks: [
      { id: 31, title: '修复登录态失效', status_code: 'done' },
      { id: 32, title: '补齐接口文档', status_code: 'todo' },
    ],
    tasksError: null,
    tasksTotal: 2,
    milestones: [],
    milestonesError: null,
    milestonesTotal: 0,
    risks: [],
    risksError: null,
    risksTotal: 0,
  };
}

/** ⭐ 点「发送」（**不等 Playwright 的「元素稳定」判定** —— 与 `/ai` 页的既有做法一致）。 */
async function clickSend() {
  await expect.element(page.getByTestId('ai-chat-send')).toBeInTheDocument();
  await expect.element(page.getByTestId('ai-chat-send')).toBeEnabled();
  await userEvent.click(page.getByTestId('ai-chat-send'), { force: true });
}

/**
 * 在意图下拉里选一项。
 *
 * ## 为什么不用 Playwright 的点击
 *
 * antd 6 的 Select 是 **mousedown 打开**的 ⇒ 下拉渲染在 body 里的 portal
 * ⇒ **在手机宽视口（414×896）下，那个选项可能落在视口外**
 * ⇒ ⇒ Playwright 的 `locator.click()` 会报
 * 「Element is outside of the viewport」（实测）。
 *
 * ⇒ 这里沿用**仓里既有的做法**（`MilestoneListView.test.tsx` 等）
 * ⇒ **在 DOM 上派发 mousedown / click 事件** ⇒ 不依赖视口。
 */
async function pickIntent(label: string) {
  const combo = document.querySelector(
    '[data-testid="ai-assistant-intent-select"] input[role="combobox"]',
  ) as HTMLInputElement | null;
  expect(combo, '意图下拉里没有下拉输入框').toBeTruthy();
  combo?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

  await vi.waitFor(() => {
    expect(
      document.querySelector(
        '.ant-select-dropdown:not(.ant-select-dropdown-hidden)',
      ),
    ).toBeTruthy();
  });

  const dropdown = document.querySelector(
    '.ant-select-dropdown:not(.ant-select-dropdown-hidden)',
  );
  const option = Array.from(
    dropdown?.querySelectorAll<HTMLElement>('.ant-select-item-option') ?? [],
  ).find((item) => item.textContent?.trim() === label);
  expect(option, `意图下拉里没有「${label}」`).toBeTruthy();
  option?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

describe('项目助理 · 聊天 UI（issue #524）', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(async () => {
    await cleanup();
    vi.unstubAllGlobals();
  });

  it('自由对话（没有项目）⇒ 行为与 v3.0 一致', async () => {
    mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat': makeResponse(200, { ok: true, reply: '在的。' }),
    });

    await render(<AssistantChat />);

    await userEvent.fill(page.getByTestId('ai-chat-input'), '在吗');
    await clickSend();

    await expect.element(page.getByText('在的。')).toBeVisible();
  });

  it('项目助理 ⇒ 先意图分类 ⇒ 再回答（并带引用）', async () => {
    const fetchMock = mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat/structured': makeResponse(200, {
        ok: true,
        data: {
          intent: 'progress_query',
          need: ['project', 'tasks'],
          query: '项目进度',
        },
      }),
      '/ai-api/chat': makeResponse(200, {
        ok: true,
        reply: '这个项目完成了 1/2 个任务。',
        model: 'deepseek-v4-flash',
        provider: 'ppu',
      }),
    });

    await render(
      <AssistantChat
        projectId={12}
        projectName="星河项目"
        loadContext={async () => makeContext()}
      />,
    );

    await userEvent.fill(page.getByTestId('ai-chat-input'), '这个项目进度怎么样？');
    await clickSend();

    await expect.element(page.getByText('这个项目完成了 1/2 个任务。')).toBeVisible();

    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls).toContain('/ai-api/chat/structured');
    expect(urls).toContain('/ai-api/chat');

    // ⭐ 引用块：能看出数据来自哪个项目 / 哪些任务
    await expect.element(page.getByTestId('ai-assistant-citations')).toBeVisible();
    const citationsText =
      page.getByTestId('ai-assistant-citations').query()?.textContent ?? '';
    expect(citationsText).toContain('星河项目');
    expect(citationsText).toContain('修复登录态失效');
    // 意图也标出来
    await expect.element(page.getByTestId('ai-assistant-bubble-intent')).toBeVisible();
  });

  it('⭐ 意图分类失败 ⇒ 降级到意图下拉 ⇒ 人工选一个 ⇒ 不再打分类接口', async () => {
    const fetchMock = mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat/structured': makeResponse(422, {
        ok: false,
        error: '模型输出不符合约定格式',
      }),
      '/ai-api/chat': makeResponse(200, { ok: true, reply: '风险有 1 条。' }),
    });

    await render(
      <AssistantChat
        projectId={12}
        loadContext={async () => makeContext()}
      />,
    );

    await userEvent.fill(page.getByTestId('ai-chat-input'), '这个项目进度怎么样？');
    await clickSend();

    // 降级提示
    await expect
      .element(page.getByTestId('ai-assistant-intent-warning'))
      .toBeVisible();
    const warningText =
      page.getByTestId('ai-assistant-intent-warning').query()?.textContent ?? '';
    expect(warningText).toContain('意图识别失败');

    // 人工选一个意图 ⇒ 再发一次
    await pickIntent('风险查询');
    await userEvent.fill(page.getByTestId('ai-chat-input'), '这个项目进度怎么样？');
    await clickSend();

    await expect.element(page.getByText('风险有 1 条。')).toBeVisible();

    // ⛔ 第二次**没有**再打分类接口（降级后跳过分类）
    const structuredCalls = fetchMock.mock.calls.filter(
      (call) => String(call[0]) === '/ai-api/chat/structured',
    );
    expect(structuredCalls).toHaveLength(1);
  });

  it('⭐ 第一版不支持的意图 ⇒ 如实说「这个我查不到」（⛔ 不调回答接口）', async () => {
    const fetchMock = mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat/structured': makeResponse(200, {
        ok: true,
        data: {
          intent: 'dependency_query',
          need: ['tasks'],
          query: '任务依赖',
        },
      }),
    });

    await render(
      <AssistantChat projectId={12} loadContext={async () => makeContext()} />,
    );

    await userEvent.fill(page.getByTestId('ai-chat-input'), '这些任务互相依赖吗？');
    await clickSend();

    const listText =
      page.getByTestId('ai-chat-list').query()?.textContent ?? '';
    expect(listText).toContain('这个我查不到');

    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls).not.toContain('/ai-api/chat');
  });

  it('⭐ 取不到数据 ⇒ 喂给模型的上下文里明说「查不到」', async () => {
    const fetchMock = mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat/structured': makeResponse(200, {
        ok: true,
        data: { intent: 'progress_query', need: ['tasks'], query: '进度' },
      }),
      '/ai-api/chat': makeResponse(200, { ok: true, reply: '这个我查不到。' }),
    });

    await render(
      <AssistantChat
        projectId={12}
        loadContext={async () => ({
          ...makeContext(),
          tasks: [],
          tasksTotal: 0,
        })}
      />,
    );

    await userEvent.fill(page.getByTestId('ai-chat-input'), '进度怎么样？');
    await clickSend();

    await expect.element(page.getByText('这个我查不到。')).toBeVisible();

    // ⛔ 提示词里必须有「查不到」⇒ 模型才可能如实说
    const chatCall = fetchMock.mock.calls.find(
      (call) => String(call[0]) === '/ai-api/chat',
    );
    const body = JSON.parse(
      String((chatCall?.[1] as RequestInit | undefined)?.body),
    );
    expect(body.message).toContain('查不到');
    expect(body.message).toContain('禁止编造');
  });

  /**
   * ⭐ **mock 空列表 ⇒ 回答里不许出现编造的项目名**（issue #524 的验收标准）。
   *
   * ## 它钉的是什么
   *
   * 「取不到 ⇒ 如实说查不到」**不能只靠模型自觉** ⇒
   * ⇒ 喂给模型的上下文里**必须**没有任何可编的名字 ⇒
   * ⇒ 这里把**整个上下文**都置空 ⇒ 断言提示词里：
   * - 有「查不到」；
   * - ⛔ **没有**任何项目名 / 任务名（连示例名字都不许出现）。
   */
  it('⭐ mock 空列表 ⇒ 提示词里不许出现编造的项目名 / 任务名', async () => {
    const fetchMock = mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat/structured': makeResponse(200, {
        ok: true,
        data: { intent: 'progress_query', need: ['project', 'tasks'], query: '进度' },
      }),
      '/ai-api/chat': makeResponse(200, { ok: true, reply: '这个我查不到。' }),
    });

    await render(
      <AssistantChat
        projectId={12}
        loadContext={async () => ({
          ...makeContext(),
          project: null,
          tasks: [],
          tasksTotal: 0,
          milestones: [],
          milestonesTotal: 0,
          risks: [],
          risksTotal: 0,
        })}
      />,
    );

    await userEvent.fill(page.getByTestId('ai-chat-input'), '这个项目叫什么？');
    await clickSend();

    const chatCall = fetchMock.mock.calls.find(
      (call) => String(call[0]) === '/ai-api/chat',
    );
    const body = JSON.parse(
      String((chatCall?.[1] as RequestInit | undefined)?.body),
    );
    // 「查不到」必须说清楚
    expect(body.message).toContain('查不到');
    // ⛔ 不许出现任何编造的名字
    expect(body.message).not.toContain('星河项目');
    expect(body.message).not.toContain('修复登录态失效');
    expect(body.message).not.toContain('补齐接口文档');

    // ⛔ 引用块里也没有条目（不许出现编造的对象）
    const citationsText =
      page.getByTestId('ai-assistant-citations').query()?.textContent ?? '';
    expect(citationsText).toContain('没有可引用的数据');
    expect(citationsText).not.toContain('星河项目');
  });

  it('⭐ 刷新即清空（⛔ 任何持久化都没有）⇒ 且界面上写明了', async () => {    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const sessionSetItem = vi.spyOn(Storage.prototype, 'setItem');

    mockFetch({
      '/ai-api/health': healthy(),
      '/ai-api/chat/structured': makeResponse(200, {
        ok: true,
        data: { intent: 'progress_query', need: ['tasks'], query: '进度' },
      }),
      '/ai-api/chat': makeResponse(200, { ok: true, reply: '好' }),
    });

    await render(<AssistantChat projectId={12} projectName="星河项目" />);

    await expect
      .element(page.getByTestId('ai-assistant-no-persist'))
      .toBeVisible();
    await expect.element(page.getByText(/刷新即清空/)).toBeVisible();

    await userEvent.fill(page.getByTestId('ai-chat-input'), '在吗');
    await clickSend();
    await expect.element(page.getByText('好')).toBeVisible();

    expect(setItem).not.toHaveBeenCalled();
    expect(sessionSetItem).not.toHaveBeenCalled();
  });
});
