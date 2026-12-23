import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * **进度预测区块的组件单测**（issue #525）。
 *
 * 钉死：
 * 1. 前端算的数字照常显示（剩余估时 / 速率 / 预计完成日）；
 * 2. ⭐ **数据不足 ⇒ 显示「数据不足，暂无法预测」**（不给假日期）；
 * 3. ⭐ **AI 不可用 ⇒ 数字照常显示 + 说明区「AI 说明暂不可用」**；
 * 4. AI 说明**明确标注「AI 生成」**。
 */
const mocks = vi.hoisted(() => ({
  requestProgressNarrative: vi.fn(),
}));

vi.mock('@/services/ai/progressNarrative', () => ({
  PROGRESS_NARRATIVE_ENDPOINT: '/ai-api/chat',
  requestProgressNarrative: mocks.requestProgressNarrative,
}));

import { computeProgressPrediction } from '@/components/pm/progress/prediction';
import { ProgressPredictionPanel } from './ProgressPredictionPanel';

const TODAY = '2026-03-01';

const TASKS = [
  {
    status_code: 'done',
    estimate_hours: 10,
    actual_hours: 8,
    created_time: '2026-02-01T09:00:00',
  },
  {
    status_code: 'done',
    estimate_hours: 30,
    actual_hours: 42,
    created_time: '2026-02-05T09:00:00',
  },
  {
    status_code: 'in_progress',
    estimate_hours: 100,
    actual_hours: null,
    created_time: '2026-02-10T09:00:00',
  },
];

/** 取某个 testid 的文字 */
function text(container: HTMLElement, testId: string): string {
  return (
    container.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
      ?.textContent ?? ''
  );
}

describe('进度预测区块 · 前端算的数字', () => {
  it('显示剩余估时 / 速率 / 预计完成日', async () => {
    mocks.requestProgressNarrative.mockResolvedValue({
      ok: true,
      text: '按当前速率可如期完成。',
    });
    const prediction = computeProgressPrediction(TASKS, { today: TODAY });
    const { container } = await render(
      <ProgressPredictionPanel prediction={prediction} projectId={1} />,
    );

    expect(text(container, 'progress-prediction-remaining')).toContain('100');
    expect(text(container, 'progress-prediction-rate')).toContain('1.7');
    expect(text(container, 'progress-prediction-days')).toContain('58');
    expect(text(container, 'progress-prediction-eta')).toContain('2026-04-28');
  });

  it('⭐ 数据不足 ⇒ 显示「数据不足，暂无法预测」（不给假日期）', async () => {
    mocks.requestProgressNarrative.mockResolvedValue({
      ok: true,
      text: '不该被调用',
    });
    const prediction = computeProgressPrediction(
      [
        {
          status_code: 'in_progress',
          estimate_hours: 100,
          actual_hours: null,
          created_time: '2026-02-10T09:00:00',
        },
      ],
      { today: TODAY },
    );
    const { container } = await render(
      <ProgressPredictionPanel prediction={prediction} projectId={1} />,
    );

    expect(text(container, 'progress-prediction-eta')).toContain(
      '数据不足，暂无法预测',
    );
    expect(text(container, 'progress-prediction-insufficient')).toContain(
      '数据不足，暂无法预测',
    );
    // ⛔ 数据不足 ⇒ **不调 AI**（没什么可讲的，也不许编）
    expect(mocks.requestProgressNarrative).not.toHaveBeenCalled();
  });
});

describe('进度预测区块 · AI 说明', () => {
  it('AI 可用 ⇒ 显示说明 + 「AI 生成」标注', async () => {
    mocks.requestProgressNarrative.mockResolvedValue({
      ok: true,
      text: '当前进度平稳，主要风险是剩余工作集中在一个任务上。',
    });
    const prediction = computeProgressPrediction(TASKS, { today: TODAY });
    const { container } = await render(
      <ProgressPredictionPanel prediction={prediction} projectId={1} />,
    );

    await vi.waitFor(
      () => {
        expect(text(container, 'progress-prediction-ai-text')).toContain(
          '当前进度平稳',
        );
      },
      { timeout: 10_000 },
    );
    expect(text(container, 'progress-prediction-ai-tag')).toContain('AI 生成');
  });

  it('⭐ AI 不可用 ⇒ 数字照常显示 + 说明区「AI 说明暂不可用」', async () => {
    mocks.requestProgressNarrative.mockResolvedValue({
      ok: false,
      text: '',
      reason: '模型没答上来',
    });
    const prediction = computeProgressPrediction(TASKS, { today: TODAY });
    const { container } = await render(
      <ProgressPredictionPanel prediction={prediction} projectId={1} />,
    );

    await vi.waitFor(
      () => {
        expect(text(container, 'progress-prediction-ai-unavailable')).toContain(
          'AI 说明暂不可用',
        );
      },
      { timeout: 10_000 },
    );
    // ⭐ 数字部分**不受影响**
    expect(text(container, 'progress-prediction-remaining')).toContain('100');
    expect(text(container, 'progress-prediction-eta')).toContain('2026-04-28');
  });

  it('AI 抛异常 ⇒ 也降级成「AI 说明暂不可用」', async () => {
    mocks.requestProgressNarrative.mockRejectedValue(new Error('boom'));
    const prediction = computeProgressPrediction(TASKS, { today: TODAY });
    const { container } = await render(
      <ProgressPredictionPanel prediction={prediction} projectId={1} />,
    );

    await vi.waitFor(
      () => {
        expect(text(container, 'progress-prediction-ai-unavailable')).toContain(
          'AI 说明暂不可用',
        );
      },
      { timeout: 10_000 },
    );
    expect(text(container, 'progress-prediction-eta')).toContain('2026-04-28');
  });
});
