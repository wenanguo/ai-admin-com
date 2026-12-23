import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * **「进度」页签的组件单测**（issue #491）。
 *
 * 钉死：
 * 1. 四个指标的**数值**（口径来自共享模块 ⇒ 与 #490 工作台一致）；
 * 2. 页面上的**口径说明**（「实时计算」+ 四个公式 + 「今天按北京时间」）；
 * 3. **估时无值 ⇒ 显示「—」**（不显示 0%）；**0 个任务 ⇒ 任务完成率显示「—」**；
 * 4. ⛔ **页面上没有燃尽图**；
 * 5. ⛔ **不发任何写请求**（只调 list）。
 */
const mocks = vi.hoisted(() => ({
  listTasks: vi.fn(),
  listMilestones: vi.fn(),
  // ⛔ 写接口全部打桩 ⇒ 用例能断言「一个都没被调过」
  createTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTasks: vi.fn(),
  createMilestone: vi.fn(),
  updateMilestone: vi.fn(),
  deleteMilestones: vi.fn(),
}));

vi.mock('@/services/api/pm/task', () => ({
  listTasks: mocks.listTasks,
  createTask: mocks.createTask,
  updateTask: mocks.updateTask,
  deleteTasks: mocks.deleteTasks,
}));

vi.mock('@/services/api/pm/milestone', () => ({
  listMilestones: mocks.listMilestones,
  createMilestone: mocks.createMilestone,
  updateMilestone: mocks.updateMilestone,
  deleteMilestones: mocks.deleteMilestones,
}));

// ⛔ **AI 说明不许真打网络**（浏览器测试环境里没有 AI 服务）⇒ 打桩
vi.mock('@/services/ai/progressNarrative', () => ({
  PROGRESS_NARRATIVE_ENDPOINT: '/ai-api/chat',
  requestProgressNarrative: vi.fn(async () => ({
    ok: false,
    text: '',
    reason: '测试环境不调 AI',
  })),
}));

import { ProgressTab } from './ProgressTab';

/** 时间基准（固定 ⇒ 单测不随日历漂移） */
const TODAY = '2026-03-01';

/** 项目一的任务 */
const TASKS = [
  {
    id: 1,
    project_id: 1,
    status_code: 'done',
    estimate_hours: 10,
    actual_hours: 8,
  },
  {
    id: 2,
    project_id: 1,
    status_code: 'done',
    estimate_hours: 30,
    actual_hours: 42,
  },
  {
    id: 3,
    project_id: 1,
    status_code: 'in_progress',
    estimate_hours: 100,
    actual_hours: null,
  },
];

/** 项目一的里程碑 */
const MILESTONES = [
  {
    id: 11,
    project_id: 1,
    name: 'M1',
    status_code: 'done',
    due_date: '2026-01-01',
  },
  {
    id: 12,
    project_id: 1,
    name: 'M2',
    status_code: 'in_progress',
    due_date: '2026-02-01',
  },
  {
    id: 13,
    project_id: 1,
    name: 'M3',
    status_code: 'pending',
    due_date: '2026-12-01',
  },
  {
    id: 14,
    project_id: 1,
    name: 'M4',
    status_code: 'pending',
    due_date: null,
  },
];

/** 里程碑假数据的形状 */
interface MilestoneFixture {
  id: number;
  project_id: number;
  name: string;
  status_code: string;
  due_date: string | null;
}

/** 任务假数据的形状（`created_time` ⇒ 预测算得出速率） */
interface TaskFixture {
  id: number;
  project_id: number;
  status_code: string;
  estimate_hours: number | null;
  actual_hours: number | null;
  created_time?: string | null;
}

/** 打桩取数 */
function stub(
  tasks: TaskFixture[] = TASKS,
  milestones: MilestoneFixture[] = MILESTONES,
) {
  mocks.listTasks.mockImplementation(async () => ({
    data: { items: tasks, total: tasks.length, has_next: false },
  }));
  mocks.listMilestones.mockImplementation(async () => ({
    data: { items: milestones, total: milestones.length, has_next: false },
  }));
}

/** 取某个卡片的文字 */
function cardText(container: HTMLElement, testId: string): string {
  return (
    container.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
      ?.textContent ?? ''
  );
}

describe('「进度」页签 · 四个指标', () => {
  it('任务完成率 = done 任务数 / 该项目任务总数', async () => {
    stub();
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    await expect
      .element(
        container.querySelector<HTMLElement>('[data-testid="pm-progress-tab"]'),
      )
      .toBeVisible();
    expect(cardText(container, 'pm-progress-kpi-taskCompletion')).toContain(
      '66.7%',
    );
  });

  it('估时完成率 = 已交付任务的实际工时之和 / 预估工时之和', async () => {
    stub();
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    expect(cardText(container, 'pm-progress-kpi-effortCompletion')).toContain(
      '125.0%',
    );
  });

  it('里程碑达成率 = 已 done 里程碑 / 截止日 ≤ 今天的里程碑', async () => {
    stub();
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    expect(
      cardText(container, 'pm-progress-kpi-milestoneAchievement'),
    ).toContain('50.0%');
  });

  it('健康度显示三档徽章（红）', async () => {
    stub();
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    expect(cardText(container, 'pm-progress-health-value')).toContain('红');
  });
});

