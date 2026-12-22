import { describe, expect, it } from 'vitest';
import {
  computeDelayRate,
  computeEffortCompletion,
  computeHealth,
  computeMilestoneAchievement,
  computeTaskCompletion,
  currentDateISO,
  HEALTH_OVERDUE_GRACE_DAYS,
  KPI_DEFINITIONS,
  pickNearestMilestone,
  PROJECT_PROGRESS_DEFINITIONS,
} from './health';

/**
 * **PM 进度口径的纯函数单测**（issue #490 · 需求人员逐条裁定）。
 *
 * 口径的出处：issue #490 的「PM 口径裁定」评论（2026-12-22）。
 *
 * 钉死五件事：
 * 1. **延期率**：分母 = 已排期且已到期（`due_date` 非空且 ≤ 今天）的里程碑数；
 *    分子 = 其中 `status ≠ done` 的那些（**到期未完成**）⇒ 未排期的不进分母；
 * 2. **里程碑达成率**：分母同上，分子 = 其中 `status_code = done`；
 * 3. **健康度三档**（互斥完备）：红 = 有到期未完成 **或** 延期率 > 30%；
 *    黄 = 无到期未完成 **且** 0 < 延期率 ≤ 30%；绿 = 无到期未完成 **且** 延期率 = 0；
 * 4. **分母为 0** ⇒ 延期率记 0、健康度判**绿**、并带「无排期」标记；
 * 5. **任务完成率** = done / 总数（总数 0 ⇒ 记 0）。
 *
 * ⚠️ **时间基准由参数传入**（`today`）⇒ 单测不依赖「今天是哪天」⇒
 *    #491（项目详情「进度」页签）复用同一套函数时也是同一套数。
 */

/** 今天（固定值 ⇒ 单测不随日历漂移） */
const TODAY = '2026-03-01';

/** 造一个里程碑（只写关心的字段） */
function ms(
  dueDate: string | null,
  statusCode: string,
): { status_code: string; due_date: string | null } {
  return { status_code: statusCode, due_date: dueDate };
}

describe('延期率（computeDelayRate）', () => {
  it('分母 = 已排期且已到期的里程碑数；分子 = 其中未完成的', () => {
    const result = computeDelayRate(
      [
        ms('2026-01-01', 'done'), // 到期 + 完成 ⇒ 不延期
        ms('2026-02-01', 'in_progress'), // 到期 + 未完成 ⇒ 延期
        ms('2026-06-01', 'pending'), // 未到期 ⇒ 不进分母
      ],
      TODAY,
    );

    expect(result.due).toBe(2);
    expect(result.delayed).toBe(1);
    expect(result.rate).toBeCloseTo(0.5);
  });

  it('未排期（due_date 为空）的里程碑不进分母', () => {
    const result = computeDelayRate(
      [ms(null, 'pending'), ms(null, 'done')],
      TODAY,
    );

    expect(result.due).toBe(0);
    expect(result.delayed).toBe(0);
    expect(result.rate).toBe(0);
  });

  it('分母为 0 ⇒ 延期率记 0（不报 NaN）', () => {
    const result = computeDelayRate([ms('2026-12-01', 'pending')], TODAY);

    expect(result.due).toBe(0);
    expect(result.rate).toBe(0);
  });

  it('到期日**当天**算已到期（≤ 今天，不是 < 今天）', () => {
    const result = computeDelayRate([ms(TODAY, 'pending')], TODAY);

    expect(result.due).toBe(1);
    expect(result.delayed).toBe(1);
  });

  it('「到期未完成」与「missed」是同一个集合 ⇒ 不相加（不重复计数）', () => {
    const result = computeDelayRate(
      [ms('2026-02-01', 'missed'), ms('2026-02-02', 'at_risk')],
      TODAY,
    );

    expect(result.due).toBe(2);
    expect(result.delayed).toBe(2);
  });
});

