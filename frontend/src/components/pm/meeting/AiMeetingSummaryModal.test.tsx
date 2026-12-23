/**
 * **AI 会议纪要总结弹窗**的单测（issue #523 · PRD §7.5）。
 *
 * 钉死 issue 的验收标准：
 * 1. 生成总结 ⇒ 出**四段**（decisions / actions / risks / questions）；
 * 2. `actions` 勾选后 ⇒ **真的**用 `pm_task/create` 建出任务；
 * 3. `risks` 勾选后 ⇒ **真的**用 `pm_risk/create` 建出风险（分类是字典真实值）；
 * 4. ⭐ **失败不落半截**：模型不可用 / 返回不合规 ⇒ **零任务零风险被创建**。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { cleanup, render } from 'vitest-browser-react';

const mocks = vi.hoisted(() => ({
  createTask: vi.fn(),
  createRisk: vi.fn(),
  getDictDataByType: vi.fn(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: () => true }),
  useModel: () => ({ initialState: { currentUser: { id: 9 } } }),
}));

vi.mock('@/services/api/pm/task', () => ({
  createTask: mocks.createTask,
}));

vi.mock('@/services/api/pm/risk', () => ({
  createRisk: mocks.createRisk,
}));

vi.mock('@/services/api/system/dict', () => ({
  getDictDataByType: mocks.getDictDataByType,
}));

import { clearDictOptionsCache } from '@/components/pm/useDictOptions';
import { AiMeetingSummaryModal } from './AiMeetingSummaryModal';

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
const STATUS_DICT = [{ dict_label: '已识别', dict_value: 'identified' }];

/** 一份合规的四段总结。 */
const VALID_SUMMARY = {
  decisions: [{ text: '先做灰度', owner: '张三', due: '下周五' }],
  actions: [{ text: '补一份压测报告', owner: '李四', priority: 'P1' }],
  risks: [
    {
      text: '灰度期间可能影响老用户',
      category: 'compliance',
      probability: 2,
      impact: 4,
      mitigation_plan: '加开关',
    },
  ],
  questions: [{ text: '灰度比例定多少？' }],
};

/** 那条被总结的会议。 */
const MEETING = {
  id: 3,
  project_id: 7,
  title: '周会',
  content: '张三说要先做灰度，李四负责压测报告。',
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
 * 点一个按钮（跳过 Playwright 的「元素稳定」判定）。
 *
 * ⚠️ **先等它不动了**（弹窗动效期间按坐标点会落空 ⇒ CI 上随机红）
 * ⚠️ 预算沿用**仓库既有惯例** `{ timeout: 10_000 }`。
 */
async function click(testId: string) {
  const locator = page.getByTestId(testId);
  await expect.element(locator).toBeInTheDocument({ timeout: 10_000 });
  await expect.element(locator).toBeEnabled({ timeout: 10_000 });
  await waitStable(locator);
  await userEvent.click(locator, { force: true });
}

/**
 * 等一个 mock 被调用到期望的次数。
 *
 * ⚠️ **不许**在点击之后**立刻**断言调用次数 —— 「建任务 / 建风险」是**异步**的
 * （先校验全部勾选行 ⇒ 再逐条建）⇒ ⇒ 点击返回时请求可能还没发出去
 * ⇒ ⇒ 必须**等**（`vi.waitFor` + 仓库惯例的 10s 预算）。
 */
async function waitCalls(
  mock: { mock: { calls: unknown[][] } },
  times: number,
) {
  await vi.waitFor(
    () => {
      expect(mock.mock.calls.length).toBe(times);
    },
    { timeout: 10_000 },
  );
}

describe('AI 会议纪要总结弹窗（issue #523）', () => {
  beforeEach(() => {
    clearDictOptionsCache();
    mocks.createTask.mockReset().mockResolvedValue({ data: { id: 1 } });
    mocks.createRisk.mockReset().mockResolvedValue({ data: { id: 1 } });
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

  it('生成总结 ⇒ 四段都在；勾选后 ⇒ 真的建出任务与风险', async () => {
    mockFetch(makeResponse(200, { ok: true, data: VALID_SUMMARY }));

    await render(
      <AiMeetingSummaryModal
        open
        meeting={MEETING}
        projectId={7}
        onClose={() => {}}
      />,
    );

    await click('ai-meeting-generate');

    await expect
      .element(page.getByTestId('ai-meeting-decisions'))
      .toBeVisible({ timeout: 10_000 });
    await expect
      .element(page.getByTestId('ai-meeting-actions'))
      .toBeVisible({ timeout: 10_000 });
    await expect
      .element(page.getByTestId('ai-meeting-risks'))
      .toBeVisible({ timeout: 10_000 });
    await expect
      .element(page.getByTestId('ai-meeting-questions'))
      .toBeVisible({ timeout: 10_000 });

    // actions ⇒ 建任务
    await click('ai-meeting-create-tasks');
    // ⭐ 建任务是**异步**的 ⇒ 等它真的建出来
    await waitCalls(mocks.createTask, 1);
    const taskPayload = mocks.createTask.mock.calls[0][0];
    expect(taskPayload.project_id).toBe(7);
    expect(taskPayload.title).toBe('补一份压测报告');
    expect(taskPayload.reporter_id).toBe(9);
    expect(taskPayload.sort_order).toBe(0);

    // risks ⇒ 建风险（分类是字典真实值 · ⛔ 不传 score）
    await click('ai-meeting-create-risks');
    await waitCalls(mocks.createRisk, 1);
    const riskPayload = mocks.createRisk.mock.calls[0][0];
    expect(riskPayload.project_id).toBe(7);
    expect(riskPayload.title).toBe('灰度期间可能影响老用户');
    expect(riskPayload.category_code).toBe('compliance');
    expect(riskPayload.probability).toBe(2);
    expect(riskPayload.impact).toBe(4);
    // ⛔ **不传 score**：PRD §6.5 / INV-08 ⇒ 它由后端按 概率 × 影响 算
    expect('score' in riskPayload).toBe(false);
    expect(riskPayload.score).toBeUndefined();
  });

  it('⭐ 模型不可用 ⇒ 明确提示且**零任务零风险被创建**', async () => {
    mockFetch(
      makeResponse(502, {
        ok: false,
        error: '模型暂时不可用（调用失败）⇒ 请稍后再试。',
        code: 'llm_unavailable',
      }),
    );

    await render(
      <AiMeetingSummaryModal
        open
        meeting={MEETING}
        projectId={7}
        onClose={() => {}}
      />,
    );

    await click('ai-meeting-generate');

    await expect
      .element(page.getByTestId('ai-meeting-error'))
      .toBeVisible({ timeout: 10_000 });
    expect(mocks.createTask).not.toHaveBeenCalled();
    expect(mocks.createRisk).not.toHaveBeenCalled();
  });

  it('⭐ 返回不合规（缺 actions 段）⇒ 明确提示且**零任务零风险被创建**', async () => {
    mockFetch(
      makeResponse(200, {
        ok: true,
        data: { decisions: [], risks: [], questions: [] },
      }),
    );

    await render(
      <AiMeetingSummaryModal
        open
        meeting={MEETING}
        projectId={7}
        onClose={() => {}}
      />,
    );

    await click('ai-meeting-generate');

    await expect
      .element(page.getByTestId('ai-meeting-error'))
      .toBeVisible({ timeout: 10_000 });
    expect(mocks.createTask).not.toHaveBeenCalled();
    expect(mocks.createRisk).not.toHaveBeenCalled();
  });
});
