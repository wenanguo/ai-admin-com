import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';

/*
  ⚠️ `@umijs/max` 的 `history`（点行进详情用）⇒ 打桩，
     否则浏览器里会拖进真的 umi 运行时（没有 `process` ⇒ 炸）。
*/
const mocks = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('@umijs/max', () => ({ history: { push: mocks.push } }));

import type { DashboardSnapshot } from './dashboardData';
import { Workspace } from './Workspace';

/**
 * 工作台页面的单测（issue #490）。
 *
 * 钉死四件事：
 * 1. 四张 KPI 卡的**数值**（含比率的百分比形态）；
 * 2. **活跃项目数 = 明细表的行数**（自洽）；
 * 3. 取数失败 ⇒ 顶部**一条**提示 + 对应卡显示「—」（**不显示 0**）；
 * 4. 点行 ⇒ 进项目详情（`/pm/project/:id`）。
 */

/** 按 data-testid 找元素 */
function el(testId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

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
      {
        id: 2,
        name: '项目二',
        code: 'P2',
        statusCode: 'planning',
        progress: 0,
        taskDone: 0,
        taskTotal: 0,
        health: 'green',
        noSchedule: true,
        delayRate: 0,
        latestMilestoneName: null,
        latestMilestoneDue: null,
        remainingHours: 0,
      },
    ],
    health: { green: 1, yellow: 0, red: 1, unknown: 0 },
    // ⭐ issue #539：home 页用的分布 / 清单（快照的一部分 ⇒ 这里给空值）
    projectStatusCounts: [],
    taskStatusCounts: [],
    milestoneStatusCounts: [],
    overdueMilestones: [],
    errors: [],
    truncated: false,
    ...overrides,
  };
}

describe('PM 工作台（Workspace）', () => {
  afterEach(async () => {
    await cleanup();
    mocks.push.mockClear();
  });

  it('四张 KPI 卡的数值按快照渲染（比率是百分比）', async () => {
    await render(<Workspace load={async () => snapshot()} />);

    await expect
      .poll(() => el('pm-dashboard-kpi-activeProjects')?.textContent ?? '')
      .toContain('2');
    expect(el('pm-dashboard-kpi-taskCompletion')?.textContent).toContain(
      '75.0%',
    );
    expect(el('pm-dashboard-kpi-milestoneAchievement')?.textContent).toContain(
      '50.0%',
    );
    expect(el('pm-dashboard-kpi-redProjects')?.textContent).toContain('1');
    // ⇒ 副文案：暂停 N 个
    expect(el('pm-dashboard-kpi-sub-activeProjects')?.textContent).toContain(
      '暂停 1 个',
    );
  });

  it('活跃项目数 = 明细表行数（自洽）', async () => {
    await render(<Workspace load={async () => snapshot()} />);

    await expect
      .poll(() => el('pm-dashboard-project-1')?.textContent ?? '')
      .toContain('项目一');
    expect(el('pm-dashboard-project-2')?.textContent).toContain('项目二');
    expect(el('pm-dashboard-project-3')).toBeNull();
  });

  it('取数失败 ⇒ 顶部一条提示 + 对应卡显示「—」', async () => {
    await render(
      <Workspace
        load={async () =>
          snapshot({
            errors: ['任务统计加载失败'],
            kpis: {
              activeProjects: 2,
              onHoldProjects: 1,
              taskCompletion: null,
              milestoneAchievement: { done: 1, due: 2, rate: 0.5 },
              redProjects: 1,
            },
          })
        }
      />,
    );

    await expect
      .poll(() => el('pm-dashboard-error')?.textContent ?? '')
      .toContain('任务统计加载失败');
    expect(el('pm-dashboard-kpi-taskCompletion')?.textContent).toContain('—');
    // ⇒ 只提示一条
    expect(
      document.querySelectorAll('[data-testid="pm-dashboard-error"]'),
    ).toHaveLength(1);
  });

  it('点行 ⇒ 进项目详情', async () => {
    await render(<Workspace load={async () => snapshot()} />);

    await expect.poll(() => el('pm-dashboard-project-1')).toBeTruthy();
    el('pm-dashboard-project-1')?.click();

    expect(mocks.push).toHaveBeenCalledWith('/pm/project/1');
  });
});