describe('里程碑达成率（computeMilestoneAchievement）', () => {
  it('分子 = 已 done 的；分母 = 已排期且已到期的', () => {
    const result = computeMilestoneAchievement(
      [
        ms('2026-01-01', 'done'),
        ms('2026-02-01', 'in_progress'),
        ms(null, 'done'), // 未排期 ⇒ 不进分母（也不进分子）
        ms('2026-09-01', 'done'), // 未到期 ⇒ 不进分母
      ],
      TODAY,
    );

    expect(result.due).toBe(2);
    expect(result.done).toBe(1);
    expect(result.rate).toBeCloseTo(0.5);
  });

  it('分母为 0 ⇒ 达成率记 0', () => {
    const result = computeMilestoneAchievement([ms(null, 'done')], TODAY);

    expect(result.rate).toBe(0);
  });
});

describe('健康度三档（computeHealth）', () => {
  it('红：任一里程碑超期 3 天仍未完成（PRD §3.2 的 at_risk 宽限）', () => {
    const result = computeHealth(
      [
        ms('2026-01-01', 'done'),
        ms('2026-02-01', 'pending'), // 逾期 28 天
        ms('2026-02-02', 'done'),
        ms('2026-02-03', 'done'),
      ],
      TODAY,
    );

    expect(result.level).toBe('red');
    expect(result.overdue).toBe(true);
  });

  it('红灯的「到期未完成」用宽限 3 天（恰好逾期 3 天**不**触发红灯）', () => {
    const result = computeHealth(
      [
        ms('2026-01-01', 'done'),
        ms('2026-01-02', 'done'),
        ms('2026-01-03', 'done'),
        ms('2026-02-26', 'pending'), // 恰好逾期 3 天
      ],
      TODAY,
    );

    expect(result.overdue).toBe(false);
    expect(result.level).toBe('yellow');
  });

  it('红：延期率 > 30%（即便逾期天数还没到红灯宽限）', () => {
    // 3 个到期里程碑、1 个未完成 ⇒ 延期率 33% ⇒ 红（逾期 1 天，还没到 3 天宽限）
    const result = computeHealth(
      [
        ms('2026-01-01', 'done'),
        ms('2026-01-02', 'done'),
        ms('2026-02-28', 'pending'), // 逾期 1 天
      ],
      TODAY,
    );

    expect(result.level).toBe('red');
    expect(result.overdue).toBe(false); // 还没到宽限
    expect(result.delay.rate).toBeCloseTo(1 / 3);
  });

  it('黄：在宽限内逾期（有延期、无「超期 3 天未完成」、延期率 ≤ 30%）', () => {
    const result = computeHealth(
      [
        ms('2026-01-01', 'done'),
        ms('2026-01-02', 'done'),
        ms('2026-01-03', 'done'),
        ms('2026-02-28', 'pending'), // 逾期 1 天
      ],
      TODAY,
    );

    expect(result.level).toBe('yellow');
    expect(result.overdue).toBe(false);
    expect(result.delay.rate).toBeCloseTo(0.25);
  });

  it('绿：无到期未完成 且 延期率 = 0', () => {
    const result = computeHealth(
      [ms('2026-01-01', 'done'), ms('2026-12-01', 'pending')],
      TODAY,
    );

    expect(result.level).toBe('green');
    expect(result.delay.rate).toBe(0);
    expect(result.noSchedule).toBe(false);
  });

  it('分母为 0（无排期）⇒ 绿 + 「无排期」标记', () => {
    const result = computeHealth([ms(null, 'pending')], TODAY);

    expect(result.level).toBe('green');
    expect(result.noSchedule).toBe(true);
  });

  it('默认宽限天数取常量（改常量就是改口径）', () => {
    const milestones = [ms('2026-02-28', 'pending')];

    expect(computeHealth(milestones, TODAY)).toEqual(
      computeHealth(milestones, TODAY, HEALTH_OVERDUE_GRACE_DAYS),
    );
  });

  it('三档互斥且完备：每个集合只落进一档，且与规则逐条对应', () => {
    const cases: {
      milestones: { status_code: string; due_date: string | null }[];
      graceDays?: number;
      expected: 'red' | 'yellow' | 'green';
    }[] = [
      { milestones: [ms('2026-01-01', 'pending')], expected: 'red' },
      { milestones: [ms('2026-01-01', 'done')], expected: 'green' },
      { milestones: [ms(null, 'pending')], expected: 'green' },
      {
        milestones: [ms('2026-01-01', 'done'), ms('2026-01-02', 'pending')],
        expected: 'red',
      },
      {
        // 4 个到期、1 个逾期 1 天 ⇒ 25% ⇒ 黄
        milestones: [
          ms('2026-01-01', 'done'),
          ms('2026-01-02', 'done'),
          ms('2026-01-03', 'done'),
          ms('2026-02-28', 'pending'),
        ],
        expected: 'yellow',
      },
    ];

    for (const { milestones, graceDays, expected } of cases) {
      const result =
        graceDays === undefined
          ? computeHealth(milestones, TODAY)
          : computeHealth(milestones, TODAY, graceDays);
      expect(result.level).toBe(expected);
      // 完备性：任何输入都必落进三档之一（不会返回 undefined / 第四档）
      expect(['red', 'yellow', 'green']).toContain(result.level);
    }
  });
});

