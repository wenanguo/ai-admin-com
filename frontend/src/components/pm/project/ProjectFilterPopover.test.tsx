import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

const mocks = vi.hoisted(() => ({ listUsers: vi.fn() }));

vi.mock('@/services/api/system/user', () => ({
  listUsers: mocks.listUsers,
}));

import { ProjectFilterPopover, searchOwnerOptions } from './ProjectFilterPopover';

const baseProps = {
  draft: {},
  onDraftChange: () => {},
  onApply: () => {},
  onReset: () => {},
  statusValueEnum: { planning: { text: '规划中' }, active: { text: '进行中' } },
  priorityValueEnum: { P1: { text: '高' } },
};

describe('ProjectFilterPopover', () => {
  beforeEach(() => {
    mocks.listUsers.mockResolvedValue({ data: { items: [] } });
  });

  it('点「筛选」后弹出面板，**四个**筛选项都在（不多不少）', async () => {
    const { getByTestId } = await render(<ProjectFilterPopover {...baseProps} />);

    await getByTestId('project-filter-button').click();

    await expect.element(getByTestId('project-filter-status')).toBeVisible();
    await expect.element(getByTestId('project-filter-priority')).toBeVisible();
    await expect.element(getByTestId('project-filter-owner')).toBeVisible();
    await expect.element(getByTestId('project-filter-code')).toBeVisible();
  });

  it('面板底部有「重置」与「确定」两个按钮', async () => {
    const { getByTestId } = await render(<ProjectFilterPopover {...baseProps} />);

    await getByTestId('project-filter-button').click();

    await expect.element(getByTestId('project-filter-reset')).toBeVisible();
    await expect.element(getByTestId('project-filter-apply')).toBeVisible();
  });

  it('点「确定」会调 onApply 并收起面板', async () => {
    const onApply = vi.fn();
    const { getByTestId } = await render(
      <ProjectFilterPopover {...baseProps} onApply={onApply} />,
    );

    await getByTestId('project-filter-button').click();
    await getByTestId('project-filter-apply').click();

    expect(onApply).toHaveBeenCalledTimes(1);
    await expect.element(getByTestId('project-filter-status')).not.toBeVisible();
  });

  it('点「重置」会调 onReset', async () => {
    const onReset = vi.fn();
    const { getByTestId } = await render(
      <ProjectFilterPopover {...baseProps} onReset={onReset} />,
    );

    await getByTestId('project-filter-button').click();
    await getByTestId('project-filter-reset').click();

    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('改字段只动草稿（面板不自己生效）', async () => {
    const onDraftChange = vi.fn();
    const { getByTestId } = await render(
      <ProjectFilterPopover {...baseProps} onDraftChange={onDraftChange} />,
    );

    await getByTestId('project-filter-button').click();

    const input = document.querySelector(
      '[data-testid="project-filter-code"] input',
    ) as HTMLInputElement | null;
    expect(input, '筛选面板里没有「编码」的输入框').toBeTruthy();
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set;
    setter?.call(input, 'CORE');
    input.dispatchEvent(new Event('input', { bubbles: true }));

    await vi.waitFor(() => {
      expect(onDraftChange).toHaveBeenCalledWith({ code: 'CORE' });
    });
  });
});

describe('searchOwnerOptions', () => {
  it('远程搜索失败时返回空候选（没有 module_system:user:query 权限的情形）', async () => {
    mocks.listUsers.mockRejectedValue(new Error('403'));

    await expect(searchOwnerOptions('张')).resolves.toEqual([]);
  });

  it('成功时返回 {label, value} 候选', async () => {
    mocks.listUsers.mockResolvedValue({
      data: { items: [{ id: 3, name: '李四' }] },
    });

    await expect(searchOwnerOptions('')).resolves.toEqual([
      { label: '李四', value: 3 },
    ]);
  });
});
