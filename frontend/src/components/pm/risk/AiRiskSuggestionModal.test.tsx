/**
 * **AI 风险建议弹窗**的单测（issue #523）。
 *
 * 钉死 issue 的验收标准：
 * 1. 生成建议 ⇒ 渲染出**可编辑、可勾选**的草稿；
 * 2. 采纳 ⇒ **真的**用 `pm_risk/create` 建出风险（分类是**字典真实值** · 分数 = 概率 × 影响）；
 * 3. ⭐ **失败不落半截**：模型不可用 / 返回不合规 / 分类映射不到 ⇒ **零风险被创建**。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';

const mocks = vi.hoisted(() => ({
  createRisk: vi.fn(),
  listRisks: vi.fn(),
  listTasks: vi.fn(),
  listMilestones: vi.fn(),
  getDictDataByType: vi.fn(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: () => true }),
  useModel: () => ({ initialState: { currentUser: { id: 9 } } }),
}));

vi.mock('@/services/api/pm/risk', () => ({
  createRisk: mocks.createRisk,
  listRisks: mocks.listRisks,
}));

vi.mock('@/services/api/pm/task', () => ({
  listTasks: mocks.listTasks,
}));

vi.mock('@/services/api/pm/milestone', () => ({
  listMilestones: mocks.listMilestones,
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import { AiRiskSuggestionModal } from './AiRiskSuggestionModal';

/** 造一个「像 fetch 响应」的东西。 */
function makeResponse(status: number, body: unknown): Response {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => body,
  } as unknown as Response;
}

