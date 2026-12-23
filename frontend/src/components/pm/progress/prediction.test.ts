import { describe, expect, it } from 'vitest';

/**
 * **进度预测纯函数的单测**（issue #525）。
 *
 * 钉死：
 * 1. **基础速率外推**的数字（剩余估时 / 速率 / 还需天数 / 预计完成日）；
 * 2. ⭐ **数据不足 ⇒ 不给假日期**（四种不足情形各一条）；
 * 3. ⭐ **AI 说明里的数字必须与前端算的一致**（AI 编数字 ⇒ 被拦下）。
 */
import {
  computeProgressPrediction,
  extractNumbers,
  validateNarrativeNumbers,
} from './prediction';

/** 时间基准（固定 ⇒ 单测不随日历漂移） */
const TODAY = '2026-03-01';

/** 算得出速率的任务集（2 个 done + 1 个在做） */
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

describe('进度预测 · 基础速率外推', () => {
  it('剩余估时 = 未完成任务的估时之和（口径来自共享模块）', () => {
    const result = computeProgressPrediction(TASKS, { today: TODAY });
    expect(result.remainingHours).toBe(100);
  });

  it('已耗时 = 今天 − 最早任务的创建日 + 1', () => {
    const result = computeProgressPrediction(TASKS, { today: TODAY });
    expect(result.startDate).toBe('2026-02-01');
    expect(result.elapsedDays).toBe(29);
  });

  it('速率 = 已交付实际工时 / 已耗时（小时/天）', () => {
    const result = computeProgressPrediction(TASKS, { today: TODAY });
    expect(result.completedHours).toBe(50);
    expect(result.ratePerDay).toBeCloseTo(50 / 29, 10);
  });

  it('预计完成日 = 今天 + ceil(剩余估时 / 速率)', () => {
    const result = computeProgressPrediction(TASKS, { today: TODAY });
    expect(result.daysRemaining).toBe(58);
    expect(result.etaDate).toBe('2026-04-28');
    expect(result.predictable).toBe(true);
    expect(result.reason).toBeNull();
  });

  it('任务完成率与共享口径一致（done 2 / 共 3）', () => {
    const result = computeProgressPrediction(TASKS, { today: TODAY });
    expect(result.doneCount).toBe(2);
    expect(result.taskCount).toBe(3);
    expect(result.taskCompletionRate).toBeCloseTo(2 / 3, 10);
  });

  it('全部任务已完成 ⇒ 预计完成日 = 今天（还需 0 天）', () => {
    const result = computeProgressPrediction(
      [
        {
          status_code: 'done',
          estimate_hours: 10,
          actual_hours: 8,
          created_time: '2026-02-01T09:00:00',
        },
      ],
      { today: TODAY },
    );
    expect(result.remainingHours).toBe(0);
    expect(result.daysRemaining).toBe(0);
    expect(result.etaDate).toBe(TODAY);
    expect(result.predictable).toBe(true);
  });
});

describe('进度预测 · ⭐ 数据不足 ⇒ 不给假日期', () => {
  it('一个任务都没有 ⇒ 数据不足', () => {
    const result = computeProgressPrediction([], { today: TODAY });
    expect(result.predictable).toBe(false);
    expect(result.etaDate).toBeNull();
    expect(result.reason).toContain('还没有任务');
  });

  it('没有已完成的任务 ⇒ 算不出速率 ⇒ 数据不足', () => {
    const result = computeProgressPrediction(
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
    expect(result.predictable).toBe(false);
    expect(result.ratePerDay).toBeNull();
    expect(result.etaDate).toBeNull();
    expect(result.reason).toContain('还没有已完成的任务');
  });

  it('已完成任务没有实际工时 ⇒ 算不出速率 ⇒ 数据不足', () => {
    const result = computeProgressPrediction(
      [
        {
          status_code: 'done',
          estimate_hours: 10,
          actual_hours: 0,
          created_time: '2026-02-01T09:00:00',
        },
        {
          status_code: 'in_progress',
          estimate_hours: 100,
          actual_hours: null,
          created_time: '2026-02-10T09:00:00',
        },
      ],
      { today: TODAY },
    );
    expect(result.predictable).toBe(false);
    expect(result.etaDate).toBeNull();
    expect(result.reason).toContain('实际工时');
  });

  it('没有创建时间 ⇒ 没有「已耗时」基准 ⇒ 数据不足', () => {
    const result = computeProgressPrediction(
      [
        {
          status_code: 'done',
          estimate_hours: 10,
          actual_hours: 8,
        },
        {
          status_code: 'in_progress',
          estimate_hours: 100,
          actual_hours: null,
        },
      ],
      { today: TODAY },
    );
    expect(result.predictable).toBe(false);
    expect(result.elapsedDays).toBeNull();
    expect(result.etaDate).toBeNull();
    expect(result.reason).toContain('创建时间');
  });
});

describe('进度预测 · ⭐ AI 说明里的数字校验', () => {
  const prediction = computeProgressPrediction(TASKS, { today: TODAY });

  it('只引用前端算出来的数字 ⇒ 可靠', () => {
    const text =
      '当前完成率 66.7%，剩余估时 100 小时，按 1.7 小时/天 的速率，预计 2026-04-28 完成。';
    const check = validateNarrativeNumbers(text, prediction);
    expect(check.reliable).toBe(true);
    expect(check.unexpected).toEqual([]);
  });

  it('AI 编了一个数字（剩余 120 小时）⇒ 不可靠', () => {
    const check = validateNarrativeNumbers(
      '剩余 120 小时，预计 2026-04-28 完成。',
      prediction,
    );
    expect(check.reliable).toBe(false);
    expect(check.unexpected).toContain(120);
  });

  it('AI 编了一个日期（2026-05-01）⇒ 不可靠', () => {
    const check = validateNarrativeNumbers(
      '预计 2026-05-01 完成，剩余 100 小时。',
      prediction,
    );
    expect(check.reliable).toBe(false);
    expect(check.unexpected.length).toBeGreaterThan(0);
  });

  it('AI 编了一个序号（1.）⇒ 不可靠（提示词要求不写序号）', () => {
    const check = validateNarrativeNumbers(
      '1. 进度平稳。剩余 100 小时。',
      prediction,
    );
    expect(check.reliable).toBe(false);
  });

  it('抽数字时**先摘掉日期**（日期由白名单另行管）', () => {
    expect(extractNumbers('预计 2026-04-28 完成，还需 58 天')).toEqual([58]);
  });
});
