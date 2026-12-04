import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';

/**
 * 任务工作台的**顶部那一行**（issue #272）。
 *
 * 「任务管理」标题挪到了**表格上方那一行**（列表视图 = ProTable 的 `headerTitle`）
 * ⇒ 工作台自己**不再**写这个标题 ⇒ 同一个标题只出现一次
 * （以前工作台第一行是「标题 + Segmented」，现在只剩 Segmented）。
 *
 * ⚠️ 三个视图组件在这里被 mock 掉 ⇒ 这个用例只盯**工作台自己那部分**
 *    （看板/甘特的标题在 `TaskBoard` / `TaskGantt` 里，由 playwright 的真浏览器用例盯）。
 */

const mocks = vi.hoisted(() => ({
  searchParams: new URLSearchParams('view=list'),
  setSearchParams: vi.fn(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: () => true }),
  useSearchParams: () => [mocks.searchParams, mocks.setSearchParams],
}));

vi.mock('./TaskListView', () => ({
  TaskListView: () => <div data-testid="view-list">列表</div>,
}));

vi.mock('./TaskBoard', () => ({
  TaskBoard: () => <div data-testid="view-board">看板</div>,
}));

vi.mock('./TaskGantt', () => ({
  TaskGantt: () => <div data-testid="view-gantt">甘特</div>,
}));

import { TaskWorkspace } from './TaskWorkspace';

describe('TaskWorkspace 的顶部那一行', () => {
  it('第一行只剩 Segmented：工作台自己不再写「任务管理」标题', async () => {
    const { container, getByTestId } = await render(<TaskWorkspace />);

    // 视图切换器还在（列表/看板/甘特）
    await expect.element(getByTestId('view-list')).toBeVisible();
    expect(container.querySelector('.ant-segmented')).toBeTruthy();

    // ⚠️ **工作台自己不再有标题** ⇒ 标题挪到表格上方那一行了
    //    （同一个标题出现两次 = 用户看到两个「任务管理」）
    expect(container.textContent).not.toContain('任务管理');
  });
});
