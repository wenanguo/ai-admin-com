import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

const mocks = vi.hoisted(() => ({ listUsers: vi.fn() }));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import { searchAssigneeOptions, TaskFilterPopover } from './TaskFilterPopover';

const baseProps = {
  draft: {},
  onDraftChange: () => {},
  onApply: () => {},
  onReset: () => {},
  statusValueEnum: { doing: { text: '进行中' }, done: { text: '已完成' } },
  priorityValueEnum: { high: { text: '高' } },
  typeValueEnum: { feature: { text: '需求' } },
  projectOptions: [{ label: '项目一', value: 1 }],
};

describe('TaskFilterPopover', () => {
  beforeEach(() => {
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
  });

  it('点「筛选」后弹出面板，五个筛选项都在', async () => {
    const { getByTestId } = await render(<TaskFilterPopover {...baseProps} />);

    await getByTestId('task-filter-button').click();

    await expect.element(getByTestId('filter-status')).toBeVisible();
    await expect.element(getByTestId('filter-priority')).toBeVisible();
    await expect.element(getByTestId('filter-type')).toBeVisible();
    await expect.element(getByTestId('filter-project')).toBeVisible();
    await expect.element(getByTestId('filter-assignee')).toBeVisible();
  });

  it('面板底部有「重置」与「确定」两个按钮', async () => {
    const { getByTestId } = await render(<TaskFilterPopover {...baseProps} />);

    await getByTestId('task-filter-button').click();

    await expect.element(getByTestId('filter-reset')).toBeVisible();
    await expect.element(getByTestId('filter-apply')).toBeVisible();
  });

  it('点「确定」会调 onApply 并收起面板', async () => {
    const onApply = vi.fn();
    const { getByTestId } = await render(
      <TaskFilterPopover {...baseProps} onApply={onApply} />,
    );

    await getByTestId('task-filter-button').click();
    await getByTestId('filter-apply').click();

    expect(onApply).toHaveBeenCalledTimes(1);
    await expect.element(getByTestId('filter-status')).not.toBeVisible();
  });

  it('点「重置」会调 onReset', async () => {
    const onReset = vi.fn();
    const { getByTestId } = await render(
      <TaskFilterPopover {...baseProps} onReset={onReset} />,
    );

    await getByTestId('task-filter-button').click();
    await getByTestId('filter-reset').click();

    expect(onReset).toHaveBeenCalledTimes(1);
  });
});

describe('searchAssigneeOptions', () => {
  it('远程搜索失败时返回空候选（没有 module_system:user:query 权限的情形）', async () => {
    mocks.listUsers.mockRejectedValue(new Error('403'));

    await expect(searchAssigneeOptions('张')).resolves.toEqual([]);
  });

  it('成功时返回 {label, value} 候选', async () => {
    mocks.listUsers.mockResolvedValue({
      data: { items: [{ id: 3, name: '李四' }] },
    });

    await expect(searchAssigneeOptions('')).resolves.toEqual([
      { label: '李四', value: 3 },
    ]);
  });
});
