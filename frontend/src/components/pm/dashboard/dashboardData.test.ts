import { describe, expect, it, vi } from 'vitest';

/*
  ⚠️ **必须打桩三个 service 模块**（不是打桩 @umijs/max）：
     service 里 import 了 `@umijs/max` 的 `request` ⇒ 浏览器里没有 `process`
     ⇒ 直接 import 就炸（`ReferenceError: process is not defined`）。
     下面只打桩**用到的函数**，类型靠 `as never` 绕开。
*/
vi.mock('@/services/api/pm/project', () => ({ listProjects: vi.fn() }));
vi.mock('@/services/api/pm/task', () => ({ listTasks: vi.fn() }));
vi.mock('@/services/api/pm/milestone', () => ({ listMilestones: vi.fn() }));

import { type DashboardLoaders, loadDashboardSnapshot } from './dashboardData';

/**
 * **工作台数据装配的单测**（issue #490）。
 *
 * 钉死六件事：
 * 1. **活跃项目数** = `planning` + `active`（**`on_hold` 不算** ⇒ 另给「暂停 N 个」）；
 * 2. **任务完成率** = 两次 list 各取 `total`（**精确、不抽样**）；
 * 3. **里程碑按 `project_id` 取**且**把页翻完**（`has_next` 判定）；
 * 4. **红灯项目数** = 健康度判红的项目数（**不是**「有 at_risk 字段的项目数」）；
 * 5. **取数失败 ⇒ 该指标为 `null`**（界面显示「—」）⇒ **不显示 0**；
 * 6. 明细行的进度 / 剩余估时按 **`project_id` 分组**（与工作台 KPI 的全局口径**不同**）。
 */

/** 造一个分页信封 */
function page<T>(
  items: T[],
  options: { total?: number; hasNext?: boolean } = {},
) {
  return {
    code: 200,
    msg: 'ok',
    success: true,
    status_code: 200,
    data: {
      items,
      total: options.total ?? items.length,
      page_no: 1,
      page_size: 100,
      has_next: options.hasNext ?? false,
    },
  };
}

/** 项目（只写关心的字段） */
function project(
  id: number,
  statusCode: string,
  name = `项目 ${id}`,
): { id: number; status_code: string; name: string; code: string } {
  return { id, status_code: statusCode, name, code: `P${id}` };
}

/** 任务 */
function task(
  id: number,
  projectId: number,
  statusCode: string,
  estimateHours = 0,
): {
  id: number;
  project_id: number;
  status_code: string;
  estimate_hours: number;
} {
  return {
    id,
    project_id: projectId,
    status_code: statusCode,
    estimate_hours: estimateHours,
  };
}

/** 里程碑 */
function milestone(
  id: number,
  projectId: number,
  dueDate: string | null,
  statusCode: string,
): {
  id: number;
  project_id: number;
  due_date: string | null;
  status_code: string;
  name: string;
} {
  return {
    id,
    project_id: projectId,
    due_date: dueDate,
    status_code: statusCode,
    name: `里程碑 ${id}`,
  };
}

/** 造一套取数函数 */
function makeLoaders(
  overrides: Partial<DashboardLoaders> = {},
): DashboardLoaders {
  return {
    listProjects: vi.fn(async () => page([])),
    listTasks: vi.fn(async () => page([])),
    listMilestones: vi.fn(async () => page([])),
    ...overrides,
  } as unknown as DashboardLoaders;
}

