import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * **视图切换器**（列表 / 看板 / 甘特）的测试（issue #282）。
 *
 * 钉死两件事：
 * 1. **三个选项都在**（少一个 ⇒ 那个视图切不过去）；
 * 2. **点了会回调**（`onChange` 带上被点的那个视图）
 *    ⇒ 这条是「切过去**回得来**」的最小保证：三个视图各挂一个切换器，
 *    切换器本身必须是**通的**。
 */

import { TaskViewSwitcher } from './TaskViewSwitcher';

describe('视图切换器（issue #282）', () => {
  it('三个选项都在，选中项是当前视图', async () => {
    const { container, getByText } = await render(
      <TaskViewSwitcher value="board" onChange={vi.fn()} />,
    );

    // 三个选项
    for (const label of ['列表', '看板', '甘特']) {
      await expect.element(getByText(label)).toBeVisible();
    }

    // 选中项 = 当前视图
    const selected = container.querySelector('.ant-segmented-item-selected');
    expect(selected?.textContent).toBe('看板');
  });

  it('点了某个选项 ⇒ onChange 带上那个视图', async () => {
    const onChange = vi.fn();
    const { getByText } = await render(
      <TaskViewSwitcher value="list" onChange={onChange} />,
    );

    await getByText('甘特').click();

    expect(onChange).toHaveBeenCalledWith('gantt');
  });

  /**
   * **第四个选项 = 树视图**（issue #492）。
   *
   * ⚠️ 前三个选项的**文案一个字都不许改**（e2e 靠它们定位）⇒ 下面的用例
   *    把「列表 / 看板 / 甘特」**逐字**钉住。
   */
  it('四个选项都在（前三个文案不变 + 新增「树」）', async () => {
    const { container } = await render(
      <TaskViewSwitcher value="tree" onChange={vi.fn()} />,
    );

    const labels = Array.from(
      container.querySelectorAll('.ant-segmented-item'),
    ).map((item) => item.textContent);
    expect(labels).toEqual(['列表', '看板', '甘特', '树']);
  });

  it('点了「树」⇒ onChange 带上 tree（切得过去）', async () => {
    const onChange = vi.fn();
    const { getByText } = await render(
      <TaskViewSwitcher value="list" onChange={onChange} />,
    );

    await getByText('树').click();

    expect(onChange).toHaveBeenCalledWith('tree');
  });
});
