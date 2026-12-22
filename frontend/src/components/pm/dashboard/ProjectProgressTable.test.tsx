import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import type { DashboardProjectRow } from './dashboardData';
import { ProjectProgressTable } from './ProjectProgressTable';

/**
 * 项目进度概览表的单测（issue #490）。
 *
 * 钉死四件事：
 * 1. 每行一个项目：进度条 · 健康度 · 最近里程碑 · 剩余估时；
 * 2. 点行 ⇒ 回调项目 id（进项目详情）；
 * 3. **表头有一处口径说明**（进度条 / 健康度 / 剩余估时各是什么）；
 * 4. 取数失败 ⇒ 表体是「—」（**不显示 0**）。
 */

/** 按 data-testid 找元素 */
function el(testId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

/** 造一行 */
function row(
  overrides: Partial<DashboardProjectRow> = {},
): DashboardProjectRow {
  return {
    id: 1,
    name: '项目一',
    code: 'P1',
    statusCode: 'active',
    progress: 50,
    taskDone: 1,
    taskTotal: 2,
    health: 'green',
    noSchedule: false,
    delayRate: 0,
    latestMilestoneName: '里程碑 A',
    latestMilestoneDue: '2026-05-01',
    remainingHours: 8,
    ...overrides,
  };
}

describe('项目进度概览表（ProjectProgressTable）', () => {
  afterEach(async () => {
    await cleanup();
  });

  it('渲染进度条、健康度、最近里程碑、剩余估时', async () => {
    await render(
      <ProjectProgressTable rows={[row()]} onOpenProject={() => {}} />,
    );

    await expect
      .poll(() => el('pm-dashboard-project-1')?.textContent ?? '')
      .toContain('项目一');
    expect(el('pm-dashboard-progress-1')).toBeTruthy();
    expect(el('pm-dashboard-health-tag-1')?.textContent).toContain('绿');
    expect(el('pm-dashboard-milestone-1')?.textContent).toContain('里程碑 A');
    expect(el('pm-dashboard-remaining-1')?.textContent).toContain('8');
  });

  it('点行 ⇒ 回调项目 id（进项目详情）', async () => {
    const onOpenProject = vi.fn();
    await render(
      <ProjectProgressTable rows={[row()]} onOpenProject={onOpenProject} />,
    );

    await expect.poll(() => el('pm-dashboard-project-1')).toBeTruthy();
    el('pm-dashboard-project-1')?.click();

    expect(onOpenProject).toHaveBeenCalledWith(1);
  });

  it('表头有一处口径说明', async () => {
    await render(
      <ProjectProgressTable rows={[row()]} onOpenProject={() => {}} />,
    );

    const calibration = el('pm-dashboard-table-calibration')?.textContent ?? '';
    expect(calibration).toContain('按 project_id 的口径');
    expect(calibration).toContain('剩余估时');
  });

  it('取数失败 ⇒ 表体是「—」（不显示 0）', async () => {
    await render(
      <ProjectProgressTable rows={[]} onOpenProject={() => {}} failed />,
    );

    await expect
      .poll(() => el('pm-dashboard-project-table')?.textContent ?? '')
      .toContain('—');
  });
});