describe('工作台数据装配（loadDashboardSnapshot）', () => {
  it('活跃项目数 = planning + active（on_hold 不算，另给暂停数）', async () => {
    const loaders = makeLoaders({
      listProjects: vi.fn(async () =>
        page([
          project(1, 'planning'),
          project(2, 'active'),
          project(3, 'on_hold'),
          project(4, 'completed'),
        ]),
      ),
    } as unknown as Partial<DashboardLoaders>);

    const snapshot = await loadDashboardSnapshot({
      today: '2026-03-01',
      loaders,
    });

    expect(snapshot.kpis.activeProjects).toBe(2);
    expect(snapshot.kpis.onHoldProjects).toBe(1);
    // ⇒ 明细表只列活跃项目 ⇒ 行数 = 活跃项目数（自洽）
    expect(snapshot.rows.map((row) => row.id)).toEqual([1, 2]);
  });

  it('任务完成率 = 两次 list 各取的 total（精确，不抽样）', async () => {
    const listTasks = vi.fn(async (params: { status_code?: string }) =>
      params.status_code === 'done'
        ? page([task(1, 1, 'done')])
        : page([
            task(1, 1, 'done'),
            task(2, 1, 'todo'),
            task(3, 2, 'todo'),
            task(4, 2, 'in_progress'),
          ]),
    );
    const loaders = makeLoaders({
      listProjects: vi.fn(async () => page([project(1, 'active')])),
      listTasks,
    } as unknown as Partial<DashboardLoaders>);

    const snapshot = await loadDashboardSnapshot({
      today: '2026-03-01',
      loaders,
    });

    expect(snapshot.kpis.taskCompletion?.total).toBe(4);
    expect(snapshot.kpis.taskCompletion?.done).toBe(1);
    expect(snapshot.kpis.taskCompletion?.rate).toBeCloseTo(0.25);
  });

  it('里程碑按 project_id 取，且把页翻完（has_next 判定）', async () => {
    const listMilestones = vi.fn(
      async (params: { project_id?: number; page_no?: number }) => {
        if (params.project_id !== 1) return page([]);
        // 第 1 页：1 条，还有下一页；第 2 页：最后 1 条
        if (params.page_no === 1) {
          return page([milestone(1, 1, '2026-01-01', 'done')], {
            hasNext: true,
          });
        }
        return page([milestone(2, 1, '2026-02-01', 'pending')]);
      },
    );
    const loaders = makeLoaders({
      listProjects: vi.fn(async () => page([project(1, 'active')])),
      listMilestones,
    } as unknown as Partial<DashboardLoaders>);

    const snapshot = await loadDashboardSnapshot({
      today: '2026-03-01',
      loaders,
    });

    expect(listMilestones).toHaveBeenCalledWith(
      expect.objectContaining({ project_id: 1 }),
    );
    // ⇒ 两页都取到了 ⇒ 延期率分母 = 2
    expect(snapshot.kpis.milestoneAchievement?.due).toBe(2);
    expect(snapshot.kpis.milestoneAchievement?.done).toBe(1);
  });

  it('红灯项目数 = 健康度判红的项目数（超期 3 天未完成）', async () => {
    const loaders = makeLoaders({
      listProjects: vi.fn(async () =>
        page([
          project(1, 'active'),
          project(2, 'active'),
          project(3, 'active'),
        ]),
      ),
      listMilestones: vi.fn(async (params: { project_id?: number }) => {
        if (params.project_id === 1) {
          // 逾期 28 天 ⇒ 红
          return page([milestone(1, 1, '2026-02-01', 'pending')]);
        }
        if (params.project_id === 2) {
          // 4 个到期里程碑、1 个逾期 1 天 ⇒ 延期率 25% ⇒ 黄（未到 3 天宽限）
          return page([
            milestone(20, 2, '2026-01-01', 'done'),
            milestone(21, 2, '2026-01-02', 'done'),
            milestone(22, 2, '2026-01-03', 'done'),
            milestone(23, 2, '2026-02-28', 'pending'),
          ]);
        }
        return page([milestone(3, 3, '2026-01-01', 'done')]);
      }),
    } as unknown as Partial<DashboardLoaders>);

    const snapshot = await loadDashboardSnapshot({
      today: '2026-03-01',
      loaders,
    });

    expect(snapshot.kpis.redProjects).toBe(1);
    expect(snapshot.health.red).toBe(1);
    expect(snapshot.health.yellow).toBe(1);
    expect(snapshot.health.green).toBe(1);
  });

  it('明细行：进度与剩余估时按 project_id 分组（未完成任务的估时之和）', async () => {
    const loaders = makeLoaders({
      listProjects: vi.fn(async () => page([project(1, 'active')])),
      listTasks: vi.fn(async () =>
        page([
          task(1, 1, 'done', 5),
          task(2, 1, 'todo', 3),
          task(3, 2, 'todo', 8),
        ]),
      ),
    } as unknown as Partial<DashboardLoaders>);

    const snapshot = await loadDashboardSnapshot({
      today: '2026-03-01',
      loaders,
    });

    const row = snapshot.rows[0];
    expect(row.taskTotal).toBe(2); // 项目 2 的任务不算进项目 1
    expect(row.taskDone).toBe(1);
    expect(row.progress).toBe(50);
    expect(row.remainingHours).toBe(3); // 只算未完成的
  });

  it('取数失败 ⇒ 该指标为 null（界面显示「—」）+ errors 里有一条', async () => {
    const loaders = makeLoaders({
      listProjects: vi.fn(async () => page([project(1, 'active')])),
      listTasks: vi.fn(async () => {
        throw new Error('boom');
      }),
    } as unknown as Partial<DashboardLoaders>);

    const snapshot = await loadDashboardSnapshot({
      today: '2026-03-01',
      loaders,
    });

    expect(snapshot.kpis.taskCompletion).toBeNull();
    expect(snapshot.errors).toContain('任务统计加载失败');
    // ⇒ 其余指标照常出数
    expect(snapshot.kpis.activeProjects).toBe(1);
  });

  it('项目列表失败 ⇒ 活跃项目数为 null（不显示 0）', async () => {
    const loaders = makeLoaders({
      listProjects: vi.fn(async () => {
        throw new Error('boom');
      }),
    } as unknown as Partial<DashboardLoaders>);

    const snapshot = await loadDashboardSnapshot({
      today: '2026-03-01',
      loaders,
    });

    expect(snapshot.kpis.activeProjects).toBeNull();
    expect(snapshot.errors).toContain('项目列表加载失败');
  });

  it('里程碑取数失败 ⇒ 里程碑达成率与红灯数为 null（不假装是 0）', async () => {    const loaders = makeLoaders({
      listProjects: vi.fn(async () => page([project(1, 'active')])),
      listMilestones: vi.fn(async () => {
        throw new Error('boom');
      }),
    } as unknown as Partial<DashboardLoaders>);

    const snapshot = await loadDashboardSnapshot({
      today: '2026-03-01',
      loaders,
    });

    expect(snapshot.kpis.milestoneAchievement).toBeNull();
    expect(snapshot.kpis.redProjects).toBeNull();
    expect(snapshot.errors).toContain('部分项目的里程碑加载失败');
  });

  it('⭐ 状态分布按状态码计数（issue #539 ⇒ home 页的分布图）', async () => {
    const loaders = makeLoaders({
      listProjects: vi.fn(async () =>
        page([
          project(1, 'active'),
          project(2, 'planning'),
          project(3, 'on_hold'),
          project(4, 'active'),
        ]),
      ),
      listTasks: vi.fn(async () =>
        page([
          task(1, 1, 'done'),
          task(2, 1, 'todo'),
          task(3, 2, 'done'),
          task(4, 2, 'in_progress'),
          task(5, 2, 'todo'),
        ]),
      ),
      listMilestones: vi.fn(async (params: { project_id?: number }) =>
        params.project_id === 1
          ? page([
              milestone(1, 1, '2026-01-01', 'done'),
              milestone(2, 1, '2026-02-01', 'pending'),
            ])
          : page([]),
      ),
    } as unknown as Partial<DashboardLoaders>);

    const snapshot = await loadDashboardSnapshot({
      today: '2026-03-01',
      loaders,
    });

    // ⇒ 项目状态分布（含暂停 / 非活跃）
    expect(snapshot.projectStatusCounts).toEqual([
      { code: 'active', count: 2 },
      { code: 'on_hold', count: 1 },
      { code: 'planning', count: 1 },
    ]);
    // ⇒ 任务状态分布
    expect(snapshot.taskStatusCounts).toEqual([
      { code: 'done', count: 2 },
      { code: 'todo', count: 2 },
      { code: 'in_progress', count: 1 },
    ]);
    // ⇒ 里程碑状态分布（只算活跃项目的）
    expect(snapshot.milestoneStatusCounts).toEqual([
      { code: 'done', count: 1 },
      { code: 'pending', count: 1 },
    ]);
  });

  it('⭐ 逾期里程碑清单 = 到期未完成（宽限 0 的集合）且按逾期天数倒序', async () => {
    const loaders = makeLoaders({
      listProjects: vi.fn(async () =>
        page([project(1, 'active'), project(2, 'active')]),
      ),
      listMilestones: vi.fn(async (params: { project_id?: number }) => {
        if (params.project_id === 1) {
          return page([
            // 逾期 28 天
            milestone(1, 1, '2026-02-01', 'pending'),
            // 已完成 ⇒ 不算逾期
            milestone(2, 1, '2026-01-01', 'done'),
          ]);
        }
        // 逾期 2 天（还没到 3 天宽限 ⇒ 仍然算「到期未完成」）
        return page([milestone(3, 2, '2026-02-27', 'pending')]);
      }),
    } as unknown as Partial<DashboardLoaders>);

    const snapshot = await loadDashboardSnapshot({
      today: '2026-03-01',
      loaders,
    });

    expect(snapshot.overdueMilestones).toHaveLength(2);
    expect(snapshot.overdueMilestones[0]).toMatchObject({
      projectId: 1,
      milestoneName: '里程碑 1',
      dueDate: '2026-02-01',
      overdueDays: 28,
    });
    expect(snapshot.overdueMilestones[1]).toMatchObject({
      projectId: 2,
      overdueDays: 2,
    });
  });
});
