import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';
import { HealthBoard } from './HealthBoard';

/**
 * 健康度分布板的单测（issue #490）。
 *
 * 钉死三件事：
 * 1. 三档（红 / 黄 / 绿）的**计数**都渲染出来；
 * 2. **分档规则写界面上**（口径说明不许只在代码里）；
 * 3. 取数失败 ⇒ 整块显示「—」（**不显示 0**）。
 */

/** 按 data-testid 找元素 */
function el(testId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

describe('健康度分布板（HealthBoard）', () => {
  afterEach(async () => {
    await cleanup();
  });

  it('三档的计数都渲染出来', async () => {
    await render(
      <HealthBoard counts={{ green: 3, yellow: 1, red: 2, unknown: 0 }} />,
    );

    await expect
      .poll(() => el('pm-dashboard-health-red')?.textContent ?? '')
      .toContain('2');
    expect(el('pm-dashboard-health-yellow')?.textContent).toContain('1');
    expect(el('pm-dashboard-health-green')?.textContent).toContain('3');
  });

  it('分档规则写在界面上', async () => {
    await render(
      <HealthBoard counts={{ green: 0, yellow: 0, red: 0, unknown: 0 }} />,
    );

    const rules = el('pm-dashboard-health-rules')?.textContent ?? '';
    expect(rules).toContain('30%');
    expect(rules).toContain('延期率');
  });

  it('取数失败 ⇒ 显示「—」（不显示 0）', async () => {
    await render(
      <HealthBoard
        counts={{ green: 0, yellow: 0, red: 0, unknown: 0 }}
        failed
      />,
    );

    await expect
      .poll(() => el('pm-dashboard-health-failed')?.textContent ?? '')
      .toContain('—');
  });
});
