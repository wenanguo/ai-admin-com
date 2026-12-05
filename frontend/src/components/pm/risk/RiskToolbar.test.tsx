import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * ⚠️ 必须 mock 掉用户 service：
 * `RiskFilterPopover` → `../columns/assigneeOptions` → 用户 service → `@umijs/max`
 * ⇒ 真实模块把 picomatch/readdirp 拖进浏览器包 ⇒ browser 模式下 `process is not defined`。
 */
const mocks = vi.hoisted(() => ({ listUsers: vi.fn() }));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import { RiskToolbar } from './RiskToolbar';

const baseProps = {
  keyword: '',
  onKeywordChange: () => {},
  onQuery: () => {},
  onClearKeyword: () => {},
  draft: {},
  onDraftChange: () => {},
  onApplyFilters: () => {},
  onResetFilters: () => {},
  projectOptions: [{ label: 'AIPM 核心项目', value: 1 }],
  categoryValueEnum: { schedule: { text: '进度' } },
  statusValueEnum: { identified: { text: '已识别' } },
};

/**
 * 风险列表的工具栏（issue #295）。
 *
 * 钉死工具栏的三个控件与它们的**生效时机**：
 * - 「查询」/ 回车 ⇒ 走 `onQuery`（关键词这时才生效）；
 * - 搜索框的「×」⇒ 走 `onClearKeyword`（**连已生效的**关键词一起清）；
 * - 「筛选」⇒ 弹出筛选面板。
 */
describe('RiskToolbar', () => {
  beforeEach(() => {
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
  });

  it('点「查询」触发查询', async () => {
    const onQuery = vi.fn();
    const { getByTestId } = await render(
      <RiskToolbar {...baseProps} onQuery={onQuery} />,
    );

    await getByTestId('risk-query-button').click();

    expect(onQuery).toHaveBeenCalledTimes(1);
  });

  it('在搜索框里回车等同于点「查询」', async () => {
    const onQuery = vi.fn();
    const { getByTestId } = await render(
      <RiskToolbar {...baseProps} onQuery={onQuery} />,
    );

    const input = getByTestId('risk-search-input').element();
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
      <RiskToolbar
        {...baseProps}
        keyword="交付延期"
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
    const { getByTestId } = await render(<RiskToolbar {...baseProps} />);

    await getByTestId('risk-filter-button').click();

    await expect.element(getByTestId('risk-filter-status')).toBeVisible();
  });
});
