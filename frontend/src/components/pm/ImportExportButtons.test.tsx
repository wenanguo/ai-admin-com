import { describe, expect, it, vi } from 'vitest';
import { cleanup, render } from 'vitest-browser-react';

const mocks = vi.hoisted(() => ({
  hasPermission: vi.fn<(code: string) => boolean>(),
}));

vi.mock('@umijs/max', () => ({
  useAccess: () => ({ hasPermission: mocks.hasPermission }),
}));

import { ImportExportButtons } from './ImportExportButtons';

const baseProps = {
  entityName: '任务',
  exportPerm: 'module_pm_project:pm_task:export',
  importPerm: 'module_pm_project:pm_task:import',
  downloadPerm: 'module_pm_project:pm_task:download',
  onExport: async () => {},
  onImport: async () => '导入成功',
  onDownloadTemplate: async () => {},
  testIdPrefix: 'task',
};

/** 按钮在不在（按 data-testid 找） */
function hasButton(container: HTMLElement, testId: string): boolean {
  return container.querySelector(`[data-testid="${testId}"]`) !== null;
}

/**
 * 工具栏上的「导出 Excel」与「导入」两个按钮（issue #434）。
 *
 * 钉死三件事：
 * 1. **没有权限 ⇒ 整个按钮不渲染**（不是 disabled）；
 * 2. 文案统一（「导出 Excel」—— 后端给的是 xlsx，不是 CSV）；
 * 3. 点「导入」⇒ 弹出导入弹窗（里面还有「下载模板」按钮）。
 */
describe('ImportExportButtons', () => {
  it('有导出权限 ⇒ 渲染「导出 Excel」按钮', async () => {
    mocks.hasPermission.mockImplementation(
      (code) => code === 'module_pm_project:pm_task:export',
    );
    const { container, getByTestId } = await render(
      <ImportExportButtons {...baseProps} />,
    );

    expect(hasButton(container, 'task-export-button')).toBe(true);
    expect(getByTestId('task-export-button').element().textContent).toContain(
      '导出 Excel',
    );
    // 没有导入权限 ⇒ 导入按钮**不渲染**
    expect(hasButton(container, 'task-import-button')).toBe(false);

    cleanup();
  });

  it('没有导出权限 ⇒ 「导出 Excel」按钮**不渲染**', async () => {
    mocks.hasPermission.mockImplementation(
      (code) => code === 'module_pm_project:pm_task:import',
    );
    const { container } = await render(<ImportExportButtons {...baseProps} />);

    expect(hasButton(container, 'task-export-button')).toBe(false);
    expect(hasButton(container, 'task-import-button')).toBe(true);

    cleanup();
  });

  it('两个权限都没有 ⇒ 两个按钮都不渲染', async () => {
    mocks.hasPermission.mockImplementation(() => false);
    const { container } = await render(<ImportExportButtons {...baseProps} />);

    expect(hasButton(container, 'task-export-button')).toBe(false);
    expect(hasButton(container, 'task-import-button')).toBe(false);

    cleanup();
  });

  it('点「导入」⇒ 打开导入弹窗', async () => {
    mocks.hasPermission.mockImplementation(() => true);
    const { getByTestId } = await render(<ImportExportButtons {...baseProps} />);

    await getByTestId('task-import-button').click();

    const modal = getByTestId('import-excel-modal').element();
    expect(modal.textContent).toContain('导入任务');
    // 有下载权限 ⇒ 弹窗里有「下载模板」按钮
    expect(getByTestId('import-template-button')).toBeTruthy();

    cleanup();
  });
});