describe('任务完成率（computeTaskCompletion）', () => {
  it('done / 总数', () => {
    const result = computeTaskCompletion(4, 3);

    expect(result.total).toBe(4);
    expect(result.done).toBe(3);
    expect(result.rate).toBeCloseTo(0.75);
  });

  it('总数为 0 ⇒ 记 0（不报 NaN）', () => {
    const result = computeTaskCompletion(0, 0);

    expect(result.rate).toBe(0);
  });
});

describe('最近里程碑（pickNearestMilestone）', () => {
  it('取「最近的未完成里程碑」（按 due_date 升序）', () => {
    const picked = pickNearestMilestone([
      ms('2026-01-01', 'done'),
      ms('2026-05-01', 'pending'),
      ms('2026-03-01', 'in_progress'),
    ]);

    expect(picked?.due_date).toBe('2026-03-01');
  });

  it('没有未完成的 ⇒ 取已完成里 due_date 最晚的那个（最近完成的那个）', () => {
    const picked = pickNearestMilestone([
      ms('2026-01-01', 'done'),
      ms('2026-02-01', 'done'),
    ]);

    expect(picked?.due_date).toBe('2026-02-01');
  });

  it('空集合 ⇒ null', () => {
    expect(pickNearestMilestone([])).toBeNull();
  });
});

describe('时间基准（currentDateISO）', () => {
  it('按北京时间算「今天」（不是浏览器本地时区，也不是 UTC）', () => {
    // 2026-02-28T20:00:00Z ⇒ 北京时间 2026-03-01 04:00 ⇒ 「今天」= 2026-03-01
    // （按 UTC 会算成 2026-02-28 ⇒ 跨时区的同事会看到不同的数）
    expect(currentDateISO(new Date('2026-02-28T20:00:00Z'))).toBe('2026-03-01');
  });
});

describe('KPI 口径文案常量（KPI_DEFINITIONS）', () => {
  it('四张卡都有标题与口径说明（口径不许散落在各组件里）', () => {
    const keys = [
      'activeProjects',
      'taskCompletion',
      'milestoneAchievement',
      'redProjects',
    ] as const;

    for (const key of keys) {
      const definition = KPI_DEFINITIONS[key];
      expect(definition.title.length).toBeGreaterThan(0);
      expect(definition.caliber.length).toBeGreaterThan(0);
    }
  });

  it('口径文案里写明了关键判据', () => {
    expect(KPI_DEFINITIONS.taskCompletion.caliber).toContain('done');
    expect(KPI_DEFINITIONS.milestoneAchievement.caliber).toContain('截止日');
    expect(KPI_DEFINITIONS.redProjects.caliber).toContain('30%');
  });
});

/**
 * **估时完成率**（issue #491 新增 · PRD §6.4 + 需求人员的定稿）。
 *
 * 钉死四件事（需求人员点名的四种情形）：
 *
 * 1. **正常态**：分母**只算 done 任务**的估时 ⇒ 衡量「已交付任务的估时兑现度」；
 * 2. **兜底态**：`Σ done estimate_hours == 0` ⇒ 分母换成
 *    `done 任务数 × 项目均值`，**分子不变**；
 * 3. **项目内一个估时都没有** ⇒ 该指标**无值**（`null`）⇒ 界面显示「—」
 *    ⇒ **不显示 0**、**不许静默除零**；
 * 4. **done 任务数为 0** ⇒ 同样**无值**。
 *
 * ⚠️ **「项目均值」的准确定义**：项目内**有估时（> 0）**的任务（含未 done 的）
 *    的 `estimate_hours` 平均值 ⇒ **零估时的任务不进均值池**。
 */