/** 装一个 fetch 桩（结构化接口的响应）。 */
function mockFetch(response: Response) {
  const fetchMock = vi.fn(async () => response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** 字典 `module_pm_risk_category` 的真实选项。 */
const CATEGORY_DICT = [
  { dict_label: '进度风险', dict_value: 'schedule' },
  { dict_label: '范围风险', dict_value: 'scope' },
  { dict_label: '质量风险', dict_value: 'quality' },
  { dict_label: '资源风险', dict_value: 'resource' },
  { dict_label: '合规风险', dict_value: 'compliance' },
];

/** 字典 `module_pm_risk_status` 的真实选项。 */
const STATUS_DICT = [
  { dict_label: '已识别', dict_value: 'identified' },
  { dict_label: '分析中', dict_value: 'analyzing' },
];

/** 一条合规的建议。 */
const VALID_SUGGESTION = {
  title: '第三方接口可能延期',
  description: '供应商要多两周',
  category: 'schedule',
  probability: 4,
  impact: 3,
  mitigation_plan: '先做降级方案',
};

/**
 * 等这个按钮**不动了**。
 *
 * ⚠️ **为什么必须等**：弹窗有入场动效 ⇒ 动效期间按钮的盒子在移动 ⇒
 *   按坐标点下去会**落空**（点到了别处）⇒ 事件根本没到按钮上
 *   ⇒ 断言「错误提示出现了」就永远等不到（CI 上随机红，实测本地 5 跑里红 2 次）。
 *   ⇒ ⇒ 与 issue #517 的修法同一族：**等「按钮不动了」再点**。
 * ⚠️ 用**定时器**采样（不是 `requestAnimationFrame`）⇒ 浏览器不出帧时也照样能判。
 * ⚠️ 要求**连续三次**采样一致（约 300ms）⇒ 避免「刚好在动效开始前采到两次一样」。
 */
async function waitStable(locator: {
  element: () => HTMLElement;
}): Promise<void> {
  let previous: string | null = null;
  let stableCount = 0;
  await vi.waitFor(
    () => {
      const rect = locator.element().getBoundingClientRect();
      const now = `${rect.x},${rect.y},${rect.width},${rect.height}`;
      expect(rect.width).toBeGreaterThan(0);
      stableCount = previous === now ? stableCount + 1 : 0;
      previous = now;
      expect(stableCount).toBeGreaterThanOrEqual(2);
    },
    { timeout: 10_000, interval: 150 },
  );
}

/**
 * 点一个按钮（跳过 Playwright 的「元素稳定」判定 —— 见 pages/ai/index.test.tsx 的说明）。
 *
 * ⚠️ 预算沿用**仓库既有惯例** `{ timeout: 10_000 }`（见 `TaskModalForm.test.tsx` /
 *   `ProjectTransitionModal.test.tsx`）⇒ 机器忙时不会假红。
 */
async function click(testId: string) {
  const locator = page.getByTestId(testId);
  await expect
    .element(locator)
    .toBeInTheDocument({ timeout: 10_000 });
  await expect.element(locator).toBeEnabled({ timeout: 10_000 });
  // ⚠️ **先等它不动了**（弹窗动效期间按坐标点会落空 ⇒ CI 上随机红）
  await waitStable(locator);
  await userEvent.click(locator, { force: true });
}

/**
 * 等一个 mock 被调用到期望的次数。
 *
 * ⚠️ **不许**在点击之后**立刻**断言调用次数 —— 「采纳」那条链路是**异步**的
 * （先校验全部勾选行 ⇒ 再逐条建）⇒ ⇒ 点击返回时请求可能还没发出去
 * ⇒ ⇒ 必须**等**（`vi.waitFor` + 仓库惯例的 10s 预算），不是「加断言」。
 */
async function waitCalls(mock: { mock: { calls: unknown[][] } }, times: number) {
  await vi.waitFor(
    () => {
      expect(mock.mock.calls.length).toBe(times);
    },
    { timeout: 10_000 },
  );
}

describe('AI 风险建议弹窗（issue #523）', () => {
  beforeEach(() => {
    clearDictOptionsCache();
    mocks.createRisk.mockReset();
    mocks.listRisks.mockReset().mockResolvedValue({
      data: { items: [], total: 0 },
    });
    mocks.listTasks.mockReset().mockResolvedValue({
      data: { items: [], total: 0 },
    });
    mocks.listMilestones.mockReset().mockResolvedValue({
      data: { items: [], total: 0 },
    });
    mocks.getDictDataByType.mockReset().mockImplementation(
      async (dictType: string) => ({
        data:
          dictType === 'module_pm_risk_category'
            ? CATEGORY_DICT
            : STATUS_DICT,
      }),
    );
  });

  afterEach(async () => {
    await cleanup();
    vi.unstubAllGlobals();
  });

  it('生成建议 ⇒ 出草稿；采纳 ⇒ 真的建出风险（字典真实值 + 分数）', async () => {
    mockFetch(
      makeResponse(200, {
        ok: true,
        data: { suggestions: [VALID_SUGGESTION] },
      }),
    );

    await render(
      <AiRiskSuggestionModal
        open
        projectId={7}
        onClose={() => {}}
        onCreated={() => {}}
      />,
    );

    await click('ai-risk-generate');

    await expect
      .element(page.getByTestId('ai-risk-row'))
      .toBeVisible({ timeout: 10_000 });
    await expect
      .element(page.getByTestId('ai-risk-row-title'))
      .toHaveValue('第三方接口可能延期', { timeout: 10_000 });
    // ⭐ 展示层仍然算得出分数（= 概率 × 影响）
    await expect
      .element(page.getByTestId('ai-risk-row-score'))
      .toHaveTextContent('分数 12', { timeout: 10_000 });

    await click('ai-risk-adopt');

    // ⭐ 采纳是**异步**的（先校验 ⇒ 再逐条建）⇒ 等它真的建出来
    await waitCalls(mocks.createRisk, 1);
    const payload = mocks.createRisk.mock.calls[0][0];
    expect(payload.project_id).toBe(7);
    expect(payload.title).toBe('第三方接口可能延期');
    // ⭐ 分类是**字典真实值**（不是模型给的英文名直接透传）
    expect(payload.category_code).toBe('schedule');
    expect(payload.probability).toBe(4);
    expect(payload.impact).toBe(3);
    // ⛔ **不传 score**：PRD §6.5 / INV-08 ⇒ 它由后端按 概率 × 影响 算
    //    ⇒ 前端传了会覆盖后端算出来的值 ⇒ ⇒ 入参里**不许有这个键**
    expect('score' in payload).toBe(false);
    expect(payload.score).toBeUndefined();
    expect(payload.status_code).toBe('identified');
    expect(payload.owner_id).toBe(9);
    expect(payload.created_via_code).toBe('ai_suggested');
  });

  it('⭐ 模型不可用 ⇒ 明确提示且**零风险被创建**', async () => {
    mockFetch(
      makeResponse(502, {
        ok: false,
        error: '模型暂时不可用（调用失败）⇒ 请稍后再试。',
        code: 'llm_unavailable',
      }),
    );

    await render(
      <AiRiskSuggestionModal open projectId={7} onClose={() => {}} />,
    );

    await click('ai-risk-generate');

    await expect
      .element(page.getByTestId('ai-risk-error'))
      .toBeVisible({ timeout: 10_000 });
    expect(mocks.createRisk).not.toHaveBeenCalled();
  });

  it('⭐ 返回不合规（缺 suggestions）⇒ 明确提示且**零风险被创建**', async () => {
    mockFetch(makeResponse(200, { ok: true, data: { oops: true } }));

    await render(
      <AiRiskSuggestionModal open projectId={7} onClose={() => {}} />,
    );

    await click('ai-risk-generate');

    await expect
      .element(page.getByTestId('ai-risk-error'))
      .toBeVisible({ timeout: 10_000 });
    expect(mocks.createRisk).not.toHaveBeenCalled();
  });

  it('⭐ 分类映射不到字典 ⇒ 采纳时报错且**零风险被创建**', async () => {
    mockFetch(
      makeResponse(200, {
        ok: true,
        data: {
          suggestions: [{ ...VALID_SUGGESTION, category: '财务风险' }],
        },
      }),
    );

    await render(
      <AiRiskSuggestionModal open projectId={7} onClose={() => {}} />,
    );

    await click('ai-risk-generate');
    await expect
      .element(page.getByTestId('ai-risk-row'))
      .toBeVisible({ timeout: 10_000 });

    await click('ai-risk-adopt');

    await expect
      .element(page.getByTestId('ai-risk-error'))
      .toBeVisible({ timeout: 10_000 });
    expect(mocks.createRisk).not.toHaveBeenCalled();
  });
});
