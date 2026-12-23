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

/** 点一个按钮（跳过 Playwright 的「元素稳定」判定 —— 见 pages/ai/index.test.tsx 的说明）。 */
async function click(testId: string) {
  await expect.element(page.getByTestId(testId)).toBeInTheDocument();
  await expect.element(page.getByTestId(testId)).toBeEnabled();
  await userEvent.click(page.getByTestId(testId), { force: true });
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

    await expect.element(page.getByTestId('ai-risk-row')).toBeVisible();
    await expect
      .element(page.getByTestId('ai-risk-row-title'))
      .toHaveValue('第三方接口可能延期');

    await click('ai-risk-adopt');

    expect(mocks.createRisk).toHaveBeenCalledTimes(1);
    const payload = mocks.createRisk.mock.calls[0][0];
    expect(payload.project_id).toBe(7);
    expect(payload.title).toBe('第三方接口可能延期');
    // ⭐ 分类是**字典真实值**（不是模型给的英文名直接透传）
    expect(payload.category_code).toBe('schedule');
    expect(payload.probability).toBe(4);
    expect(payload.impact).toBe(3);
    // ⭐ 分数 = 概率 × 影响（后端只存不算）
    expect(payload.score).toBe(12);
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

    await expect.element(page.getByTestId('ai-risk-error')).toBeVisible();
    expect(mocks.createRisk).not.toHaveBeenCalled();
  });

  it('⭐ 返回不合规（缺 suggestions）⇒ 明确提示且**零风险被创建**', async () => {
    mockFetch(makeResponse(200, { ok: true, data: { oops: true } }));

    await render(
      <AiRiskSuggestionModal open projectId={7} onClose={() => {}} />,
    );

    await click('ai-risk-generate');

    await expect.element(page.getByTestId('ai-risk-error')).toBeVisible();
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
    await expect.element(page.getByTestId('ai-risk-row')).toBeVisible();

    await click('ai-risk-adopt');

    await expect.element(page.getByTestId('ai-risk-error')).toBeVisible();
    expect(mocks.createRisk).not.toHaveBeenCalled();
  });
});
