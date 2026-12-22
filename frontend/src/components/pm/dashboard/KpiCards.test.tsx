import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { KpiCards } from './KpiCards';

/**
 * KPI 卡的单测（issue #490）。
 *
 * 钉死三件事：
 * 1. **四张卡**都有标题 + **口径小字**（口径不许散落在组件里 ⇒ 文案来自 `KPI_DEFINITIONS`）；
 * 2. 取数失败 ⇒ 显示「—」（**不显示 0**）；
 * 3. 副文案（暂停 N 个）挂在对应那张卡上。
 */

/** 按 data-testid 找元素 */
function el(testId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

describe('工作台的 KPI 卡（KpiCards）', () => {
  afterEach(async () => {
    await cleanup();
  });

  it('四张卡都有口径小字（口径说明写在界面上）', async () => {
    await render(
      <KpiCards
        items={[
          { key: 'activeProjects', value: '3', sub: '暂停 1 个' },
          { key: 'taskCompletion', value: '42.9%' },
          { key: 'milestoneAchievement', value: '50.0%' },
          { key: 'redProjects', value: '1' },
        ]}
      />,
    );

    await expect
      .poll(() => el('pm-dashboard-kpis')?.children.length ?? 0)
      .toBe(4);

    for (const key of [
      'activeProjects',
      'taskCompletion',
      'milestoneAchievement',
      'redProjects',
    ]) {
      const caliber = el(`pm-dashboard-kpi-caliber-${key}`);
      expect(caliber?.textContent?.length ?? 0).toBeGreaterThan(0);
    }
  });

  it('取数失败显示「—」（不显示 0）', async () => {
    await render(
      <KpiCards
        items={[
          { key: 'activeProjects', value: '0', failed: true },
          { key: 'taskCompletion', value: '0.0%', failed: true },
          { key: 'milestoneAchievement', value: '0.0%' },
          { key: 'redProjects', value: '0' },
        ]}
      />,
    );

    await expect
      .poll(() => el('pm-dashboard-kpi-activeProjects')?.textContent ?? '')
      .toContain('—');
    expect(el('pm-dashboard-kpi-taskCompletion')?.textContent).toContain('—');
    // ⇒ 其它卡照常出数
    expect(el('pm-dashboard-kpi-redProjects')?.textContent).toContain('0');
  });

  it('副文案（暂停 N 个）挂在活跃项目数那张卡上', async () => {
    await render(
      <KpiCards
        items={[{ key: 'activeProjects', value: '3', sub: '暂停 2 个' }]}
      />,
    );

    await expect
      .poll(() => el('pm-dashboard-kpi-sub-activeProjects')?.textContent ?? '')
      .toContain('暂停 2 个');
  });
});
