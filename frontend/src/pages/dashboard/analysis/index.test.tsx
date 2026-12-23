import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/*
  ⚠️ **打桩**（浏览器测试里没有 umi 运行时 ⇒ 直接 import 会炸）：

  - `@umijs/max` ⇒ 只要 `history`（点行进详情）；
  - `@ant-design/pro-components` ⇒ 只要 `GridContent`；
  - `@ant-design/plots` ⇒ 饼图（canvas 在测试里没必要真画）；
  - `@/components/pm/useDictOptions` ⇒ 字典（后端接口，测试里不打真请求）；
  - `@/components/pm/dashboard/useDashboardData` ⇒ **工作台的取数**（本页的唯一数据源）。
*/
const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  snapshot: null as unknown,
}));

vi.mock('@umijs/max', () => ({ history: { push: mocks.push } }));

vi.mock('@ant-design/pro-components', () => ({
  GridContent: ({ children }: any) => (
    <div data-testid="grid-content">{children}</div>
  ),
}));

vi.mock('@ant-design/plots', () => ({
  Pie: () => <div data-testid="pm-home-pie" />,
}));

vi.mock('@/components/pm/useDictOptions', () => ({
  useDictOptions: () => ({ options: [], loading: false }),
}));

vi.mock('@/components/pm/dashboard/useDashboardData', () => ({
  useDashboardData: () => ({ snapshot: mocks.snapshot, loading: false }),
}));

import type { DashboardSnapshot } from '@/components/pm/dashboard/dashboardData';
import Analysis from './index';

/**
 * **home 页 = PM 工作台**的单测（issue #539）。
 *
 * 钉死五件事：
 * 1. 顶部四张卡是 **活跃项目数 / 任务完成率 / 里程碑达成率 / 红灯项目数**
 *    ⇒ 且数值**逐项等于**快照里的四个 KPI；
 * 2. 每张卡有**口径副文案**（「暂停 N 个」「done / 总任务数」…）；
 * 3. ⭐ **取数失败显示「—」而不是 0**；
 * 4. 下方模块是 **健康度分布 + 任务状态分布 + 项目进度概览 + 逾期里程碑**；
 * 5. ⭐ **页面上没有 eCommerce 的字样**（总销售额 / 访问量 / 支付笔数 / 成交 …）。
 */

/** 造一份快照 */
function snapshot(
  overrides: Partial<DashboardSnapshot> = {},
): DashboardSnapshot {
  return {
    kpis: {
      activeProjects: 2,
      onHoldProjects: 1,
      taskCompletion: { done: 3, total: 4, rate: 0.75 },
      milestoneAchievement: { done: 1, due: 2, rate: 0.5 },
      redProjects: 1,
    },
    rows: [
      {
        id: 1,
        name: '项目一',
        code: 'P1',
        statusCode: 'active',
        progress: 50,
        taskDone: 1,
        taskTotal: 2,
        health: 'red',
        noSchedule: false,
        delayRate: 0.5,
        latestMilestoneName: '里程碑 A',
        latestMilestoneDue: '2026-02-01',
        remainingHours: 8,
      },
    ],
    health: { green: 1, yellow: 0, red: 1, unknown: 0 },
    projectStatusCounts: [
      { code: 'active', count: 1 },
      { code: 'planning', count: 1 },
      { code: 'on_hold', count: 1 },
    ],
    taskStatusCounts: [
      { code: 'done', count: 3 },
      { code: 'todo', count: 1 },
    ],
    milestoneStatusCounts: [
      { code: 'done', count: 1 },
      { code: 'pending', count: 1 },
    ],
    overdueMilestones: [
      {
        projectId: 1,
        projectName: '项目一',
        milestoneName: '里程碑 A',
        dueDate: '2026-02-01',
        overdueDays: 28,
      },
    ],
    errors: [],
    truncated: false,
    ...overrides,
  };
}

/** 按 data-testid 找元素 */
function el(testId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

describe('home 页 = PM 工作台（issue #539）', () => {
  beforeEach(() => {
    mocks.push.mockClear();
    mocks.snapshot = snapshot();
  });

  it('顶部四张卡 = 活跃项目数 / 任务完成率 / 里程碑达成率 / 红灯项目数', async () => {
    await render(<Analysis />);

    await expect
      .poll(() => el('pm-home-kpi-row')?.textContent ?? '')
      .toContain('活跃项目数');
    const text = el('pm-home-kpi-row')?.textContent ?? '';
    expect(text).toContain('任务完成率');
    expect(text).toContain('里程碑达成率');
    expect(text).toContain('红灯项目数');
    // ⇒ 数值逐项等于快照里的四个 KPI
    expect(text).toContain('2');
    expect(text).toContain('75.0%');
    expect(text).toContain('50.0%');
  });

  it('每张卡有口径副文案（暂停 N 个 / done / 总任务数 …）', async () => {
    await render(<Analysis />);

    await expect
      .poll(() => el('pm-home-kpi-row')?.textContent ?? '')
      .toContain('暂停项目');
    const text = el('pm-home-kpi-row')?.textContent ?? '';
    expect(text).toContain('1 个');
    expect(text).toContain('done / 总任务数');
    expect(text).toContain('3 / 4');
    expect(text).toContain('已 done / 应 done');
    expect(text).toContain('1 / 2');
  });

  it('⭐ 取数失败 ⇒ 显示「—」而不是 0', async () => {
    mocks.snapshot = snapshot({
      errors: ['任务统计加载失败'],
      kpis: {
        activeProjects: 2,
        onHoldProjects: 1,
        taskCompletion: null,
        milestoneAchievement: null,
        redProjects: null,
      },
    });

    await render(<Analysis />);

    await expect
      .poll(() => el('pm-home-error')?.textContent ?? '')
      .toContain('任务统计加载失败');
    const text = el('pm-home-kpi-row')?.textContent ?? '';
    expect(text).toContain('—');
    // ⇒ 不是 0
    expect(text).not.toContain('0.0%');
  });

  it('下方模块 = 健康度分布 + 任务状态分布 + 项目进度概览 + 逾期里程碑', async () => {
    await render(<Analysis />);

    await expect.poll(() => el('pm-dashboard-health-board')).toBeTruthy();
    expect(el('pm-home-task-status')).toBeTruthy();
    expect(el('pm-dashboard-project-table')).toBeTruthy();
    expect(el('pm-home-overdue-milestones')).toBeTruthy();
    // ⇒ 项目进度表里能看见项目名
    expect(el('pm-dashboard-project-1')?.textContent).toContain('项目一');
  });

  it('⭐ 页面上没有 eCommerce 的字样（总销售额 / 访问量 / 支付笔数 / 成交 …）', async () => {
    await render(<Analysis />);

    const text = document.body.textContent ?? '';
    for (const word of ['总销售额', '访问量', '支付笔数', '成交', '运营活动效果']) {
      expect(text).not.toContain(word);
    }
  });
});
