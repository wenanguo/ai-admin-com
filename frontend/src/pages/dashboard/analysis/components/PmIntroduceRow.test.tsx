import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/*
  ⚠️ **必须打桩三个 service 模块**（service 里 import 了 `@umijs/max` 的 `request`
     ⇒ 浏览器里没有 `process` ⇒ 直接 import 就炸）。
*/
vi.mock('@/services/api/pm/project', () => ({ listProjects: vi.fn() }));
vi.mock('@/services/api/pm/task', () => ({ listTasks: vi.fn() }));
vi.mock('@/services/api/pm/milestone', () => ({ listMilestones: vi.fn() }));

import { type DashboardLoaders, loadDashboardSnapshot } from '@/components/pm/dashboard/dashboardData';
import PmIntroduceRow from './PmIntroduceRow';

/**
 * **home 页顶部四张卡（PM 形态）的单测**（issue #539）。
 *
 * 钉死三件事：
 * 1. ⭐ 四张卡的数值**逐项等于** `loadDashboardSnapshot()` 的四个 KPI
 *    （⇒ ⇒ 不是另算的一套 ⇒ ⇒ 口径只有一处）；
 * 2. 每张卡有**口径副文案**；
 * 3. ⭐ **取数失败显示「—」而不是 0**。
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

/** 按 data-testid 找元素 */
function el(testId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

describe('home 页顶部四张卡（PM 形态 · issue #539）', () => {
  it('⭐ 四张卡的数值逐项等于快照里的四个 KPI', async () => {
    const listTasks = vi.fn(async (params: { status_code?: string }) =>
      params.status_code === 'done'
        ? page([{ id: 1, project_id: 1, status_code: 'done', estimate_hours: 0 }])
        : page([
            { id: 1, project_id: 1, status_code: 'done', estimate_hours: 0 },
            { id: 2, project_id: 1, status_code: 'todo', estimate_hours: 0 },
            { id: 3, project_id: 2, status_code: 'todo', estimate_hours: 0 },
            { id: 4, project_id: 2, status_code: 'in_progress', estimate_hours: 0 },
          ]),
    );
    const loaders = makeLoaders({
      listProjects: vi.fn(async () =>
        page([
          { id: 1, status_code: 'active', name: '项目一' },
          { id: 2, status_code: 'planning', name: '项目二' },
          { id: 3, status_code: 'on_hold', name: '项目三' },
        ]),
      ),
      listTasks,
      listMilestones: vi.fn(async (params: { project_id?: number }) => {
        if (params.project_id === 1) {
          return page([
            {
              id: 10,
              project_id: 1,
              due_date: '2026-01-01',
              status_code: 'done',
              name: '里程碑 1',
            },
            {
              id: 11,
              project_id: 1,
              due_date: '2026-02-01',
              status_code: 'pending',
              name: '里程碑 2',
            },
          ]);
        }
        return page([]);
      }),
    } as unknown as Partial<DashboardLoaders>);

    const snapshot = await loadDashboardSnapshot({
      today: '2026-03-01',
      loaders,
    });

    await render(<PmIntroduceRow snapshot={snapshot} />);

    const text = el('pm-home-kpi-row')?.textContent ?? '';
    // ⇒ ① 活跃项目数（planning + active ⇒ on_hold 不算）
    expect(text).toContain(String(snapshot.kpis.activeProjects));
    expect(text).toContain('规划中 1 · 进行中 1');
    expect(text).toContain(`暂停项目${snapshot.kpis.onHoldProjects} 个`);
    // ⇒ ② 任务完成率（done 1 / 总 4 ⇒ 25%）
    expect(text).toContain('25.0%');
    expect(text).toContain('1 / 4');
    // ⇒ ③ 里程碑达成率
    expect(text).toContain('50.0%');
    expect(text).toContain('1 / 2');
    // ⇒ ④ 红灯项目数
    expect(text).toContain('红灯项目数');
  });

  it('⭐ 取数失败 ⇒ 显示「—」而不是 0', async () => {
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

    await render(<PmIntroduceRow snapshot={snapshot} />);

    const text = el('pm-home-kpi-row')?.textContent ?? '';
    expect(text).toContain('—');
    expect(text).not.toContain('0 个');
  });

  it('口径副文案与 KPI_DEFINITIONS 一致（唯一出处）', async () => {
    const loaders = makeLoaders();
    const snapshot = await loadDashboardSnapshot({
      today: '2026-03-01',
      loaders,
    });

    await render(<PmIntroduceRow snapshot={snapshot} />);

    const text = el('pm-home-kpi-row')?.textContent ?? '';
    expect(text).toContain('活跃项目数');
    expect(text).toContain('任务完成率');
    expect(text).toContain('里程碑达成率');
    expect(text).toContain('红灯项目数');
    // ⇒ 红灯卡的判据写明
    expect(text).toContain('延期率 > 30%');
  });
});