describe('估时完成率（computeEffortCompletion）', () => {
  /** 造一个任务 */
  function task(
    statusCode: string,
    estimate: number | null,
    actual: number | null,
  ): {
    status_code: string;
    estimate_hours: number | null;
    actual_hours: number | null;
  } {
    return {
      status_code: statusCode,
      estimate_hours: estimate,
      actual_hours: actual,
    };
  }

  it('正常态：分母只算 done 任务的估时（未 done 的估时不进分母）', () => {
    const result = computeEffortCompletion([
      task('done', 10, 8),
      task('done', 30, 42),
      task('in_progress', 100, null), // ⛔ 未 done ⇒ 它的估时**不进分母**
    ]);

    expect(result.doneCount).toBe(2);
    expect(result.totalCount).toBe(3);
    expect(result.actualHours).toBe(50);
    expect(result.estimateHours).toBe(40);
    expect(result.usedProjectAverage).toBe(false);
    expect(result.projectAverageEstimate).toBeNull();
    // 42 > 40 ⇒ 超出预估 5% ⇒ 率可以 > 1
    expect(result.rate).toBeCloseTo(1.25);
  });

  it('兜底态：done 估时全为 0 ⇒ 分母 = done 任务数 × 项目均值（分子不变）', () => {
    const result = computeEffortCompletion([
      task('done', 0, 5),
      task('done', 0, 3),
      task('pending', 10, null),
      task('pending', 20, null),
    ]);

    // ⭐ 均值池 = **有估时（> 0）**的任务 ⇒ [10, 20] ⇒ 均值 15
    //    （done 那批零估时任务**不进池** ⇒ 否则均值被 0 拉低）
    expect(result.usedProjectAverage).toBe(true);
    expect(result.projectAverageEstimate).toBeCloseTo(15);
    // 分母 = 15 × 2 = 30；分子 = 8（不变）
    expect(result.estimateHours).toBeCloseTo(30);
    expect(result.actualHours).toBe(8);
    expect(result.rate).toBeCloseTo(8 / 30);
  });

  it('项目内一个估时都没有 ⇒ 无值（null，不显示 0）', () => {
    const result = computeEffortCompletion([
      task('done', 0, 4),
      task('pending', 0, null),
    ]);

    expect(result.usedProjectAverage).toBe(true);
    expect(result.projectAverageEstimate).toBe(0);
    expect(result.estimateHours).toBe(0);
    expect(result.rate).toBeNull();
  });

  it('done 任务数为 0 ⇒ 无值（null）', () => {
    const result = computeEffortCompletion([
      task('pending', 10, null),
      task('in_progress', 20, null),
    ]);

    expect(result.doneCount).toBe(0);
    expect(result.rate).toBeNull();
  });

  it('空任务集合 ⇒ 无值（null）', () => {
    const result = computeEffortCompletion([]);

    expect(result.totalCount).toBe(0);
    expect(result.doneCount).toBe(0);
    expect(result.rate).toBeNull();
  });

  it('全部 done ⇒ 率 = 实际之和 / 估时之和（不走兜底）', () => {
    const result = computeEffortCompletion([
      task('done', 4, 4),
      task('done', 6, 3),
    ]);

    expect(result.usedProjectAverage).toBe(false);
    expect(result.rate).toBeCloseTo(7 / 10);
  });
});

describe('项目进度页签的口径文案（PROJECT_PROGRESS_DEFINITIONS）', () => {
  it('四张卡都有标题与口径说明', () => {
    const keys = [
      'taskCompletion',
      'effortCompletion',
      'milestoneAchievement',
      'health',
    ] as const;

    for (const key of keys) {
      const definition = PROJECT_PROGRESS_DEFINITIONS[key];
      expect(definition.title.length).toBeGreaterThan(0);
      expect(definition.caliber.length).toBeGreaterThan(0);
    }
  });

  it('估时完成率的口径写明「按已交付任务算」与兜底（不许让人误读成全项目工时完成率）', () => {
    expect(PROJECT_PROGRESS_DEFINITIONS.effortCompletion.caliber).toContain(
      '已交付',
    );
    expect(PROJECT_PROGRESS_DEFINITIONS.effortCompletion.caliber).toContain(
      '兜底',
    );
  });
});
