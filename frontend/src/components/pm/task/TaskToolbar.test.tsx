import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

const mocks = vi.hoisted(() => ({ listUsers: vi.fn() }));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import { TaskToolbar } from './TaskToolbar';

const baseProps = {
  keyword: '',
  onKeywordChange: () => {},
  onQuery: () => {},
  onClearKeyword: () => {},
  draft: {},
  onDraftChange: () => {},
  onApplyFilters: () => {},
  onResetFilters: () => {},
  statusValueEnum: { doing: { text: '进行中' } },
  priorityValueEnum: { high: { text: '高' } },
  typeValueEnum: { feature: { text: '需求' } },
  projectOptions: [{ label: '项目一', value: 1 }],
};

describe('TaskToolbar', () => {
  it('点「查询」触发查询', async () => {
    const onQuery = vi.fn();
    const { getByTestId } = await render(
      <TaskToolbar {...baseProps} onQuery={onQuery} />,
    );

    await getByTestId('task-query-button').click();

    expect(onQuery).toHaveBeenCalledTimes(1);
  });

  it('在搜索框里回车等同于点「查询」', async () => {
    const onQuery = vi.fn();
    const { getByTestId } = await render(
      <TaskToolbar {...baseProps} onQuery={onQuery} />,
    );

    const input = getByTestId('task-search-input').element();
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );

    await vi.waitFor(() => {
      expect(onQuery).toHaveBeenCalledTimes(1);
    });
  });

  it('点搜索框的「×」会清掉关键词（含已生效的）', async () => {
    const onClearKeyword = vi.fn();
    const { getByRole } = await render(
      <TaskToolbar {...baseProps} keyword="部署" onClearKeyword={onClearKeyword} />,
    );

    await getByRole('button', { name: 'Clear' }).click();

    await vi.waitFor(() => {
      expect(onClearKeyword).toHaveBeenCalledTimes(1);
    });
  });

  it('点「筛选」弹出筛选面板', async () => {
    const { getByTestId } = await render(<TaskToolbar {...baseProps} />);

    await getByTestId('task-filter-button').click();

    await expect.element(getByTestId('filter-status')).toBeVisible();
  });
});