describe('「进度」页签 · 口径说明', () => {
  it('写明「实时计算（非后端快照）」与四个公式', async () => {
    stub();
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    const caliber = cardText(container, 'pm-progress-caliber');
    expect(caliber).toContain('实时计算');
    expect(caliber).toContain('非后端快照');
    expect(caliber).toContain('任务完成率 =');
    expect(caliber).toContain('估时完成率 =');
    expect(caliber).toContain('里程碑达成率 =');
    expect(caliber).toContain('项目健康度 =');
  });

  it('写明「今天按北京时间」', async () => {
    stub();
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    expect(cardText(container, 'pm-progress-caliber-note')).toContain(
      '北京时间',
    );
  });

  it('估时那条写明「按已交付（done）任务算」（不许让人误读成全项目工时完成率）', async () => {
    stub();
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    expect(
      cardText(container, 'pm-progress-caliber-effortCompletion'),
    ).toContain('已交付');
  });

  it('健康度判据说清（复用 HEALTH_RULE_LINES ⇒ 与工作台逐条一致）', async () => {
    stub();
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    const rules = cardText(container, 'pm-progress-rules');
    expect(rules).toContain('超期 3 天');
    expect(rules).toContain('30%');
    expect(rules).toContain('两个定义不一样');
  });
});

describe('「进度」页签 · 无值显示「—」（不显示 0）', () => {
  it('估时无值（项目里一个估时都没有）⇒ 显示「—」', async () => {
    stub(
      [
        {
          id: 1,
          project_id: 1,
          status_code: 'done',
          estimate_hours: 0,
          actual_hours: 4,
        },
      ],
      MILESTONES,
    );
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    const text = cardText(container, 'pm-progress-kpi-effortCompletion');
    expect(text).toContain('—');
    expect(text).not.toContain('0.0%');
  });

  it('0 个任务 ⇒ 任务完成率显示「—」（0 与「没数据」含义不同）', async () => {
    stub([], MILESTONES);
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    const text = cardText(container, 'pm-progress-kpi-taskCompletion');
    expect(text).toContain('—');
    expect(text).not.toContain('0.0%');
  });
});

describe('「进度」页签 · 边界', () => {
  it('⛔ 页面上没有燃尽图（没有 canvas / 图表）', async () => {
    stub();
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    expect(container.querySelector('canvas')).toBeNull();
    expect(container.querySelector('[data-testid*="burndown"]')).toBeNull();
  });

  it('⛔ 不发任何写请求（只调 list）', async () => {
    stub();
    await render(<ProgressTab projectId={1} today={TODAY} />);

    expect(mocks.createTask).not.toHaveBeenCalled();
    expect(mocks.updateTask).not.toHaveBeenCalled();
    expect(mocks.deleteTasks).not.toHaveBeenCalled();
    expect(mocks.createMilestone).not.toHaveBeenCalled();
    expect(mocks.updateMilestone).not.toHaveBeenCalled();
    expect(mocks.deleteMilestones).not.toHaveBeenCalled();
  });

  it('取数失败 ⇒ 显示「—」而不是 0（并给一条提示）', async () => {
    stub();
    mocks.listTasks.mockRejectedValue(new Error('boom'));
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    expect(cardText(container, 'pm-progress-kpi-taskCompletion')).toContain(
      '—',
    );
    expect(cardText(container, 'pm-progress-errors')).toContain('任务加载失败');
  });
});

describe('「进度」页签 · 进度预测（issue #525）', () => {
  /** 带创建时间的任务集（⇒ 算得出速率 ⇒ 算得出预计完成日） */
  const TASKS_WITH_TIME = [
    {
      id: 1,
      project_id: 1,
      status_code: 'done',
      estimate_hours: 10,
      actual_hours: 8,
      created_time: '2026-02-01T09:00:00',
    },
    {
      id: 2,
      project_id: 1,
      status_code: 'done',
      estimate_hours: 30,
      actual_hours: 42,
      created_time: '2026-02-05T09:00:00',
    },
    {
      id: 3,
      project_id: 1,
      status_code: 'in_progress',
      estimate_hours: 100,
      actual_hours: null,
      created_time: '2026-02-10T09:00:00',
    },
  ];

  it('有「预测」区：显示剩余估时与预计完成日', async () => {
    stub(TASKS_WITH_TIME, MILESTONES);
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    expect(
      container.querySelector('[data-testid="progress-prediction"]'),
    ).not.toBeNull();
    await vi.waitFor(
      () => {
        expect(cardText(container, 'progress-prediction-eta')).toContain(
          '2026-04-28',
        );
      },
      { timeout: 10_000 },
    );
    expect(cardText(container, 'progress-prediction-remaining')).toContain(
      '100',
    );
  });

  it('⭐ 算不出速率 ⇒ 显示「数据不足，暂无法预测」（不给假日期）', async () => {
    stub(
      [
        {
          id: 3,
          project_id: 1,
          status_code: 'in_progress',
          estimate_hours: 100,
          actual_hours: null,
          created_time: '2026-02-10T09:00:00',
        },
      ],
      MILESTONES,
    );
    const { container } = await render(
      <ProgressTab projectId={1} today={TODAY} />,
    );

    await vi.waitFor(
      () => {
        expect(cardText(container, 'progress-prediction-eta')).toContain(
          '数据不足，暂无法预测',
        );
      },
      { timeout: 10_000 },
    );
  });
});
