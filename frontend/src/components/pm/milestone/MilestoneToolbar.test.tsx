import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

import { MilestoneToolbar } from './MilestoneToolbar';

const baseProps = {
  keyword: '',
  onKeywordChange: () => {},
  onQuery: () => {},
  onClearKeyword: () => {},
  draft: {},
  onDraftChange: () => {},
  onApplyFilters: () => {},
  onResetFilters: () => {},
  statusValueEnum: { in_progress: { text: '进行中' } },
};

/**
 * 里程碑列表的工具栏（issue #294）。
 *
 * 钉死工具栏的三个控件与它们的**生效时机**：
 * - 「查询」/ 回车 ⇒ 走 `onQuery`（关键词这时才生效）；
 * - 搜索框的「×」⇒ 走 `onClearKeyword`（**连已生效的**关键词一起清）；
 * - 「筛选」⇒ 弹出筛选面板。
 */
describe('MilestoneToolbar', () => {
  it('点「查询」触发查询', async () => {
    const onQuery = vi.fn();
    const { getByTestId } = await render(
      <MilestoneToolbar {...baseProps} onQuery={onQuery} />,
    );

    await getByTestId('milestone-query-button').click();

    expect(onQuery).toHaveBeenCalledTimes(1);
  });

  it('在搜索框里回车等同于点「查询」', async () => {
    const onQuery = vi.fn();
    const { getByTestId } = await render(
      <MilestoneToolbar {...baseProps} onQuery={onQuery} />,
    );

    const input = getByTestId('milestone-search-input').element();
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );

    await vi.waitFor(() => {
      expect(onQuery).toHaveBeenCalledTimes(1);
    });
  });

  it('点搜索框的「×」会清掉关键词（含已生效的）', async () => {
    const onClearKeyword = vi.fn();
    const { getByTestId } = await render(
      <MilestoneToolbar
        {...baseProps}
        keyword="上线"
        onClearKeyword={onClearKeyword}
      />,
    );

    // ⚠️ **用 class 定位，不用 aria-label**：antd 清除按钮的 aria-label
    //    跟着界面语言走（en 是「Clear」、zh-CN 是「清除」）⇒ 写死文案会误伤。
    const clearIcon = document.querySelector('.ant-input-clear-icon');
    expect(clearIcon, '搜索框没有清除按钮').toBeTruthy();
    clearIcon?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await vi.waitFor(() => {
      expect(onClearKeyword).toHaveBeenCalledTimes(1);
    });
  });

  it('点「筛选」弹出筛选面板', async () => {
    const { getByTestId } = await render(<MilestoneToolbar {...baseProps} />);

    await getByTestId('milestone-filter-button').click();

    await expect.element(getByTestId('milestone-filter-status')).toBeVisible();
  });
});
