import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

import { MilestoneFilterPopover } from './MilestoneFilterPopover';

const baseProps = {
  draft: {},
  onDraftChange: () => {},
  onApply: () => {},
  onReset: () => {},
  statusValueEnum: {
    upcoming: { text: '未开始' },
    in_progress: { text: '进行中' },
  },
};

/**
 * 里程碑列表的筛选面板（issue #294）。
 *
 * ⚠️ **本单最要紧的一条**：面板里**只有状态一个字段**（**不多、不少**）。
 *    `columns/milestone.tsx` 里没标 `search: false` 的字段只有 `name` 与 `status_code`
 *    ⇒ `name` 由关键词覆盖 ⇒ 面板里就只剩状态。
 *    - 多一个字段 ⇒ 筛选范围与改造前不一致（验收第 5 条红）；
 *    - 少一个 ⇒ 原来能筛到的筛不到了。
 */
describe('MilestoneFilterPopover', () => {
  it('点「筛选」后弹出面板，**只有状态一个**筛选项（不多不少）', async () => {
    const { getByTestId } = await render(<MilestoneFilterPopover {...baseProps} />);

    await getByTestId('milestone-filter-button').click();

    await expect.element(getByTestId('milestone-filter-status')).toBeVisible();

    // ⚠️ 只数**字段的包裹 div**（`<div data-testid="milestone-filter-…">`）——
    //    「筛选」「确定」「重置」三个按钮也是这个前缀 ⇒ 不算字段。
    const fieldCount = document.querySelectorAll(
      '[data-testid^="milestone-filter-"]',
    ).length;
    // 1 个字段 + 3 个按钮（筛选 / 确定 / 重置）
    expect(fieldCount).toBe(4);
  });

  it('⚠️ 面板里只有 1 个表单项（不许多、不许少）', async () => {
    const { getByTestId } = await render(<MilestoneFilterPopover {...baseProps} />);

    await getByTestId('milestone-filter-button').click();

    const field = document.querySelector(
      '[data-testid="milestone-filter-status"]',
    );
    expect(field, '筛选面板没打开').toBeTruthy();

    // 面板在 portal 里 ⇒ 从字段往上找它的容器
    const panel = field?.closest('[class*="ant-popover"]');
    expect(panel, '找不到筛选面板的容器').toBeTruthy();

    // ⚠️ antd 的 Form.Item 渲染成 `.ant-form-item` ⇒ 数它就知道有几个字段
    const items = panel?.querySelectorAll('.ant-form-item') ?? [];
    expect(items.length, '面板里的字段不只一个').toBe(1);
  });

  it('面板底部有「重置」与「确定」两个按钮', async () => {
    const { getByTestId } = await render(<MilestoneFilterPopover {...baseProps} />);

    await getByTestId('milestone-filter-button').click();

    await expect.element(getByTestId('milestone-filter-reset')).toBeVisible();
    await expect.element(getByTestId('milestone-filter-apply')).toBeVisible();
  });

  it('点「确定」会调 onApply 并收起面板', async () => {
    const onApply = vi.fn();
    const { getByTestId } = await render(
      <MilestoneFilterPopover {...baseProps} onApply={onApply} />,
    );

    await getByTestId('milestone-filter-button').click();
    await getByTestId('milestone-filter-apply').click();

    expect(onApply).toHaveBeenCalledTimes(1);
    await expect
      .element(getByTestId('milestone-filter-status'))
      .not.toBeVisible();
  });

  it('点「重置」会调 onReset', async () => {
    const onReset = vi.fn();
    const { getByTestId } = await render(
      <MilestoneFilterPopover {...baseProps} onReset={onReset} />,
    );

    await getByTestId('milestone-filter-button').click();
    await getByTestId('milestone-filter-reset').click();

    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('改字段只动草稿（面板不自己生效）', async () => {
    const onDraftChange = vi.fn();
    const { getByTestId } = await render(
      <MilestoneFilterPopover {...baseProps} onDraftChange={onDraftChange} />,
    );

    await getByTestId('milestone-filter-button').click();

    // 打开「状态」下拉（antd 6 的 Select 是 mousedown 打开的）
    const combo = document.querySelector(
      '[data-testid="milestone-filter-status"] input[role="combobox"]',
    );
    expect(combo, '筛选面板里没有「状态」的下拉').toBeTruthy();
    combo?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await vi.waitFor(() => {
      expect(document.querySelector('.ant-select-dropdown')).toBeTruthy();
    });

    const option = document.querySelector('.ant-select-item-option');
    expect(option, '状态下拉里没有候选项').toBeTruthy();
    option?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await vi.waitFor(() => {
      expect(onDraftChange).toHaveBeenCalledWith({
        status_code: 'upcoming',
      });
    });
  });
});
