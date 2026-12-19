import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';

// service 打桩（用例自己传 `load`）——不打桩的话会把真的 @umijs/max 拖进浏览器里
vi.mock('@/services/api/pm/meStats', () => ({
  getMyStats: vi.fn(),
}));

import { MyStatsCards } from './MyStatsCards';

/**
 * 「我的统计」数据卡区的单测（issue #435）。
 *
 * 钉死三件事：
 * 1. 三个数**按后端返回的渲染**（不多不少，就这三张卡）；
 * 2. ⭐ **`ai_used` 照常显示这张卡**（后端硬编码 0 ⇒ 值就是 0）
 *    —— 前端**不许**自己算一个 AI 次数糊上去；
 * 3. 取不到数据 ⇒ 显示 `-` 的空态（不白屏、不报错）。
 */

/** 按 data-testid 找元素（vitest-browser-react 的 locator 不是 DOM 元素） */
function el(testId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

describe('「我的统计」数据卡区（issue #435）', () => {
  afterEach(async () => {
    await cleanup();
  });

  it('三个数按后端返回的渲染', async () => {
    const load = vi.fn().mockResolvedValue({
      data: { active_tasks: 3, week_done: 5, ai_used: 0 },
    });

    await render(<MyStatsCards load={load} />);

    await expect
      .poll(() => el('my-stats-active_tasks')?.textContent ?? '')
      .toContain('3');
    expect(el('my-stats-week_done')?.textContent).toContain('5');
    // ⚠️ `ai_used` = 0：**卡在**、值就是 0（不是前端算的）
    expect(el('my-stats-ai_used')?.textContent).toContain('0');
    expect(el('my-stats-ai_used')?.textContent).toContain('AI 使用次数');
  });

  it('取不到数据时显示空态(不白屏)', async () => {
    const load = vi.fn().mockRejectedValue(new Error('boom'));

    await render(<MyStatsCards load={load} />);

    await expect
      .poll(() => el('my-stats-active_tasks')?.textContent ?? '')
      .toContain('-');
    expect(el('my-stats-week_done')?.textContent).toContain('-');
    expect(el('my-stats-ai_used')?.textContent).toContain('-');
  });

  it('只有三张卡(不多不少)', async () => {
    const load = vi.fn().mockResolvedValue({
      data: { active_tasks: 0, week_done: 0, ai_used: 0 },
    });

    await render(<MyStatsCards load={load} />);

    await expect
      .poll(() => el('my-stats')?.children.length ?? 0)
      .toBe(3);
  });
});
